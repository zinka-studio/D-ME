import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createClient, readConfig } from "../src/client.mjs";
import { registerTools } from "../src/tools.mjs";

const TOKEN = "secret-token-value";
const RULE_ID = "a".repeat(24);

async function setup(routes = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    calls.push({ method: init.method, path: u.pathname, query: Object.fromEntries(u.searchParams), auth: init.headers.Authorization, body: init.body ? JSON.parse(init.body) : undefined });
    const handler = routes[`${init.method} ${u.pathname}`];
    if (!handler) return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
    const { status = 200, body } = handler(init);
    return new Response(JSON.stringify(body), { status });
  };
  const server = new McpServer({ name: "d-me", version: "test" });
  registerTools(server, createClient({ baseUrl: "https://d-me.example.workers.dev", token: TOKEN, fetchImpl }));
  const client = new Client({ name: "t", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return { ...result, json: (() => { try { return JSON.parse(result.content[0].text); } catch { return null; } })() };
  };
  return { call, calls, client };
}

test("lists all tools", async () => {
  const { client } = await setup();
  const names = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, [
    "dme_create_automation", "dme_create_post", "dme_delete_automation", "dme_delete_post", "dme_list_automations",
    "dme_list_media", "dme_list_posts", "dme_profile", "dme_publish_post_now", "dme_set_automation_enabled",
    "dme_status", "dme_update_automation", "dme_update_post",
  ]);
});

test("reads send the bearer token and return data", async () => {
  const { call, calls } = await setup({ "GET /api/automations": () => ({ body: { automations: [{ id: RULE_ID }] } }) });
  const result = await call("dme_list_automations");
  assert.equal(result.json.automations[0].id, RULE_ID);
  assert.equal(calls[0].auth, `Bearer ${TOKEN}`);
});

test("create automation without confirm only previews and makes no request", async () => {
  const { call, calls } = await setup();
  const result = await call("dme_create_automation", { keywords: ["מדריך"], targetUrl: "https://example.com", message: "הנה", followPrompt: "עקבו", mediaId: "123" });
  assert.equal(result.json.executed, false);
  assert.equal(calls.length, 0);
});

test("create automation is paused by default and needs a target", async () => {
  const { call, calls } = await setup({ "POST /api/automations": () => ({ status: 201, body: { automation: { id: RULE_ID } } }) });
  const base = { keywords: ["מדריך"], targetUrl: "https://example.com", message: "הנה", followPrompt: "עקבו", confirm: true };
  const noTarget = await call("dme_create_automation", base);
  assert.equal(noTarget.isError, true);
  assert.equal(calls.length, 0);
  await call("dme_create_automation", { ...base, mediaId: "123" });
  assert.equal(calls[0].body.enabled, false);
  assert.deepEqual(calls[0].body.mediaIds, ["123"]);
  assert.equal(calls[0].body.followGate, true);
});

test("update automation merges onto the existing rule and keeps enabled untouched", async () => {
  const rule = { id: RULE_ID, keywords: ["a"], matchMode: "exact", targetUrl: "https://x.co", messageTemplate: "hi\n{{url}}", commentReplyOptions: ["r"], followGate: false, followPrompt: "", followButton: "עקבתי", triggerSource: "comment", mediaIds: ["555"] };
  const { call, calls } = await setup({
    "GET /api/automations": () => ({ body: { automations: [rule] } }),
    [`PATCH /api/automations/${RULE_ID}`]: () => ({ body: { automation: rule } }),
  });
  await call("dme_update_automation", { id: RULE_ID, keywords: ["b"], confirm: true });
  const patch = calls.find((c) => c.method === "PATCH");
  assert.deepEqual(patch.body.keywords, ["b"]);
  assert.equal(patch.body.targetUrl, "https://x.co");
  assert.equal("enabled" in patch.body, false);
  assert.deepEqual(patch.body.mediaIds, ["555"]);
});

test("pause runs without confirm, resume does not", async () => {
  const { call, calls } = await setup({ [`PATCH /api/automations/${RULE_ID}`]: () => ({ body: { automation: {} } }) });
  await call("dme_set_automation_enabled", { id: RULE_ID, enabled: false });
  assert.equal(calls.length, 1);
  const resume = await call("dme_set_automation_enabled", { id: RULE_ID, enabled: true });
  assert.equal(resume.json.executed, false);
  assert.equal(calls.length, 1);
});

test("delete and publish need confirm", async () => {
  const { call, calls } = await setup({
    [`DELETE /api/automations/${RULE_ID}`]: () => ({ body: { deleted: true } }),
    [`POST /api/posts/${RULE_ID}/publish`]: () => ({ body: { post: null } }),
  });
  assert.equal((await call("dme_delete_automation", { id: RULE_ID })).json.executed, false);
  assert.equal((await call("dme_publish_post_now", { id: RULE_ID })).json.executed, false);
  assert.equal(calls.length, 0);
  await call("dme_delete_automation", { id: RULE_ID, confirm: true });
  await call("dme_publish_post_now", { id: RULE_ID, confirm: true });
  assert.equal(calls.length, 2);
});

test("create post passes the automation through, paused by default", async () => {
  const { call, calls } = await setup({ "POST /api/posts": () => ({ status: 201, body: { post: {} } }) });
  await call("dme_create_post", {
    caption: "c", media: [{ url: "https://x.co/a.jpg", type: "image" }], when: "schedule", scheduledFor: "2030-01-01T09:00:00+02:00",
    automation: { keywords: ["w"], targetUrl: "https://x.co", message: "m", followPrompt: "f" }, confirm: true,
  });
  assert.equal(calls[0].body.automation.enabled, false);
  assert.equal(calls[0].body.when, "schedule");
  assert.equal("confirm" in calls[0].body, false);
});

test("a 401 never leaks the token and a Worker error is surfaced", async () => {
  const { call } = await setup({ "GET /api/status": () => ({ status: 401, body: { error: "Unauthorized" } }) });
  const result = await call("dme_status");
  assert.equal(result.isError, true);
  assert.ok(!result.content[0].text.includes(TOKEN));
});

test("config validation", () => {
  assert.throws(() => readConfig({}), /DME_URL/);
  assert.throws(() => readConfig({ DME_URL: "https://a.b" }), /DME_ADMIN_TOKEN/);
  assert.throws(() => readConfig({ DME_URL: "http://example.com", DME_ADMIN_TOKEN: "x" }), /https/);
  assert.equal(readConfig({ DME_URL: "https://a.b/admin", DME_ADMIN_TOKEN: "x" }).baseUrl, "https://a.b");
  assert.equal(readConfig({ DME_URL: "http://localhost:8787", DME_ADMIN_TOKEN: "x" }).baseUrl, "http://localhost:8787");
});
