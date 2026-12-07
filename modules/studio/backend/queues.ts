// Studio's own job queues. The api enqueues with enqueueOn; the worker registers the run handlers
// through workModuleQueues. Payloads are typed here so both sides stay in step.
import { defineQueue } from "@aihot/backend/modules";
import { runCreation } from "./generate.ts";

export interface StudioCreateData {
  taskId: string;
  topic: string;
  platforms: string[];
  style: string;
  note?: string;
}

export interface StudioReviewData {
  jobId: string;
  postId: string;
  platform: string;
  kind: string;
}

/** Creation is paid model work: few retries, a bounded lifetime, a wider batch. */
export const createQueue = defineQueue<StudioCreateData>({
  name: "studio.create",
  options: { policy: "short", retryLimit: 2, retryDelay: 60, retryBackoff: true, expireInSeconds: 900 },
  worker: { batchSize: 1 },
  run: runCreation,
});

/**
 * Review jobs are claimed by the browser extension over HTTP rather than run here; this queue only
 * marks a scheduled collection as dispatched. It exists so the worker owns scheduling and the
 * extension's own server can be a thin client.
 */
export const reviewQueue = defineQueue<StudioReviewData>({
  name: "studio.review.collect",
  options: { policy: "short", retryLimit: 0, expireInSeconds: 3600 },
  worker: { batchSize: 20 },
  run: async () => undefined,
});

export const STUDIO_QUEUES = [createQueue, reviewQueue];
