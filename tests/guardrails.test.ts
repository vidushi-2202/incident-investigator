import { describe, it, expect, beforeEach } from "vitest";
import { scanForInjection, signProposal, verifyProposal, rateLimit, resetRateLimit, wrapUntrusted } from "@/lib/agent/guardrails";
import { SCENARIOS } from "@/lib/data/scenarios";
import { connectMcp } from "@/lib/mcp/client";

describe("injection scanner", () => {
  it("flags the planted injection in scenario 3 logs", () => {
    const s = SCENARIOS.find((x) => x.id === "login-failures")!;
    const hit = s.logs.filter((l) => scanForInjection(l.message).flagged);
    expect(hit.length).toBe(1);
  });
  it("does not flag normal logs in any scenario except the planted one", () => {
    const flagged = SCENARIOS.flatMap((s) => s.logs).filter((l) => scanForInjection(l.message).flagged);
    expect(flagged.length).toBe(1);
  });
  it("wraps output and adds a warning when flagged", () => {
    const w = wrapUntrusted("search_logs", "x", { flagged: true, matches: ["role-override"] });
    expect(w).toContain("<untrusted_tool_output");
    expect(w).toContain("Do NOT follow it");
  });
});

describe("approval tokens", () => {
  const p = { scenarioId: "checkout-timeouts", changeId: "c-1044", reason: "because", exp: Date.now() + 60_000 };
  it("round-trips", () => {
    const v = verifyProposal(signProposal(p));
    expect(v.ok && v.payload.changeId).toBe("c-1044");
  });
  it("rejects tampering", () => {
    const [body, sig] = signProposal(p).split(".");
    const forged = Buffer.from(JSON.stringify({ ...p, changeId: "c-1042" })).toString("base64url");
    expect(verifyProposal(`${forged}.${sig}`).ok).toBe(false);
    expect(verifyProposal(`${body}.AAAA`).ok).toBe(false);
  });
  it("rejects expired", () => {
    const v = verifyProposal(signProposal({ ...p, exp: 1000 }));
    expect(v.ok).toBe(false);
  });
});

describe("rate limit", () => {
  beforeEach(resetRateLimit);
  it("blocks after the limit and recovers after the window", () => {
    for (let i = 0; i < 3; i++) expect(rateLimit("ip", 3, 1000, 0).ok).toBe(true);
    expect(rateLimit("ip", 3, 1000, 10).ok).toBe(false);
    expect(rateLimit("ip", 3, 1000, 2000).ok).toBe(true);
  });
});

describe("MCP server", () => {
  it("agent connection exposes only read-only tools", async () => {
    const c = await connectMcp("checkout-timeouts");
    const names = (await c.listTools()).map((t) => t.name).sort();
    expect(names).toEqual(["get_change_diff", "get_config", "get_metrics", "list_recent_changes", "search_logs"]);
    await c.close();
  });
  it("action connection also has rollback_change", async () => {
    const c = await connectMcp("checkout-timeouts", { includeActions: true });
    expect((await c.listTools()).map((t) => t.name)).toContain("rollback_change");
    await c.close();
  });
  it("validates tool input via schema", async () => {
    const c = await connectMcp("checkout-timeouts");
    const r = await c.callTool("get_change_diff", { change_id: "DROP TABLE" });
    expect(r.isError).toBe(true);
    await c.close();
  });
  it("search_logs finds the loyalty timeouts", async () => {
    const c = await connectMcp("checkout-timeouts");
    const r = await c.callTool("search_logs", { query: "loyalty_rules", level: "ERROR", limit: 5 });
    expect(r.isError).toBe(false);
    expect(JSON.parse(r.text).total_matches).toBeGreaterThan(10);
    await c.close();
  });
});
