// Lastcall day-1 hold test. Answers: can a scheduled post be held and restored safely?
//
// Run 1 (2026-10-28) finding: editPost validates the post as a whole, so an edit that omits `text`
// fails with InvalidInputError "Post must have either text or media". Every edit here resends text.
//
// Run:  BUFFER_API_KEY=... CHANNEL_ID=... node lastcall-hold-test.mjs
// Optional env:
//   CHANNEL_ID   channel to test on (default: first connected channel). Use a throwaway Bluesky/Mastodon channel.
//   MEDIA_URL    public image URL for every test post (needed on Instagram, TikTok, YouTube, Pinterest).
//   TEST_IMAGE   public image URL for the media-survival test (default: a small Wikimedia PNG). Set to "off" to skip.
//   MEDIA_ONLY=1 run only the image test (about 8 requests instead of about 30).
//   QUEUE_TEST=1 also test a queue-slot post. That post gets a REAL slot, so use only on a throwaway channel.
//
// Every post it creates is dated 200+ days ahead and deleted at the end, even on failure.

const KEY = process.env.BUFFER_API_KEY;
if (!KEY) { console.error('Set BUFFER_API_KEY (Buffer → Settings → API).'); process.exit(1); }
// Must be direct (no redirect), public, HTTPS, and not block automated fetchers. Wikimedia answers bots with 400.
const TEST_IMAGE = process.env.TEST_IMAGE ?? 'https://raw.githubusercontent.com/github/explore/main/topics/javascript/javascript.png';

// Free local check before spending an API request on an image URL Buffer can't read.
async function imageReachable(url) {
  try {
    const r = await fetch(url, { redirect: 'manual', headers: { 'user-agent': 'lastcall-hold-test' } });
    const type = r.headers.get('content-type') || '';
    return { ok: r.status === 200 && type.startsWith('image/'), detail: `${r.status} ${type}` };
  } catch (e) { return { ok: false, detail: String(e) }; }
}

