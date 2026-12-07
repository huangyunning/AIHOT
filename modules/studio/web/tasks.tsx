// The mounted studio admin page. Reads the module's data over HTTP (the web process has no DB).
import { data, useLoaderData } from "react-router";
import { adminPageGet, GRAY_HEADERS } from "@aihot/web/lib/admin.server";
import { beijingStamp } from "@aihot/contracts/time";
import { zh, useT } from "@aihot/web/lib/i18n";

interface TaskRow {
  id: string;
  topic: string;
  platforms: string[];
  status: string;
  updated_at: string;
}

interface Data {
  tasks: TaskRow[];
}

export async function loader({ request }: { request: Request }) {
  const result = await adminPageGet<Data>(request, "/api/studio/tasks");
  return data(result, { headers: GRAY_HEADERS });
}

export const headers = () => ({ ...GRAY_HEADERS, "X-Robots-Tag": "noindex, nofollow" });

export default function StudioTasks() {
  const t = useT();
  const { tasks } = useLoaderData() as Data;
  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pt-8">
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-ui-heading-lg-sm font-semibold tracking-tight text-ink sm:text-ui-heading-lg">{t("创作任务", "Creation tasks")}</h1>
          <p className="mt-1 text-ui-label-lg leading-relaxed text-ink-3">{t("创作工作台骨架入口。任务下发与产物、复盘数据回填接口已就绪；完整界面见原型。", "Entry point of the studio skeleton. Task dispatch, artifact and review backfill endpoints are ready; see the prototype for the full UI.")}</p>
        </div>
      </header>
      {tasks.length === 0 ? (
        <div className="rounded-panel bg-surface px-4 py-10 text-center text-ui-label text-ink-4 ring-1 ring-line">{t("还没有创作任务", "No creation tasks yet")}</div>
      ) : (
        <div className="overflow-x-auto rounded-panel bg-surface ring-1 ring-line">
          <table className="w-full min-w-[640px] border-collapse text-left text-ui-label">
            <thead><tr className="border-b border-line text-ui-caption text-ink-3">
              <th className="px-3 py-2 font-medium">{t("选题", "Topic")}</th>
              <th className="px-3 py-2 font-medium">{t("平台", "Platforms")}</th>
              <th className="px-3 py-2 font-medium">{t("状态", "Status")}</th>
              <th className="px-3 py-2 font-medium">{t("更新", "Updated")}</th>
            </tr></thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={task.id} className="border-b border-line/70 last:border-0">
                  <td className="px-3 py-2.5 text-ink-2">{task.topic}</td>
                  <td className="px-3 py-2.5 text-ink-2">{zh(task.platforms.join(" · "))}</td>
                  <td className="px-3 py-2.5 text-ink-2">{zh(task.status)}</td>
                  <td className="px-3 py-2.5 text-ink-2">{beijingStamp(task.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
