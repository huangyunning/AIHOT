import { defineQueue } from "@aihot/backend/modules";
import { runPublish, type PublishData } from "./publish.ts";

/** A submit is an external write: no automatic retries. A failed draft is fixed in the UI and re-queued. */
export const submitQueue = defineQueue<PublishData>({
  name: "publisher.submit",
  options: { policy: "short", retryLimit: 0, expireInSeconds: 900 },
  worker: { batchSize: 1 },
  run: runPublish,
});

export const PUBLISHER_QUEUES = [submitQueue];
