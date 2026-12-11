import { InvestigateRequestSchema, type AgentEvent } from "@/lib/agent/schemas";
import { runInvestigation } from "@/lib/agent/run";
import { getModel } from "@/lib/agent/model";
import { rateLimit } from "@/lib/agent/guardrails";
import { getScenario } from "@/lib/data/scenarios";
import { flushTraces } from "@/lib/tracing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const enc = new TextEncoder();
const line = (e: AgentEvent) => enc.encode(JSON.stringify(e) + "\n");

/**
 * POST /api/investigate  ->  newline-delimited JSON stream of AgentEvents.
 * The request's AbortSignal (fired when the browser's Stop button aborts the fetch) is forwarded
 * to the model call and tools, so Stop really stops the spend.
 */
export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const rl = rateLimit(ip, Number(process.env.RATE_LIMIT_PER_MINUTE ?? 6));
  if (!rl.ok) {
    return Response.json({ error: `Too many requests. Try again in ${rl.retryAfterS}s.` }, { status: 429, headers: { "Retry-After": String(rl.retryAfterS) } });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Body must be valid JSON" }, { status: 400 });
  }
  const parsed = InvestigateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.message).join("; ") }, { status: 400 });
  }
  const { scenarioId, alert } = parsed.data;
  if (!getScenario(scenarioId)) return Response.json({ error: `Unknown scenario '${scenarioId}'` }, { status: 400 });

  let model: ReturnType<typeof getModel>;
  try {
    model = getModel();
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const ev of runInvestigation({
          scenarioId,
          alert,
          model: model.model,
          modelLabel: model.label,
          abortSignal: req.signal,
        })) {
          controller.enqueue(line(ev));
        }
      } catch (e) {
        controller.enqueue(line({ type: "error", message: `Unexpected server error: ${(e as Error).message}`, retryable: true }));
        controller.enqueue(line({ type: "done", reason: "error" }));
      } finally {
        await flushTraces();
        try {
          controller.close();
        } catch {
          /* client already disconnected */
        }
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
