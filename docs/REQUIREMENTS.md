# Requirements checklist (from the Nebula9 "Full Stack GenAI Intern – Build Assignment" PDF)

Deadline: **15 December 2026, 10:00 PM IST**. Submit via https://forms.gle/NWhoRCLaFt8Bih2d6

## Task
- [x] Real-world problem solved by an AI agent that plans, uses tools, decides, and executes multiple steps.
      -> Incident investigator: finds the root cause of a production incident and proposes a fix.

## What we must NOT build
- [x] Not text-to-SQL / "chat with your database"
- [x] Not "chat with your PDF" / simple document Q&A
- [x] Not a generic ChatGPT-style chat UI (input is an alert, output is a structured investigation)
- [x] Not a single-prompt tool (summarizer / email writer / resume reviewer)

## Backend
| Requirement | Where it lives |
|---|---|
| Agent with tool calling (LLM chooses tools) + input/output validation + step limit | `src/lib/agent/run.ts` (`isStepCount(MAX_STEPS)`), Zod input schemas in `src/lib/mcp/server.ts`, request validation in `src/app/api/investigate/route.ts` |
| MCP (expose own tools via an MCP server) | `src/lib/mcp/server.ts` (server), `src/lib/mcp/client.ts` (agent connects as MCP client), `src/app/api/mcp/route.ts` (same server over Streamable HTTP, read-only tools) |
| Orchestration framework (or justified custom loop) | Vercel AI SDK 7 `streamText` tool loop |
| Structured outputs with schema validation (Pydantic/Zod) | `src/lib/agent/schemas.ts` (`IncidentReport`), enforced through the `submit_report` tool |
| Observability: LLM calls, tool executions, tokens, latency | Langfuse via OpenTelemetry (`src/instrumentation.ts`) + in-app trace footer (per-step tokens and latency) |
| Guardrails: prompt-injection protection, output validation, graceful errors | `src/lib/agent/guardrails.ts`, `report` semantic validation in `run.ts`, error events in the stream |

## Frontend
- [x] React/Next.js with TypeScript
- [x] Streaming responses + Stop button (AbortController, server honors abort)
- [x] Agent transparency: steps, tool calls, relevant results shown live
- [x] Human-in-the-loop: approval needed before any consequential action (rollback)
- [x] Clear loading, error, and retry states

## Optional (only if they serve a purpose)
- [ ] Multi-agent (not needed; single agent is sufficient)
- [ ] Agentic RAG (not needed)
- [x] Generative UI: report card, evidence table, confidence meter, approval card
- [ ] Memory across sessions (not built)
- [x] Basic evals: `evals/` (live-model eval) + `tests/` (deterministic)
- [ ] Model routing / prompt caching (not built; documented as future work)

## Submit (all four mandatory)
1. Public GitHub repo: full source, `.env.example`, **no secrets committed**
2. Live deployment link: public, core functionality testable without local setup
3. README: overview + setup, architecture + implementation, key decisions / alternatives / trade-offs, known limitations,
   **how AI tools were used incl. at least one real example of AI-generated code that had to be fixed**
4. Demo video 2-5 min, **face cam visible throughout**: show working app, walk through one interesting part of the code,
   explain one important technical decision

**Automatic rejection** if either the live link or the face-cam demo video is missing/inaccessible.
Google Drive video must be "Anyone with the link - Viewer".
Shortlisted candidates may be asked to modify or debug their own app live.
