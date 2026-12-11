import { z } from "zod";

/** Structured output the agent MUST produce (validated with Zod, enforced via the submit_report tool). */
export const IncidentReportSchema = z.object({
  summary: z.string().min(10).max(800).describe("One or two sentences: what broke and the user impact"),
  root_cause: z.string().min(20).max(2000).describe("The mechanism: WHY it broke, not just what changed"),
  culprit_change_id: z.string().regex(/^[a-z]+-\d+$/i).describe("Id of the single change that caused the incident"),
  confidence: z.number().min(0).max(1).describe("0..1, how sure you are"),
  evidence: z
    .array(
      z.object({
        source: z.enum(["logs", "metrics", "change", "config"]),
        detail: z.string().min(5).max(800).describe("Concrete fact you observed, with numbers/timestamps"),
      }),
    )
    .min(2)
    .max(10),
  ruled_out: z
    .array(z.object({ what: z.string().max(400), why: z.string().max(800) }))
    .max(8)
    .describe("Plausible suspects you checked and eliminated, with the reason"),
  recommended_action: z.object({
    type: z.enum(["rollback", "config_fix", "monitor_only"]),
    change_id: z.string().regex(/^[a-z]+-\d+$/i).optional().describe("Change to revert when type is rollback"),
    rationale: z.string().min(10).max(800),
  }),
  follow_ups: z.array(z.string().max(500)).max(8),
});
export type IncidentReport = z.infer<typeof IncidentReportSchema>;

/** Request body for POST /api/investigate */
export const InvestigateRequestSchema = z.object({
  scenarioId: z.string().min(1).max(64),
  alert: z.string().trim().min(10, "Alert is too short").max(1000, "Alert is too long (max 1000 chars)"),
});
export type InvestigateRequest = z.infer<typeof InvestigateRequestSchema>;

/** Events streamed from server to browser as newline-delimited JSON. */
export type AgentEvent =
  | { type: "start"; runId: string; model: string; maxSteps: number }
  | { type: "step"; step: number }
  | { type: "thought"; step: number; text: string }
  | { type: "tool_call"; id: string; step: number; name: string; input: unknown }
  | { type: "tool_result"; id: string; name: string; ok: boolean; preview: string; ms: number; flagged: boolean }
  | { type: "guardrail"; id: string; kind: "prompt_injection"; detail: string }
  | { type: "report"; report: IncidentReport }
  | { type: "report_rejected"; problems: string[] }
  | { type: "proposal"; token: string; changeId: string; reason: string; expiresAt: number }
  | { type: "usage"; steps: number; inputTokens: number; outputTokens: number; totalMs: number }
  | { type: "error"; message: string; retryable: boolean }
  | { type: "done"; reason: "report" | "step_limit" | "aborted" | "error" };
