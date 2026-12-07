// The backend of the site's modules, installed by the api and the worker when they start (site/modules/index.ts).
import type { ServerModule } from "@aihot/backend/modules";

import studio from "@aihot/studio/server.ts";
import publisher from "@aihot/publisher/server.ts";

export const SERVER_MODULES: readonly ServerModule[] = [studio, publisher];
