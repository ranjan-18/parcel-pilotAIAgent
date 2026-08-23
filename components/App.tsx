"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentResult, PendingAction, SourceCite, ToolCallLog } from "@/lib/types";

type PublicUser = {
  user_id: string;
  display_name: string;
  role: string;
  account_id: string | null;
  company: string | null;
};

type Msg = {
  role: "user" | "assistant";
  content: string;
  tools?: ToolCallLog[];
  sources?: SourceCite[];
};

const EXAMPLES: Record<string, string[]> = {
  customer: [
    "Can I cancel my latest order without a fee?",
    "A pickup is three hours late because of carrier fault. Should I get a service credit?",
    "What is my first-response SLA?",
    "Show my open tickets",
  ],
  support: [
    "Can Northstar cancel ORD-1001 without a cancellation fee? Explain why.",
    "A pickup is three hours late because of carrier fault. Should LumenWorks get a service credit?",
    "Is TKT-501 approaching or past SLA? Escalate if needed.",
    "Why does ORD-1002 still look cancellable?",
  ],
  ops_admin: [
    "What deserves attention across support right now?",
    "Cluster tickets against known issues KI-208 and KI-211.",
    "Has TKT-505 breached first response?",
    "Should Axis Labs receive a credit on a 3-hour late pickup with carrier fault?",
  ],
};

async function readSse(res: Response, onEvent: (e: Record<string, unknown>) => void) {
  const reader = res.body?.getReader();
  if (!reader) throw new Error("No response body");
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const parts = buf.split("\n\n");
    buf = parts.pop() ?? "";
    for (const part of parts) {
      const line = part.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      onEvent(JSON.parse(line.slice(6)));
    }
  }
}

// Helper to display clean user initials
const getInitials = (name: string) => name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();

