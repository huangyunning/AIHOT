// What the site's modules add to the web pages (site/modules/index.ts).
import type { WebModule } from "@aihot/web/modules";

import studio from "@aihot/studio/web.tsx";
import publisher from "@aihot/publisher/web.tsx";

export const WEB_MODULES: readonly WebModule[] = [studio, publisher];
