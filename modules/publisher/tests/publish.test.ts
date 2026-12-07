// Publish pipeline with a local WeChat stub: a due job is claimed, the studio artifact is read, a draft
// is created (token → cover → draft/add), and the job reaches manual_pending with an attempt log.
import "../../../tests/setup.ts";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeDb, sql } from "@aihot/backend/db";
import { stopBoss } from "@aihot/backend/jobs/queue";
import { stub, tag } from "../../../tests/setup.ts";
import { createJob, getJob, listAttempts, markPublished } from "../backend/store.ts";
import { runPublish } from "../backend/publish.ts";
import { markdownToWechatHtml } from "../backend/wechat.ts";

after(async () => {
  await stopBoss();
  await closeDb();
});

test("markdown converts to inline-style HTML with no class or style block", () => {
  const html = markdownToWechatHtml("# 标题\n\n**重点**内容\n\n- 列表项");
  assert.ok(html.includes("<h1 style="));
  assert.ok(html.includes("<strong>重点</strong>"));
  assert.ok(html.includes("列表项"));
  assert.ok(!html.includes("class="));
  assert.ok(!html.includes("<style"));
});

test("a due job submits to the draft box and reaches manual_pending once", async () => {
  const t = tag();
  const taskId = `pub-task-${t}`;
  const jobId = `pub-job-${t}`;
  const calls: string[] = [];
  const provider = await stub((_hit, req) => {
    calls.push(new URL(req.url, "http://x").pathname);
    if (req.url.includes("stable_token")) return { access_token: `token-${t}` };
    if (req.url.includes("add_material")) return { media_id: `cover-${t}` };
    if (req.url.includes("draft/add")) return { media_id: `draft-${t}` };
    return { errcode: 40001, errmsg: "unexpected path" };
  });
  Object.assign(process.env, {
    WECHAT_APPID: `wx-test-${t}`, WECHAT_APPSECRET: "test-secret",
    WECHAT_API_BASE: provider.url, PUBLISH_SUBMIT_ENABLED: "true",
  });

  try {
    await sql`INSERT INTO studio_tasks (id, topic, platforms, style) VALUES (${taskId}, '述职答辩', '["gzh"]'::jsonb, 'brief')`;
    await sql`INSERT INTO studio_artifacts (id, task_id, kind, content) VALUES (${`${taskId}:gzh`}, ${taskId}, 'gzh', ${"# 20 套述职答辩 PPT\n\n结论先行。"})`;
    await sql`INSERT INTO studio_artifacts (id, task_id, kind, content) VALUES (${`${taskId}:outline`}, ${taskId}, 'outline', ${JSON.stringify({ scene: "述职答辩", hook: "20 套述职模板，改改就能用" })})`;
    await createJob({ id: jobId, taskId, artifactKind: "gzh", platform: "gzh" });

    const result = await runPublish([{ jobId }]);
    assert.deepEqual(result, { submitted: 1, failed: 0 });
    const job = await getJob(jobId);
    assert.equal(job?.status, "manual_pending");
    assert.equal(job?.media_id, `draft-${t}`);
    assert.ok(calls.some((p) => p.endsWith("/stable_token")));
    assert.ok(calls.some((p) => p.endsWith("/add_material")));
    assert.ok(calls.some((p) => p.endsWith("/draft/add")));

    const attempts = await listAttempts(jobId);
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0]?.stage, "draft/add");
    assert.equal(attempts[0]?.ok, true);

    // A second run must not submit again: the job is no longer queued.
    const again = await runPublish([{ jobId }]);
    assert.deepEqual(again, { submitted: 0, failed: 0 });
    assert.equal((await listAttempts(jobId)).length, 1);

    await markPublished(jobId, `https://mp.weixin.qq.com/s/${t}`);
    assert.equal((await getJob(jobId))?.status, "published");
  } finally {
    await provider.close();
  }
});
