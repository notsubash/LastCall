# Buffer API reference for Lastcall

Verified facts only, each with its source. Spec §9 is the narrative; this page is the working cheat sheet.
**Sources:**
- **[docs]** developers.buffer.com, fetched 2026-10-28.
- **[run N]** `plans/lastcall-hold-test.mjs` measurements (spec §14).
- **[discord]** Buffer support answers given to the user.
- **[sample]** `bufferapp/buffer-sample-apps/samples/app-client-starter-app`.

## Auth

| Fact | Source |
|---|---|
| Authorize: `GET https://auth.buffer.com/auth` with `client_id, redirect_uri, response_type=code, scope, state, code_challenge, code_challenge_method=S256` (the docs example also adds `prompt=consent`) | docs |
| Token: `POST https://auth.buffer.com/token`, form-encoded. Code exchange: `client_id, client_secret, grant_type=authorization_code, code, redirect_uri, code_verifier`. Refresh: `grant_type=refresh_token, refresh_token, client_id, client_secret` | docs |
| PKCE is "required for all Buffer OAuth clients", confidential ones included | docs |
| Scopes available: `posts:read posts:write ideas:read ideas:write account:read account:write snippets:read snippets:write offline_access`. **Lastcall requests:** `account:read posts:read posts:write offline_access` | docs |
| `expires_in` is in seconds; the example shows 3600. A fixed lifetime isn't documented (Q2) | docs |
| "Refresh tokens are single-use." "Reusing an old refresh token revokes all tokens for that grant." No grace window and no concurrency guidance documented | docs |
| Redirect URIs must be **HTTPS, even on localhost**, and match character for character (trailing slash, port, subdomain). Several URIs per client are allowed | docs (building-apps) |
| Client types: private (has a secret; server apps) or public (PKCE only). **Lastcall = private** | docs |
| There's no revocation endpoint. Users revoke in Buffer settings, which invalidates all of the app's tokens. Handle 401 by asking the user to reconnect | docs |
| Token errors: JSON `{error, error_description}`; `invalid_grant` = expired, used or invalid | docs |
| The sample app's 429 rule: retry once if `Retry-After ≤ 5s`, otherwise surface the wait | sample |

## Rate limits

| Fact | Source |
|---|---|
| Per **app client**; grows with the number of authorized users. 15 minutes: 100 + 10/user · 24 hours: 500 + 25/user · 30 days: 15,000 + 100/user (users counted up to 1,000) | discord (Oct 27) |
| Counts **HTTP requests, not operations**. An aliased document counts once (max 30 aliases; mind query complexity) | discord |
| Every response carries **`RateLimit`** (remaining, seconds to reset) and **`RateLimit-Policy`** (quota and window) headers | docs (building-apps) |
| Observed format (OAuth app token, 1 authorized user): `RateLimit: "110-in-15min"; r=96; t=139, "525-in-1day"; r=511; t=85639, "15100-in-30days"; r=15086; t=2591239` and `RateLimit-Policy: "110-in-15min"; q=110; w=900; pk=:…:, "525-in-1day"; q=525; w=86400; pk=:…:, "15100-in-30days"; q=15100; w=2592000; pk=:…:`. Quotas equal 100+10, 500+25 and 15000+100 for 1 user, so the headers report the **app client's** shared pool (Q11) | local ledger, 2026-10-30 |
| 429 comes with `Retry-After` (seconds) | docs |
| Buffer offered to reset limits for contest builders | discord |

## Schema facts Lastcall uses

