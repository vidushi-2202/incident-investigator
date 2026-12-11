export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Safe diagnostics: shows which settings are loaded, never their values. */
export function GET() {
  const provider = (process.env.LLM_PROVIDER || "anthropic").toLowerCase();
  const keyVar = { anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", google: "GOOGLE_GENERATIVE_AI_API_KEY" }[provider];
  return Response.json({
    llm_provider: provider,
    llm_model: process.env.LLM_MODEL || "(provider default)",
    llm_key_set: keyVar ? Boolean(process.env[keyVar]) : false,
    approval_secret_set: Boolean(process.env.APPROVAL_SECRET),
    max_agent_steps: Number(process.env.MAX_AGENT_STEPS ?? 12),
    langfuse_keys_set: Boolean(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY),
    langfuse_base_url: process.env.LANGFUSE_BASE_URL ?? "(default https://cloud.langfuse.com)",
  });
}
