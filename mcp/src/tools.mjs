import { z } from "zod";

const ID = z.string().regex(/^[0-9a-f]{24}$/i, "must be a 24-character hex id");
const confirmField = z.boolean().optional().describe(
  "Must be true to actually run. Leave it out first to get a preview, show the preview to the user, and only call again with confirm: true after the user explicitly says yes.",
);

const automationFields = {
  keywords: z.array(z.string()).max(20).optional().describe("Trigger words. Leave empty together with anyComment: true to answer every comment."),
  anyComment: z.boolean().optional().describe("true = answer every comment (sends real messages to real people, needs explicit user approval)."),
  matchMode: z.enum(["exact", "contains"]).optional().describe("exact = the comment is just the word. contains = the word appears anywhere in the comment."),
  targetUrl: z.string().describe("The link sent in the private message (https://...)."),
  message: z.string().describe("The private message text. The link is added as a button."),
  commentReplies: z.array(z.string()).max(3).optional().describe("Up to 3 public reply variants."),
  followGate: z.boolean().optional().describe("true (default) = send the link only to followers. A non-follower gets a button to confirm after following."),
  followPrompt: z.string().max(640).optional().describe("Message asking to follow. Required when followGate is true."),
  followButton: z.string().max(20).optional().describe("Label of the follow confirmation button. Default: עקבתי"),
  triggerSource: z.enum(["comment", "story_reply"]).optional().describe("comment (default) or story_reply."),
};

function toRuleInput(args) {
  return {
    keywords: args.keywords ?? [],
    anyComment: args.anyComment === true,
    matchMode: args.matchMode ?? "exact",
    targetUrl: args.targetUrl,
    messageTemplate: args.message,
    commentReplyOptions: args.commentReplies ?? [],
    followGate: args.followGate !== false,
    followPrompt: args.followPrompt ?? "",
    followButton: args.followButton ?? "עקבתי",
    triggerSource: args.triggerSource ?? "comment",
  };
}

function reply(data) {
  return { content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }] };
}

function fail(error) {
  return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "Request failed" }] };
}

/** Wraps a handler: reads run directly, writes only run with confirm: true. */
function safe(handler) {
  return async (args) => {
    try { return await handler(args ?? {}); } catch (error) { return fail(error); }
  };
}

function gated(describe, run) {
  return safe(async (args) => {
    if (args.confirm !== true) {
      return reply({
        executed: false,
        preview: describe(args),
        next: "Nothing was changed. Show this to the user. If they approve, call the same tool again with confirm: true.",
      });
    }
    return reply(await run(args));
  });
}

