/** Send any buffered spans now. Call at the end of a request (serverless can freeze right after). */
export async function flushTraces() {
  try {
    await (globalThis as { __otelProvider?: { forceFlush: () => Promise<void> } }).__otelProvider?.forceFlush();
  } catch (e) {
    console.error("[tracing] flush failed:", (e as Error).message);
  }
}
