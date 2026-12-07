// Studio skeleton behaviour: a task enqueues with its row, artifacts backfill idempotently, and a
// review job can be claimed and closed by the extension's metrics backfill.
import "../../../tests/setup.ts";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeDb, sql } from "@aihot/backend/db";
import { stopBoss } from "@aihot/backend/jobs/queue";
import { tag } from "../../../tests/setup.ts";
import { createTask, getTask, listArtifacts, putArtifact, createReviewJob, claimReviewJobs, putMetricSnapshot, finishReviewJob } from "../backend/store.ts";
import { createQueue, reviewQueue } from "../backend/queues.ts";

after(async () => {
  await stopBoss();
  await closeDb();
});

test("studio queues carry typed payloads and distinct names", () => {
  assert.equal(createQueue.name, "studio.create");
  assert.equal(reviewQueue.name, "studio.review.collect");
  assert.ok(createQueue.options.retryLimit! > 0);
  assert.equal(reviewQueue.options.retryLimit, 0);
});

test("a task is stored, its artifact replaces its own kind, and the other kinds stay", async () => {
  const id = `studio-test-${tag()}`;
  await sql.begin(async (tx) => {
    await createTask({ id, topic: "Test topic", platforms: ["gzh", "xhs"], style: "brief" }, tx);
  });
  const task = await getTask(id);
  assert.equal(task?.status, "pending");
  assert.deepEqual(task?.platforms, ["gzh", "xhs"]);

  await putArtifact(id, "gzh", "version one");
  await putArtifact(id, "xhs", "note one");
  await putArtifact(id, "gzh", "version two");
  const artifacts = await listArtifacts(id);
  assert.equal(artifacts.length, 2);
  assert.equal(artifacts.find((a) => a.kind === "gzh")?.content, "version two");
  assert.equal(artifacts.find((a) => a.kind === "xhs")?.content, "note one");
});

test("a due review job is claimed once and closed by a metrics snapshot", async () => {
  const jobId = `review-test-${tag()}`;
  const postId = `post-${tag()}`;
  await createReviewJob({ id: jobId, postId, platform: "gzh", kind: "T+1", dueAt: new Date(Date.now() - 60_000) });
  const claimed = await claimReviewJobs(50);
  const mine = claimed.find((j) => j.id === jobId);
  assert.ok(mine, "the due job should be claimable");
  assert.equal(mine.post_id, postId);

  await sql.begin(async (tx) => {
    await putMetricSnapshot({ postId, kind: "T+1", metrics: { views: 123, likes: 4 } }, tx);
    await finishReviewJob(jobId, "done", undefined, tx);
  });
  const again = await claimReviewJobs(50);
  assert.equal(again.some((j) => j.id === jobId), false, "a finished job must not be claimed twice");
  const [row] = await sql<Array<{ status: string }>>`SELECT status FROM review_jobs WHERE id = ${jobId}`;
  assert.equal(row?.status, "done");
  const snapshots = await sql<Array<{ metrics: unknown }>>`
    SELECT metrics FROM metric_snapshots WHERE post_id = ${postId} ORDER BY captured_at DESC LIMIT 1`;
  const metrics = typeof snapshots[0]?.metrics === "string" ? JSON.parse(snapshots[0].metrics) as { views: number } : snapshots[0]?.metrics as { views: number } | undefined;
  assert.equal(metrics?.views, 123);
});
