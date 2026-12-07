// Publisher's HTTP sockets: schedules and reads for the admin page, plus a manual "mark published"
// that records the URL the operator copied from the platform. No route publishes to the public.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { sessionPrincipal } from "@aihot/backend/admin/auth";
import { audit } from "@aihot/backend/audit";
import { sql } from "@aihot/backend/db";
import { enqueueOn } from "@aihot/backend/jobs/queue";
import { submitQueue } from "./queues.ts";
import { createJob, getJob, listJobs, listAttempts, markPublished, type Platform } from "./store.ts";
import { isWechatConfigured } from "./wechat.ts";
import { CoverError, deleteCoverAsset, getCoverAsset, listCoverAssets, newCoverId, readCoverBytes, saveCoverAsset, MAX_BYTES } from "./covers.ts";
import { composeCover, COVER_SIZES, type CoverKind } from "./compose.ts";

const enabled = () => process.env.PUBLISH_SUBMIT_ENABLED === "true";

const CreateBody = z.object({
  id: z.string().min(1).max(120),
  taskId: z.string().min(1).max(120),
  artifactKind: z.enum(["gzh", "xhs"]),
  platform: z.enum(["gzh", "xhs", "shipinhao", "douyin"]),
  plannedAt: z.iso.datetime().optional(),
});
const PublishedBody = z.object({ url: z.string().max(2000).nullable().optional() });
/** An upload is base64 in a JSON body: the api has no multipart plugin, and 10 MB of body is room enough. */
const UploadBody = z.object({
  packId: z.string().min(1).max(120),
  fileName: z.string().min(1).max(200),
  /** base64, with or without a data: prefix. */
  data: z.string().min(1),
});
const ComposeBody = z.object({
  kind: z.enum(["gzh", "xhs"]),
  assetId: z.string().max(120).nullable().optional(),
  headline: z.string().min(1).max(60),
  scene: z.string().max(20).nullable().optional(),
  count: z.string().max(20).nullable().optional(),
});

function problem(req: FastifyRequest, reply: FastifyReply, status: number, code: string, detail: string) {
  return reply.code(status).type("application/problem+json").header("Cache-Control", "no-store")
    .send({ type: `/problems/${code.replace(/_/g, "-")}`, title: code, status, detail, code, requestId: req.id });
}

async function admin(req: FastifyRequest, reply: FastifyReply) {
  const principal = await sessionPrincipal(req.headers.cookie);
  if (!principal) { problem(req, reply, 401, "unauthorized", "Sign in to the admin first."); return null; }
  return principal;
}

function csrf(req: FastifyRequest, reply: FastifyReply, token: string): boolean {
  if (req.headers["x-csrf-token"] === token) return true;
  problem(req, reply, 403, "forbidden", "Missing or stale CSRF token.");
  return false;
}

