// The publish worker: submit due drafts through platform adapters. Every attempt is logged; only the
// WeChat adapter is live (to the draft box). Other platforms fail loudly with a clear reason rather
// than pretending — a later adapter fills the same slot without changing the queue or the UI.
import { claimJob, logAttempt, markFailed, markSubmitted, readArtifact, readTopic, type Platform } from "./store.ts";
import { createDraft } from "./wechat.ts";

export interface PublishData {
  jobId: string;
}

/** The draft title is the article's own h1; the plan's hook is the digest. */
function titleFrom(markdown: string, topic: string | null, fallback: string): string {
  const heading = /^#\s+(.+)$/m.exec(markdown)?.[1]?.trim();
  return heading || topic || fallback;
}

/** The plan artifact's hook, when the plan is there; null otherwise. */
function hookFrom(plan: string | null): string | null {
  if (!plan) return null;
  try {
    const parsed = JSON.parse(plan) as { hook?: string };
    return parsed.hook ?? null;
  } catch { return null; }
}

async function submitOne(jobId: string): Promise<{ ok: boolean; reason?: string; mediaId?: string }> {
  const { getJob } = await import("./store.ts");
  const job = await getJob(jobId);
  if (!job) return { ok: false, reason: "job gone" };
  if (!await claimJob(jobId)) return { ok: true, reason: "not claimed (already running or done)" };

  const platform = job.platform as Platform;
  if (platform !== "gzh") {
    const reason = `平台 ${platform} 的发布适配器尚未接入`;
    await markFailed(jobId, reason);
    await logAttempt({ jobId, stage: platform, ok: false, detail: reason });
    return { ok: false, reason };
  }

  try {
    const markdown = await readArtifact(job.task_id, job.artifact_kind);
    if (!markdown) throw new Error(`产物不存在：${job.task_id}/${job.artifact_kind}`);
    const plan = await readArtifact(job.task_id, "outline");
    const topic = await readTopic(job.task_id);
    const title = titleFrom(markdown, topic, `创作任务 ${job.task_id}`);
    const digest = (hookFrom(plan) ?? topic ?? "").slice(0, 100);

    const result = await createDraft({ title, markdown, digest }, jobId);
    await markSubmitted(jobId, result.mediaId);
    await logAttempt({ jobId, stage: "draft/add", ok: true, detail: `media_id=${result.mediaId}` });
    return { ok: true, mediaId: result.mediaId };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await markFailed(jobId, message);
    await logAttempt({ jobId, stage: "draft/add", ok: false, detail: message });
    return { ok: false, reason: message };
  }
}

/** Queue handler: one batch of jobs, each isolated so one failure does not cancel the rest. */
export async function runPublish(batch: PublishData[]): Promise<{ submitted: number; failed: number }> {
  let submitted = 0;
  let failed = 0;
  for (const item of batch) {
    const result = await submitOne(item.jobId);
    if (result.ok && result.mediaId) submitted++;
    else if (!result.ok) failed++;
  }
  return { submitted, failed };
}