export default function App() {
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [me, setMe] = useState<
    (PublicUser & { is_internal?: boolean; snapshot?: string; llm_active?: boolean; llm_model?: string }) | null
  >(null);
  const [tab, setTab] = useState<"chat" | "ops">("chat");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [liveTools, setLiveTools] = useState<string[]>([]);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [ops, setOps] = useState<Record<string, unknown> | null>(null);
  const [opsError, setOpsError] = useState<string | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/users")
      .then((r) => r.json())
      .then((d) => setUsers(d.users ?? []));
  }, []);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, liveTools, pending]);

  async function login(id: string) {
    setUserId(id);
    setMessages([]);
    setPending(null);
    setTab("chat");
    const meRes = await fetch("/api/me", { headers: { "x-user-id": id } });
    setMe(await meRes.json());
  }

  async function loadOps() {
    if (!userId) return;
    setOpsError(null);
    const res = await fetch("/api/analytics", { headers: { "x-user-id": userId } });
    const data = await res.json();
    if (!res.ok) setOpsError(data.error ?? "Cannot load ops");
    else setOps(data);
  }

  async function send(text: string) {
    if (!userId || !text.trim() || busy) return;
    const next = [...messages, { role: "user" as const, content: text.trim() }];
    setMessages(next);
    setInput("");
    setBusy(true);
    setLiveTools([]);
    setPending(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-user-id": userId },
        body: JSON.stringify({
          messages: next.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      let final: AgentResult | null = null;
      await readSse(res, (event) => {
        if (event.type === "tool_start") {
          setLiveTools((t) => [...t, String(event.tool)]);
        }
        if (event.type === "final") {
          final = event as unknown as AgentResult;
        }
        if (event.type === "error") {
          final = {
            reply: String(event.message),
            tool_calls: [],
            sources: [],
            pending_action: null,
            mode: "heuristic",
          };
        }
      });
      if (final) {
        const f = final as AgentResult;
        setMessages((m) => [
          ...m,
          {
            role: "assistant",
            content: f.reply,
            tools: f.tool_calls,
            sources: f.sources,
          },
        ]);
        setPending(f.pending_action);
      }
    } catch (err) {
      setMessages((m) => [
        ...m,
        { role: "assistant", content: err instanceof Error ? err.message : "Request failed" },
      ]);
    } finally {
      setBusy(false);
      setLiveTools([]);
    }
  }

  async function confirm(ok: boolean) {
    if (!pending || !userId) return;
    if (!ok) {
      setPending(null);
      setMessages((m) => [...m, { role: "assistant", content: "Cancelled. Nothing was changed." }]);
      return;
    }
    const res = await fetch("/api/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": userId },
      body: JSON.stringify({ token: pending.token }),
    });
    const data = await res.json();
    setPending(null);
    setMessages((m) => [
      ...m,
      {
        role: "assistant",
        content: res.ok ? data.message : data.error,
      },
    ]);
  }

  const examples = useMemo(() => {
    if (!me) return [];
    return EXAMPLES[me.role] ?? EXAMPLES.customer;
  }, [me]);

  if (!userId || !me) {
    return (
      <div className="app-shell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ maxWidth: '900px', width: '100%', textAlign: 'center', padding: '40px 0' }}>
          <div style={{ marginBottom: '48px' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '64px', height: '64px', borderRadius: '16px', background: 'var(--primary)', color: 'white', marginBottom: '24px' }}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line></svg>
            </div>
            <h1 style={{ fontFamily: '"Inter", sans-serif', fontSize: '42px', fontWeight: '800', margin: '0 0 16px 0', letterSpacing: '-0.03em', color: 'var(--text)' }}>
              Welcome to ParcelPilot
            </h1>
            <p style={{ margin: '0 auto', color: 'var(--muted)', maxWidth: '600px', fontSize: '16px', lineHeight: '1.6' }}>
              AI support agent equipped with document retrieval and operational lookups. 
              Please select a profile below to start interacting.
            </p>
            <div className="meta-pill" style={{ display: 'inline-block', marginTop: '24px' }}>Snapshot: 16 Aug 2026 11:00 IST</div>
          </div>
          <div className="user-grid" style={{ textAlign: 'left' }}>
            {users.map((u) => (
              <button key={u.user_id} className="user-card" onClick={() => login(u.user_id)}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
                  <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'rgba(37, 99, 235, 0.1)', color: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold' }}>
                    {getInitials(u.display_name)}
                  </div>
                  <div>
                    <div className="name">{u.display_name}</div>
                    <div className="sub" style={{ margin: 0 }}>{u.company ?? "ParcelPilot"}</div>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '12px', color: 'var(--muted)' }}>{u.account_id ?? "internal"}</span>
                  <span className={`badge ${u.role === "customer" ? "" : "internal"}`} style={{ margin: 0 }}>{u.role}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="brand">
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '48px', height: '48px', borderRadius: '12px', background: 'var(--primary)', color: 'white' }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line></svg>
          </div>
          <div>
            <h1>ParcelPilot</h1>
            <p>Smart support with secure scoped data access.</p>
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <div className="meta-pill" style={{ background: me.llm_active ? "rgba(16,185,129,0.1)" : "rgba(245,158,11,0.1)", color: me.llm_active ? "#059669" : "#d97706", border: `1px solid ${me.llm_active ? "rgba(16,185,129,0.2)" : "rgba(245,158,11,0.2)"}` }}>
            {me.llm_active ? `🤖 LLM: ${me.llm_model ?? "Gemini 2.0 Flash"}` : "⚡ Mode: Deterministic Tools"}
          </div>
          <div className="meta-pill">{me.snapshot ?? "dataset snapshot"}</div>
        </div>
      </header>
      
      <div className="workspace">
        <aside className="side">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', paddingBottom: '20px', borderBottom: '1px solid var(--line)', marginBottom: '20px' }}>
             <div style={{ width: '44px', height: '44px', borderRadius: '50%', background: 'var(--primary)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '16px' }}>
               {getInitials(me.display_name)}
             </div>
             <div>
               <strong style={{ display: 'block', fontSize: '15px', color: 'var(--text)' }}>{me.display_name}</strong>
               <span style={{ fontSize: '12px', color: 'var(--muted)' }}>{me.role} {me.account_id ? `· ${me.account_id}` : ""}</span>
             </div>
          </div>
          <button className="ghost" onClick={() => { setUserId(null); setMe(null); }} style={{ width: '100%', marginBottom: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
            Switch Profile
          </button>
          
          <div style={{ fontSize: '12px', fontWeight: '600', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '12px' }}>
            Suggested Queries
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {examples.map((ex) => (
              <button key={ex} className="example" onClick={() => send(ex)}>
                {ex}
              </button>
            ))}
          </div>
        </aside>
        
        <section className="main">
          <div className="tabs">
            <button className={`tab ${tab === "chat" ? "on" : ""}`} onClick={() => setTab("chat")} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
              Chat Support
            </button>
            {me.is_internal && (
              <button
                className={`tab ${tab === "ops" ? "on" : ""}`}
                onClick={() => {
                  setTab("ops");
                  void loadOps();
                }}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"></path></svg>
                Issue Detection
              </button>
            )}
          </div>
          
          {tab === "chat" ? (
            <>
              <div className="thread" ref={threadRef}>
                {messages.length === 0 && (
                  <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--muted)', margin: 'auto' }}>
                    <div style={{ width: '80px', height: '80px', background: 'rgba(37,99,235,0.08)', color: 'var(--primary)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
                      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>
                    </div>
                    <h3 style={{ margin: '0 0 12px', color: 'var(--text)', fontSize: '20px', fontWeight: '600' }}>How can I help you today?</h3>
                    <p style={{ margin: 0, fontSize: '15px', maxWidth: '400px', lineHeight: '1.5', display: 'inline-block' }}>
                      Ask about cancellations, credits, SLAs, known issues, or lookup a specific ORD / TKT id.
                    </p>
                  </div>
                )}
                
                {messages.map((m, i) => (
                  <div key={i} style={{ display: 'flex', gap: '16px', flexDirection: m.role === 'user' ? 'row-reverse' : 'row', alignItems: 'flex-end' }}>
                    <div style={{ 
                      flexShrink: 0, 
                      width: '36px', height: '36px', 
                      borderRadius: '50%', 
                      background: m.role === 'user' ? 'var(--primary)' : 'var(--panel)', 
                      border: m.role === 'user' ? 'none' : '1px solid var(--line)', 
                      display: 'flex', alignItems: 'center', justifyContent: 'center', 
                      color: m.role === 'user' ? 'white' : 'var(--primary)', 
                      fontSize: '14px', fontWeight: 'bold',
                      boxShadow: 'var(--shadow-sm)'
                    }}>
                      {m.role === 'user' ? getInitials(me.display_name) : '🤖'}
                    </div>
                    
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '100%' }}>
                      <div className={`msg ${m.role === "user" ? "user" : "bot"}`} style={{ margin: 0 }}>
                        {m.content}
                        
                        {!!m.tools?.length && (
                          <div className="tools">
                            {m.tools.map((t, j) => (
                              <span className="chip" key={j}>
                                <svg style={{ display: 'inline-block', marginRight: '4px', verticalAlign: 'text-bottom' }} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"></path></svg>
                                {t.tool}: {t.result_summary}
                              </span>
                            ))}
                          </div>
                        )}
                        
                        {!!m.sources?.length && (
                          <div className="sources">
                            <strong style={{ display: 'block', marginBottom: '6px', color: 'var(--text)' }}>References:</strong>
                            {m.sources.map((s) => (
                              <div key={s.source} style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
                                <span>{s.source} <span style={{ opacity: 0.6 }}>· {s.tier}</span></span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
                
                {busy && (
                  <div style={{ display: 'flex', gap: '16px', alignItems: 'center', marginTop: '8px' }}>
                    <div style={{ flexShrink: 0, width: '36px', height: '36px', borderRadius: '50%', background: 'var(--panel)', border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--primary)' }}>🤖</div>
                    <div className="running">
                      {liveTools.length ? `Using tool: ${liveTools[liveTools.length - 1]}...` : "AI is thinking..."}
                    </div>
                  </div>
                )}
              </div>
              
              {pending && (
                <div className="action-card" style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
                  <div style={{ color: 'var(--primary)', marginTop: '2px' }}>
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
                  </div>
                  <div style={{ flex: 1 }}>
                    <strong>Confirmation Required</strong>
                    <p>{pending.preview}</p>
                    <div style={{ display: 'flex', gap: '12px' }}>
                      <button className="confirm" onClick={() => confirm(true)}>Confirm Action</button>
                      <button className="deny" onClick={() => confirm(false)}>Cancel</button>
                    </div>
                  </div>
                </div>
              )}
              
              <form
                className="composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(input);
                }}
              >
                <textarea
                  value={input}
                  placeholder="Type your message here..."
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send(input);
                    }
                  }}
                />
                <button className="send" disabled={busy || !input.trim()} type="submit" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>Send</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
                </button>
              </form>
            </>
          ) : (
            <OpsPanel data={ops} error={opsError} />
          )}
        </section>
      </div>
    </div>
  );
}

function OpsPanel({ data, error }: { data: Record<string, unknown> | null; error: string | null }) {
  if (error) return <div className="ops" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#dc2626' }}>{error}</div>;
  if (!data) return <div className="ops" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)' }}><span className="running">Loading ops signals...</span></div>;
  const sla = (data.sla_watch as Array<Record<string, unknown>>) ?? [];
  const clusters = (data.ticket_clusters as Array<Record<string, unknown>>) ?? [];
  const known = (data.known_issue_links as Array<Record<string, unknown>>) ?? [];
  
  return (
    <div className="ops">
      <div style={{ background: 'white', padding: '20px', borderRadius: '12px', border: '1px solid var(--line)', marginBottom: '24px', display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
        <div style={{ color: 'var(--primary)' }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>
        </div>
        <p style={{ margin: 0, fontSize: '15px', color: 'var(--text)', lineHeight: '1.5' }}>{String(data.summary ?? "")}</p>
      </div>
      
      <div className="card">
        <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
          SLA Watch
        </h3>
        {sla.map((s) => (
          <div className="row" key={String(s.ticket_id)}>
            <span style={{ fontWeight: '500' }}>{String(s.ticket_id)} <span style={{ opacity: 0.6, fontWeight: 'normal' }}>· {String(s.inferred_severity)} · {String(s.account_name)}</span></span>
            <span className={s.sla_breached ? "bad" : "ok"} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {s.sla_breached ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
              )}
              {s.sla_breached ? "breached" : "within target"} ({String(s.elapsed_hours_for_sla)}h / {String(s.target_hours)}h)
            </span>
          </div>
        ))}
      </div>
      
      <div className="card">
        <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path></svg>
          Ticket Clusters
        </h3>
        {clusters.map((c) => (
          <div className="row" key={String(c.category)}>
            <span style={{ fontWeight: '500' }}>{String(c.category)}</span>
            <span style={{ color: 'var(--muted)' }}>
              {String(c.count)} tickets · {String(c.account_count)} accounts
              {c.multi_customer ? <span style={{ color: '#d97706', fontWeight: '500' }}> · multi-customer</span> : ""}
            </span>
          </div>
        ))}
      </div>
      
      <div className="card">
        <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
          Known Issues Linked to Live Tickets
        </h3>
        {known.length === 0 ? <p style={{ color: 'var(--muted)', fontStyle: 'italic', margin: '10px 0 0' }}>No known issues linked.</p> : null}
        {known.map((k) => (
          <div key={String(k.id)} style={{ marginTop: '16px', padding: '12px', background: 'var(--panel-2)', borderRadius: '8px', border: '1px solid var(--line)' }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px' }}>
              <strong style={{ color: 'var(--primary)' }}>{String(k.id)}</strong> 
              <span style={{ fontWeight: '500' }}>{String(k.title)}</span>
            </div>
            <div style={{ fontSize: '13px', color: 'var(--muted)', lineHeight: '1.5' }}>{String(k.guidance)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
