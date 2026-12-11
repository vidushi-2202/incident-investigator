import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 20, text: 20, reasoning: undefined },
};

export type ScriptStep =
  | { text: string }
  | { tool: string; input: unknown; text?: string };

/** A deterministic fake LLM that plays back a script: one entry per model step. */
export function scriptedModel(script: ScriptStep[]) {
  let i = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const step = script[Math.min(i, script.length - 1)];
      i += 1;
      const chunks: any[] = [];
      if (step.text !== undefined && step.text) {
        chunks.push({ type: "text-start", id: `t${i}` }, { type: "text-delta", id: `t${i}`, delta: step.text }, { type: "text-end", id: `t${i}` });
      }
      if ("tool" in step) {
        chunks.push({ type: "tool-call", toolCallId: `call_${i}`, toolName: step.tool, input: JSON.stringify(step.input) });
      }
      chunks.push({
        type: "finish",
        finishReason: { unified: "tool" in step ? "tool-calls" : "stop", raw: undefined },
        usage,
      });
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
}

export const GOOD_REPORT = {
  summary: "Checkout failing with DB timeouts after the loyalty lookup deploy.",
  root_cause:
    "c-1044 added a per-item query on loyalty_rules which has no index on sku, causing sequential scans, statement timeouts and pool exhaustion.",
  culprit_change_id: "c-1044",
  confidence: 0.92,
  evidence: [
    { source: "logs", detail: "orders-db statement timeouts on SELECT FROM loyalty_rules starting 14:33, right after the 14:31 deploy" },
    { source: "change", detail: "c-1044 adds one query per cart item and notes the sku index is a follow-up" },
  ],
  ruled_out: [{ what: "cfg-221 payment timeout raise", why: "payment_latency_p95 stayed flat around 520ms" }],
  recommended_action: { type: "rollback", change_id: "c-1044", rationale: "Reverting removes the unindexed per-item query." },
  follow_ups: ["Add index on loyalty_rules(sku) before re-enabling"],
};
