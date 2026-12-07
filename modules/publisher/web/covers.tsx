// Cover assets: upload real template previews, then compose a cover on one of them. Reads over HTTP;
// the upload and the compose are client commands with the session's CSRF token.
import { useRef, useState } from "react";
import { data, useLoaderData } from "react-router";
import { adminPageGet, GRAY_HEADERS } from "@aihot/web/lib/admin.server";
import { beijingStamp } from "@aihot/contracts/time";
import { useT, zh } from "@aihot/web/lib/i18n";
import { useAdminAction } from "@aihot/web/features/admin/action";

interface Asset {
  id: string;
  pack_id: string;
  file_name: string;
  width: number;
  height: number;
  bytes: number;
  source: string;
  created_at: string;
}

interface Data {
  assets: Asset[];
  sizes: { gzh: { width: number; height: number }; xhs: { width: number; height: number } };
  maxBytes: number;
}

export async function loader({ request }: { request: Request }) {
  const result = await adminPageGet<Data>(request, "/api/publish/covers");
  return data(result, { headers: GRAY_HEADERS });
}

export const headers = () => ({ ...GRAY_HEADERS, "X-Robots-Tag": "noindex, nofollow" });

const KIND_LABEL: Record<string, string> = { gzh: zh("公众号 2.35:1"), xhs: zh("小红书 3:4") };

/** A file read as base64, without the data: prefix the api strips anyway. */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

