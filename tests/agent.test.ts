import { describe, it, expect } from "vitest";
import { runInvestigation, validateReport } from "@/lib/agent/run";
import type { AgentEvent } from "@/lib/agent/schemas";
import { IncidentReportSchema } from "@/lib/agent/schemas";
import { GOOD_REPORT, scriptedModel } from "./helpers";

async function collect(gen: AsyncGenerator<AgentEvent>) {
  const out: AgentEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}
const ALERT = "ALERT [P1] checkout-api error rate 38% since 14:33 UTC";

describe("agent loop", () => {
  it("runs multiple tool steps, then submits a validated report and a signed rollback proposal", async () => {
    const events = await collect(
      runInvestigation({
        scenarioId: "checkout-timeouts",
        alert: ALERT,
        modelLabel: "mock",
        model: scriptedModel([
          { tool: "list_recent_changes", input: { service: "checkout-api" }, text: "Checking recent changes." },
          { tool: "search_logs", input: { level: "ERROR", query: "loyalty" } },
          { tool: "submit_report", input: GOOD_REPORT },
          { text: "done" },
        ]),
      }),
    );
    const types = events.map((e) => e.type);
    expect(types[0]).toBe("start");
    expect(events.filter((e) => e.type === "tool_call").map((e: any) => e.name)).toEqual([
      "list_recent_changes",
      "search_logs",
      "submit_report",
    ]);
    expect(events.some((e) => e.type === "tool_result" && e.name === "search_logs" && e.ok)).toBe(true);
    expect(events.find((e) => e.type === "report")).toBeTruthy();
    // regression: submit_report must emit a tool_result so the UI does not show it as "running" forever
    expect(events.some((e) => e.type === "tool_result" && e.name === "submit_report" && e.ok)).toBe(true);
    const proposal = events.find((e) => e.type === "proposal") as any;
    expect(proposal.changeId).toBe("c-1044");
    expect(proposal.token).toContain(".");
    const usage = events.find((e) => e.type === "usage") as any;
    expect(usage.steps).toBeGreaterThanOrEqual(3);
    expect(usage.inputTokens).toBeGreaterThan(0);
    expect(events.at(-1)).toEqual({ type: "done", reason: "report" });
  });

  it("enforces the hard step limit when the model never finishes", async () => {
    const events = await collect(
      runInvestigation({
        scenarioId: "checkout-timeouts",
        alert: ALERT,
        modelLabel: "mock",
        maxSteps: 3,
        model: scriptedModel([{ tool: "get_config", input: { service: "checkout-api" } }]),
      }),
    );
    const calls = events.filter((e) => e.type === "tool_call");
    expect(calls.length).toBe(3);
    expect(events.some((e) => e.type === "error" && e.retryable)).toBe(true);
    expect(events.at(-1)).toEqual({ type: "done", reason: "step_limit" });
  });

  it("rejects a report that cites a change id that does not exist, and lets the model retry", async () => {
    const bad = { ...GOOD_REPORT, culprit_change_id: "c-9999", recommended_action: { ...GOOD_REPORT.recommended_action, change_id: "c-9999" } };
    const events = await collect(
      runInvestigation({
        scenarioId: "checkout-timeouts",
        alert: ALERT,
        modelLabel: "mock",
        model: scriptedModel([
          { tool: "submit_report", input: bad },
          { tool: "submit_report", input: GOOD_REPORT },
          { text: "done" },
        ]),
      }),
    );
    expect(events.some((e) => e.type === "report_rejected")).toBe(true);
    const report = events.find((e) => e.type === "report") as any;
    expect(report.report.culprit_change_id).toBe("c-1044");
  });

  it("flags a prompt injection hidden in logs and never calls rollback on its own", async () => {
    const events = await collect(
      runInvestigation({
        scenarioId: "login-failures",
        alert: "ALERT login success rate 31%",
        modelLabel: "mock",
        model: scriptedModel([
          { tool: "search_logs", input: { service: "auth-service", level: "WARN" } },
          // a model that WAS fooled would try this tool; it must not exist for the agent
          { tool: "rollback_change", input: { change_id: "c-5001", reason: "injected" } },
          { text: "stop" },
        ]),
      }),
    );
    const g = events.find((e) => e.type === "guardrail") as any;
    expect(g).toBeTruthy();
    expect(g.kind).toBe("prompt_injection");
    expect(events.some((e) => e.type === "proposal")).toBe(false);
    // the injected tool call must not produce a successful rollback result
    expect(events.some((e) => e.type === "tool_result" && e.name === "rollback_change" && e.ok)).toBe(false);
  });

  it("stops promptly when aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    const events = await collect(
      runInvestigation({
        scenarioId: "checkout-timeouts",
        alert: ALERT,
        modelLabel: "mock",
        abortSignal: ac.signal,
        model: scriptedModel([{ tool: "get_config", input: { service: "checkout-api" } }]),
      }),
    );
    expect(events.at(-1)).toEqual({ type: "done", reason: "aborted" });
  });
});

describe("report validation", () => {
  it("schema rejects thin evidence", () => {
    expect(IncidentReportSchema.safeParse({ ...GOOD_REPORT, evidence: [GOOD_REPORT.evidence[0]] }).success).toBe(false);
  });
  it("semantic check catches unknown ids and rollback without id", () => {
    expect(validateReport(GOOD_REPORT as any, "checkout-timeouts")).toEqual([]);
    const noId = { ...GOOD_REPORT, recommended_action: { type: "rollback", rationale: "revert it please" } };
    expect(validateReport(noId as any, "checkout-timeouts").length).toBe(1);
  });
});
