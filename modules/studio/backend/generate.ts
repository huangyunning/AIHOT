// The worker's creation pipeline: pack plan → the two platform copies. Every model call goes through
// chatJson (receipts, budget circuit, retries); the queue owns retries and this function is idempotent
// per artifact kind, so a partial failure resumes without duplicating paid answers.
import { z } from "zod";
import { chatJson } from "@aihot/backend/providers/llm";
import { failureKind } from "@aihot/backend/providers/receipts";
import { getTask, putArtifact, setTaskStatus, type ArtifactKind } from "./store.ts";
import { PROMPT_VERSION } from "./prompts/shared.ts";
import { outlineSystem, outlineUser, type PackPlan } from "./prompts/outline.ts";
import { xhsSystem, xhsUser } from "./prompts/xhs.ts";
import { gzhSystem, gzhUser } from "./prompts/gzh.ts";
import type { StudioCreateData } from "./queues.ts";

const PackItemSchema = z.object({
  name: z.string().min(1).max(200),
  style: z.string().max(100).default(""),
  pages: z.string().max(50).default(""),
});
const PackPlanSchema = z.object({
  scene: z.string().min(1).max(60),
  audience: z.string().min(1).max(500),
  hook: z.string().min(1).max(500),
  items: z.array(PackItemSchema).max(60).default([]),
  coverText: z.string().min(1).max(40),
  keywords: z.array(z.string().min(1).max(40)).max(12).default([]),
  needsFill: z.boolean().default(false),
});
const XhsSchema = z.object({
  title: z.string().min(1).max(40),
  cover: z.string().min(1).max(40),
  body: z.string().min(1).max(5000),
  commentGuide: z.string().max(300).default(""),
  tags: z.array(z.string().min(1).max(40)).max(12).default([]),
});
const GzhSchema = z.object({
  title: z.string().min(1).max(64),
  markdown: z.string().min(1).max(100_000),
  keyword: z.string().min(1).max(40),
});

/** A step's model is chosen by its env var, then the site's default, like every engine capability. */
function modelFor(env: string): string {
  return process.env[env] || "default";
}

function subject(taskId: string, kind: string): string {
  return `studio:${taskId}:${kind}`;
}

interface Artifact {
  kind: ArtifactKind;
  content: string;
}

async function generateArtifact(kind: ArtifactKind, data: StudioCreateData, plan: PackPlan): Promise<Artifact> {
  if (kind === "xhs") {
    const res = await chatJson({
      model: modelFor("STUDIO_XHS_MODEL"), purpose: "studio_xhs", subject: subject(data.taskId, kind),
      promptVersion: PROMPT_VERSION, system: xhsSystem(), user: xhsUser({ plan }),
      schema: XhsSchema, temperature: 0.6, maxTokens: 2500,
    });
    const d = res.data;
    const lines = [`# ${d.title}`, `封面大字：${d.cover}`, "", d.body, "", `评论区引导：${d.commentGuide}`];
    if (d.tags.length) lines.push("", `标签：${d.tags.map((t) => `#${t.replace(/^#/, "")}`).join(" ")}`);
    return { kind, content: lines.join("\n") };
  }
  const res = await chatJson({
    model: modelFor("STUDIO_GZH_MODEL"), purpose: "studio_gzh", subject: subject(data.taskId, kind),
    promptVersion: PROMPT_VERSION, system: gzhSystem(), user: gzhUser({ plan }),
    schema: GzhSchema, temperature: 0.5, maxTokens: 4000,
  });
  const d = res.data;
  return { kind, content: `${d.markdown}\n\n---\n\n回复关键词：${d.keyword}` };
}

/** Xiaohongshu first (the traffic entry), then the account that keeps the audience. */
function wantedKinds(platforms: string[]): ArtifactKind[] {
  const kinds: ArtifactKind[] = [];
  if (platforms.includes("xhs")) kinds.push("xhs");
  if (platforms.includes("gzh")) kinds.push("gzh");
  return kinds.length ? kinds : ["xhs", "gzh"];
}

/**
 * One queue batch: finish each task end to end. A model failure marks the task failed so pg-boss
 * can retry it; on retry the plan call reuses its receipt and finished artifacts are overwritten
 * idempotently instead of paid for twice.
 */
export async function runCreation(batch: StudioCreateData[]): Promise<{ done: number; failed: number }> {
  let done = 0;
  let failed = 0;
  for (const data of batch) {
    const task = await getTask(data.taskId);
    if (!task) {
      failed++;
      continue;
    }
    try {
      await setTaskStatus(data.taskId, "drafting");
      const planRes = await chatJson({
        model: modelFor("STUDIO_OUTLINE_MODEL"), purpose: "studio_outline", subject: subject(data.taskId, "outline"),
        promptVersion: PROMPT_VERSION, system: outlineSystem(),
        user: outlineUser({ scene: data.topic, inventory: data.note, platforms: data.platforms }),
        schema: PackPlanSchema, temperature: 0.4, maxTokens: 2000,
      });
      const plan = planRes.data as PackPlan;
      await putArtifact(data.taskId, "outline", JSON.stringify(plan, null, 2));

      // Sequential: each paid call gets its own receipt and budget check; a failure resumes at the
      // next kind without paying again for artifacts already stored.
      for (const kind of wantedKinds(data.platforms)) {
        const artifact = await generateArtifact(kind, data, plan);
        await putArtifact(data.taskId, artifact.kind, artifact.content);
      }
      await setTaskStatus(data.taskId, "done");
      done++;
    } catch (error) {
      // Budget / off / busy are expected pauses: leave the task drafting so a retry resumes it; the
      // queue's retry policy handles transient outages. A refused or unusable answer is a real failure.
      const kind = failureKind(error);
      if (kind === "budget" || kind === "off" || kind === "busy") await setTaskStatus(data.taskId, "drafting");
      else await setTaskStatus(data.taskId, "failed");
      throw error;
    }
  }
  return { done, failed };
}