export function registerPublisherRoutes(app: FastifyInstance) {
  app.get("/api/publish/jobs", async (req, reply) => {
    if (!await admin(req, reply)) return;
    return reply.header("Cache-Control", "no-store").send({
      jobs: await listJobs(),
      config: { gzh: isWechatConfigured() },
      enabled: enabled(),
    });
  });

  app.get("/api/publish/jobs/:id/attempts", async (req, reply) => {
    if (!await admin(req, reply)) return;
    const id = (req.params as Record<string, string>).id;
    if (!await getJob(id)) return problem(req, reply, 404, "not_found", "No such job.");
    return reply.header("Cache-Control", "no-store").send({ attempts: await listAttempts(id) });
  });

  // Schedule a draft. Creating the row and its queue job is one transaction.
  app.post("/api/publish/jobs", async (req, reply) => {
    const principal = await admin(req, reply);
    if (!principal || !csrf(req, reply, principal.csrf)) return;
    if (!enabled()) return problem(req, reply, 503, "publish_disabled", "Publishing is disabled (PUBLISH_SUBMIT_ENABLED).");
    const parsed = CreateBody.safeParse(req.body ?? {});
    if (!parsed.success) return problem(req, reply, 400, "invalid_request", parsed.error.issues.map((i) => i.message).join("; ").slice(0, 300));
    const b = parsed.data;
    if (await getJob(b.id)) return problem(req, reply, 409, "conflict", "Job id already exists.");
    // Cross-module check by SQL only: the artifact must exist.
    const [artifact] = await sql<Array<{ id: string }>>`
      SELECT id FROM studio_artifacts WHERE task_id = ${b.taskId} AND kind = ${b.artifactKind}`;
    if (!artifact) return problem(req, reply, 404, "not_found", "No such artifact for that task.");
    await sql.begin(async (tx) => {
      await createJob({ id: b.id, taskId: b.taskId, artifactKind: b.artifactKind, platform: b.platform as Platform, plannedAt: b.plannedAt ? new Date(b.plannedAt) : undefined }, tx);
      await enqueueOn(submitQueue, { jobId: b.id }, {}, tx);
    });
    await audit(principal.name, "publish.job.create", `job:${b.id}`, null, null, { platform: b.platform }, { requestId: req.id });
    return reply.header("Cache-Control", "no-store").send({ ok: true, id: b.id });
  });

  // Re-queue a failed job after the operator fixed the cause.
  app.post("/api/publish/jobs/:id/retry", async (req, reply) => {
    const principal = await admin(req, reply);
    if (!principal || !csrf(req, reply, principal.csrf)) return;
    if (!enabled()) return problem(req, reply, 503, "publish_disabled", "Publishing is disabled (PUBLISH_SUBMIT_ENABLED).");
    const id = (req.params as Record<string, string>).id;
    const job = await getJob(id);
    if (!job) return problem(req, reply, 404, "not_found", "No such job.");
    if (job.status !== "failed") return problem(req, reply, 409, "conflict", "Only failed jobs can be retried.");
    await sql`UPDATE publish_jobs SET status = 'queued', planned_at = now(), error = null, updated_at = now() WHERE id = ${id}`;
    await enqueueOn(submitQueue, { jobId: id });
    await audit(principal.name, "publish.job.retry", `job:${id}`, null, null, null, { requestId: req.id });
    return reply.header("Cache-Control", "no-store").send({ ok: true });
  });

  // Operator confirms the platform's final publish and records its URL.
  app.post("/api/publish/jobs/:id/published", async (req, reply) => {
    const principal = await admin(req, reply);
    if (!principal || !csrf(req, reply, principal.csrf)) return;
    const id = (req.params as Record<string, string>).id;
    const job = await getJob(id);
    if (!job) return problem(req, reply, 404, "not_found", "No such job.");
    if (job.status !== "manual_pending") return problem(req, reply, 409, "conflict", "Only drafted jobs can be marked published.");
    const parsed = PublishedBody.safeParse(req.body ?? {});
    if (!parsed.success) return problem(req, reply, 400, "invalid_request", parsed.error.issues.map((i) => i.message).join("; ").slice(0, 300));
    await markPublished(id, parsed.data.url ?? null);
    await audit(principal.name, "publish.job.published", `job:${id}`, null, null, { url: parsed.data.url ?? null }, { requestId: req.id });
    return reply.header("Cache-Control", "no-store").send({ ok: true });
  });

  // ---- Cover assets: real template previews the operator uploads, and the covers composed on them.

  app.get("/api/publish/covers", async (req, reply) => {
    if (!await admin(req, reply)) return;
    const packId = (req.query as Record<string, string | undefined>).packId;
    return reply.header("Cache-Control", "no-store").send({
      assets: await listCoverAssets(packId || undefined),
      sizes: COVER_SIZES,
      maxBytes: MAX_BYTES,
    });
  });

  /** The stored picture, for the admin page's thumbnails. */
  app.get("/api/publish/covers/:id/file", async (req, reply) => {
    if (!await admin(req, reply)) return;
    const file = await readCoverBytes((req.params as Record<string, string>).id);
    if (!file) return problem(req, reply, 404, "not_found", "No such cover asset.");
    return reply.header("Cache-Control", "private, max-age=3600").type(file.type).send(file.body);
  });

  app.post("/api/publish/covers", async (req, reply) => {
    const principal = await admin(req, reply);
    if (!principal || !csrf(req, reply, principal.csrf)) return;
    const parsed = UploadBody.safeParse(req.body ?? {});
    if (!parsed.success) return problem(req, reply, 400, "invalid_request", parsed.error.issues.map((i) => i.message).join("; ").slice(0, 300));
    const base64 = parsed.data.data.replace(/^data:[^,]*,/, "");
    const body = Buffer.from(base64, "base64");
    try {
      const asset = await saveCoverAsset({ id: newCoverId(), packId: parsed.data.packId, fileName: parsed.data.fileName, body });
      await audit(principal.name, "cover.asset.upload", `cover:${asset.id}`, null, null, { packId: asset.pack_id, bytes: asset.bytes }, { requestId: req.id });
      return reply.header("Cache-Control", "no-store").send({ ok: true, asset });
    } catch (error) {
      if (error instanceof CoverError) return problem(req, reply, 400, error.code, error.message);
      throw error;
    }
  });

  app.delete("/api/publish/covers/:id", async (req, reply) => {
    const principal = await admin(req, reply);
    if (!principal || !csrf(req, reply, principal.csrf)) return;
    const id = (req.params as Record<string, string>).id;
    if (!await deleteCoverAsset(id)) return problem(req, reply, 404, "not_found", "No such cover asset.");
    await audit(principal.name, "cover.asset.delete", `cover:${id}`, null, null, null, { requestId: req.id });
    return reply.header("Cache-Control", "no-store").send({ ok: true });
  });

  /** Compose a cover and return it as a picture; the page shows it and the operator saves what fits. */
  app.post("/api/publish/covers/compose", async (req, reply) => {
    const principal = await admin(req, reply);
    if (!principal || !csrf(req, reply, principal.csrf)) return;
    const parsed = ComposeBody.safeParse(req.body ?? {});
    if (!parsed.success) return problem(req, reply, 400, "invalid_request", parsed.error.issues.map((i) => i.message).join("; ").slice(0, 300));
    const b = parsed.data;
    if (b.assetId && !await getCoverAsset(b.assetId)) return problem(req, reply, 404, "not_found", "No such cover asset.");
    const png = await composeCover(b.kind as CoverKind, b.assetId ?? null, { headline: b.headline, scene: b.scene, count: b.count });
    await audit(principal.name, "cover.compose", `cover:${b.assetId ?? "none"}`, null, null, { kind: b.kind, bytes: png.byteLength }, { requestId: req.id });
    return reply.header("Cache-Control", "no-store").type("image/png").send(png);
  });
}
