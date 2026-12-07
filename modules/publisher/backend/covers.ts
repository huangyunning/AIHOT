// Cover assets: real template preview images the operator uploads, and the composed covers built on
// them. Files live under AIHOT_DATA_DIR/covers (never in the repo); the table records what each one is.
// The bytes are checked by decoding them, so a file that only claims to be a PNG is refused.
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp, { type Metadata } from "sharp";
import { config } from "@aihot/backend/config";
import { sql, type Db } from "@aihot/backend/db";

export type CoverSource = "manual" | "export";

export interface CoverAsset {
  id: string;
  pack_id: string;
  file_name: string;
  width: number;
  height: number;
  bytes: number;
  source: CoverSource;
  created_at: Date;
}

/** Only these two, and only as far as the decoder accepts them. */
const FORMATS = new Set(["png", "jpeg"]);
/** One preview image is plenty for a cover background; the body limit is 10 MB. */
export const MAX_BYTES = 5 * 1024 * 1024;

const COVERS_DIR = () => path.join(config.dataDir, "covers");

/** The stored file's name: the asset id and the format the decoder reported. No path separators. */
function storedName(id: string, format: string) {
  return `${id}.${format === "jpeg" ? "jpg" : "png"}`;
}

function safeFileName(name: string): string {
  const base = path.basename(name).replace(/[^\w.\-一-鿿]+/g, "_").slice(0, 80);
  return base || "cover.png";
}

export class CoverError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** Decode the bytes, keep them under covers/, and record the row. Throws CoverError on a bad image. */
export async function saveCoverAsset(input: {
  id: string; packId: string; fileName: string; body: Buffer; source?: CoverSource;
}, tx: Db = sql): Promise<CoverAsset> {
  if (input.body.byteLength === 0) throw new CoverError("empty", "Empty file.");
  if (input.body.byteLength > MAX_BYTES) throw new CoverError("too_large", `Image is larger than ${MAX_BYTES / 1024 / 1024} MB.`);

  let meta: Metadata;
  try {
    meta = await sharp(input.body).metadata();
  } catch {
    throw new CoverError("not_an_image", "The file is not a readable image.");
  }
  const format = meta.format ?? "";
  if (!FORMATS.has(format)) throw new CoverError("bad_format", "Only PNG and JPEG are accepted.");
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width < 200 || height < 200) throw new CoverError("too_small", "Image is smaller than 200×200.");
  if (width > 8000 || height > 8000) throw new CoverError("too_large", "Image is larger than 8000×8000.");

  await mkdir(COVERS_DIR(), { recursive: true });
  await writeFile(path.join(COVERS_DIR(), storedName(input.id, format)), input.body);

  const [row] = await tx<CoverAsset[]>`
    INSERT INTO cover_assets (id, pack_id, file_name, width, height, bytes, source)
    VALUES (${input.id}, ${input.packId}, ${safeFileName(input.fileName)}, ${width}, ${height}, ${input.body.byteLength}, ${input.source ?? "manual"})
    RETURNING id, pack_id, file_name, width, height, bytes, source, created_at`;
  return row!;
}

export async function listCoverAssets(packId?: string, limit = 200): Promise<CoverAsset[]> {
  return packId
    ? sql<CoverAsset[]>`
        SELECT id, pack_id, file_name, width, height, bytes, source, created_at FROM cover_assets
        WHERE pack_id = ${packId} ORDER BY created_at DESC LIMIT ${limit}`
    : sql<CoverAsset[]>`
        SELECT id, pack_id, file_name, width, height, bytes, source, created_at FROM cover_assets
        ORDER BY created_at DESC LIMIT ${limit}`;
}

export async function getCoverAsset(id: string): Promise<CoverAsset | null> {
  const [row] = await sql<CoverAsset[]>`
    SELECT id, pack_id, file_name, width, height, bytes, source, created_at FROM cover_assets WHERE id = ${id}`;
  return row ?? null;
}

/** An asset's bytes with its format, read from disk. Null when the row or the file is gone. */
export async function readCoverBytes(id: string): Promise<{ body: Buffer; type: string } | null> {
  const asset = await getCoverAsset(id);
  if (!asset) return null;
  for (const ext of ["png", "jpg"]) {
    try {
      const body = await readFile(path.join(COVERS_DIR(), `${id}.${ext}`));
      return { body, type: ext === "png" ? "image/png" : "image/jpeg" };
    } catch {
      // try the other extension
    }
  }
  return null;
}

/** Drop the row and the file. A file already gone is not an error. */
export async function deleteCoverAsset(id: string, tx: Db = sql): Promise<boolean> {
  const asset = await getCoverAsset(id);
  if (!asset) return false;
  await tx`DELETE FROM cover_assets WHERE id = ${id}`;
  for (const ext of ["png", "jpg"]) {
    await unlink(path.join(COVERS_DIR(), `${id}.${ext}`)).catch(() => undefined);
  }
  return true;
}

export function newCoverId() {
  return `cov_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
}
