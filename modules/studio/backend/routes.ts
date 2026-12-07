// Studio's HTTP sockets: admin page reads/writes (session + CSRF) and the browser extension's
// local ingest (token). The module owns these routes; the engine only calls server.ts's http hook.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { sessionPrincipal } from "@aihot/backend/admin/auth";
import { audit } from "@aihot/backend/audit";
import { sql } from "@aihot/backend/db";
import { enqueueOn } from "@aihot/backend/jobs/queue";
import { createQueue, reviewQueue } from "./queues.ts";
import { claimReviewJobs, createTask, getTask, listArtifacts, listTasks, putArtifact, putMetricSnapshot, finishReviewJob, createReviewJob, type ArtifactKind } from "./store.ts";

const enabled = () => process.env.STUDIO_ENABLED === "true";
const ingestToken = () => process.env.REVIEW_INGEST_TOKEN || "";

const CreateBody = z.object({
  id: z.string().min(1).max(120),
  topic: z.string().min(1).max(500),
  platforms: z.array(z.string().min(1).max(40)).min(1).max(8),
  style: z.string().min(1).max(80),
  note: z.string().max(1000).optional(),
});
const ArtifactBody = z.object({ kind: z.enum(["outline", "gzh", "xhs"]), content: z.string().min(1).max(200_000) });
const MetricBody = z.object({
  jobId: z.string().min(1).max(120),
  postId: z.string().min(1).max(200),
  platform: z.string().min(1).max(40),
  kind: z.string().min(1).max(40),
  metrics: z.record(z.string(), z.unknown()),
  capturedAt: z.iso.datetime().optional(),
});

function problem(req: FastifyRequest, reply: FastifyReply, status: number, code: string, detail: string) {
  return reply.code(status).type("application/problem+json").header("Cache-Control", "no-store")
    .send({ type: `/problems/${code.replace(/_/g, "-")}`, title: code, status, detail, code, requestId: req.id });
}

async function admin(req: FastifyRequest, reply: FastifyReply) {
  const principal = await sessionPrincipal(req.headers.cookie);
  if (!principal) {
    problem(req, reply, 401, "unauthorized", "Sign in to the admin first.");
    return null;
  }
  return principal;
}

function csrf(req: FastifyRequest, reply: FastifyReply, token: string): boolean {
  if (req.headers["x-csrf-token"] === token) return true;
  problem(req, reply, 403, "forbidden", "Missing or stale CSRF token.");
  return false;
}

