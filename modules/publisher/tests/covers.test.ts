// Cover assets and composed covers: the upload is validated by decoding it, and a composed cover has
// each platform's shape and stays under WeChat's 1 MB limit.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { closeDb, sql } from "@aihot/backend/db";
import { stopBoss } from "@aihot/backend/jobs/queue";
import { CoverError, deleteCoverAsset, getCoverAsset, listCoverAssets, newCoverId, readCoverBytes, saveCoverAsset, MAX_BYTES } from "../backend/covers.ts";
import { composeCover, COVER_SIZES } from "../backend/compose.ts";

before(async () => {
  await sql`DELETE FROM cover_assets WHERE pack_id LIKE 'test-%'`;
});

after(async () => {
  await sql`DELETE FROM cover_assets WHERE pack_id LIKE 'test-%'`;
  await stopBoss();
  await closeDb();
});

/** A picture with real content, so a crop is visible. */
async function picture(width = 1600, height = 1200): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: "#1f6f8b" } })
    .composite([{ input: Buffer.from(`<svg width="${width}" height="${height}"><rect x="60" y="60" width="${width - 120}" height="180" fill="#ffffff"/></svg>`), top: 0, left: 0 }])
    .png()
    .toBuffer();
}

test("an upload is decoded, kept on disk and listed", async () => {
  const id = newCoverId();
  const asset = await saveCoverAsset({ id, packId: "test-pack", fileName: "述职 01.png", body: await picture() });
  assert.equal(asset.width, 1600);
  assert.equal(asset.height, 1200);
  // The stored name is sanitised: no spaces, no path separators.
  assert.equal(asset.file_name, "述职_01.png");

  const stored = await readCoverBytes(id);
  assert.ok(stored, "the file is on disk");
  assert.equal(stored.type, "image/png");

  const listed = await listCoverAssets("test-pack");
  assert.ok(listed.some((a) => a.id === id));
  assert.equal(await deleteCoverAsset(id), true);
  assert.equal(await getCoverAsset(id), null);
  assert.equal(await readCoverBytes(id), null, "the file is gone with the row");
});

test("a file that is not a usable image is refused", async () => {
  const cases: Array<[string, Buffer, string]> = [
    ["empty", Buffer.alloc(0), "empty"],
    ["not an image", Buffer.from("this is not a picture at all"), "not_an_image"],
    ["too large", Buffer.alloc(MAX_BYTES + 1), "too_large"],
    ["too small", await sharp({ create: { width: 50, height: 50, channels: 3, background: "#fff" } }).png().toBuffer(), "too_small"],
  ];
  for (const [label, body, code] of cases) {
    await assert.rejects(
      () => saveCoverAsset({ id: newCoverId(), packId: "test-bad", fileName: "x.png", body }),
      (error: unknown) => error instanceof CoverError && error.code === code,
      label,
    );
  }
});

test("a composed cover has each platform's shape and stays under WeChat's limit", async () => {
  const id = newCoverId();
  await saveCoverAsset({ id, packId: "test-compose", fileName: "bg.png", body: await picture() });

  const gzh = await composeCover("gzh", id, { headline: "述职答辩 PPT 模板", scene: "述职", count: "20 套" });
  const gzhMeta = await sharp(gzh).metadata();
  assert.equal(gzhMeta.width, COVER_SIZES.gzh.width);
  assert.equal(gzhMeta.height, COVER_SIZES.gzh.height);
  assert.ok(gzh.byteLength < 1024 * 1024, `WeChat cover is ${gzh.byteLength} bytes`);

  const xhs = await composeCover("xhs", id, { headline: "年终总结 PPT 模板", scene: "汇报", count: "20 套" });
  const xhsMeta = await sharp(xhs).metadata();
  assert.equal(xhsMeta.width, COVER_SIZES.xhs.width);
  assert.equal(xhsMeta.height, COVER_SIZES.xhs.height);

  // A missing asset still yields a cover, so a publish never fails for want of a picture.
  const plain = await composeCover("gzh", null, { headline: "没有底图", scene: null, count: null });
  assert.equal((await sharp(plain).metadata()).width, COVER_SIZES.gzh.width);

  await deleteCoverAsset(id);
});
