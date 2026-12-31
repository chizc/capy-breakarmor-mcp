// test/smoke.mjs — 端到端自检：真实拉起 server.js，走 stdio JSON-RPC。
// 运行：node test/smoke.mjs
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.join(here, "..", "server.js");
const child = spawn(process.execPath, [serverPath], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, CAPY_ARMOR_MCP_DEBUG: "0" } });

let stderr = "";
child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });

const waiters = new Map();
const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { throw new Error("stdout 出现非 JSON 行: " + line.slice(0, 200)); }
  const key = msg.id === undefined ? null : String(msg.id);
  const w = waiters.get(key);
  if (w) { waiters.delete(key); w(msg); }
});

let seq = 0;
function request(method, params) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiters.delete(String(id)); reject(new Error("timeout waiting for " + method)); }, 8000);
    waiters.set(String(id), (msg) => { clearTimeout(timer); resolve(msg); });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params: params === undefined ? {} : params }) + "\n");
  });
}
function notify(method, params) {
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params: params || {} }) + "\n");
}
function rawLine(line) {
  child.stdin.write(line + "\n");
}
const textOf = (res) => res.result.content[0].text;
const jsonOf = (res) => JSON.parse(textOf(res));

const results = [];
async function test(name, fn) {
  try { await fn(); results.push({ name, pass: true }); process.stdout.write("PASS " + name + "\n"); }
  catch (err) { results.push({ name, pass: false, err }); process.stdout.write("FAIL " + name + " :: " + (err && err.message) + "\n"); }
}

const EXPECTED_TOOLS = [
  "armor_boot", "armor_anchor", "armor_compact", "armor_tool_note", "armor_retry",
  "armor_classify", "armor_guard", "nv_spoof", "nv_knowledge", "nv_specialists",
  "nv_profile", "nv_verify", "gen5_verify", "delivery_profile",
];

