// Studio's backend socket: queues for the worker, HTTP routes for the api, and one schedule that
// queues T+1/3/7 review collections. The engine calls these hooks without importing this module.
import { defineServerModule } from "@aihot/backend/modules";
import { STUDIO_QUEUES } from "./backend/queues.ts";
import { registerStudioRoutes } from "./backend/routes.ts";
import { sql } from "@aihot/backend/db";

export default defineServerModule({
  name: "studio",
  queues: STUDIO_QUEUES,
  http: registerStudioRoutes,
  // Let the admin's 模型与评测 page show and switch the three creation steps.
  models: {
    studioOutline: { label: "模板包规划（场景需求拆成模板包）", env: "STUDIO_OUTLINE_MODEL", purposes: ["studio_outline"] },
    studioXhs: { label: "小红书笔记（标题、封面大字、清单正文、评论区引导）", env: "STUDIO_XHS_MODEL", purposes: ["studio_xhs"] },
    studioGzh: { label: "公众号清单文（标题、清单、回复关键词）", env: "STUDIO_GZH_MODEL", purposes: ["studio_gzh"] },
  },
  schedules: [
    {
      name: "studio.review.schedule",
      cron: "17 * * * *",
      when: () => process.env.STUDIO_ENABLED === "true",
      run: async () => {
        // Schedules published content that is due for a T+1/3/7 snapshot. The posts themselves are
        // added by the publisher module later; this skeleton only walks rows that already carry a url.
        const due = await sql<Array<{ id: string; task_id: string | null; platform: string; published_at: Date }>>`
          SELECT id, task_id, platform, published_at FROM studio_published_posts
          WHERE next_review_at IS NOT NULL AND next_review_at <= now() LIMIT 100`;
        let queued = 0;
        for (const post of due) {
          const kind = ageKind(post.published_at);
          if (!kind || !post.task_id) continue;
          // Publishing the job and advancing next_review_at happen in the worker's schedule run;
          // the HTTP route owns the same shape, so the extension sees one kind of job.
          await sql`
            INSERT INTO review_jobs (id, post_id, platform, kind, due_at, status)
            VALUES (${`review:${post.id}:${kind}`}, ${post.id}, ${post.platform}, ${kind}, now(), 'pending')
            ON CONFLICT (id) DO NOTHING`;
          queued++;
        }
        return { queued };
      },
    },
  ],
});

function ageKind(publishedAt: Date): "T+1" | "T+3" | "T+7" | null {
  const hours = (Date.now() - publishedAt.getTime()) / 3_600_000;
  if (hours >= 24 && hours < 48) return "T+1";
  if (hours >= 72 && hours < 96) return "T+3";
  if (hours >= 168 && hours < 192) return "T+7";
  return null;
}
