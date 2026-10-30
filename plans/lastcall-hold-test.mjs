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
// W0.4 flags. Each runs ONLY its own block (no default suite) so its cost is known. Set at most one.
//   METADATA_TEST=1        9 requests. Bluesky post with a link in its text: read metadata, text-only hold,
//                          read, restore, read, deep-compare metadata, delete. Needs a Bluesky CHANNEL_ID.
//                          If the metadata read fails, or the post has no link card, it stops at 5
//                          (account, channels, create, read, delete).
//   METADATA_FIELDS        selection inside `metadata { ... }` (default below, verified against developers.buffer.com/reference.html, 2026-10-29).
//   PAGE_SIZE_TEST=1       3 requests. posts(first: 100) and posts(first: 250) with status [scheduled].
//   ALIAS_CHANNELS_TEST=1  2 requests. channels(input: {organizationId}) aliased with posts(first: 1) in one document.
// Every response's RateLimit and RateLimit-Policy headers are printed (no extra requests).
//
// Every post it creates is dated 200+ days ahead and deleted at the end, even on failure.

import { isDeepStrictEqual } from 'node:util';

const KEY = process.env.BUFFER_API_KEY;
if (!KEY) { console.error('Set BUFFER_API_KEY (Buffer → Settings → API).'); process.exit(1); }
// W0.4 solo blocks: at most one, checked before any request.
const SOLO = { METADATA_TEST: 'metadata', PAGE_SIZE_TEST: 'page', ALIAS_CHANNELS_TEST: 'alias' };
const soloSet = Object.keys(SOLO).filter(k => process.env[k] === '1');
if (soloSet.length > 1) { console.error(`Set only one of ${soloSet.join(', ')}.`); process.exit(1); }
const solo = soloSet.length ? SOLO[soloSet[0]] : null;
// Read shape verified against developers.buffer.com/reference.html, 2026-10-29:
// BlueskyPostMetadata.linkAttachment: LinkAttachment (nullable) { url expandedUrl title text thumbnail }.
const METADATA_FIELDS = process.env.METADATA_FIELDS ?? '__typename ... on BlueskyPostMetadata { linkAttachment { url expandedUrl title text thumbnail } }';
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
  // Header values only; never the request's Authorization header or the key.
  console.log(`  [request ${calls}] HTTP ${r.status}  RateLimit: ${r.headers.get('ratelimit')}  RateLimit-Policy: ${r.headers.get('ratelimit-policy')}`);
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

  // PAGE_SIZE_TEST=1: largest accepted `first` on posts. 3 requests (account + 2).
  if (solo === 'page') {
    console.log('PAGE_SIZE_TEST: planned 3 requests (account read + 2 posts queries).\n');
    for (const first of [100, 250]) {
      try {
        const d = await gql(`query($o: OrganizationId!, $first: Int!) { posts(first: $first, input: { organizationId: $o, filter: { status: [scheduled] } }) { edges { node { id status } } pageInfo { hasNextPage } } }`, { o: orgId, first });
        const statuses = [...new Set(d.posts.edges.map(e => e.node.status))].join(',');
        check(`PAGE: posts(first: ${first}) accepted`, true, `edges.length=${d.posts.edges.length} hasNextPage=${d.posts.pageInfo.hasNextPage} statuses=${statuses || 'none'}`);
      } catch (e) { check(`PAGE: posts(first: ${first}) accepted`, false, `error (verbatim): ${e.message}`); }
    }
  }

  // ALIAS_CHANNELS_TEST=1: channels and posts aliased in one document. 2 requests (account + 1).
  if (solo === 'alias') {
    console.log('ALIAS_CHANNELS_TEST: planned 2 requests (account read + 1 aliased document).\n');
    try {
      const before = calls;
      const d = await gql(`query($o: OrganizationId!) { ch: channels(input: { organizationId: $o }) { id service isDisconnected } p: posts(first: 1, input: { organizationId: $o }) { edges { node { id status } } pageInfo { hasNextPage } } }`, { o: orgId });
      check('ALIAS: channels + posts(first: 1) in one document', Array.isArray(d.ch) && Array.isArray(d.p?.edges),
        `http requests: ${calls - before}, channels=${d.ch?.length} posts edges=${d.p?.edges?.length} status=${d.p?.edges?.[0]?.node?.status ?? 'none'}`);
    } catch (e) { check('ALIAS: channels + posts(first: 1) in one document', false, `error (verbatim): ${e.message}`); }
  }

  if (solo !== 'page' && solo !== 'alias') {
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

  // METADATA_TEST=1: does a link card's metadata survive a text-only hold and restore? 9 requests:
  // account, channels, create, read, hold, read, restore, read, delete.
  if (solo === 'metadata') {
    console.log('METADATA_TEST: planned 9 requests (account, channels, create, read, hold, read, restore, read, delete).\n');
    if (!/bluesky/i.test(channel.service)) throw new Error(`METADATA_TEST needs a Bluesky channel, got ${channel.service}. Set CHANNEL_ID.`);
    const readMeta = async id => (await gql(`query($id: PostId!) { post(input: { id: $id }) { id status dueAt text metadata { ${METADATA_FIELDS} } } }`, { id })).post;
    const m = await create('Lastcall metadata test (safe to delete) https://example.com');
    check('METADATA: create post with a link in its text', !!m.id, `status=${m.status} dueAt=${m.dueAt}`);
    const m1 = await readMeta(m.id);
    console.log(`metadata before: ${JSON.stringify(m1.metadata, null, 2)}`);
    // No card reads as { __typename, linkAttachment: null }; two nulls would deep-equal into a false PASS.
    const hasCard = m1.metadata?.linkAttachment != null;
    check('METADATA: link card present before hold', hasCard, hasCard ? '' : `metadata=${JSON.stringify(m1.metadata)}`);
    if (!hasCard) {
      // Early stop (5 requests): no survival check runs or counts; `finally` deletes the post.
      console.log(`metadata (m1): ${JSON.stringify(m1.metadata)}\nlink card missing: survival unproven, stopping before hold to save 4 requests`);
    } else {
    let r = await edit({ id: m.id, text: m1.text, saveToDraft: true }); // text from the read just above
    const m2 = await readMeta(m.id);
    check('METADATA: text-only hold makes it a draft', ok(r) && m2.status === 'draft', `${why(r)}status=${m2.status}`);
    check('METADATA: draft keeps metadata', isDeepStrictEqual(m1.metadata, m2.metadata), `draft: ${JSON.stringify(m2.metadata)}`);
    r = await edit({ id: m.id, text: m2.text, saveToDraft: false, mode: 'customScheduled', dueAt: original }); // text from the read just above
    const m3 = await readMeta(m.id);
    console.log(`metadata after:  ${JSON.stringify(m3.metadata, null, 2)}`);
    check('METADATA: restore is scheduled at the original time', ok(r) && m3.status === m.status && m3.dueAt === m.dueAt, `${why(r)}status=${m3.status} dueAt=${m3.dueAt}`);
    check('METADATA: metadata deep-equal before and after hold + restore', isDeepStrictEqual(m1.metadata, m3.metadata));
    check('METADATA: text unchanged', m3.text === m1.text);
    }
  }

  if (!solo && !mediaOnly) {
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
  const reach = solo || TEST_IMAGE === 'off' ? null : await imageReachable(TEST_IMAGE);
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
  if (!solo && !mediaOnly) {
  const p2 = await create('Lastcall batch test (safe to delete)');
  const before = calls;
  const b = await gql(`mutation($a: EditPostInput!, $b: EditPostInput!) { a: editPost(input: $a) { ${RESULT} } b: editPost(input: $b) { ${RESULT} } }`,
    { a: { id: p.id, text: p.text, saveToDraft: true }, b: { id: p2.id, text: p2.text, saveToDraft: true } });
  check('batch: 2 aliased editPost in 1 request', ok(b.a) && ok(b.b) && b.a.post.status === 'draft' && b.b.post.status === 'draft',
    `${why(b.a)}${why(b.b)}http requests: ${calls - before}. Note the usage counter in Buffer → Settings → API before and after.`);
  }

  // 8. Optional: queue-slot post
  if (!solo && process.env.QUEUE_TEST === '1') {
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
  } // end of channel-based blocks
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
