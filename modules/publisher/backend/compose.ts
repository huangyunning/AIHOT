// Composed covers: a real template preview as the background, the pack's own words laid over it.
// satori sets the text with the engine's Noto Sans SC (same fonts and rasteriser as the site's share
// images), so nothing here depends on system fonts. The background is the uploaded asset, so what the
// reader sees on the cover is a template that really exists.
import sharp from "sharp";
import { h, renderPng, clamp, ems, type Node } from "@aihot/backend/media/og";
import { readCoverBytes } from "./covers.ts";

export type CoverKind = "gzh" | "xhs";

/** Each platform's cover shape. WeChat's 2.35:1 is the subscription list and share card; Xiaohongshu's 3:4 is the feed. */
export const COVER_SIZES: Record<CoverKind, { width: number; height: number }> = {
  gzh: { width: 900, height: 383 },
  xhs: { width: 1080, height: 1440 },
};

/** WeChat refuses a cover over 1 MB (personal accounts), so the PNG is re-encoded until it fits. */
const WECHAT_MAX_BYTES = 1024 * 1024;

export interface CoverText {
  /** The big line the prompt produced for the cover (封面大字). */
  headline: string;
  /** The scene word (述职 / 汇报 / 答辩) shown as a tag. */
  scene?: string | null;
  /** How many templates the pack holds, shown as a count. */
  count?: string | null;
}

/** Bump when the layout changes, so covers composed before are composed again. */
export const COVER_TEMPLATE_VERSION = "cover-2026-12-07.2";

/** The background scaled to cover the frame, cropped from the centre, as a data URI satori can lay out. */
async function background(assetId: string, size: { width: number; height: number }): Promise<string | null> {
  const asset = await readCoverBytes(assetId);
  if (!asset) return null;
  const fitted = await sharp(asset.body)
    .resize(size.width, size.height, { fit: "cover", position: "centre" })
    .jpeg({ quality: 88 })
    .toBuffer();
  return `data:image/jpeg;base64,${fitted.toString("base64")}`;
}

/**
 * A veil over the picture so white type stays readable on any template, light or dark. It only
 * darkens the lower part where the words sit: the template itself is what the reader came to see, so
 * the top of the picture is left as it is.
 */
function scrim(size: { width: number; height: number }): Node {
  return h("div", {
    position: "absolute", top: 0, left: 0, width: size.width, height: size.height,
    backgroundImage: "linear-gradient(180deg, rgba(8,12,14,0) 0%, rgba(8,12,14,0) 42%, rgba(8,12,14,0.55) 68%, rgba(8,12,14,0.88) 100%)",
  });
}

function tag(text: string, size: number): Node {
  return h("div", {
    display: "flex", alignItems: "center", alignSelf: "flex-start",
    padding: `${Math.round(size * 0.28)}px ${Math.round(size * 0.6)}px`,
    borderRadius: 999, backgroundColor: "#2ce2e8", color: "#06282b",
    fontSize: size, fontWeight: 700, letterSpacing: 1,
  }, text);
}

/**
 * The headline's lines. satori breaks greedily, which leaves a lone character on the last line of a
 * tall cover ("…模" / "板"). Breaking at the middle instead keeps both lines worth reading; a break
 * at a space is preferred, and a line still wider than the frame is left to satori.
 */
function headlineLines(text: string, room: number, maxLines: number): string[] {
  const chars = [...text];
  if (maxLines < 2 || ems(text) <= room) return [text];
  const target = ems(text) / 2;
  let best = -1;
  let bestGap = Infinity;
  let width = 0;
  for (let i = 0; i < chars.length - 1; i++) {
    width += ems(chars[i]!);
    const gap = Math.abs(width - target);
    // A space before the break is a natural place to break; weight it as if it were closer.
    const natural = chars[i] === " " ? gap * 0.5 : gap;
    if (natural < bestGap) { bestGap = natural; best = i + 1; }
  }
  if (best <= 0) return [text];
  const head = chars.slice(0, best).join("").trim();
  const tail = chars.slice(best).join("").trim();
  if (!head || !tail) return [text];
  return [head, tail];
}

function tree(size: { width: number; height: number }, bg: string | null, text: CoverText, wide: boolean): Node {
  const pad = Math.round(size.width * (wide ? 0.06 : 0.08));
  const headlineSize = wide ? Math.round(size.height * 0.17) : Math.round(size.width * 0.105);
  const headline = clamp(text.headline, wide ? 26 : 22);
  const room = (size.width - pad * 2) / headlineSize;
  const lines = headlineLines(headline, room, wide ? 1 : 2);
  return h(
    "div",
    {
      position: "relative", display: "flex", flexDirection: "column", justifyContent: "flex-end",
      width: size.width, height: size.height, padding: pad, fontFamily: "Noto Sans SC", color: "#ffffff",
      backgroundColor: "#0a1012",
    },
    [
      bg ? h("img", { position: "absolute", top: 0, left: 0, width: size.width, height: size.height }, undefined, { src: bg }) : null,
      scrim(size),
      h("div", { position: "relative", display: "flex", flexDirection: "column", gap: Math.round(headlineSize * 0.45) }, [
        h("div", { display: "flex", gap: Math.round(headlineSize * 0.35), alignItems: "center" }, [
          text.scene ? tag(clamp(text.scene, 8), Math.round(headlineSize * 0.42)) : null,
          text.count ? tag(clamp(text.count, 10), Math.round(headlineSize * 0.42)) : null,
        ].filter(Boolean)),
        h("div", { display: "flex", flexDirection: "column", fontSize: headlineSize, fontWeight: 700, lineHeight: 1.22, letterSpacing: 1 },
          lines.map((line) => h("div", { display: "flex" }, line))),
      ]),
    ].filter(Boolean),
  );
}

/**
 * PNG bytes of a composed cover. Without the asset (missing row or file) the cover is still drawn, on
 * a plain dark ground, so a publish never fails for want of a picture.
 */
export async function composeCover(kind: CoverKind, assetId: string | null, text: CoverText): Promise<Buffer> {
  const size = COVER_SIZES[kind];
  const bg = assetId ? await background(assetId, size) : null;
  const png = await renderPng(
    `cover-${kind}-${COVER_TEMPLATE_VERSION}-${assetId ?? "none"}-${clamp(text.headline, 40)}-${text.scene ?? ""}-${text.count ?? ""}`,
    size,
    async () => tree(size, bg, text, kind === "gzh"),
  );
  if (kind !== "gzh" || png.byteLength <= WECHAT_MAX_BYTES) return png;
  // Re-encode at a lower quality until WeChat's limit is met; a cover with no room for detail is
  // still better than a rejected upload.
  for (const quality of [90, 80, 70, 60]) {
    const smaller = await sharp(png).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (smaller.byteLength <= WECHAT_MAX_BYTES) return smaller;
  }
  return sharp(png).jpeg({ quality: 50, mozjpeg: true }).toBuffer();
}
