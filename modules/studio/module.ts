// Studio's addresses: one admin page. The engine builds the route /admin/studio/tasks into its
// back-office shell from this declaration; no engine code imports this module.
import { defineModule } from "@aihot/contracts/modules";

export default defineModule({
  name: "studio",
  pages: [
    { path: "studio/tasks", file: "web/tasks.tsx", admin: true, nav: "创作任务" },
  ],
  apiPaths: [/^\/api\/studio\//],
});
