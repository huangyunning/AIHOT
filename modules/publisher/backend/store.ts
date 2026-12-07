// Publisher's own state: a schedule of draft submissions and their audit trail. The content itself
// is read from the studio module's artifacts over SQL (modules never import each other); this module
// only writes its own tables.
import { sql, type Db } from "@aihot/backend/db";

export type PublishStatus = "draft" | "queued" | "submitting" | "submitted" | "manual_pending" | "published" | "failed" | "blocked";
export type Platform = "gzh" | "xhs" | "shipinhao" | "douyin";

export interface PublishJob {
  id: string;
  task_id: string;
  artifact_kind: string;
  platform: Platform;
  status: PublishStatus;
  planned_at: Date;
  submitted_at: Date | null;
  media_id: string | null;
  url: string | null;
  error: string | null;
  created_at: Date;
  updated_at: Date;
}

export const PLATFORM_LABEL: Record<Platform, string> = {
  gzh: "公众号", xhs: "小红书", shipinhao: "视频号", douyin: "抖音",
};

/** Create a schedule row. The id doubles as the idempotency key for the adapter. */
export async function createJob(input: {
  id: string; taskId: string; artifactKind: string; platform: Platform; plannedAt?: Date;
}, tx: Db = sql) {
  await tx`
    INSERT INTO publish_jobs (id, task_id, artifact_kind, platform, status, planned_at)
    VALUES (${input.id}, ${input.taskId}, ${input.artifactKind}, ${input.platform}, 'queued', ${input.plannedAt ?? new Date()})`;
}

export async function getJob(id: string): Promise<PublishJob | null> {
  const [row] = await sql<PublishJob[]>`
    SELECT id, task_id, artifact_kind, platform, status, planned_at, submitted_at, media_id, url, error, created_at, updated_at
    FROM publish_jobs WHERE id = ${id}`;
  return row ?? null;
}

export async function listJobs(limit = 100): Promise<PublishJob[]> {
  return sql<PublishJob[]>`
    SELECT id, task_id, artifact_kind, platform, status, planned_at, submitted_at, media_id, url, error, created_at, updated_at
    FROM publish_jobs ORDER BY planned_at DESC LIMIT ${limit}`;
}

export async function dueJobs(limit = 20): Promise<PublishJob[]> {
  return sql<PublishJob[]>`
    SELECT id, task_id, artifact_kind, platform, status, planned_at, submitted_at, media_id, url, error, created_at, updated_at
    FROM publish_jobs WHERE status = 'queued' AND planned_at <= now() ORDER BY planned_at LIMIT ${limit}`;
}

/** Claim one job atomically: only one worker may submit a given draft. */
export async function claimJob(id: string): Promise<boolean> {
  const rows = await sql<Array<{ id: string }>>`
    UPDATE publish_jobs SET status = 'submitting', updated_at = now()
    WHERE id = ${id} AND status = 'queued' RETURNING id`;
  return rows.length > 0;
}

export async function markSubmitted(id: string, mediaId: string | null, tx: Db = sql) {
  await tx`
    UPDATE publish_jobs SET status = 'manual_pending', submitted_at = now(), media_id = ${mediaId}, error = null, updated_at = now()
    WHERE id = ${id}`;
}

export async function markFailed(id: string, error: string, tx: Db = sql) {
  await tx`
    UPDATE publish_jobs SET status = 'failed', error = ${error.slice(0, 1000)}, updated_at = now()
    WHERE id = ${id}`;
}

export async function markPublished(id: string, url: string | null, tx: Db = sql) {
  await tx`
    UPDATE publish_jobs SET status = 'published', url = ${url}, updated_at = now()
    WHERE id = ${id}`;
}

/** One append-only log line per attempt stage; never holds credentials. */
export async function logAttempt(input: { jobId: string; stage: string; ok: boolean; detail?: string }, tx: Db = sql) {
  await tx`
    INSERT INTO publish_attempts (job_id, stage, ok, detail)
    VALUES (${input.jobId}, ${input.stage}, ${input.ok}, ${input.detail?.slice(0, 500) ?? null})`;
}

export async function listAttempts(jobId: string) {
  return sql<Array<{ stage: string; ok: boolean; detail: string | null; created_at: Date }>>`
    SELECT stage, ok, detail, created_at FROM publish_attempts WHERE job_id = ${jobId} ORDER BY created_at`;
}

/** Read a studio artifact by (task, kind). SQL only: no import of the studio module's code. */
export async function readArtifact(taskId: string, kind: string): Promise<string | null> {
  const [row] = await sql<Array<{ content: string }>>`
    SELECT content FROM studio_artifacts WHERE task_id = ${taskId} AND kind = ${kind}`;
  return row?.content ?? null;
}

/** Read a studio task's topic for the draft title. SQL only. */
export async function readTopic(taskId: string): Promise<string | null> {
  const [row] = await sql<Array<{ topic: string }>>`SELECT topic FROM studio_tasks WHERE id = ${taskId}`;
  return row?.topic ?? null;
}