export function registerTools(server, client) {
  const read = { readOnlyHint: true, openWorldHint: true };
  const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
  const destroy = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };

  server.registerTool("dme_status", {
    title: "D-ME status",
    description: "Is Zernio connected, which plan, usage this month and the API rate limit left. Good first call to check the connection.",
    inputSchema: {},
    annotations: read,
  }, safe(async () => reply(await client.get("/api/status"))));

  server.registerTool("dme_profile", {
    title: "Instagram account",
    description: "The Instagram account that D-ME is connected to (username).",
    inputSchema: {},
    annotations: read,
  }, safe(async () => reply(await client.get("/api/instagram/profile"))));

  server.registerTool("dme_list_automations", {
    title: "List automations",
    description: "All comment-to-DM automations: id, enabled, keywords, link, message, follow gate, target post and counters (comments, messages sent, failed).",
    inputSchema: {},
    annotations: read,
  }, safe(async () => reply(await client.get("/api/automations"))));

  server.registerTool("dme_list_media", {
    title: "List published Instagram posts",
    description: "Published posts and reels of the connected account (id, caption, permalink). The id is what dme_create_automation takes as mediaId. 100 per page, use nextCursor for more.",
    inputSchema: { cursor: z.string().optional() },
    annotations: read,
  }, safe(async ({ cursor }) => reply(await client.get("/api/instagram/media", { cursor }))));

  server.registerTool("dme_list_posts", {
    title: "List scheduled and published posts",
    description: "Posts created through Zernio with their status (scheduled, published, failed, draft), time and media. The id is what dme_update_post, dme_publish_post_now and dme_delete_post take.",
    inputSchema: {
      status: z.string().regex(/^[a-z_]+$/).optional().describe("For example scheduled, published, failed, draft."),
      fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    },
    annotations: read,
  }, safe(async (args) => reply(await client.get("/api/posts", args))));

  server.registerTool("dme_create_automation", {
    title: "Create automation",
    description:
      "Create a comment-to-DM automation on one existing post or reel (mediaId or postId), on story replies, or on all posts (allPosts: true). " +
      "It is created PAUSED unless enabled: true, so it can be reviewed first. Real messages go to real people once it is on. " +
      "Without confirm: true it only returns a preview.",
    inputSchema: {
      ...automationFields,
      mediaId: z.string().optional().describe("Instagram media id from dme_list_media (a published post)."),
      postId: ID.optional().describe("Zernio post id from dme_list_posts (a scheduled post that is not live yet)."),
      allPosts: z.boolean().optional().describe("true = apply to every post. Must be explicit."),
      enabled: z.boolean().optional().describe("Default false (paused)."),
      confirm: confirmField,
    },
    annotations: write,
  }, gated(
    (a) => ({ action: "create automation", target: a.postId ? `scheduled post ${a.postId}` : a.mediaId ? `post ${a.mediaId}` : a.triggerSource === "story_reply" ? "story replies" : a.allPosts ? "ALL posts" : "(missing target)", state: a.enabled === true ? "ACTIVE" : "paused", ...toRuleInput(a) }),
    async (a) => {
      const storyReply = a.triggerSource === "story_reply";
      if (!storyReply && !a.mediaId && !a.postId && a.allPosts !== true) {
        throw new Error("Choose a target: mediaId, postId, triggerSource story_reply, or allPosts: true.");
      }
      const body = {
        ...toRuleInput(a),
        enabled: a.enabled === true,
        ...(a.postId ? { postId: a.postId } : {}),
        mediaIds: a.mediaId ? [a.mediaId] : [],
      };
      return client.post("/api/automations", body);
    },
  ));

  server.registerTool("dme_update_automation", {
    title: "Update automation",
    description:
      "Change fields of an existing automation. Send only the fields to change, the rest is kept. Without confirm: true it only returns a preview.",
    inputSchema: {
      id: ID,
      ...Object.fromEntries(Object.entries(automationFields).map(([key, schema]) => [key, schema.optional()])),
      confirm: confirmField,
    },
    annotations: write,
  }, gated(
    ({ id, confirm, ...changes }) => ({ action: "update automation", id, changes }),
    async ({ id, confirm, ...changes }) => {
      const { automations = [] } = await client.get("/api/automations");
      const current = automations.find((rule) => rule.id === id);
      if (!current) throw new Error(`Automation ${id} was not found. Use dme_list_automations.`);
      const merged = {
        keywords: current.keywords,
        anyComment: current.keywords.length === 0,
        matchMode: current.matchMode,
        targetUrl: current.targetUrl,
        message: current.messageTemplate,
        commentReplies: current.commentReplyOptions,
        followGate: current.followGate,
        followPrompt: current.followPrompt,
        followButton: current.followButton,
        triggerSource: current.triggerSource,
        ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
      };
      if (changes.keywords && changes.anyComment === undefined) merged.anyComment = false;
      const body = {
        ...toRuleInput(merged),
        id,
        mediaIds: (current.mediaIds ?? []).filter((value) => value && value !== "*"),
      };
      // enabled is left out on purpose: updating text must not switch an automation on or off.
      return client.patch(`/api/automations/${id}`, body);
    },
  ));

  server.registerTool("dme_set_automation_enabled", {
    title: "Pause or resume automation",
    description: "enabled: false pauses, enabled: true resumes (it starts sending messages again). Pausing never needs more than the id. Resuming needs confirm: true.",
    inputSchema: { id: ID, enabled: z.boolean(), confirm: confirmField },
    annotations: write,
  }, safe(async ({ id, enabled, confirm }) => {
    if (enabled === true && confirm !== true) {
      return reply({ executed: false, preview: { action: "resume automation", id }, next: "Resuming makes it send messages to real people. Ask the user, then call again with confirm: true." });
    }
    return reply(await client.patch(`/api/automations/${id}`, { enabled }));
  }));

  server.registerTool("dme_delete_automation", {
    title: "Delete automation",
    description: "Permanently deletes an automation. Pause it instead if unsure. Without confirm: true it only returns a preview.",
    inputSchema: { id: ID, confirm: confirmField },
    annotations: destroy,
  }, gated(({ id }) => ({ action: "DELETE automation", id }), ({ id }) => client.del(`/api/automations/${id}`)));

  const mediaItem = z.object({ url: z.string().describe("Public https URL of the file."), type: z.enum(["image", "video"]) });
  server.registerTool("dme_create_post", {
    title: "Create, schedule or publish a post",
    description:
      "Create an Instagram post (1 to 10 media items). when: schedule (needs scheduledFor), draft, or now (publishes immediately). " +
      "Optionally attach an automation (same fields as dme_create_automation) that turns on when the post goes live. " +
      "Publishing and scheduling are consequential: without confirm: true it only returns a preview.",
    inputSchema: {
      caption: z.string().max(2200).optional(),
      media: z.array(mediaItem).min(1).max(10),
      when: z.enum(["schedule", "draft", "now"]),
      scheduledFor: z.string().optional().describe("ISO time with offset, for example 2026-12-13T09:00:00+02:00. Required for when: schedule."),
      timezone: z.string().optional().describe("Default Asia/Jerusalem."),
      coverUrl: z.string().optional().describe("Cover image URL for a video."),
      automation: z.object({ ...automationFields, enabled: z.boolean().optional() }).optional(),
      confirm: confirmField,
    },
    annotations: write,
  }, gated(
    (a) => ({ action: `post: ${a.when}`, scheduledFor: a.scheduledFor ?? null, timezone: a.timezone ?? "Asia/Jerusalem", caption: a.caption ?? "", media: a.media, automation: a.automation ? toRuleInput(a.automation) : null }),
    ({ confirm, automation, ...post }) => client.post("/api/posts", {
      ...post,
      ...(automation ? { automation: { ...toRuleInput(automation), enabled: automation.enabled === true } } : {}),
    }),
  ));

  server.registerTool("dme_update_post", {
    title: "Edit a scheduled post",
    description: "Change the caption and/or the scheduled time of a post that is not published yet. Without confirm: true it only returns a preview.",
    inputSchema: { id: ID, caption: z.string().max(2200).optional(), scheduledFor: z.string().optional().describe("ISO time with offset, must be in the future."), confirm: confirmField },
    annotations: write,
  }, gated(
    ({ id, caption, scheduledFor }) => ({ action: "update post", id, caption, scheduledFor }),
    ({ id, caption, scheduledFor }) => client.patch(`/api/posts/${id}`, { ...(caption !== undefined ? { caption } : {}), ...(scheduledFor ? { scheduledFor } : {}) }),
  ));

  server.registerTool("dme_publish_post_now", {
    title: "Publish a scheduled post now",
    description: "Publishes an existing scheduled post immediately. Without confirm: true it only returns a preview.",
    inputSchema: { id: ID, confirm: confirmField },
    annotations: write,
  }, gated(({ id }) => ({ action: "PUBLISH NOW", id }), ({ id }) => client.post(`/api/posts/${id}/publish`, {})));

  server.registerTool("dme_delete_post", {
    title: "Delete or unschedule a post",
    description: "Deletes a post from Zernio. Without confirm: true it only returns a preview.",
    inputSchema: { id: ID, confirm: confirmField },
    annotations: destroy,
  }, gated(({ id }) => ({ action: "DELETE post", id }), ({ id }) => client.del(`/api/posts/${id}`)));
}
