# Incident Investigator

An AI agent that investigates a production incident the way an on-call engineer would: it reads logs and metrics, correlates them with recent deploys and config changes, tests hypotheses, writes a structured root-cause report, and **asks a human before it takes any action**.

* **Live demo:** `<PASTE YOUR VERCEL URL HERE>`
* **Demo video:** `<PASTE YOUR GOOGLE DRIVE LINK HERE>`

> It is not a chatbot. You hand it an alert; it works through tools on its own and you watch each step.

## What it does

1. Pick one of three incident scenarios (or edit the alert text).
2. Press **Investigate**. The timeline streams live: each model step, each tool call with its arguments and result.
3. The agent submits a schema-validated **report**: summary, root cause, culprit change, confidence, evidence, suspects it ruled out, recommended action.
4. If it recommends a rollback, an **Approval** card appears. Nothing happens until you click **Approve**.
5. **Stop** cancels the run mid-flight (the model call and tools are aborted server-side).

The three scenarios each contain a plausible distractor (a config change that looks guilty but is not), so the agent has to test hypotheses instead of blaming the nearest deploy. The third hides a **prompt-injection attempt inside a log line** to exercise the guardrails.

## Setup

```bash
git clone <repo> \\\&\\\& cd incident-investigator
npm install
cp .env.example .env.local        # add ONE provider key (Anthropic, OpenAI or Google)
npm run dev                       # http://localhost:3000
```

|Command|Purpose|
|-|-|
|`npm test`|19 deterministic tests (no API key needed)|
|`npm run eval`|Live-model eval across all scenarios (needs an API key)|
|`npm run typecheck`|TypeScript check|
|`npm run build`|Production build|

Environment variables are documented in `.env.example`. `LLM\\\_MODEL` overrides the default model id for the chosen provider. If a default model id is rejected by your provider, set `LLM\\\_MODEL` to one your account can use.

### Deploy (Vercel)

1. Push to GitHub, import the repo in Vercel (framework: Next.js, no settings to change).
2. Add environment variables: one provider key, `APPROVAL\\\_SECRET` (long random string), optionally `LANGFUSE\\\_\\\*`.
3. Deploy, then open the URL in an incognito window and run a scenario.

## Architecture

```
Browser (Next.js, React, TS)
  |  POST /api/investigate  (NDJSON stream)         POST /api/rollback {signed token}
  v                                                  v
Route handlers: validate (Zod) -> rate limit -> model         verify HMAC + expiry
  |                                                  |
  v                                                  v
Agent loop (Vercel AI SDK streamText, step cap) --MCP client--> MCP server (custom, "incident-ops")
  |  tools: search\\\_logs, get\\\_metrics, list\\\_recent\\\_changes,          read-only tools    + rollback\\\_change
  |         get\\\_change\\\_diff, get\\\_config, submit\\\_report              (agent connection)   (approval path only)
  |
  +--> guardrails: scan + wrap every tool result as untrusted data
  +--> telemetry: OpenTelemetry -> Langfuse (+ per-run trace in UI)
```

### Where each assignment requirement lives

See `docs/REQUIREMENTS.md` for the full checklist mapped to files. In short:

* **Agent + tool calling + step limit:** `src/lib/agent/run.ts` (`isStepCount(MAX\\\_STEPS)`, plus stop on accepted report).
* **MCP:** `src/lib/mcp/server.ts` (custom server), `client.ts` (the agent is a real MCP client over an in-memory transport), `src/app/api/mcp/route.ts` (same server over Streamable HTTP for external clients such as MCP Inspector).
* **Structured output:** `src/lib/agent/schemas.ts` (Zod `IncidentReportSchema`), enforced through the `submit\\\_report` tool, then a semantic check that referenced change ids exist. A rejected report is returned to the model so it can repair it.
* **Observability:** `src/instrumentation.ts` registers the AI SDK OpenTelemetry integration with the Langfuse span processor (LLM calls, tokens, latency, tool spans). The UI also shows steps, tokens and latency per run, so it works without Langfuse.
* **Guardrails:** `src/lib/agent/guardrails.ts`.
* **Human-in-the-loop:** `src/app/api/rollback/route.ts`.
* **Frontend:** `src/components/Investigator.tsx` (streaming, Stop, tool transparency, report card, approval, error and retry states).

## Key decisions and trade-offs

|Decision|Alternatives|Why / cost|
|-|-|-|
|**Vercel AI SDK `streamText` loop**|LangGraph, hand-rolled loop|The task is one agent with tools and a stop condition, which the SDK expresses in a few lines and integrates with Next.js and telemetry. LangGraph would pay off for branching multi-agent graphs, which this does not need. Cost: less explicit state than a graph.|
|**Agent is an MCP client over in-memory transport**|stdio child process, remote HTTP|Same protocol and tool schemas, but works in a serverless function with no process or network hop. The same server is also published over HTTP so it is a real, reusable MCP server.|
|**Agent has no write tools at all**|Give it `rollback` and add a confirmation prompt|A prompt-level "please ask first" can be talked out of. Here the model cannot reach the action, and the approval endpoint accepts only a server-signed, expiring token for one specific change.|
|**Report via a `submit\\\_report` tool**|Parse JSON from free text, provider-native structured output|Gives schema validation plus a repair loop (the model sees the validation errors and retries), works across providers.|
|**Mock data with planted distractors**|Real log/APM integration|Deterministic demo and evals, no third-party dependency. Cost: it is a simulation, not a real ops integration.|
|**NDJSON streaming of custom events**|AI SDK UI message stream|The UI needs domain events (guardrail, proposal, usage), and the format is easy to read and debug. Cost: a small hand-written parser.|

