// Creation pipeline with a local model stub: one pack-plan call plus the two platform copies, each
// paid call leaving a receipt, and the task reaching done with all three artifacts stored.
import "../../../tests/setup.ts";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeDb, sql } from "@aihot/backend/db";
import { stopBoss } from "@aihot/backend/jobs/queue";
import { stub, tag } from "../../../tests/setup.ts";
import { createTask, getTask, listArtifacts } from "../backend/store.ts";
import { runCreation } from "../backend/generate.ts";

after(async () => {
  await stopBoss();
  await closeDb();
});

test("a task plans the pack and writes both platform copies through receipts", async () => {
  const t = tag();
  const id = `studio-gen-${t}`;
  const scene = `述职答辩 ${t}`;
  const inventory = "年度述职模板 商务深蓝 24页";
  const seen: string[] = [];
  const provider = await stub((_hit, req) => {
    const body = JSON.parse(req.body) as { messages: Array<{ role: string; content: string }> };
    const system = body.messages.find((m) => m.role === "system")?.content ?? "";
    const step = system.includes("运营策划") ? "outline"
      : system.includes("小红书图文笔记作者") ? "xhs"
      : system.includes("公众号作者") ? "gzh"
      : "unknown";
    seen.push(step);
    const content = step === "outline"
      ? {
        scene: "述职答辩", audience: "年底要做述职的职场中层", hook: "20 套述职模板，改改就能用",
        items: [{ name: "年度述职模板", style: "商务深蓝", pages: "24 页" }],
        coverText: "20 套述职 PPT", keywords: ["述职PPT", "述职答辩", "年终述职"], needsFill: false,
      }
      : step === "xhs"
        ? { title: `述职答辩 PPT 模板 20 套 ${t}`, cover: "20 套述职 PPT", body: "- 商务深蓝\n- 24 页可编辑\n- 结尾引导", commentGuide: "评论区扣 1", tags: ["述职PPT", "职场"] }
        : { title: `20 套述职答辩 PPT 模板 ${t}`, markdown: "# 20 套述职答辩 PPT\n\n这包模板适合年底要做述职的职场中层。\n\n- 年度述职模板（商务深蓝，24 页）", keyword: "述职" };
    return { id: `stub-${seen.length}`, choices: [{ message: { content: JSON.stringify(content) } }], usage: { prompt_tokens: 10, completion_tokens: 20 } };
  });
  Object.assign(process.env, {
    LLM_BASE_URL: `${provider.url}/v1`, LLM_API_KEY: "test-key", LLM_MODEL: "stub-model",
    MODEL_CALLS_ENABLED: "true", STUDIO_ENABLED: "true",
    STUDIO_OUTLINE_MODEL: "default", STUDIO_GZH_MODEL: "default", STUDIO_XHS_MODEL: "default",
  });

  try {
    await sql.begin(async (tx) => {
      await createTask({ id, topic: scene, platforms: ["xhs", "gzh"], style: "brief", note: inventory }, tx);
    });
    const result = await runCreation([{ taskId: id, topic: scene, platforms: ["xhs", "gzh"], style: "brief", note: inventory }]);
    assert.deepEqual(result, { done: 1, failed: 0 });
    assert.deepEqual(seen, ["outline", "xhs", "gzh"]);

    const task = await getTask(id);
    assert.equal(task?.status, "done");
    const artifacts = await listArtifacts(id);
    assert.deepEqual(artifacts.map((a) => a.kind), ["gzh", "outline", "xhs"]);

    const plan = JSON.parse(artifacts.find((a) => a.kind === "outline")!.content) as { hook: string; needsFill: boolean };
    assert.equal(plan.hook, "20 套述职模板，改改就能用");
    assert.equal(plan.needsFill, false);
    const xhs = artifacts.find((a) => a.kind === "xhs")!.content;
    assert.ok(xhs.includes("封面大字：20 套述职 PPT"));
    assert.ok(xhs.includes("评论区引导：评论区扣 1"));
    const gzh = artifacts.find((a) => a.kind === "gzh")!.content;
    assert.ok(gzh.startsWith("# 20 套述职答辩 PPT"));
    assert.ok(gzh.includes("回复关键词：述职"));

    const receipts = await sql<Array<{ purpose: string }>>`
      SELECT purpose FROM receipts WHERE subject LIKE ${`studio:${id}:%`} ORDER BY purpose`;
    assert.deepEqual(receipts.map((r) => r.purpose), ["studio_gzh", "studio_outline", "studio_xhs"]);
  } finally {
    await provider.close();
  }
});
