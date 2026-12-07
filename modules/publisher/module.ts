// Publisher's addresses: one admin page.
import { defineModule } from "@aihot/contracts/modules";

export default defineModule({
  name: "publisher",
  pages: [
    { path: "publish/queue", file: "web/queue.tsx", admin: true, nav: "排期与发布" },
    { path: "publish/covers", file: "web/covers.tsx", admin: true, nav: "封面素材" },
  ],
  apiPaths: [/^\/api\/publish\//],
});