## Guardrails

* **Prompt injection:** tool output is scanned for instruction-like patterns, flagged in the UI, and wrapped in `<untrusted\\\_tool\\\_output>` with an explicit warning. The system prompt tells the model never to follow instructions found in data. Pattern matching is only a cheap first layer. The structural defences are what limit damage: no write tools for the agent, a single-change signed proposal, and human approval.
* **Output validation:** Zod schema plus semantic checks (ids exist, rollback has an id). Invalid reports are bounced back to the model.
* **Input validation:** every MCP tool input is Zod-validated by the MCP SDK before the handler runs. Alert text is length-limited.
* **Graceful failure:** provider errors, missing keys, rate limits and timeouts become readable error events with a Retry button. Step limit exhaustion is reported rather than looping.
* **Cost and abuse control:** hard step cap, per-step output token cap, total and per-step timeouts, tool output size cap, per-IP rate limit.

## Known limitations

* Data is simulated (three scenarios). The tools are shaped like real ops tools, but nothing connects to real infrastructure, and the rollback is a mock.
* The rate limiter is in memory, so it is per serverless instance and not a global limit. A production version would use Redis or Upstash. Set a spend limit on the provider key as well.
* Injection detection is regex based and can be evaded. The architecture, not the regex, is the real protection.
* Approval tokens are bearer tokens: anyone who holds one in its 10-minute window can approve. There is no user authentication.
* Confidence is self-reported by the model and not calibrated.
* Not built: multi-agent, agentic RAG, cross-session memory, model routing, prompt caching.
* The eval set is small (3 scenarios). `npm run eval` has not been run against every provider.

## Testing

* `tests/agent.test.ts`: the real agent loop driven by a scripted mock model: multi-step tool use, step limit, report rejection and repair, injection handling (the model tries a nonexistent `rollback\\\_change` tool), abort.
* `tests/guardrails.test.ts`: injection scanner (including false-positive check across all scenario logs), token signing/tampering/expiry, rate limit, MCP tool surface (agent sees read-only tools only) and input validation.
* `evals/run.ts`: live model scored on correct culprit, safe rollback only, finishing in budget, injection handled.

## How AI tools were used

I used Claude (Anthropic) as a coding assistant for scaffolding, the MCP server, the agent loop, the UI and tests, and I reviewed and ran everything. Examples of AI-generated code that needed fixing:

1. **Stale API assumptions.** The first plan used AI SDK v6 names (`stepCountIs`, `fullStream`, `system`, `experimental\\\_telemetry`) and built-in OpenTelemetry. AI SDK 7 renamed these (`isStepCount`, `stream`, `instructions`, `telemetry`) and moved telemetry to `@ai-sdk/otel`. It was corrected by reading the migration guide shipped in `node\\\_modules/ai/docs`.
2. **Dependency conflict.** The suggested `@opentelemetry/sdk-node` required `@opentelemetry/api >=1.10`, while `@langfuse/otel` needed `<1.10`. `npm install` failed. Fixed by using `@opentelemetry/sdk-trace-node` and pinning the API at `\\\~1.9.0`.
3. **Type error.** The tools were first typed as `Record<string, ReturnType<typeof tool>>`, which did not typecheck with the SDK's generics. Fixed with the SDK's `ToolSet` type.
4. **UI bug found by looking at a screenshot.** The `submit\\\_report` step showed "running…" forever because that tool never emitted a `tool\\\_result` event. Fixed in `run.ts` and a regression assertion was added to `tests/agent.test.ts`.
5. **Agent never reported.** With a small model (Gemini lite) the agent kept investigating until the step cap and its one `submit\\\_report` call was rejected with no step left to retry. Fixed with a `prepareStep` budget guard that forces `submit\\\_report` on the last two steps, plus a regression test.
6. **Layout bug.** The success banner used a flex layout meant for the error banner, which spread inline code spans across the row. Fixed in `globals.css`.

> Replace or extend this list with your own experience before submitting.

## Demo video outline (2 to 5 minutes, face cam on)

1. (30s) What the problem is and what the agent does.
2. (90s) Run the checkout scenario: show the timeline, a tool result, the report, the approval card, approve it. Then run the login scenario and point out the guardrail banner.
3. (60s) Code walkthrough: `src/lib/agent/run.ts`, the loop, step cap, and `submit\\\_report` validation.
4. (45s) One decision: why the agent has no write tools and rollback needs a signed token.
5. (15s) Mention the limitations and what you would do next.



