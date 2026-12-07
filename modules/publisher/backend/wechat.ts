// WeChat Official Account adapter. Ends at draft/add: this never calls freepublish (personal accounts
// cannot). A draft is created once per job id; the id is sent as a client-defined id in the article's
// digest so a retry cannot silently create a second draft. All credentials are read from the
// `integrations` group, never from the request.
import { credential } from "@aihot/backend/config";

export interface WechatConfig {
  appId: string;
  appSecret: string;
  baseUrl: string;
}

export interface DraftInput {
  title: string;
  markdown: string;
  digest?: string;
}

export interface DraftResult {
  mediaId: string;
}

/** A tiny valid PNG (1x1 transparent) used as the required cover. Real covers are replaced by the UI later. */
const COVER_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);

function config(): WechatConfig | null {
  const appId = credential("integrations", "WECHAT_APPID");
  const appSecret = credential("integrations", "WECHAT_APPSECRET");
  if (!appId || !appSecret) return null;
  return {
    appId, appSecret,
    baseUrl: (process.env.WECHAT_API_BASE || "https://api.weixin.qq.com").replace(/\/$/, ""),
  };
}

export function isWechatConfigured(): boolean {
  return config() !== null;
}

async function call(cfg: WechatConfig, path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch(`${cfg.baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let json: Record<string, unknown>;
  try { json = JSON.parse(text) as Record<string, unknown>; }
  catch { throw new Error(`wechat ${path}: non-JSON response (${res.status})`); }
  const code = Number(json.errcode ?? 0);
  if (code !== 0) throw new Error(`wechat ${path}: errcode=${code} ${String(json.errmsg ?? "").slice(0, 200)}`);
  return json;
}

/** Markdown → inline-style HTML. WeChat strips <style>/class, so every tag carries its own style. */
export function markdownToWechatHtml(markdown: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s: string) => esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>");
  const out: string[] = [];
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line === "---") out.push(`<hr style="border:0;border-top:1px solid #dfe4e1;margin:24px 0;">`);
    else if (line.startsWith("# ")) out.push(`<h1 style="font-size:22px;font-weight:600;margin:24px 0 12px;color:#202a30;">${inline(line.slice(2))}</h1>`);
    else if (line.startsWith("## ")) out.push(`<h2 style="font-size:18px;font-weight:600;margin:20px 0 10px;color:#202a30;">${inline(line.slice(3))}</h2>`);
    else if (line.startsWith("### ")) out.push(`<h3 style="font-size:16px;font-weight:600;margin:16px 0 8px;color:#202a30;">${inline(line.slice(4))}</h3>`);
    else if (/^[-*] /.test(line)) out.push(`<p style="margin:6px 0;padding-left:14px;color:#303c42;">• ${inline(line.slice(2))}</p>`);
    else out.push(`<p style="margin:12px 0;line-height:1.85;color:#303c42;">${inline(line)}</p>`);
  }
  return out.join("");
}

/**
 * Create one draft. `idempotencyKey` is folded into the digest so an operator can find and remove a
 * duplicate if a crash happened between the API call and the local status write.
 */
export async function createDraft(input: DraftInput, idempotencyKey: string): Promise<DraftResult> {
  const cfg = config();
  if (!cfg) throw new Error("公众号凭证未配置（WECHAT_APPID / WECHAT_APPSECRET）");

  const tokenRes = await call(cfg, `/cgi-bin/stable_token`, {
    grant_type: "client_credential", appid: cfg.appId, secret: cfg.appSecret, force_refresh: false,
  });
  const token = String(tokenRes.access_token ?? "");
  if (!token) throw new Error("公众号 access_token 为空");

  const coverRes = await fetch(`${cfg.baseUrl}/cgi-bin/material/add_material?access_token=${encodeURIComponent(token)}&type=image`, {
    method: "POST",
    body: (() => {
      const form = new FormData();
      form.append("media", new Blob([COVER_PNG], { type: "image/png" }), "cover.png");
      return form;
    })(),
    signal: AbortSignal.timeout(30_000),
  });
  const coverText = await coverRes.text();
  let cover: Record<string, unknown>;
  try { cover = JSON.parse(coverText) as Record<string, unknown>; }
  catch { throw new Error("公众号封面上传返回非 JSON"); }
  if (Number(cover.errcode ?? 0) !== 0) throw new Error(`公众号封面上传失败 errcode=${String(cover.errcode)}`);
  const thumbMediaId = String(cover.media_id ?? "");
  if (!thumbMediaId) throw new Error("公众号封面 media_id 为空");

  const title = input.title.slice(0, 32);
  const digest = `${input.digest ?? ""} [${idempotencyKey}]`.slice(0, 120);
  const draft = await call(cfg, `/cgi-bin/draft/add?access_token=${encodeURIComponent(token)}`, {
    articles: [{
      article_type: "news", title,
      content: markdownToWechatHtml(input.markdown),
      digest, thumb_media_id: thumbMediaId,
      need_open_comment: 0, only_fans_can_comment: 0,
    }],
  });
  const mediaId = String(draft.media_id ?? "");
  if (!mediaId) throw new Error("公众号草稿 media_id 为空");
  return { mediaId };
}
