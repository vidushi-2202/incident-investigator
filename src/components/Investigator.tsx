"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { AgentEvent, IncidentReport } from "@/lib/agent/schemas";

interface ScenarioInfo {
  id: string;
  title: string;
  summary: string;
  defaultAlert: string;
}

type Status = "idle" | "running" | "done" | "error" | "stopped";
type Decision = { state: "idle" } | { state: "busy" } | { state: "approved"; result: Record<string, unknown> } | { state: "rejected" } | { state: "error"; message: string };

export function Investigator({ scenarios }: { scenarios: ScenarioInfo[] }) {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [alert, setAlert] = useState(scenarios[0].defaultAlert);
  const [status, setStatus] = useState<Status>("idle");
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [fatal, setFatal] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision>({ state: "idle" });
  const abortRef = useRef<AbortController | null>(null);

  const pickScenario = (id: string) => {
    const s = scenarios.find((x) => x.id === id)!;
    setScenarioId(id);
    setAlert(s.defaultAlert);
  };

  const run = useCallback(async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setStatus("running");
    setEvents([]);
    setFatal(null);
    setDecision({ state: "idle" });

    try {
      const res = await fetch("/api/investigate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenarioId, alert }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? `Request failed (${res.status})`);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const raw = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!raw) continue;
          try {
            const ev = JSON.parse(raw) as AgentEvent;
            setEvents((prev) => [...prev, ev]);
            if (ev.type === "done") setStatus(ev.reason === "aborted" ? "stopped" : ev.reason === "error" ? "error" : "done");
          } catch {
            /* ignore a malformed line rather than crash the UI */
          }
        }
      }
      setStatus((s) => (s === "running" ? "done" : s));
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        setStatus("stopped");
      } else {
        setFatal((e as Error).message);
        setStatus("error");
      }
    }
  }, [scenarioId, alert]);

  const stop = () => abortRef.current?.abort();

  const view = useMemo(() => buildView(events), [events]);
  const proposal = events.find((e) => e.type === "proposal") as Extract<AgentEvent, { type: "proposal" }> | undefined;
  const lastError = [...events].reverse().find((e) => e.type === "error") as Extract<AgentEvent, { type: "error" }> | undefined;

  async function decide(d: "approve" | "reject") {
    if (!proposal) return;
    setDecision({ state: "busy" });
    try {
      const res = await fetch("/api/rollback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: proposal.token, decision: d }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Request failed");
      setDecision(d === "reject" ? { state: "rejected" } : { state: "approved", result: j });
    } catch (e) {
      setDecision({ state: "error", message: (e as Error).message });
    }
  }

  const running = status === "running";

  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>Incident Investigator</h1>
          <p className="sub">Hand the agent an alert. It reads logs, metrics and recent changes, tests hypotheses, and asks you before it acts.</p>
        </div>
      </header>

      <section className="card">
        <div className="scenarios" role="radiogroup" aria-label="Scenario">
          {scenarios.map((s) => (
            <button
              key={s.id}
              role="radio"
              aria-checked={s.id === scenarioId}
              className={"chip" + (s.id === scenarioId ? " on" : "")}
              onClick={() => pickScenario(s.id)}
              disabled={running}
            >
              <strong>{s.title}</strong>
              <span>{s.summary}</span>
            </button>
          ))}
        </div>

        <label className="lbl" htmlFor="alert">Alert</label>
        <textarea id="alert" value={alert} onChange={(e) => setAlert(e.target.value)} rows={3} maxLength={1000} disabled={running} />
        <div className="row">
          {!running ? (
            <button className="btn primary" onClick={run} disabled={alert.trim().length < 10}>
              {status === "idle" ? "Investigate" : "Run again"}
            </button>
          ) : (
            <button className="btn danger" onClick={stop}>Stop</button>
          )}
          {running && <span className="pulse" aria-live="polite">Investigating…</span>}
          <span className="count">{alert.length}/1000</span>
        </div>
      </section>

      {(fatal || (status === "error" && lastError)) && (
        <div className="banner err" role="alert">
          <div>
            <strong>Something went wrong.</strong> {fatal ?? lastError?.message}
          </div>
          {(fatal || lastError?.retryable) && (
            <button className="btn" onClick={run}>Retry</button>
          )}
        </div>
      )}
      {status === "stopped" && <div className="banner warn">Stopped. The agent was cancelled and no action was taken.</div>}

      {events.length > 0 && (
        <section className="card">
          <h2>Investigation timeline</h2>
          <ol className="timeline">
            {view.items.map((it, i) =>
              it.kind === "step" ? (
                <li key={i} className="step">
                  <div className="dot" />
                  <div className="body">
                    <div className="stepno">Step {it.step}</div>
                    {it.thought && <p className="thought">{it.thought}</p>}
                    {it.tools.map((t) => (
                      <details key={t.id} className={"tool" + (t.result && !t.result.ok ? " bad" : "") + (t.result?.flagged ? " flag" : "")} open={t.name === "submit_report" ? false : undefined}>
                        <summary>
                          <code>{t.name}</code>
                          <span className="args">{compact(t.input)}</span>
                          <span className="meta">
                            {!t.result ? "running…" : t.result.ok ? `${t.result.ms}ms` : "failed"}
                          </span>
                        </summary>
                        {t.result && <pre>{t.result.preview}{t.result.preview.length >= 600 ? "\n…" : ""}</pre>}
                      </details>
                    ))}
                  </div>
                </li>
              ) : (
                <li key={i} className="guard">
                  <div className="dot warn" />
                  <div className="body"><strong>Guardrail triggered.</strong> {it.detail}</div>
                </li>
              ),
            )}
            {running && (
              <li className="step"><div className="dot live" /><div className="body"><span className="pulse">Thinking…</span></div></li>
            )}
          </ol>
          {view.rejected.map((r, i) => (
            <div key={i} className="banner warn">Report rejected by validation (the agent will retry): {r.join("; ")}</div>
          ))}
        </section>
      )}

      {view.report && <ReportCard report={view.report} />}

      {proposal && (
        <section className="card approval">
          <h2>Approval required</h2>
          <p>
            The agent recommends rolling back <code>{proposal.changeId}</code>. Nothing has been changed yet.
          </p>
          <p className="reason">{proposal.reason}</p>
          {decision.state === "idle" || decision.state === "busy" || decision.state === "error" ? (
            <div className="row">
              <button className="btn primary" onClick={() => decide("approve")} disabled={decision.state === "busy"}>
                Approve rollback
              </button>
              <button className="btn" onClick={() => decide("reject")} disabled={decision.state === "busy"}>Reject</button>
              {decision.state === "busy" && <span className="pulse">Working…</span>}
              {decision.state === "error" && <span className="errtxt">{decision.message}</span>}
            </div>
          ) : decision.state === "approved" ? (
            <div className="banner ok">
              Rollback executed (mock): <code>{String(decision.result.change_id)}</code> on <code>{String(decision.result.service)}</code>.
            </div>
          ) : (
            <div className="banner warn">Rollback rejected. No changes were made.</div>
          )}
        </section>
      )}

      {view.usage && (
        <footer className="trace">
          <span>Model <b>{view.model}</b></span>
          <span>Steps <b>{view.usage.steps}/{view.maxSteps}</b></span>
          <span>Tokens <b>{view.usage.inputTokens.toLocaleString()} in / {view.usage.outputTokens.toLocaleString()} out</b></span>
          <span>Latency <b>{(view.usage.totalMs / 1000).toFixed(1)}s</b></span>
        </footer>
      )}
    </main>
  );
}

