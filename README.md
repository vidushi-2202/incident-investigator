import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";

const DEFAULTS = {
  anthropic: "claude-sonnet-4-5",
  openai: "gpt-4.1",
  google: "gemini-3.5-flash-lite",
} as const;

export function getModel() {
  const provider = (process.env.LLM_PROVIDER || "anthropic").toLowerCase() as keyof typeof DEFAULTS;
  if (!(provider in DEFAULTS)) throw new Error(`Unsupported LLM_PROVIDER '${provider}'. Use anthropic | openai | google.`);
  const id = process.env.LLM_MODEL || DEFAULTS[provider];

  if (provider === "anthropic") {
    if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
    return { model: createAnthropic()(id), label: `anthropic/${id}` };
  }
  if (provider === "openai") {
    if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set");
    return { model: createOpenAI()(id), label: `openai/${id}` };
  }
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) throw new Error("GOOGLE_GENERATIVE_AI_API_KEY is not set");
  return { model: createGoogleGenerativeAI()(id), label: `google/${id}` };
}