let calls = 0;
async function gql(query, variables = {}) {
  calls++;
  const r = await fetch('https://api.buffer.com', {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 429) throw new Error(`rate limited, retry-after ${r.headers.get('retry-after')}`);
  if (j.errors) throw new Error(JSON.stringify(j.errors));
  return j.data;
}

const POST_FIELDS = 'id status dueAt text shareMode schedulingType channelId tags { id name } assets { id mimeType source ... on ImageAsset { image { altText } } }';
const RESULT = `__typename ... on PostActionSuccess { post { ${POST_FIELDS} } } ... on MutationError { message }`;
const readPost = async id => (await gql(`query($id: PostId!) { post(input: { id: $id }) { ${POST_FIELDS} } }`, { id })).post;
const edit = async input => (await gql(`mutation($input: EditPostInput!) { editPost(input: $input) { ${RESULT} } }`, { input })).editPost;
const ok = r => r.__typename === 'PostActionSuccess';
const why = r => ok(r) ? '' : `${r.__typename}: ${r.message || ''} `;

const results = [];
const check = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const minute = d => new Date(Math.floor(d / 60000) * 60000).toISOString();
const created = [];
let tagId = null;

try {
  const { account } = await gql('{ account { organizations { id name } } }');
  const orgId = account.organizations[0].id;
  const { channels } = await gql('query($o: OrganizationId!) { channels(input: { organizationId: $o }) { id name service isDisconnected } }', { o: orgId });
  const channel = channels.find(c => c.id === process.env.CHANNEL_ID) || channels.find(c => !c.isDisconnected);
  console.log(`org ${account.organizations[0].name}, channel ${channel.service}:${channel.name}\n`);

  // ImageAssetInput is { url, thumbnailUrl?, metadata: { altText!, userTags? } }.
  const imageAssets = url => [{ image: { url, metadata: { altText: 'Lastcall test image' } } }];
  // Rebuild asset input from what a post read returns, the way Lastcall would have to.
  const assetsFromRead = post => post.assets.map(a => ({ image: { url: a.source, metadata: { altText: a.image?.altText || '' } } }));
  const baseAssets = process.env.MEDIA_URL ? imageAssets(process.env.MEDIA_URL) : undefined;
  const original = minute(Date.now() + 200 * 864e5);
  const create = async (text, extra = {}) => {
    const d = await gql(`mutation($input: CreatePostInput!) { createPost(input: $input) { ${RESULT} } }`, {
      input: { channelId: channel.id, text, schedulingType: 'automatic', mode: 'customScheduled', dueAt: original, ...(baseAssets && { assets: baseAssets }), ...extra },
    });
    if (!d.createPost.post) throw new Error('createPost: ' + JSON.stringify(d.createPost));
    created.push(d.createPost.post.id);
    return d.createPost.post;
  };

  // MEDIA_ONLY=1 skips straight to the image test to save requests.
  const mediaOnly = process.env.MEDIA_ONLY === '1';
  let p, scheduledStatus = 'scheduled';
  if (!mediaOnly) {
  // 1. Baseline
  p = await create('Lastcall hold test (safe to delete) https://example.com/products/test');
  check('create far-future scheduled post', !!p.id, `status=${p.status} dueAt=${p.dueAt}`);
  scheduledStatus = p.status;
  const T = { text: p.text }; // resent on every edit

  // 2. Hold A: saveToDraft
  let r = await edit({ id: p.id, ...T, saveToDraft: true });
  let q = await readPost(p.id);
  check('A. hold: saveToDraft:true makes it a draft', ok(r) && q.status === 'draft', `${why(r)}status=${q.status} dueAt=${q.dueAt}`);
  check('A. draft keeps text and dueAt', ok(r) && q.text === p.text && q.dueAt === p.dueAt, `dueAt=${q.dueAt}`);

  // 3. Restore A
  r = await edit({ id: p.id, ...T, saveToDraft: false, mode: 'customScheduled', dueAt: original });
  q = await readPost(p.id);
  check('A. restore: scheduled again at original time', ok(r) && q.status === scheduledStatus && q.dueAt === p.dueAt, `${why(r)}status=${q.status} dueAt=${q.dueAt} shareMode=${q.shareMode}`);

  // 4. Hold B: park far ahead
  const parked = minute(Date.parse(original) + 365 * 864e5);
  r = await edit({ id: p.id, ...T, mode: 'customScheduled', dueAt: parked });
  q = await readPost(p.id);
  check('B. park: dueAt moved a year ahead', ok(r) && q.dueAt === parked && q.status === scheduledStatus, `${why(r)}status=${q.status} dueAt=${q.dueAt}`);
  r = await edit({ id: p.id, ...T, mode: 'customScheduled', dueAt: original });
  q = await readPost(p.id);
  check('B. unpark: back at original time', ok(r) && q.dueAt === p.dueAt, `${why(r)}dueAt=${q.dueAt}`);

  // 5. Tag carries the reason
  try {
    const t = await gql(`mutation($input: CreateTagInput!) { createTag(input: $input) { __typename ... on TagActionSuccess { tag { id name } } ... on MutationError { message } } }`,
      { input: { organizationId: orgId, tag: { name: 'held: test', color: '#E5484D' } } });
    tagId = t.createTag.tag?.id;
    check('createTag', !!tagId, tagId ? '' : JSON.stringify(t.createTag));
    r = await edit({ id: p.id, ...T, tagIds: [tagId] });
    q = await readPost(p.id);
    check('tag added to scheduled post', ok(r) && q.tags.some(x => x.id === tagId), `${why(r)}${JSON.stringify(q.tags)}`);
    r = await edit({ id: p.id, ...T, saveToDraft: true, tagIds: [tagId] });
    q = await readPost(p.id);
    check('hold + tag in one edit', ok(r) && q.status === 'draft' && q.tags.some(x => x.id === tagId), `${why(r)}status=${q.status}`);
    r = await edit({ id: p.id, ...T, saveToDraft: false, mode: 'customScheduled', dueAt: original, tagIds: [] });
    q = await readPost(p.id);
    check('restore + clear tag in one edit', ok(r) && q.status === scheduledStatus && q.tags.length === 0 && q.dueAt === p.dueAt, `${why(r)}status=${q.status} tags=${q.tags.length}`);
  } catch (e) { check('tags', false, e.message.slice(0, 200)); }
  }

  // 6. Does an edit that resends only text keep the post's image? (decides whether Lastcall must also resend assets)
  const reach = TEST_IMAGE === 'off' ? null : await imageReachable(TEST_IMAGE);
  if (reach && !reach.ok) check('test image reachable (local check, no API cost)', false, `${reach.detail}. Set TEST_IMAGE to a direct public image URL.`);
  if (reach?.ok) {
    try {
      const m = await create('Lastcall media test (safe to delete)', { assets: imageAssets(TEST_IMAGE) });
      check('create post with image', m.assets?.length > 0, `assets=${m.assets?.length}`);
      let r = await edit({ id: m.id, text: m.text, saveToDraft: true });
      let mq = await readPost(m.id);
      const sameImage = (a, b) => a.assets?.length === b.assets?.length && a.assets.every((x, i) => x.source === b.assets[i].source);
      check('MEDIA: text-only hold keeps the image', ok(r) && sameImage(m, mq), `${why(r)}assets before=${m.assets.length} after=${mq.assets?.length} status=${mq.status} source=${mq.assets?.[0]?.source}`);
      r = await edit({ id: m.id, text: m.text, saveToDraft: false, mode: 'customScheduled', dueAt: original });
      mq = await readPost(m.id);
      check('MEDIA: text-only restore keeps the image', ok(r) && sameImage(m, mq) && mq.status === scheduledStatus, `${why(r)}assets=${mq.assets?.length} alt=${mq.assets?.[0]?.image?.altText}`);
      // Resending assets rebuilt from the read must also leave the post identical (fallback if Buffer ever drops them).
      r = await edit({ id: m.id, text: m.text, assets: assetsFromRead(m), saveToDraft: true });
      mq = await readPost(m.id);
      check('MEDIA: resending assets from the read keeps the image', ok(r) && sameImage(m, mq), `${why(r)}assets=${mq.assets?.length} source changed=${mq.assets?.[0]?.source !== m.assets[0].source}`);
    } catch (e) { check('media test', false, e.message); }
  }

  // 7. Batch: two aliased edits in one HTTP request
  if (!mediaOnly) {
  const p2 = await create('Lastcall batch test (safe to delete)');
  const before = calls;
  const b = await gql(`mutation($a: EditPostInput!, $b: EditPostInput!) { a: editPost(input: $a) { ${RESULT} } b: editPost(input: $b) { ${RESULT} } }`,
    { a: { id: p.id, text: p.text, saveToDraft: true }, b: { id: p2.id, text: p2.text, saveToDraft: true } });
  check('batch: 2 aliased editPost in 1 request', ok(b.a) && ok(b.b) && b.a.post.status === 'draft' && b.b.post.status === 'draft',
    `${why(b.a)}${why(b.b)}http requests: ${calls - before}. Note the usage counter in Buffer → Settings → API before and after.`);
  }

  // 8. Optional: queue-slot post
  if (process.env.QUEUE_TEST === '1') {
    const d = await gql(`mutation($input: CreatePostInput!) { createPost(input: $input) { ${RESULT} } }`,
      { input: { channelId: channel.id, text: 'Lastcall queue test (safe to delete)', schedulingType: 'automatic', mode: 'addToQueue', ...(baseAssets && { assets: baseAssets }) } });
    const qp = d.createPost.post;
    if (!qp) throw new Error('queue createPost: ' + JSON.stringify(d.createPost));
    created.push(qp.id);
    await edit({ id: qp.id, text: qp.text, saveToDraft: true });
    await edit({ id: qp.id, text: qp.text, saveToDraft: false, mode: 'customScheduled', dueAt: qp.dueAt });
    const back = await readPost(qp.id);
    check('queue post: hold + restore keeps slot time', back.dueAt === qp.dueAt, `shareMode before=${qp.shareMode} after=${back.shareMode}`);
  }
} catch (e) {
  check('run', false, e.message.slice(0, 400));
} finally {
  for (const id of created) {
    try { await gql(`mutation($id: PostId!) { deletePost(input: { id: $id }) { __typename ... on MutationError { message } } }`, { id }); }
    catch (e) { console.error(`DELETE FAILED for ${id}: remove it by hand`, e.message); }
  }
  if (tagId) await gql(`mutation($id: TagId!) { deleteTag(input: { id: $id }) { __typename } }`, { id: tagId }).catch(() => console.error('remove tag "held: test" by hand'));
  console.log(`\n${results.filter(x => x.pass).length}/${results.length} passed, ${calls} API calls. Test posts deleted: ${created.length}.`);
}
