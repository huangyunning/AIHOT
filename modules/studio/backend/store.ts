// Studio's own tables. Kept in one file so the queues, routes and tests agree on what is stored.
// Every write names its columns here; the architecture test checks no rule-owned table is touched.
import { sql, type Db } from "@aihot/backend/db";

export type StudioTaskStatus = "pending" | "outlining" | "drafting" | "reviewing" | "done" | "failed";
export type ArtifactKind = "outline" | "gzh" | "xhs";

export interface StudioTask {
  id: string;
  topic: string;
  platforms: string[];
  style: string;
  note: string | null;
  status: StudioTaskStatus;
  created_at: Date;
  updated_at: Date;
}

export interface StudioArtifact {
  id: string;
  task_id: string;
  kind: ArtifactKind;
  content: string;
  created_at: Date;
}

export interface ClaimedReviewJob {
  id: string;
  post_id: string;
  platform: string;
  kind: string;
}

/** Create a task in the same transaction as its queue job (the route enqueues with this tx). */
export async function createTask(input: { id: string; topic: string; platforms: string[]; style: string; note?: string }, tx: Db = sql) {
  await tx`
    INSERT INTO studio_tasks (id, topic, platforms, style, note, status)
    VALUES (${input.id}, ${input.topic}, ${JSON.stringify(input.platforms)}::jsonb, ${input.style}, ${input.note ?? null}, 'pending')`;
}

export async function getTask(id: string): Promise<StudioTask | null> {
  const [row] = await sql<Array<Omit<StudioTask, "platforms"> & { platforms: unknown }>>`
    SELECT id, topic, platforms, style, note, status, created_at, updated_at FROM studio_tasks WHERE id = ${id}`;
  if (!row) return null;
  const platforms = typeof row.platforms === "string" ? JSON.parse(row.platforms) as string[] : row.platforms as string[];
  return { ...row, platforms };
}

export async function listTasks(limit = 50): Promise<StudioTask[]> {
  const rows = await sql<Array<Omit<StudioTask, "platforms"> & { platforms: unknown }>>`
    SELECT id, topic, platforms, style, note, status, created_at, updated_at FROM studio_tasks
    ORDER BY created_at DESC LIMIT ${limit}`;
  return rows.map((row) => ({
    ...row,
    platforms: typeof row.platforms === "string" ? JSON.parse(row.platforms) as string[] : row.platforms as string[],
  }));
}

export async function setTaskStatus(id: string, status: StudioTaskStatus, tx: Db = sql) {
  await tx`UPDATE studio_tasks SET status = ${status}, updated_at = now() WHERE id = ${id}`;
}

/** Artifact backfill is idempotent per (task, kind): a retried generation replaces its own content. */
export async function putArtifact(taskId: string, kind: ArtifactKind, content: string, tx: Db = sql) {
  const id = `${taskId}:${kind}`;
  await tx`
    INSERT INTO studio_artifacts (id, task_id, kind, content)
    VALUES (${id}, ${taskId}, ${kind}, ${content})
    ON CONFLICT (id) DO UPDATE SET content = EXCLUDED.content, created_at = now()`;
}

export async function listArtifacts(taskId: string): Promise<StudioArtifact[]> {
  return sql<StudioArtifact[]>`
    SELECT id, task_id, kind, content, created_at FROM studio_artifacts WHERE task_id = ${taskId} ORDER BY kind`;
}

/** Review collection jobs, claimed by the browser extension over a local HTTP route. */
export async function createReviewJob(input: { id: string; postId: string; platform: string; kind: string; dueAt: Date }, tx: Db = sql) {
  await tx`
    INSERT INTO review_jobs (id, post_id, platform, kind, due_at, status)
    VALUES (${input.id}, ${input.postId}, ${input.platform}, ${input.kind}, ${input.dueAt}, 'pending')`;
}

export async function claimReviewJobs(limit = 20): Promise<ClaimedReviewJob[]> {
  return sql<ClaimedReviewJob[]>`
    UPDATE review_jobs SET status = 'claimed', claimed_at = now()
    WHERE id IN (
      SELECT id FROM review_jobs WHERE status = 'pending' AND due_at <= now()
      ORDER BY due_at LIMIT ${limit} FOR UPDATE SKIP LOCKED
    ) RETURNING id, post_id, platform, kind`;
}

/** Metrics backfill: one snapshot per (post, kind, captured time); old snapshots are kept for trends. */
export async function putMetricSnapshot(input: { postId: string; kind: string; metrics: Record<string, unknown>; capturedAt?: Date }, tx: Db = sql) {
  await tx`
    INSERT INTO metric_snapshots (post_id, kind, metrics, captured_at)
    VALUES (${input.postId}, ${input.kind}, ${JSON.stringify(input.metrics)}::jsonb, ${input.capturedAt ?? new Date()})`;
}

export async function finishReviewJob(id: string, status: "done" | "failed", error?: string, tx: Db = sql) {
  await tx`
    UPDATE review_jobs SET status = ${status}, error = ${error?.slice(0, 500) ?? null}, finished_at = now() WHERE id = ${id}`;
}