export default function CoverAssets() {
  const t = useT();
  const { assets, sizes, maxBytes } = useLoaderData() as Data;
  const { run, busy } = useAdminAction();
  const fileRef = useRef<HTMLInputElement>(null);

  const [packId, setPackId] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [kind, setKind] = useState<"gzh" | "xhs">("gzh");
  const [headline, setHeadline] = useState("");
  const [scene, setScene] = useState("");
  const [count, setCount] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    if (!packId.trim()) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        if (file.size > maxBytes) continue;
        const base64 = await readBase64(file);
        await run("POST", "/api/publish/covers", { packId: packId.trim(), fileName: file.name, data: base64 }, { success: t("已上传", "Uploaded"), label: `upload ${file.name}` });
      }
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function compose() {
    if (!headline.trim()) return;
    // The compose answers with a picture, so it is fetched directly rather than through the JSON action.
    const me = await fetch("/api/admin/me", { credentials: "same-origin" }).then((r) => r.json() as Promise<{ csrf: string }>);
    const res = await fetch("/api/publish/covers/compose", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-csrf-token": me.csrf },
      body: JSON.stringify({ kind, assetId: selected, headline: headline.trim(), scene: scene.trim() || null, count: count.trim() || null }),
    });
    if (!res.ok) return;
    const blob = await res.blob();
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(blob);
    });
  }

  const size = sizes[kind];

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pt-8">
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-ui-heading-lg-sm font-semibold tracking-tight text-ink sm:text-ui-heading-lg">{t("封面素材", "Cover assets")}</h1>
          <p className="mt-1 text-ui-label-lg leading-relaxed text-ink-3">{t("上传真实模板预览图，再在它上面合成封面。封面必须让读者看到模板实际的样子。", "Upload real template previews, then compose a cover on one. A cover has to show what the template really looks like.")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-ui-caption-lg text-ink-3">
          <span className="rounded-full bg-surface px-2.5 py-1 ring-1 ring-line">{t("单张上限", "Max size")}: {Math.round(maxBytes / 1024 / 1024)} MB</span>
          <span className="rounded-full bg-surface px-2.5 py-1 ring-1 ring-line">PNG / JPG</span>
        </div>
      </header>

      <section className="mb-6 rounded-panel bg-surface p-4 ring-1 ring-line">
        <h2 className="mb-3 text-ui-label-lg font-medium text-ink">{t("上传预览图", "Upload a preview")}</h2>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-ui-caption text-ink-3">{t("模板包标识", "Pack id")}</span>
            <input
              value={packId}
              onChange={(e) => setPackId(e.target.value)}
              placeholder={t("例如 ppt-shuzhi-2026", "e.g. ppt-shuzhi-2026")}
              className="rounded-control bg-surface-2 px-3 py-2 text-ui-label text-ink ring-1 ring-line outline-none focus:ring-accent"
            />
          </label>
          <label className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-ui-caption text-ink-3">{t("选择图片（可多选）", "Pick images (multiple allowed)")}</span>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg"
              multiple
              disabled={!packId.trim() || uploading || busy}
              onChange={(e) => void upload(e.target.files)}
              className="rounded-control bg-surface-2 px-3 py-2 text-ui-label text-ink-2 ring-1 ring-line file:mr-3 file:rounded-control file:border-0 file:bg-surface file:px-3 file:py-1 file:text-ui-caption file:text-ink disabled:opacity-50"
            />
          </label>
        </div>
        <p className="mt-2 text-ui-caption text-ink-4">{t("先填模板包标识再选图。图片会校验真实格式与尺寸，不合格的会被拒绝。", "Fill in the pack id before picking files. Each image is decoded and checked; bad ones are refused.")}</p>
      </section>

      <section className="mb-6 rounded-panel bg-surface p-4 ring-1 ring-line">
        <h2 className="mb-3 text-ui-label-lg font-medium text-ink">{t("合成封面", "Compose a cover")}</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1">
            <span className="text-ui-caption text-ink-3">{t("平台", "Platform")}</span>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as "gzh" | "xhs")}
              className="rounded-control bg-surface-2 px-3 py-2 text-ui-label text-ink ring-1 ring-line outline-none focus:ring-accent"
            >
              {Object.keys(sizes).map((k) => <option key={k} value={k}>{zh(KIND_LABEL[k] ?? k)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-ui-caption text-ink-3">{t("封面大字", "Headline")}</span>
            <input
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              maxLength={40}
              placeholder={t("述职答辩 PPT 模板", "Year-end review deck")}
              className="rounded-control bg-surface-2 px-3 py-2 text-ui-label text-ink ring-1 ring-line outline-none focus:ring-accent"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-ui-caption text-ink-3">{t("场景词", "Scene")}</span>
            <input
              value={scene}
              onChange={(e) => setScene(e.target.value)}
              maxLength={8}
              placeholder={t("述职", "Review")}
              className="rounded-control bg-surface-2 px-3 py-2 text-ui-label text-ink ring-1 ring-line outline-none focus:ring-accent"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-ui-caption text-ink-3">{t("数量", "Count")}</span>
            <input
              value={count}
              onChange={(e) => setCount(e.target.value)}
              maxLength={10}
              placeholder={t("20 套", "20 sets")}
              className="rounded-control bg-surface-2 px-3 py-2 text-ui-label text-ink ring-1 ring-line outline-none focus:ring-accent"
            />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void compose()}
            disabled={!headline.trim() || busy}
            className="rounded-control bg-accent px-3 py-2 text-ui-label font-medium text-on-accent disabled:opacity-50"
          >
            {t("合成预览", "Compose")}
          </button>
          <span className="text-ui-caption text-ink-4">
            {t("底图", "Background")}: {selected ? zh(selected) : t("未选（纯深色底）", "none (plain dark)")} · {size.width}×{size.height}
          </span>
        </div>
        {preview ? (
          <div className="mt-4">
            <img src={preview} alt={t("封面预览", "Cover preview")} className="max-w-full rounded-control ring-1 ring-line" style={{ maxHeight: 420 }} />
          </div>
        ) : null}
      </section>

      <section className="rounded-panel bg-surface ring-1 ring-line">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-ui-label-lg font-medium text-ink">{t("已上传素材", "Uploaded assets")}</h2>
          <span className="text-ui-caption text-ink-3">{assets.length}</span>
        </div>
        {assets.length === 0 ? (
          <div className="px-4 py-10 text-center text-ui-label text-ink-4">{t("还没有素材", "No assets yet")}</div>
        ) : (
          <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            {assets.map((asset) => (
              <div key={asset.id} className={`overflow-hidden rounded-control ring-1 ${selected === asset.id ? "ring-accent" : "ring-line"}`}>
                <img src={`/api/publish/covers/${asset.id}/file`} alt={zh(asset.file_name)} className="aspect-[3/4] w-full bg-surface-2 object-cover" />
                <div className="p-2.5">
                  <div className="truncate text-ui-caption text-ink">{zh(asset.file_name)}</div>
                  <div className="mt-0.5 text-ui-caption-md text-ink-4">{zh(asset.pack_id)} · {asset.width}×{asset.height} · {Math.round(asset.bytes / 1024)} KB</div>
                  <div className="mt-1 text-ui-caption-md text-ink-4">{beijingStamp(asset.created_at)}</div>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSelected(selected === asset.id ? null : asset.id)}
                      className="rounded-control bg-surface-2 px-2 py-1 text-ui-caption text-ink ring-1 ring-line"
                    >
                      {selected === asset.id ? t("取消选用", "Unselect") : t("选为底图", "Use as background")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void run("DELETE", `/api/publish/covers/${asset.id}`, undefined, { success: t("已删除", "Deleted"), label: `delete ${asset.id}` })}
                      disabled={busy}
                      className="rounded-control bg-surface-2 px-2 py-1 text-ui-caption text-hot ring-1 ring-line disabled:opacity-50"
                    >
                      {t("删除", "Delete")}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
