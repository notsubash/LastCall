import { BufferError } from '../buffer/gateway';
import type { ScheduleDay, Weekday } from '../core/schedule/slots';

export type SyncedPost = {
  id: string;
  channelId: string;
  status: 'scheduled' | 'draft';
  dueAt: string;
  shareMode: string;
  text: string;
  tagIds: string[];
  metadata: unknown;
  /** The post's image and video URLs (FR-C4). */
  assets?: string[];
};
export type SyncedChannel = {
  id: string;
  name: string;
  service: string;
  timezone: string;
  isDisconnected: boolean;
  postingSchedule?: ScheduleDay[];
};
export type SyncPage = {
  channels?: SyncedChannel[];
  upcoming: SyncedPost[];
  held: SyncedPost[];
  /** Tracked sample posts still scheduled or a draft; one deleted, sent or failed in Buffer is left out. */
  samples: SyncedPost[];
  next: string | null;
};

type Obj = Record<string, unknown>;

function malformed(path: string): never {
  throw new BufferError(200, `malformed sync response: ${path}`);
}

function obj(value: unknown, path: string): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) malformed(path);
  return value as Obj;
}

function arr(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) malformed(path);
  return value;
}

function str(o: Obj, key: string, path: string): string {
  const value = o[key];
  if (typeof value !== 'string') malformed(`${path}.${key}`);
  return value;
}

function bool(o: Obj, key: string, path: string): boolean {
  const value = o[key];
  if (typeof value !== 'boolean') malformed(`${path}.${key}`);
  return value;
}

function post(value: unknown, path: string): SyncedPost {
  const node = obj(value, path);
  const status = node.status;
  if (status !== 'scheduled' && status !== 'draft') malformed(`${path}.status`);
  const dueAt = str(node, 'dueAt', path);
  if (Number.isNaN(Date.parse(dueAt))) malformed(`${path}.dueAt`);
  return {
    id: str(node, 'id', path),
    channelId: str(node, 'channelId', path),
    status,
    dueAt,
    shareMode: str(node, 'shareMode', path),
    // A media-only post has no text: Buffer sends null.
    text: node.text === null ? '' : str(node, 'text', path),
    tagIds: arr(node.tags, `${path}.tags`).map((tag, i) => str(obj(tag, `${path}.tags[${i}]`), 'id', `${path}.tags[${i}]`)),
    metadata: node.metadata ?? null,
    assets: assetUrls(node.assets),
  };
}

/** Reachability is notify-only, so an odd `assets` value skips the check and never fails a sync. */
function assetUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const urls = value.map((asset) => (asset as { source?: unknown } | null)?.source);
  return urls.filter((url): url is string => typeof url === 'string' && /^https?:\/\//i.test(url));
}

function connection(value: unknown, path: string): { posts: SyncedPost[]; next: string | null } {
  const conn = obj(value, path);
  const posts = arr(conn.edges, `${path}.edges`).map((edge, i) =>
    post(obj(edge, `${path}.edges[${i}]`).node, `${path}.edges[${i}].node`),
  );
  const pageInfo = obj(conn.pageInfo, `${path}.pageInfo`);
  const next = bool(pageInfo, 'hasNextPage', `${path}.pageInfo`) ? str(pageInfo, 'endCursor', `${path}.pageInfo`) : null;
  return { posts, next };
}

const WEEKDAYS = new Set<string>(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);

/**
 * The channel's posting schedule. It only feeds restore slots, so a day or time Lastcall can't read is dropped
 * rather than failing the sync.
 */
function schedule(value: unknown): ScheduleDay[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): ScheduleDay[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { day, paused, times } = entry as Obj;
    const weekday = typeof day === 'string' ? day.toLowerCase() : '';
    if (!WEEKDAYS.has(weekday) || typeof paused !== 'boolean' || !Array.isArray(times)) return [];
    const valid = times.filter((t): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t));
    return [{ day: weekday as Weekday, paused, times: valid }];
  });
}

function channel(value: unknown, path: string): SyncedChannel {
  const c = obj(value, path);
  return {
    id: str(c, 'id', path),
    name: str(c, 'name', path),
    service: str(c, 'service', path),
    timezone: str(c, 'timezone', path),
    isDisconnected: bool(c, 'isDisconnected', path),
    postingSchedule: schedule(c.postingSchedule),
  };
}

/** Validates one Sync response's `data`. Any shape mismatch throws BufferError naming the path. */
export function parseSyncPage(data: unknown): SyncPage {
  const root = obj(data, 'data');
  const upcoming = connection(root.upcoming, 'upcoming');
  const page: SyncPage = {
    upcoming: upcoming.posts,
    held: root.held === undefined ? [] : connection(root.held, 'held').posts,
    samples: Object.keys(root)
      .filter((key) => /^s\d+$/.test(key) && root[key] !== null)
      .filter((key) => ['scheduled', 'draft'].includes(String(obj(root[key], key).status)))
      .map((key) => post(root[key], key)),
    next: upcoming.next,
  };
  if (root.channels !== undefined) page.channels = arr(root.channels, 'channels').map((c, i) => channel(c, `channels[${i}]`));
  return page;
}