```graphql
posts(after: String, first: Int, input: PostsInput!): PostsResults!     # edges { cursor node }, pageInfo
input PostsInput { organizationId: OrganizationId!, filter: PostsFiltersInput, sort: [PostSortInput!] }
input PostsFiltersInput {
  channelIds: [ChannelId!]  status: [PostStatus!]  dueAt: DateTimeComparator  dueAtPresence: DateTimePresence
  tagIds: [TagId!]  tags: TagComparator  createdAt: DateTimeComparator  startDate: DateTime  endDate: DateTime  postTypes: [PostType!]
}
input DateTimeComparator { start: DateTime, end: DateTime }
input PostSortInput { field: PostSortableKey!, direction: SortDirection! }
type PaginationPageInfo { endCursor: String, hasNextPage: Boolean!, hasPreviousPage: Boolean!, startCursor: String }

post(input: PostInput!): Post!            # PostInput { id: PostId! }
input EditPostInput {
  id: PostId!  text: String  saveToDraft: Boolean  mode: ShareMode  dueAt: DateTime  tagIds: [TagId!]
  assets: [AssetInput!]  metadata: PostInputMetaData  schedulingType: SchedulingType
  approvalChange: PostApprovalChange  aiAssisted: Boolean  draftId: DraftId  ideaId: IdeaId  source: String
}
input CreatePostInput {
  channelId: ChannelId!  text: String  mode: ShareMode!  schedulingType: SchedulingType!  dueAt: DateTime
  saveToDraft: Boolean  needsApproval: Boolean!  assets: [AssetInput!]!  tagIds: [TagId!]  metadata: PostInputMetaData  …
}   # needsApproval and assets are marked non-null, but runs 1–5 succeeded without them (server defaults)
deletePost(input: { id: PostId! }): DeletePostPayload!    # DeletePostSuccess { id }

channels(input: { organizationId: OrganizationId!, filter: ChannelsFiltersInput }): [Channel!]!
Channel.timezone: String!            # IANA; defaults to Europe/London
Channel.postingSchedule: [ScheduleV2!]!   # ScheduleV2 { day: DayOfWeek (mon..sun), paused: Boolean!, times: [String!]! "HH:MM" }

tagsV2(after, first, input: { organizationId!, filter: { isLocked } }): TagsConnection!   # sorted by name, ≤ 100 per page
createTag(input: { organizationId: OrganizationId!, tag: { name: String!, color: String! } }): CreateTagPayload!   # TagActionSuccess { tag }
deleteTag(input: { id: TagId! })
```

### Post fields
Lastcall requests: `id status dueAt text channelId channelService shareMode schedulingType updatedAt tags { id name }`. Add `metadata { … }` link fields only in sync, for link extraction. `assets { source }` in sync only, for media reachability (FR-C4). Read, never sent.

### Enum values seen
- `PostStatus` (filter values): `scheduled` (run 1), `draft` (run 2), `sent` (docs example). Still to observe: `error`.
- `ShareMode`: `customScheduled`, `addToQueue`, `shareNext`, `shareNow` (**never used by Lastcall**).
- `SchedulingType`: `automatic`.

## Measured behaviour (runs 1–5)

| Behaviour | Source |
|---|---|
| **Every `editPost` must include `text`**, or it fails with `InvalidInputError: "Invalid post: Post must have either text or media."` (the docs say omitted fields are kept) | run 1 |
| `saveToDraft: true` → status `draft`; text and `dueAt` kept | run 2 |
| Restore with `saveToDraft: false, mode: customScheduled, dueAt` → `scheduled` at the exact time, `shareMode: customScheduled` | run 2 |
| Tag add and clear in the same edit as hold and restore. `tagIds: []` clears tags; `assets: []` clears assets | run 2, docs |
| Two aliased `editPost` in one HTTP request both apply | run 2 |
| Text-only edits keep the image, source URL and alt text. Resending assets rebuilt from a read also works | run 5 |
| Image input shape: `assets: [{ image: { url, metadata: { altText } } }]` (`altText` required) | runs 3–5 |
| Buffer fetches media URLs **when the post is created**. URLs must be public, direct (no redirect), HTTPS, stable, and must not block bots | run 4, docs |
| Union members include `InvalidInputError` as well as `MutationError`. Treat anything except `PostActionSuccess` as a failure | run 1 |

## New findings from the docs (not yet in the spec)

- **`createTag` and `deleteTag` require the caller to be an administrator of the organization.** Agency team members may not be able to create `held:` tags → tagless fallback (P3-11). Whether *attaching* an existing tag needs admin rights is unknown (Q8).
- `RateLimit` and `RateLimit-Policy` headers → the governor can use the server's own count (Q11 confirms its scope).
- `PostsFiltersInput.tags: TagComparator` exists alongside `tagIds`.
- `needsApproval: Boolean!` on create; on edit there's `approvalChange`. Approval-required channels may refuse `saveToDraft: false` (Q12).
- The maximum `first` per page isn't documented; the examples use 20 (Q9).
- **`Account` has `email`** (`String!`), plus `id name timezone organizations …`. Sign-in reads `account { id email organizations { id name } }` in 1 request (reference, checked 2026-10-28).
- **`Organization` has no nested `channels`** (fields: `id channelCount limits members name ownerEmail shouldEnforce2FASetup`). Channels come from `channels(input: {organizationId})`, aliased into the same document as that organization's first `posts` query (Q10).

