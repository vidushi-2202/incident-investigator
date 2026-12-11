import { z } from "zod";
import { verifyProposal, rateLimit } from "@/lib/agent/guardrails";
import { connectMcp } from "@/lib/mcp/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ token: z.string().min(10).max(4000), decision: z.enum(["approve", "reject"]) });

/**
 * Human-in-the-loop gate. The agent cannot reach rollback_change; only this endpoint can,
 * and only with a signed, unexpired token that the server itself issued in the report step.
 * The browser can neither forge a different change id nor reuse a stale approval.
 */
export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`rb:${ip}`, 10).ok) return Response.json({ error: "Too many requests" }, { status: 429 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });

  const v = verifyProposal(parsed.data.token);
  if (!v.ok) return Response.json({ error: `Approval rejected: ${v.error}` }, { status: 400 });

  if (parsed.data.decision === "reject") {
    return Response.json({ status: "rejected", change_id: v.payload.changeId });
  }

  const mcp = await connectMcp(v.payload.scenarioId, { includeActions: true });
  try {
    const res = await mcp.callTool("rollback_change", { change_id: v.payload.changeId, reason: v.payload.reason });
    if (res.isError) return Response.json({ error: res.text }, { status: 500 });
    return Response.json(JSON.parse(res.text));
  } finally {
    await mcp.close().catch(() => {});
  }
}
