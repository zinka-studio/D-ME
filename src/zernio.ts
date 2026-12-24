import { secureStringEqual } from "./security";

export interface InstagramMediaItem {
  id: string;
  caption: string;
  mediaType: string;
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  permalink: string | null;
  timestamp: string | null;
  source: "feed" | "reel" | "story" | "highlight";
}

/**
 * Zernio mode: the dashboard manages comment-to-DM automations that Zernio runs.
 * Zernio holds the Instagram connection, listens for comments and sends the messages,
 * so no Meta app, webhook or polling is needed in this Worker.
 */

const ZERNIO_BASE = "https://zernio.com/api/v1";

type ZernioEnv = Env & { ZERNIO_ACCOUNT_ID?: string; ZERNIO_PROFILE_ID?: string };

export function zernioEnabled(env: Env): boolean {
  return Boolean(env.ZERNIO_API_KEY);
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

class ZernioError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function zernio<T>(env: Env, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${ZERNIO_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.ZERNIO_API_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  let payload: unknown = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
  if (!response.ok) {
    const record = (payload ?? {}) as { error?: unknown; message?: unknown };
    const detail = typeof record.error === "string" ? record.error
      : typeof (record.error as { message?: unknown } | undefined)?.message === "string" ? String((record.error as { message: string }).message)
      : typeof record.message === "string" ? record.message : `HTTP ${response.status}`;
    throw new ZernioError(detail, response.status);
  }
  return payload as T;
}

interface ZernioAccount { _id?: string; id?: string; platform?: string; username?: string; displayName?: string; profilePicture?: string | null; profileId?: string | { _id?: string; id?: string } }



type ResolvedAccount = { accountId: string; profileId: string; username?: string; profilePicture?: string | null };
let cachedAccount: ResolvedAccount | null = null;

async function resolveAccount(env: Env): Promise<ResolvedAccount> {
  const e = env as ZernioEnv;
  if (e.ZERNIO_ACCOUNT_ID && e.ZERNIO_PROFILE_ID) return { accountId: e.ZERNIO_ACCOUNT_ID, profileId: e.ZERNIO_PROFILE_ID };
  if (cachedAccount) return cachedAccount;
  const payload = await zernio<{ accounts?: ZernioAccount[] }>(env, "/accounts?platform=instagram");
  const accounts = (payload.accounts ?? []).filter((account) => !account.platform || account.platform === "instagram");
  const chosen = e.ZERNIO_ACCOUNT_ID
    ? accounts.find((account) => (account._id ?? account.id) === e.ZERNIO_ACCOUNT_ID)
    : accounts[0];
  if (!chosen) throw new ZernioError("No Instagram account is connected in Zernio. Connect one in the Zernio dashboard first.", 409);
  const profile = chosen.profileId;
  const profileId = typeof profile === "string" ? profile : profile?._id ?? profile?.id ?? e.ZERNIO_PROFILE_ID ?? "";
  const accountId = chosen._id ?? chosen.id ?? "";
  if (!accountId || !profileId) throw new ZernioError("Zernio did not return an account or profile id.", 502);
  cachedAccount = { accountId, profileId, username: chosen.username, profilePicture: chosen.profilePicture ?? null };
  return cachedAccount;
}

interface ZernioAutomation {
  id: string;
  name?: string;
  trigger?: string;
  accountId?: string;
  platformPostId?: string;
  postId?: string;
  postTitle?: string;
  keywords?: string[];
  matchMode?: string;
  dmMessage?: string;
  buttons?: Array<{ type?: string; title?: string; url?: string }>;
  commentReply?: string;
  commentReplyVariations?: string[];
  audience?: { followerStatus?: string; whenUnknown?: string };
  followGate?: { message?: string; buttonLabel?: string; notFollowingMessage?: string };
  isActive?: boolean;
  stats?: { triggered?: number; dmsSent?: number; dmsFailed?: number; followGatePassed?: number };
}

/** Zernio automation -> the shape the dashboard already uses. */
export function toRule(automation: ZernioAutomation) {
  const trigger = automation.trigger === "story_reply" ? "story_reply" : "comment";
  const postId = automation.platformPostId || "";
  const url = automation.buttons?.find((button) => button.type === "url")?.url ?? "";
  const dm = automation.dmMessage ?? "";
  const gated = automation.audience?.followerStatus === "follower";
  const commentReplyOptions = [automation.commentReply, ...(automation.commentReplyVariations ?? [])]
    .filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
    .slice(0, 3);
  const stats = automation.stats ?? {};
  return {
    id: automation.id,
    postId: automation.postId ?? null,
    enabled: automation.isActive !== false,
    mediaId: postId || "*",
    mediaIds: [postId || "*"],
    mediaMode: trigger === "story_reply" ? "stories" : postId ? "selected" : "all",
    triggerSource: trigger,
    keywords: automation.keywords ?? [],
    matchMode: automation.matchMode === "exact" ? "exact" : "contains",
    targetUrl: url,
    messageTemplate: url ? `${dm}\n{{url}}` : dm,
    replyOptions: [url ? `${dm}\n{{url}}` : dm],
    commentReplyOptions,
    followGate: gated,
    followPrompt: automation.followGate?.message ?? "",
    followButton: automation.followGate?.buttonLabel ?? "עקבתי",
    followCheckFailOpen: true,
    commentCount: Number(stats.triggered) || 0,
    sentCount: Number(stats.dmsSent) || 0,
    followerCount: Number(stats.followGatePassed) || 0,
    failedCount: Number(stats.dmsFailed) || 0,
  };
}

interface RuleInput {
  id?: unknown; enabled?: unknown; mediaIds?: unknown; mediaMode?: unknown; triggerSource?: unknown;
  keywords?: unknown; anyComment?: unknown; matchMode?: unknown; targetUrl?: unknown; messageTemplate?: unknown;
  commentReplyOptions?: unknown; followGate?: unknown; followPrompt?: unknown; followButton?: unknown;
}

function text(value: unknown, field: string, max: number, required = true): string {
  if (typeof value !== "string" || !value.trim()) {
    if (required) throw new Error(`${field} is required`);
    return "";
  }
  const trimmed = value.trim();
  if (trimmed.length > max) throw new Error(`${field} is too long`);
  return trimmed;
}

/** Dashboard form -> the body Zernio expects. The link becomes a URL button, so the text carries no {{url}}. */
export function toZernioBody(input: RuleInput) {
  const keywords = Array.isArray(input.keywords)
    ? input.keywords.filter((value): value is string => typeof value === "string" && Boolean(value.trim())).map((value) => value.trim()).slice(0, 20)
    : [];
  const anyComment = input.anyComment === true;
  if (anyComment) keywords.length = 0;
  else if (!keywords.length) throw new Error("keywords is required");
  const targetUrl = text(input.targetUrl, "targetUrl", 2_000);
  if (!/^https?:\/\//i.test(targetUrl)) throw new Error("targetUrl must start with http:// or https://");
  const template = text(input.messageTemplate, "messageTemplate", 1_000);
  const dmMessage = template.replace(/\s*\{\{url\}\}\s*/g, "\n").trim() || "הנה הלינק שביקשת 👇";
  const replies = Array.isArray(input.commentReplyOptions)
    ? input.commentReplyOptions.filter((value): value is string => typeof value === "string" && Boolean(value.trim())).map((value) => value.trim()).slice(0, 3)
    : [];
  const gated = input.followGate !== false;
  const prompt = text(input.followPrompt, "followPrompt", 640, gated);
  const buttonLabel = text(input.followButton, "followButton", 20, false) || "עקבתי";
  const storyReply = input.triggerSource === "story_reply";
  return {
    trigger: storyReply ? "story_reply" : "comment",
    keywords,
    matchMode: input.matchMode === "contains" ? "contains" : "exact",
    dmMessage: dmMessage.slice(0, 600),
    buttons: [{ type: "url", title: "לינק", url: targetUrl }],
    ...(storyReply || !replies.length ? {} : {
      commentReply: replies[0],
      commentReplyVariations: replies.slice(1),
    }),
    audience: gated ? { followerStatus: "follower", whenUnknown: "verify" } : { followerStatus: "any" },
    ...(gated ? { followGate: { message: prompt, buttonLabel, notFollowingMessage: prompt } } : {}),
    repeatPolicy: { mode: "once" },
    publicReplyPolicy: "after_dm",
    isActive: input.enabled !== false,
  };
}

function mediaItem(post: { id?: string; message?: string; createdTime?: string; permalink?: string; picture?: string; mediaType?: string }): InstagramMediaItem | null {
  if (!post.id) return null;
  const kind = String(post.mediaType ?? "").toLowerCase();
  const reel = /\/reel\//.test(post.permalink ?? "") || kind === "reel" || kind === "reels";
  return {
    id: post.id,
    caption: post.message ?? "",
    mediaType: post.mediaType ?? "UNKNOWN",
    mediaUrl: post.picture ?? null,
    thumbnailUrl: post.picture ?? null,
    permalink: post.permalink ?? null,
    timestamp: post.createdTime ?? null,
    source: reel ? "reel" : "feed",
  };
}

async function isAuthorized(request: Request, env: Env): Promise<boolean> {
  const authorization = request.headers.get("authorization") || "";
  const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!env.ADMIN_TOKEN || !supplied) return false;
  return secureStringEqual(supplied, env.ADMIN_TOKEN);
}

/** What is connected, and how much of the month is left (plan, usage, request rate limit). */
async function readStatus(env: Env) {
  const headers = { Authorization: `Bearer ${env.ZERNIO_API_KEY}` };
  const [accountResult, usageResult] = await Promise.allSettled([
    resolveAccount(env),
    fetch(`${ZERNIO_BASE}/usage`, { headers }).then(async (response) => ({
      ok: response.ok,
      status: response.status,
      body: await response.json().catch(() => ({})) as Record<string, unknown>,
      rate: {
        limit: Number(response.headers.get("X-RateLimit-Limit")) || null,
        remaining: Number(response.headers.get("X-RateLimit-Remaining")) || null,
        reset: Number(response.headers.get("X-RateLimit-Reset")) || null,
      },
    })),
  ]);
  const usage = usageResult.status === "fulfilled" && usageResult.value.ok ? usageResult.value : null;
  const body = (usage?.body ?? {}) as { planName?: string; billingPeriod?: string; billingSystem?: string; limits?: Record<string, number>; usage?: Record<string, unknown>; spend?: Record<string, number> };
  return {
    providers: [
      { id: "zernio", name: "Zernio", role: "מנוע האוטומציות והתזמון", connected: accountResult.status === "fulfilled",
        detail: accountResult.status === "fulfilled" ? "מחובר" : "לא נמצא חשבון אינסטגרם מחובר" },
    ],
    plan: usage ? {
      name: body.planName ?? null, period: body.billingPeriod ?? null, billing: body.billingSystem ?? null,
      limits: body.limits ?? {}, usage: body.usage ?? {}, spend: body.spend ?? null,
    } : null,
    rateLimit: usage?.rate ?? null,
    usageError: usage ? null : "לא ניתן לקרוא את נתוני השימוש מ-Zernio",
  };
}

const UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime", "video/webm"];
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

interface ZernioPost {
  _id?: string; content?: string; status?: string; scheduledFor?: string; timezone?: string;
  mediaItems?: Array<{ type?: string; url?: string; thumbnail?: string }>;
  platforms?: Array<{ platform?: string; status?: string; platformPostId?: string; platformPostUrl?: string; errorMessage?: string; publishedAt?: string; scheduledFor?: string }>;
}

function toScheduledPost(post: ZernioPost) {
  const instagram = post.platforms?.find((platform) => platform.platform === "instagram") ?? post.platforms?.[0];
  const first = post.mediaItems?.[0];
  return {
    id: post._id ?? "",
    caption: post.content ?? "",
    status: instagram?.status ?? post.status ?? "",
    scheduledFor: post.scheduledFor ?? instagram?.scheduledFor ?? instagram?.publishedAt ?? null,
    mediaCount: post.mediaItems?.length ?? 0,
    mediaType: first?.type ?? null,
    mediaUrl: first?.thumbnail ?? first?.url ?? null,
    media: (post.mediaItems ?? []).filter((item) => typeof item.url === "string" && item.url).map((item) => ({
      type: item.type === "video" ? "video" : "image",
      url: item.url as string,
      thumbnail: item.thumbnail ?? null,
    })),
    platformPostUrl: instagram?.platformPostUrl ?? null,
    error: instagram?.errorMessage ?? null,
  };
}

interface PostInput {
  caption?: unknown; media?: unknown; when?: unknown; scheduledFor?: unknown; timezone?: unknown;
  thumbOffset?: unknown; coverUrl?: unknown; automation?: unknown; storyFirst?: unknown; storyMedia?: unknown;
}

function mediaUrl(value: unknown): string {
  if (typeof value !== "string" || !/^https:\/\/[^\s]+$/i.test(value) || value.length > 2_000) throw new Error("A media URL is not valid");
  return value;
}

/** Dashboard post form -> Zernio post body. when: now | schedule | draft. */
export function toZernioPost(input: PostInput, accountId: string) {
  const media = Array.isArray(input.media) ? input.media.slice(0, 10) : [];
  if (!media.length) throw new Error("Add at least one photo or video");
  const mediaItems = media.map((item) => {
    const record = (item ?? {}) as { url?: unknown; type?: unknown };
    return { type: record.type === "video" ? "video" : "image", url: mediaUrl(record.url) };
  });
  const caption = typeof input.caption === "string" ? input.caption.trim() : "";
  if (caption.length > 2_200) throw new Error("The caption is longer than Instagram allows (2,200 characters)");
  const platformSpecificData: Record<string, unknown> = {};
  if (typeof input.coverUrl === "string" && input.coverUrl) platformSpecificData.instagramThumbnail = mediaUrl(input.coverUrl);
  else if (typeof input.thumbOffset === "number" && input.thumbOffset > 0) platformSpecificData.thumbOffset = Math.round(input.thumbOffset);
  const body: Record<string, unknown> = {
    content: caption,
    mediaItems,
    platforms: [{ platform: "instagram", accountId, ...(Object.keys(platformSpecificData).length ? { platformSpecificData } : {}) }],
  };
  if (input.when === "now") body.publishNow = true;
  else if (input.when === "draft") body.isDraft = true;
  else {
    const when = typeof input.scheduledFor === "string" ? new Date(input.scheduledFor) : null;
    if (!when || Number.isNaN(when.getTime())) throw new Error("Choose a date and time");
    if (when.getTime() < Date.now() + 60_000) throw new Error("The scheduled time has to be in the future");
    body.scheduledFor = when.toISOString();
    body.timezone = typeof input.timezone === "string" && input.timezone ? input.timezone : "Asia/Jerusalem";
  }
  return body;
}

const DAY_MS = 86_400_000;

/**
 * Story the day before a scheduled reel: same account and hour, one day earlier.
 * Instagram's API takes no caption or stickers on a Story, so any on-screen text has to be burned into the
 * video first; storyMedia is an optional separate video URL for that, otherwise the reel's own video is used.
 */
export function toZernioStory(input: PostInput, accountId: string) {
  if (input.when !== "schedule") throw new Error("A story before the reel needs a scheduled reel");
  const media = Array.isArray(input.media) ? input.media : [];
  const first = (media[0] ?? {}) as { url?: unknown; type?: unknown };
  if (media.length !== 1 || first.type !== "video") throw new Error("A story before the reel needs a single video");
  const reelAt = typeof input.scheduledFor === "string" ? new Date(input.scheduledFor) : null;
  if (!reelAt || Number.isNaN(reelAt.getTime())) throw new Error("Choose a date and time");
  const storyAt = new Date(reelAt.getTime() - DAY_MS);
  if (storyAt.getTime() < Date.now() + 60_000) throw new Error("The day before the reel is already in the past, so the story could not be scheduled");
  return {
    content: "",
    mediaItems: [{ type: "video", url: mediaUrl(typeof input.storyMedia === "string" && input.storyMedia ? input.storyMedia : first.url) }],
    platforms: [{ platform: "instagram", accountId, platformSpecificData: { contentType: "story" } }],
    scheduledFor: storyAt.toISOString(),
    timezone: typeof input.timezone === "string" && input.timezone ? input.timezone : "Asia/Jerusalem",
  };
}

async function handlePosts(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (request.method === "POST" && url.pathname === "/api/media/upload") {
    const contentType = (request.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "";
    if (!UPLOAD_TYPES.includes(contentType)) return json({ error: "Only JPG, PNG, WEBP, MP4, MOV or WEBM files" }, 415);
    const size = Number(request.headers.get("content-length") || "0");
    if (!size || size > MAX_UPLOAD_BYTES) return json({ error: "Files up to 100MB can be uploaded from the dashboard" }, 413);
    const filename = (url.searchParams.get("filename") || "upload").replace(/[^\w.\-]+/g, "_").slice(0, 120);
    const presign = await zernio<{ uploadUrl?: string; publicUrl?: string }>(env, "/media/presign", {
      method: "POST", body: JSON.stringify({ filename, contentType, size }),
    });
    if (!presign.uploadUrl || !presign.publicUrl) return json({ error: "Zernio did not return an upload address" }, 502);
    const put = await fetch(presign.uploadUrl, { method: "PUT", headers: { "Content-Type": contentType, "Content-Length": String(size) }, body: request.body });
    if (!put.ok) return json({ error: `The upload failed (${put.status})` }, 502);
    return json({ url: presign.publicUrl, type: contentType.startsWith("video/") ? "video" : "image" }, 201);
  }

  if (request.method === "GET" && url.pathname === "/api/posts") {
    const { accountId } = await resolveAccount(env);
    const query = new URLSearchParams({ platform: "instagram", accountId, limit: "200", sortBy: "scheduled-asc" });
    const status = url.searchParams.get("status");
    if (status && /^[a-z_]+$/.test(status)) query.set("status", status);
    for (const key of ["fromDate", "toDate"]) {
      const value = url.searchParams.get(key);
      if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) query.set(key, value);
    }
    const payload = await zernio<{ posts?: ZernioPost[] }>(env, `/posts?${query}`);
    return json({ posts: (payload.posts ?? []).map(toScheduledPost) });
  }

  if (request.method === "POST" && url.pathname === "/api/posts") {
    if (Number(request.headers.get("content-length") || "0") > 64_000) return json({ error: "Request body is too large" }, 413);
    const input = await request.json() as PostInput;
    const { accountId, profileId } = await resolveAccount(env);
    const automationBody = input.automation ? toZernioBody(input.automation as RuleInput) : null;
    const storyBody = input.storyFirst === true ? toZernioStory(input, accountId) : null;
    const created = await zernio<{ post?: ZernioPost }>(env, "/posts", { method: "POST", body: JSON.stringify(toZernioPost(input, accountId)) });
    const post = created.post ?? {};
    let automation: ZernioAutomation | null = null;
    let automationError: string | null = null;
    if (automationBody && post._id) {
      const live = post.platforms?.find((platform) => platform.platform === "instagram")?.platformPostId;
      try {
        const result = await zernio<{ automation?: ZernioAutomation }>(env, "/comment-automations", {
          method: "POST",
          body: JSON.stringify({ ...automationBody, trigger: "comment", profileId, accountId, name: `Ganti ${automationBody.keywords.slice(0, 2).join(", ") || "כל תגובה"}`, ...(live ? { platformPostId: live } : { postId: post._id }) }),
        });
        automation = result.automation ?? null;
      } catch (error) {
        automationError = error instanceof Error ? error.message : "The automation was not created";
      }
    }
    let story: ZernioPost | null = null;
    let storyError: string | null = null;
    if (storyBody) {
      try {
        story = (await zernio<{ post?: ZernioPost }>(env, "/posts", { method: "POST", body: JSON.stringify(storyBody) })).post ?? null;
      } catch (error) {
        storyError = error instanceof Error ? error.message : "The story was not created";
      }
    }
    return json({ post: toScheduledPost(post), story: story ? toScheduledPost(story) : null, storyError, automation: automation ? toRule(automation) : null, automationError }, 201);
  }

  const action = /^\/api\/posts\/([0-9a-f]{24})(\/publish)?$/i.exec(url.pathname);
  if (action && request.method === "POST" && action[2]) {
    const result = await zernio<{ post?: ZernioPost }>(env, `/posts/${action[1]}`, { method: "PUT", body: JSON.stringify({ publishNow: true }) });
    return json({ post: result.post ? toScheduledPost(result.post) : null });
  }
  if (action && request.method === "PATCH" && !action[2]) {
    const input = await request.json() as { caption?: unknown; scheduledFor?: unknown };
    const body: Record<string, unknown> = {};
    if (typeof input.caption === "string") {
      if (input.caption.length > 2_200) return json({ error: "The caption is longer than Instagram allows (2,200 characters)" }, 400);
      body.content = input.caption.trim();
    }
    if (typeof input.scheduledFor === "string") {
      const when = new Date(input.scheduledFor);
      if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() + 60_000) return json({ error: "The scheduled time has to be in the future" }, 400);
      body.scheduledFor = when.toISOString();
      body.timezone = "Asia/Jerusalem";
    }
    if (!Object.keys(body).length) return json({ error: "Nothing to update" }, 400);
    const result = await zernio<{ post?: ZernioPost }>(env, `/posts/${action[1]}`, { method: "PUT", body: JSON.stringify(body) });
    return json({ post: result.post ? toScheduledPost(result.post) : null });
  }
  if (action && request.method === "DELETE" && !action[2]) {
    await zernio(env, `/posts/${action[1]}`, { method: "DELETE" });
    return json({ deleted: true });
  }
  return null;
}


/* ---------- analytics: per-post numbers at fixed ages after publishing ---------- */

export const ANALYTICS_WINDOWS = [
  { key: "h1", hours: 1 },
  { key: "h5", hours: 5 },
  { key: "d1", hours: 24 },
  { key: "w1", hours: 168 },
] as const;

export interface PostSample { syncedAt: string; views?: number | null; likes?: number | null; comments?: number | null; shares?: number | null; saves?: number | null }

interface ZernioAnalyticsPost {
  _id?: string; latePostId?: string; content?: string; publishedAt?: string; status?: string;
  mediaType?: string; mediaProductType?: string; thumbnailUrl?: string; platformPostUrl?: string; isExternal?: boolean;
  analytics?: Record<string, unknown>;
}

const n = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

function sampleNumbers(sample: PostSample) {
  const views = n(sample.views), likes = n(sample.likes), comments = n(sample.comments), shares = n(sample.shares), saves = n(sample.saves);
  return { views, likes, comments, shares, saves, interactions: likes + comments + shares + saves };
}

/**
 * For each window (1h, 5h, 1 day, 1 week after publishing) take the sync reading closest to that age.
 * Zernio syncs Instagram every few hours, so the reading's real age is returned too and the UI shows it.
 * A window that has not been reached yet, or has no reading within half its length, stays null.
 */
export function windowsFromSamples(publishedAt: string, samples: PostSample[], now = Date.now()) {
  const start = new Date(publishedAt).getTime();
  const out: Record<string, (ReturnType<typeof sampleNumbers> & { ageMinutes: number }) | null> = {};
  for (const window of ANALYTICS_WINDOWS) {
    const target = window.hours * 3_600_000;
    if (!Number.isFinite(start) || now - start < target * 0.75) { out[window.key] = null; continue; }
    let best: PostSample | null = null;
    let bestGap = Infinity;
    for (const sample of samples) {
      const age = new Date(sample.syncedAt).getTime() - start;
      if (!Number.isFinite(age) || age < 0) continue;
      const gap = Math.abs(age - target);
      if (gap < bestGap) { best = sample; bestGap = gap; }
    }
    out[window.key] = best && bestGap <= Math.max(target * 0.5, 45 * 60_000)
      ? { ...sampleNumbers(best), ageMinutes: Math.round((new Date(best.syncedAt).getTime() - start) / 60_000) }
      : null;
  }
  return out;
}

function postKind(post: ZernioAnalyticsPost): "reel" | "carousel" | "image" | "story" | "video" {
  const product = String(post.mediaProductType ?? "").toUpperCase();
  if (product === "STORY") return "story";
  if (product === "REELS") return "reel";
  const type = String(post.mediaType ?? "").toLowerCase();
  if (type.includes("carousel")) return "carousel";
  if (type.includes("video")) return "video";
  return "image";
}

async function readAnalytics(env: Env, days: number) {
  const { accountId } = await resolveAccount(env);
  const from = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const posts: ZernioAnalyticsPost[] = [];
  for (let page = 1; page <= 5; page += 1) {
    const query = new URLSearchParams({ platform: "instagram", accountId, fromDate: from, limit: "40", page: String(page), sortBy: "date", order: "desc" });
    const payload = await zernio<{ posts?: ZernioAnalyticsPost[]; pagination?: { pages?: number } }>(env, `/analytics?${query}`);
    posts.push(...(payload.posts ?? []));
    if (!payload.pagination?.pages || page >= payload.pagination.pages) break;
  }
  const published = posts.filter((post) => post.publishedAt && (post.status ?? "published") === "published");
  const results = [];
  for (let i = 0; i < published.length; i += 6) {
    const batch = published.slice(i, i + 6);
    results.push(...await Promise.all(batch.map(async (post) => {
      const id = post.latePostId ?? post._id ?? "";
      let samples: PostSample[] = [];
      try {
        const payload = await zernio<{ samples?: PostSample[] }>(env, `/analytics/samples?postId=${encodeURIComponent(id)}&limit=500`);
        samples = payload.samples ?? [];
      } catch { samples = []; }
      const a = post.analytics ?? {};
      return {
        id,
        caption: post.content ?? "",
        publishedAt: post.publishedAt as string,
        kind: postKind(post),
        thumbnailUrl: post.thumbnailUrl ?? null,
        url: post.platformPostUrl ?? null,
        totals: {
          reach: n(a.reach), views: n(a.views), likes: n(a.likes), comments: n(a.comments), shares: n(a.shares), saves: n(a.saves),
          interactions: n(a.likes) + n(a.comments) + n(a.shares) + n(a.saves),
          profileViews: n(a.profileViews), follows: n(a.follows), websiteClicks: n(a.websiteClicks),
          avgWatchSeconds: Math.round(n(a.igReelsAvgWatchTime) / 100) / 10, engagementRate: n(a.engagementRate),
          updatedAt: typeof a.lastUpdated === "string" ? a.lastUpdated : null,
        },
        windows: windowsFromSamples(post.publishedAt as string, samples),
        samples: samples.length,
      };
    })));
  }
  return { posts: results, days, generatedAt: new Date().toISOString() };
}

export async function handleZernioAdmin(request: Request, env: Env, url: URL): Promise<Response> {
  if (!await isAuthorized(request, env)) return json({ error: "Unauthorized" }, 401);
  if (!zernioEnabled(env)) return json({ error: "ZERNIO_API_KEY is not set on this Worker. Run: npm run setup -- --apply" }, 503);
  try {
    const postResponse = await handlePosts(request, env, url);
    if (postResponse) return postResponse;

    if (request.method === "GET" && url.pathname === "/api/instagram/profile") {
      const account = await resolveAccount(env);
      return json({ profile: { username: account.username ?? "", profilePictureUrl: account.profilePicture ?? null } });
    }

    if (request.method === "GET" && url.pathname === "/api/status") return json(await readStatus(env));

    if (request.method === "GET" && url.pathname === "/api/analytics") {
      const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 30, 1), 90);
      return json(await readAnalytics(env, days));
    }

    if (request.method === "GET" && url.pathname === "/api/automations") {
      const { profileId } = await resolveAccount(env);
      const payload = await zernio<{ automations?: ZernioAutomation[] }>(env, `/comment-automations?profileId=${encodeURIComponent(profileId)}`);
      return json({ automations: (payload.automations ?? []).map(toRule) });
    }

    if (request.method === "GET" && url.pathname === "/api/instagram/media") {
      const { accountId } = await resolveAccount(env);
      const cursor = url.searchParams.get("cursor");
      const query = `limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const payload = await zernio<{ posts?: Array<Parameters<typeof mediaItem>[0]>; pagination?: { hasMore?: boolean; nextCursor?: string | null } }>(
        env, `/accounts/${encodeURIComponent(accountId)}/posts?${query}`);
      const media = (payload.posts ?? []).map(mediaItem).filter((item): item is InstagramMediaItem => item !== null);
      return json({ media, nextCursor: payload.pagination?.hasMore ? payload.pagination.nextCursor ?? null : null });
    }

    if (request.method === "POST" && url.pathname === "/api/automations") {
      if (Number(request.headers.get("content-length") || "0") > 64_000) return json({ error: "Request body is too large" }, 413);
      const input = await request.json() as RuleInput;
      const { accountId, profileId } = await resolveAccount(env);
      const body = toZernioBody(input);
      const existingId = typeof input.id === "string" && /^[0-9a-f]{24}$/i.test(input.id) ? input.id : "";
      const mediaIds = Array.isArray(input.mediaIds) ? input.mediaIds.filter((value): value is string => typeof value === "string") : [];
      const specific = body.trigger === "comment" ? mediaIds.filter((value) => value && value !== "*") : [];
      const label = body.keywords.slice(0, 2).join(", ") || "כל תגובה";

      if (existingId) {
        const patch = { ...body, ...(specific.length ? { platformPostId: specific[0] } : {}), name: `Ganti ${label}` };
        const updated = await zernio<{ automation?: ZernioAutomation }>(env, `/comment-automations/${existingId}`, { method: "PATCH", body: JSON.stringify(patch) });
        return json({ automation: updated.automation ? toRule(updated.automation) : null }, 200);
      }
      if (typeof (input as { postId?: unknown }).postId === "string" && /^[0-9a-f]{24}$/i.test((input as { postId: string }).postId)) {
        const result = await zernio<{ automation?: ZernioAutomation }>(env, "/comment-automations", {
          method: "POST",
          body: JSON.stringify({ ...body, trigger: "comment", profileId, accountId, name: `Ganti ${label}`, postId: (input as { postId: string }).postId }),
        });
        return json({ automation: result.automation ? toRule(result.automation) : null, created: 1 }, 201);
      }
      const targets: Array<string | null> = specific.length ? specific : [null];
      const created: ZernioAutomation[] = [];
      for (const postId of targets) {
        const result = await zernio<{ automation?: ZernioAutomation }>(env, "/comment-automations", {
          method: "POST",
          body: JSON.stringify({ ...body, profileId, accountId, name: `Ganti ${label}`, ...(postId ? { platformPostId: postId } : {}) }),
        });
        if (result.automation) created.push(result.automation);
      }
      return json({ automation: created[0] ? toRule(created[0]) : null, created: created.length }, 201);
    }

    const toggleMatch = request.method === "PATCH" ? /^\/api\/automations\/([0-9a-f]{24})$/i.exec(url.pathname) : null;
    if (toggleMatch) {
      const input = await request.json() as RuleInput & { enabled?: unknown };
      const full = Array.isArray(input.keywords) || input.anyComment === true;
      if (!full && typeof input.enabled !== "boolean") return json({ error: "enabled must be true or false" }, 400);
      const patch = full ? (() => { const body: Record<string, unknown> = { ...toZernioBody(input) }; if (typeof input.enabled !== "boolean") delete body.isActive; return body; })() : { isActive: input.enabled };
      const updated = await zernio<{ automation?: ZernioAutomation }>(env, `/comment-automations/${toggleMatch[1]}`, { method: "PATCH", body: JSON.stringify(patch) });
      return json({ automation: updated.automation ? toRule(updated.automation) : null });
    }

    const deleteMatch = request.method === "DELETE" ? /^\/api\/automations\/([0-9a-f]{24})$/i.exec(url.pathname) : null;
    if (deleteMatch) {
      await zernio(env, `/comment-automations/${deleteMatch[1]}`, { method: "DELETE" });
      return json({ deleted: true });
    }
    return json({ error: "Not found" }, 404);
  } catch (error) {
    const status = error instanceof ZernioError ? (error.status === 401 ? 502 : error.status >= 400 && error.status < 500 ? 400 : 502) : 400;
    return json({ error: error instanceof Error ? error.message : "Request failed" }, status);
  }
}