## Templates

All mutations select the full union. `$` variables are typed exactly as in the schema.

```graphql
# Sync window: one HTTP request per organization
query Sync($org: OrganizationId!, $start: DateTime!, $end: DateTime!, $heldTags: [TagId!], $first: Int!, $after: String) {
  upcoming: posts(first: $first, after: $after, input: {
    organizationId: $org,
    filter: { status: [scheduled], dueAt: { start: $start, end: $end } },
    sort: [{ field: dueAt, direction: asc }] }) {
    edges { node { id status dueAt text channelId channelService shareMode updatedAt tags { id name } } }
    pageInfo { hasNextPage endCursor }
  }
  held: posts(first: $first, input: { organizationId: $org, filter: { status: [draft], tagIds: $heldTags } }) {
    edges { node { id status dueAt text channelId updatedAt tags { id name } } }
    pageInfo { hasNextPage endCursor }
  }
}
# When there are no held tags yet, use a document without the `held` alias (don't send an empty tagIds list: its meaning is unverified).

# Batched re-read before a write (≤ 30 aliases)
query Reread($p0: PostId!, $p1: PostId!) {
  p0: post(input: { id: $p0 }) { id status dueAt text shareMode updatedAt tags { id } }
  p1: post(input: { id: $p1 }) { id status dueAt text shareMode updatedAt tags { id } }
}

# Hold batch
mutation Hold($h0: EditPostInput!, $h1: EditPostInput!) {
  h0: editPost(input: $h0) { __typename ... on PostActionSuccess { post { id status dueAt tags { id } } } ... on MutationError { message } ... on InvalidInputError { message } }
  h1: editPost(input: $h1) { __typename ... on PostActionSuccess { post { id status dueAt tags { id } } } ... on MutationError { message } ... on InvalidInputError { message } }
}
# $h0 = { id, text: <just read>, saveToDraft: true, tagIds: [...before, heldTagId] }

# Restore: same shape. $r0 = { id, text: <just read>, saveToDraft: false, mode: customScheduled, dueAt, tagIds: [...before] }

# Sample post + tag in one request (judge path)
mutation Sample($post: CreatePostInput!, $org: OrganizationId!) {
  post: createPost(input: $post) { __typename ... on PostActionSuccess { post { id dueAt status } } ... on MutationError { message } ... on InvalidInputError { message } }
  tag: createTag(input: { organizationId: $org, tag: { name: "held: sold out", color: "<hex>" } }) { __typename ... on TagActionSuccess { tag { id name } } ... on MutationError { message } }
}
```

**Union members (checked against the reference, 2026-10-29):**
- `createPost` / `editPost`: `PostActionSuccess | NotFound | Unauthorized | Unexpected | RestProxy | LimitReached | InvalidInputError`.
- `deletePost`: `DeletePostSuccess | VoidMutationError`. It has no `InvalidInputError`, so leave that fragment out.
- `MutationError` is an interface that the error types implement, so `... on MutationError { message }` is valid on every mutation.

**Post metadata (Bluesky):** `Post.metadata: PostMetadata` is a union. The Bluesky member is `BlueskyPostMetadata { annotations linkAttachment thread threadCount type }`. `linkAttachment: LinkAttachment` is a single nullable object with `url expandedUrl title text thumbnail thumbnails`. A post without a card reads `{__typename: "BlueskyPostMetadata", linkAttachment: null}`, not `metadata: null`.

## What the API can't do
No webhooks (poll). Post notes are read-only (the reason goes in the tag). No metrics for app clients. No media upload. Posting schedule is read-only. No queue shuffle. Tags, content items and `movePostInQueue` are experimental (spec §9.3, §9.5).

## Known Buffer bugs
The Pinterest `url` and Instagram `firstComment` fields are silently dropped. Duplicate detection blocks re-creation after drafts are deleted, which is why delete-and-recreate is the last resort (spec §9.5).
