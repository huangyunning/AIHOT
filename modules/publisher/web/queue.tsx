// Publisher's admin page: the schedule list and the operator's final confirmation. Reads over HTTP.
import { data, useLoaderData } from "react-router";
import { adminPageGet, GRAY_HEADERS } from "@aihot/web/lib/admin.server";
import { beijingStamp } from "@aihot/contracts/time";
import { useT, zh } from "@aihot/web/lib/i18n";

interface Job {
  id: string;
  task_id: string;
  artifact_kind: string;
  platform: string;
  status: string;
  planned_at: string;
  submitted_at: string | null;
  media_id: string | null;
  url: string | null;
  error: string | null;
}

interface Data {
  jobs: Job[];
  config: { gzh: boolean };
  enabled: boolean;
}

export async function loader({ request }: { request: Request }) {
  const result = await adminPageGet<Data>(request, "/api/publish/jobs");
  return data(result, { headers: GRAY_HEADERS });
}

export const headers = () => ({ ...GRAY_HEADERS, "X-Robots-Tag": "noindex, nofollow" });

const LABEL: Record<string, string> = {
  gzh: zh("公众号"), xhs: zh("小红书"), shipinhao: zh("视频号"), douyin: zh("抖音"),
};

export default function PublishQueue() {
  const t = useT();
  const { jobs, config, enabled } = useLoaderData() as Data;
  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pt-8">
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-ui-heading-lg-sm font-semibold tracking-tight text-ink sm:text-ui-heading-lg">{t("排期与发布", "Schedule & publishing")}</h1>
          <p className="mt-1 text-ui-label-lg leading-relaxed text-ink-3">{t("到点把定稿产物提交到平台草稿箱；公开发布由你在平台侧点最后一下。", "Due artifacts are submitted to each platform's draft box; the final publish stays with you.")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-ui-caption-lg text-ink-3">
          <span className="rounded-full bg-surface px-2.5 py-1 ring-1 ring-line">{t("发布开关", "Publishing")}: {enabled ? t("已开启", "on") : t("已关闭", "off")}</span>
          <span className="rounded-full bg-surface px-2.5 py-1 ring-1 ring-line">{t("公众号凭证", "WeChat credentials")}: {config.gzh ? t("已配置", "set") : t("未配置", "missing")}</span>
        </div>
      </header>
      {jobs.length === 0 ? (
        <div className="rounded-panel bg-surface px-4 py-10 text-center text-ui-label text-ink-4 ring-1 ring-line">{t("还没有发布任务", "No publishing jobs yet")}</div>
      ) : (
        <div className="overflow-x-auto rounded-panel bg-surface ring-1 ring-line">
          <table className="w-full min-w-[720px] border-collapse text-left text-ui-label">
            <thead><tr className="border-b border-line text-ui-caption text-ink-3">
              <th className="px-3 py-2 font-medium">{t("产物", "Artifact")}</th>
              <th className="px-3 py-2 font-medium">{t("平台", "Platform")}</th>
              <th className="px-3 py-2 font-medium">{t("状态", "Status")}</th>
              <th className="px-3 py-2 font-medium">{t("计划", "Planned")}</th>
              <th className="px-3 py-2 font-medium">{t("结果", "Result")}</th>
            </tr></thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id} className="border-b border-line/70 last:border-0">
                  <td className="px-3 py-2.5 text-ink-2"><span className="font-medium text-ink">{zh(job.task_id)}</span><span className="block text-ui-caption-md text-ink-4">{zh(job.artifact_kind)}</span></td>
                  <td className="px-3 py-2.5 text-ink-2">{zh(LABEL[job.platform] ?? job.platform)}</td>
                  <td className="px-3 py-2.5 text-ink-2">{zh(job.status)}</td>
                  <td className="px-3 py-2.5 text-ink-2">{beijingStamp(job.planned_at)}</td>
                  <td className="px-3 py-2.5 text-ink-2">
                    {job.error ? <span className="text-hot">{zh(job.error)}</span>
                      : job.url ? <span className="text-accent">{zh(job.url)}</span>
                      : job.media_id ? zh(job.media_id) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