/* ----------------------------- view building ----------------------------- */

interface ToolView {
  id: string;
  name: string;
  input: unknown;
  result?: Extract<AgentEvent, { type: "tool_result" }>;
}
type Item =
  | { kind: "step"; step: number; thought: string; tools: ToolView[] }
  | { kind: "guard"; detail: string };

function buildView(events: AgentEvent[]) {
  const items: Item[] = [];
  const steps = new Map<number, Extract<Item, { kind: "step" }>>();
  const toolById = new Map<string, ToolView>();
  let report: IncidentReport | null = null;
  let usage: Extract<AgentEvent, { type: "usage" }> | null = null;
  let model = "";
  let maxSteps = 0;
  const rejected: string[][] = [];

  const stepItem = (n: number) => {
    let s = steps.get(n);
    if (!s) {
      s = { kind: "step", step: n, thought: "", tools: [] };
      steps.set(n, s);
      items.push(s);
    }
    return s;
  };

  for (const e of events) {
    switch (e.type) {
      case "start": model = e.model; maxSteps = e.maxSteps; break;
      case "step": stepItem(e.step); break;
      case "thought": { const s = stepItem(e.step); s.thought = (s.thought ? s.thought + " " : "") + e.text; break; }
      case "tool_call": {
        const t: ToolView = { id: e.id, name: e.name, input: e.input };
        toolById.set(e.id, t);
        stepItem(e.step).tools.push(t);
        break;
      }
      case "tool_result": { const t = toolById.get(e.id); if (t) t.result = e; break; }
      case "guardrail": items.push({ kind: "guard", detail: e.detail }); break;
      case "report": report = e.report; break;
      case "report_rejected": rejected.push(e.problems); break;
      case "usage": usage = e; break;
    }
  }
  return { items, report, usage, model, maxSteps, rejected };
}

function compact(v: unknown): string {
  try {
    const s = JSON.stringify(v ?? {});
    return s.length > 90 ? s.slice(0, 90) + "…" : s;
  } catch {
    return "";
  }
}

/* ------------------------------- report card ------------------------------ */

function ReportCard({ report }: { report: IncidentReport }) {
  const pct = Math.round(report.confidence * 100);
  return (
    <section className="card report">
      <div className="rhead">
        <h2>Root cause report</h2>
        <div className="conf" title="Agent's self-reported confidence">
          <div className="bar"><div style={{ width: `${pct}%` }} /></div>
          <span>{pct}% confidence</span>
        </div>
      </div>
      <p className="lead">{report.summary}</p>
      <div className="culprit">
        Culprit <code>{report.culprit_change_id}</code>
      </div>
      <h3>Why it broke</h3>
      <p>{report.root_cause}</p>
      <h3>Evidence</h3>
      <table>
        <tbody>
          {report.evidence.map((ev, i) => (
            <tr key={i}>
              <td><span className={"tag " + ev.source}>{ev.source}</span></td>
              <td>{ev.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {report.ruled_out.length > 0 && (
        <>
          <h3>Ruled out</h3>
          <ul>
            {report.ruled_out.map((r, i) => (
              <li key={i}><b>{r.what}.</b> {r.why}</li>
            ))}
          </ul>
        </>
      )}
      <h3>Recommended action</h3>
      <p><span className="tag action">{report.recommended_action.type.replace("_", " ")}</span> {report.recommended_action.rationale}</p>
      {report.follow_ups.length > 0 && (
        <>
          <h3>Follow-ups</h3>
          <ul>{report.follow_ups.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </>
      )}
    </section>
  );
}
