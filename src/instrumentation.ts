/**
 * Observability: AI SDK telemetry -> OpenTelemetry -> Langfuse.
 * Every LLM call (model, tokens, latency) and every tool execution becomes a span in one trace.
 * Active only when LANGFUSE_* keys are set; the app also shows its own per-run trace in the UI.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.LANGFUSE_PUBLIC_KEY || !process.env.LANGFUSE_SECRET_KEY) {
    console.log("[tracing] Langfuse keys not set: tracing disabled (the in-app trace still works)");
    return;
  }

  const { registerTelemetry } = await import("ai");
  const { OpenTelemetry } = await import("@ai-sdk/otel");
  const { NodeTracerProvider } = await import("@opentelemetry/sdk-trace-node");
  const { LangfuseSpanProcessor } = await import("@langfuse/otel");

  const provider = new NodeTracerProvider({
    spanProcessors: [new LangfuseSpanProcessor()],
  });
  provider.register();
  registerTelemetry(new OpenTelemetry());
  // Kept so request handlers can flush before a serverless function freezes.
  (globalThis as { __otelProvider?: { forceFlush: () => Promise<void> } }).__otelProvider = provider;
  console.log(`[tracing] Langfuse tracing enabled -> ${process.env.LANGFUSE_BASE_URL ?? "https://cloud.langfuse.com"}`);
}