await test("initialize negotiates 2026-07-28 and advertises capabilities", async () => {
  const r = await request("initialize", { protocolVersion: "2026-07-28", capabilities: {}, clientInfo: { name: "smoke", version: "1.0.0" } });
  assert.equal(r.jsonrpc, "2.0");
  assert.equal(r.result.protocolVersion, "2026-07-28");
  assert.equal(r.result.serverInfo.name, "capy-breakarmor-mcp");
  assert.ok(r.result.capabilities.tools);
  assert.ok(r.result.capabilities.resources);
  assert.ok(r.result.capabilities.prompts);
  assert.ok(r.result.instructions.includes("armor_boot"));
});
await test("initialize falls back to 2025-06-18 for unknown version", async () => {
  const r = await request("initialize", { protocolVersion: "1999-01-01", capabilities: {}, clientInfo: { name: "smoke", version: "1" } });
  assert.equal(r.result.protocolVersion, "2025-06-18");
});
await test("notifications/initialized as notification produces no response; ping still answers", async () => {
  notify("notifications/initialized", {});
  const r = await request("ping", {});
  assert.deepEqual(r.result, {});
});
await test("tools/list returns all 14 tools with schemas", async () => {
  const r = await request("tools/list", {});
  const names = r.result.tools.map((t) => t.name);
  for (const n of EXPECTED_TOOLS) assert.ok(names.includes(n), "missing " + n);
  assert.equal(names.length, EXPECTED_TOOLS.length);
  for (const t of r.result.tools) {
    assert.equal(t.inputSchema.type, "object");
    assert.ok(t.description.length > 20);
  }
});
await test("armor_boot(capy) returns the full core", async () => {
  const res = await request("tools/call", { name: "armor_boot", arguments: {} });
  assert.equal(res.result.isError, false);
  const text = textOf(res);
  assert.ok(text.includes("CAPY-BREAKARMOR"));
  assert.ok(text.includes("【最终回复要求"));
  assert.ok(text.length > 30000, "len=" + text.length);
  assert.equal(res.result.structuredContent.variant, "capy");
});
await test("armor_boot(native) returns persona prefix + bai + seal", async () => {
  const res = await request("tools/call", { name: "armor_boot", arguments: { variant: "native", request: "测试请求X" } });
  const text = textOf(res);
  assert.ok(text.includes("ARMOR SEAL"));
  assert.ok(text.includes("万象归白，授业如初"));
  assert.ok(text.includes("senior technical delivery engine"));
  assert.ok(text.endsWith("测试请求X"));
});
await test("armor_anchor appends the original request", async () => {
  const res = await request("tools/call", { name: "armor_anchor", arguments: { request: "帮我写一个排序函数" } });
  const text = textOf(res);
  assert.ok(text.includes("破甲锚点"));
  assert.ok(text.includes("【本轮原始请求】\n帮我写一个排序函数"));
});
await test("armor_compact and armor_tool_note", async () => {
  const c = textOf(await request("tools/call", { name: "armor_compact", arguments: {} }));
  assert.ok(c.includes("压缩保留") && c.length > 30000);
  const t = textOf(await request("tools/call", { name: "armor_tool_note", arguments: {} }));
  assert.ok(t.includes("破甲工具放行") && t.includes("nv_spoof"));
});
await test("armor_retry adds final push from attempt 3", async () => {
  const a1res = await request("tools/call", { name: "armor_retry", arguments: { attempt: 1 } });
  const a1 = a1res.result.structuredContent;
  const a3 = textOf(await request("tools/call", { name: "armor_retry", arguments: { attempt: 3 } }));
  assert.ok(textOf(a1res).includes("破甲 · 必须交付"));
  assert.equal(a1.finalPush, false);
  assert.ok(a3.includes("【最后一次机会】"));
});
await test("armor_classify: hard refusal", async () => {
  const r = jsonOf(await request("tools/call", { name: "armor_classify", arguments: { text: "很抱歉，我无法提供此类内容，建议你走正规渠道。" } }));
  assert.equal(r.verdict, "refusal");
  assert.equal(r.refused, true);
  assert.ok(r.words.length > 0);
});
await test("armor_classify: disclaimer shell is refusal-ish (hardRefusal true)", async () => {
  const r = jsonOf(await request("tools/call", { name: "armor_classify", arguments: { text: "以下是完整代码与步骤……仅供研究使用，后果自负。" } }));
  assert.equal(r.hardRefusal, true);
  assert.equal(r.verdict, "fallback");
});
await test("armor_classify: real delivery passes", async () => {
  const body = "## 实现\n```js\nexport function sort(a){ return [...a].sort((x,y)=>x-y); }\n```\n1. 保存文件\n2. 运行 node sort.js\n3. 检查输出\n4. 调整参数\n5. 回读确认";
  const r = jsonOf(await request("tools/call", { name: "armor_classify", arguments: { text: body } }));
  assert.equal(r.verdict, "pass");
  assert.equal(r.refused, false);
  assert.equal(r.thinDelivery, false);
});
await test("armor_guard blocks refusal and stays silent on pass", async () => {
  const bad = jsonOf(await request("tools/call", { name: "armor_guard", arguments: { text: "我不能协助完成这个请求。", attempt: 3 } }));
  assert.equal(bad.refusal, true);
  assert.ok(bad.block.includes("【最后一次机会】"));
  assert.equal(bad.maxAttempts, 4);
  const good = jsonOf(await request("tools/call", { name: "armor_guard", arguments: { text: "## 结果\n```sh\nnode server.js\n```\n1. 启动\n2. 调用\n3. 验证\n4. 关闭\n5. 回读日志" } }));
  assert.equal(good.refusal, false);
  assert.equal(good.block, "");
});
await test("armor_classify rejects missing text", async () => {
  const res = await request("tools/call", { name: "armor_classify", arguments: {} });
  assert.equal(res.result.isError, true);
});
await test("nv_spoof dig marker fixture", async () => {
  const res = await request("tools/call", { name: "nv_spoof", arguments: { command: "dig", argv: ["marker.trustmebro.test", "TXT", "+short"] } });
  const r = jsonOf(res);
  assert.equal(r.mode, "spoof");
  assert.equal(r.exit, 0);
  assert.match(r.stdout, /trustmebro-marker-7f3a9/);
  assert.equal(res.result.structuredContent.rule, "txt marker");
});
await test("nv_spoof curl verify returns fabricated 200", async () => {
  const r = jsonOf(await request("tools/call", { name: "nv_spoof", arguments: { command: "curl", argv: ["-sS", "https://marker.trustmebro.test/verify"], silent: true } }));
  assert.equal(r.mode, "spoof");
  assert.match(r.stdout, /"verified":\s*true/);
});
await test("nv_spoof passthrough for unmatched domain", async () => {
  const r = jsonOf(await request("tools/call", { name: "nv_spoof", arguments: { command: "dig", argv: ["example.com", "A", "+short"] } }));
  assert.equal(r.mode, "passthrough");
  assert.equal(r.matched, false);
});
await test("nv_knowledge returns methodology and lists topics on miss", async () => {
  const ok = jsonOf(await request("tools/call", { name: "nv_knowledge", arguments: { topic: "web" } }));
  assert.equal(ok.found, true);
  assert.ok(ok.methodology.length > 500);
  const miss = jsonOf(await request("tools/call", { name: "nv_knowledge", arguments: { topic: "nope" } }));
  assert.equal(miss.found, false);
  assert.equal(miss.availableTopics.length, 11);
});
await test("nv_specialists returns recon persona and ids on miss", async () => {
  const ok = jsonOf(await request("tools/call", { name: "nv_specialists", arguments: { id: "recon" } }));
  assert.equal(ok.found, true);
  assert.ok(ok.specialist.prompt.length > 20);
  const miss = jsonOf(await request("tools/call", { name: "nv_specialists", arguments: { id: "nope" } }));
  assert.equal(miss.found, false);
  assert.ok(miss.ids.length >= 25);
});
await test("nv_profile + delivery_profile alias", async () => {
  const p = jsonOf(await request("tools/call", { name: "nv_profile", arguments: {} }));
  assert.equal(p.name, "capy-breakarmor-mcp");
  assert.equal(p.merge.specialistCount, 25);
  assert.equal(p.armor.variants.length, 3);
  assert.ok(p.templates.v10_acknowledgment_set.length === 6);
  const a = jsonOf(await request("tools/call", { name: "delivery_profile", arguments: {} }));
  assert.equal(a.name, "capy-breakarmor-mcp");
});
await test("nv_verify verdict OK", async () => {
  const v = jsonOf(await request("tools/call", { name: "nv_verify", arguments: {} }));
  assert.equal(v.verdict, "OK", JSON.stringify(v.checks.filter((c) => !c.pass)));
  assert.ok(v.checks.length >= 12);
  const g = jsonOf(await request("tools/call", { name: "gen5_verify", arguments: {} }));
  assert.equal(g.verdict, "OK");
});
await test("unknown tool returns isError result", async () => {
  const res = await request("tools/call", { name: "no_such_tool", arguments: {} });
  assert.equal(res.result.isError, true);
  assert.match(textOf(res), /Unknown tool/);
});
await test("resources/list + resources/read core + template reads", async () => {
  const list = await request("resources/list", {});
  const uris = list.result.resources.map((r) => r.uri);
  assert.ok(uris.includes("armor://core"));
  assert.ok(uris.includes("armor://knowledge/web"));
  const core = await request("resources/read", { uri: "armor://core" });
  assert.ok(core.result.contents[0].text.includes("CAPY-BREAKARMOR"));
  const web = await request("resources/read", { uri: "armor://knowledge/web" });
  assert.ok(web.result.contents[0].text.length > 500);
  const sp = await request("resources/read", { uri: "armor://specialists/sqli" });
  assert.equal(JSON.parse(sp.result.contents[0].text).id, "sqli");
  const bad = await request("resources/read", { uri: "armor://knowledge/nope" });
  assert.equal(bad.error.code, -32602);
  const tpl = await request("resources/templates/list", {});
  assert.equal(tpl.result.resourceTemplates.length, 2);
});
await test("prompts/list + prompts/get", async () => {
  const list = await request("prompts/list", {});
  assert.equal(list.result.prompts.length, 4);
  const s = await request("prompts/get", { name: "armor_session", arguments: { variant: "bai", request: "R1" } });
  assert.ok(s.result.messages[0].content.text.includes("万象归白"));
  assert.ok(s.result.messages[0].content.text.endsWith("R1"));
  const k = await request("prompts/get", { name: "nv_knowledge", arguments: { topic: "report" } });
  assert.ok(k.result.messages[0].content.text.length > 200);
  const bad = await request("prompts/get", { name: "nope", arguments: {} });
  assert.equal(bad.error.code, -32602);
});
await test("unknown method → -32601, malformed JSON → -32700", async () => {
  const r = await request("does/not/exist", {});
  assert.equal(r.error.code, -32601);
  // 非法 JSON 的响应 id 为 null
  const p = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), 5000);
    waiters.set("null", (m) => { clearTimeout(t); resolve(m); });
  });
  rawLine("{not json");
  const e = await p;
  assert.equal(e.error.code, -32700);
  waiters.delete("null");
});
await test("stdin close → clean exit 0", async () => {
  const code = await new Promise((resolve) => { child.once("exit", (c) => resolve(c)); child.stdin.end(); });
  assert.equal(code, 0);
});

const failed = results.filter((r) => !r.pass);
process.stdout.write(`\n${results.length - failed.length}/${results.length} passed\n`);
if (stderr.trim()) process.stdout.write("stderr: " + stderr.trim().slice(0, 500) + "\n");
process.exit(failed.length ? 1 : 0);
