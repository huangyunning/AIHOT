// Publisher's backend socket: the submit queue and HTTP routes. The worker's schedule that enqueues
// due jobs lives here too, so the site needs no extra wiring.
import { defineServerModule } from "@aihot/backend/modules";
import { PUBLISHER_QUEUES } from "./backend/queues.ts";
import { registerPublisherRoutes } from "./backend/routes.ts";
import { dueJobs } from "./backend/store.ts";
import { enqueueOn } from "@aihot/backend/jobs/queue";
import { submitQueue } from "./backend/queues.ts";

export default defineServerModule({
  name: "publisher",
  queues: PUBLISHER_QUEUES,
  http: registerPublisherRoutes,
  schedules: [
    {
      name: "publisher.submit.schedule",
      cron: "*/5 * * * *",
      when: () => process.env.PUBLISH_SUBMIT_ENABLED === "true",
      run: async () => {
        const jobs = await dueJobs();
        for (const job of jobs) await enqueueOn(submitQueue, { jobId: job.id });
        return { queued: jobs.length };
      },
    },
  ],
});