/** Registered by server.ts's http hook, before the engine's v1 fallbacks. */
export function registerStudioRoutes(app: FastifyInstance) {
  // Admin page reads. Session only, no CSRF needed for GET.
  app.get("/api/studio/tasks", async (req, reply) => {
    if (!await admin(req, reply)) return;
    return reply.header("Cache-Control", "no-store").send({ tasks: await listTasks() });
  });
  app.get("/api/studio/tasks/:id/artifacts", async (req, reply) => {
    if (!await admin(req, reply)) return;
    const id = (req.params as Record<string, string>).id;
    const task = await getTask(id);
    if (!task) return problem(req, reply, 404, "not_found", "No such task.");
    return reply.header("Cache-Control", "no-store").send({ task, artifacts: await listArtifacts(id) });
  });

  // Task downlink: create the row and its queue job in one transaction.
  app.post("/api/studio/tasks", async (req, reply) => {
    const principal = await admin(req, reply);
    if (!principal || !csrf(req, reply, principal.csrf)) return;
    if (!enabled()) return problem(req, reply, 503, "studio_disabled", "Studio is disabled (STUDIO_ENABLED).");
    const parsed = CreateBody.safeParse(req.body ?? {});
    if (!parsed.success) return problem(req, reply, 400, "invalid_request", parsed.error.issues.map((i) => i.message).join("; ").slice(0, 300));
    const b = parsed.data;
    if (await getTask(b.id)) return problem(req, reply, 409, "conflict", "Task id already exists.");
    await sql.begin(async (tx) => {
      await createTask(b, tx);
      await enqueueOn(createQueue, { taskId: b.id, topic: b.topic, platforms: b.platforms, style: b.style, note: b.note }, {}, tx);
    });
    await audit(principal.name, "studio.task.create", `task:${b.id}`, null, null, { platforms: b.platforms }, { requestId: req.id });
    return reply.header("Cache-Control", "no-store").send({ ok: true, id: b.id });
  });

  // Artifact backfill from a generation run: replaces its own kind, idempotent.
  app.post("/api/studio/tasks/:id/artifacts", async (req, reply) => {
    const principal = await admin(req, reply);
    if (!principal || !csrf(req, reply, principal.csrf)) return;
    if (!enabled()) return problem(req, reply, 503, "studio_disabled", "Studio is disabled (STUDIO_ENABLED).");
    const id = (req.params as Record<string, string>).id;
    if (!await getTask(id)) return problem(req, reply, 404, "not_found", "No such task.");
    const parsed = ArtifactBody.safeParse(req.body ?? {});
    if (!parsed.success) return problem(req, reply, 400, "invalid_request", parsed.error.issues.map((i) => i.message).join("; ").slice(0, 300));
    await putArtifact(id, parsed.data.kind as ArtifactKind, parsed.data.content);
    await audit(principal.name, "studio.artifact.put", `task:${id}`, null, null, { kind: parsed.data.kind }, { requestId: req.id });
    return reply.header("Cache-Control", "no-store").send({ ok: true });
  });

  // Browser extension: claim due collection jobs. Token in a header, never a cookie.
  app.get("/api/studio/review/jobs", async (req, reply) => {
    const token = ingestToken();
    if (!token || req.headers["x-ingest-token"] !== token) return problem(req, reply, 401, "unauthorized", "Invalid ingest token.");
    if (!enabled()) return problem(req, reply, 503, "studio_disabled", "Studio is disabled (STUDIO_ENABLED).");
    const jobs = await claimReviewJobs();
    return reply.header("Cache-Control", "no-store").send({ jobs });
  });

  // Browser extension: post one page of collected metrics; closes its job in one transaction.
  app.post("/api/studio/review/metrics", async (req, reply) => {
    const token = ingestToken();
    if (!token || req.headers["x-ingest-token"] !== token) return problem(req, reply, 401, "unauthorized", "Invalid ingest token.");
    if (!enabled()) return problem(req, reply, 503, "studio_disabled", "Studio is disabled (STUDIO_ENABLED).");
    const parsed = MetricBody.safeParse(req.body ?? {});
    if (!parsed.success) return problem(req, reply, 400, "invalid_request", parsed.error.issues.map((i) => i.message).join("; ").slice(0, 300));
    const b = parsed.data;
    await sql.begin(async (tx) => {
      await putMetricSnapshot({ postId: b.postId, kind: b.kind, metrics: b.metrics, capturedAt: b.capturedAt ? new Date(b.capturedAt) : undefined }, tx);
      await finishReviewJob(b.jobId, "done", undefined, tx);
    });
    return reply.header("Cache-Control", "no-store").send({ ok: true });
  });

  // Schedule review jobs (worker hook can call this directly in a later step). Kept here so the API
  // and the worker share one definition of what a scheduled collection looks like.
  app.post("/api/studio/review/jobs", async (req, reply) => {
    const principal = await admin(req, reply);
    if (!principal || !csrf(req, reply, principal.csrf)) return;
    if (!enabled()) return problem(req, reply, 503, "studio_disabled", "Studio is disabled (STUDIO_ENABLED).");
    const b = z.object({
      id: z.string().min(1).max(120), postId: z.string().min(1).max(200),
      platform: z.string().min(1).max(40), kind: z.string().min(1).max(40), dueAt: z.iso.datetime(),
    }).safeParse(req.body ?? {});
    if (!b.success) return problem(req, reply, 400, "invalid_request", b.error.issues.map((i) => i.message).join("; ").slice(0, 300));
    await sql.begin(async (tx) => {
      await createReviewJob({ ...b.data, dueAt: new Date(b.data.dueAt) }, tx);
      await enqueueOn(reviewQueue, { jobId: b.data.id, postId: b.data.postId, platform: b.data.platform, kind: b.data.kind }, {}, tx);
    });
    return reply.header("Cache-Control", "no-store").send({ ok: true, id: b.data.id });
  });
}
