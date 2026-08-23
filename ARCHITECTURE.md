# 🏗️ Architecture & Engineering Notes

This document details the engineering decisions, trade-offs, and design patterns utilized in building the ParcelPilot AI Support Agent. It is intended for evaluating the robustness and security of the AI integration.

---

## 🤖 1. Agent Design & Execution Loop

The live system operates as a Next.js App Router application. The core logic resides in `/api/chat`, which:
1. Authenticates a mocked user context via the `x-user-id` header.
2. Initiates a tool-using execution loop.

### Dual-Engine Resilience
- **Primary Engine (Google Gemini 2.0 Flash):** If `GEMINI_API_KEY` is present, the LLM determines tool calls via function calling for up to eight autonomous rounds. If a *write* tool is requested, the loop pauses, stages the action, and surfaces a confirmation UI.
- **Fallback Engine (Deterministic Planner):** If the API key is missing (or limits are hit), a deterministic heuristic planner continues to call the *exact same* server tools and structures a response based on JSON. This ensures the hosted demo is always live and strictly proves the **Tool & ACL Layers** work flawlessly independent of LLM capabilities.

---

## 🛠️ 2. Tool Design & Security

All data retrieval and state mutation occurs strictly through documented tools. Customers and Internal personas share the core tools, with `ops_issue_detection` reserved securely for staff.

| Tool Name | Layer / File | Security & Behavior Logic |
| :--- | :--- | :--- |
| 🔍 **`search_documents`** | `lib/search.ts` | Performs ranked lexical retrieval over chunked PDFs. *Security:* Deprecated v2 policies are excluded by default. Cross-customer enterprise agreements are stripped automatically for customer users. |
| 📊 **`lookup_operational_data`** | `lib/access.ts` | Performs Account/Order/Ticket database reads. *Security:* Customers cannot fetch data for another account, even via prompt injection of another ID. |
| 🧮 **`calculate_policy_outcome`** | `lib/policy.ts` | Evaluates deterministic cancellation fees, failed-pickup credits, and first-response SLAs. *Security:* The LLM is explicitly barred from performing arithmetic, relying solely on this isolated engine. |
| 🔐 **`stage_support_action`** | `lib/actions.ts` | Prepares state mutations (e.g., ticket escalation). *Security:* Issues an HMAC-signed token. Executed via `/api/confirm` which re-verifies user, expiry, and signature. **Nothing executes from the model alone.** |
| 🚨 **`ops_issue_detection`** | `lib/analytics.ts` | Internal-only view that bypasses the LLM for direct telemetry rendering (SLA watches, cluster reporting). |

---

## 📄 3. Document Strategy & Structured Data

- **Documents:** PDFs from the raw data pack are ingested, chunked, reviewed, and stored in `data/documents.json`. Chunks contain metadata for `tier`, `trust note`, and `account_id` filtering.
- **Operational DB:** The operational workbook is simulated in `data/operational.json`. 
- **Time Freezing:** To ensure deterministic SLA calculations for evaluators, the reference time is permanently frozen to the snapshot: `2026-08-16 11:00 Asia/Kolkata`. Elapsed-time math uses this absolute instant, avoiding real-time drift.

---

## ⚖️ 4. Source Reliability & Intentional Conflicts

The system is rigorously tested against an intentionally conflicting knowledge base to prove its hierarchy resolution:

1. **Signed Customer Agreement** (Highest Precedence)
2. **Current Policy v3, SOP v4, Product Guide**
3. **Deprecated Policy v2** (Labeled, typically excluded)
4. **Historical Ticket Resolutions** (Lowest Precedence; often flagged as incorrect agent history)

### 🚨 SLA Target Evaluation Logic
SLA targets strictly map to the corresponding enterprise agreement (if present), or fall back to Support Policy v3. 
* *P1 24×7 clocks* use absolute calendar time. 
* *Standard business-hour clocks* skip IST weekends. 
Because the system snapshot is a Sunday, Standard business-hour SLAs may show `~0h elapsed`, while Northstar's P1 (15 minutes, 24×7) on `TKT-501` correctly flags as already breached.

---

## 💡 5. Technical Trade-Offs & Decisions

| Decision | Alternative Considered | Rationale |
| :--- | :--- | :--- |
| **Next.js on Vercel** | *FastAPI / Python* | Vercel provides a seamless frontend/backend deployment experience. (The Python prototype remains in `backend/` for historical context). |
| **HMAC Staged Actions** | *In-Memory Store* | Serverless functions (Vercel) do not share memory reliably across requests. Cryptographically signed tokens survive stateless boundaries perfectly. |
| **Lexical RAG** | *Vector Embeddings* | Without native wheels/GPU on Vercel serverless runtimes, and given the very small corpus (6 PDFs), lexical search with authority-boosting was lighter and equally effective. |
| **Heuristic Fallback** | *Strict LLM Dependency* | Ensures the portfolio demo stays live and interactive for recruiters even if the Google Gemini API key is missing or quota is exhausted. |
| **Mock Auth Header** | *JWT / OAuth* | Proves the data-layer ACL mechanics securely without requiring recruiters to sign up or manage passwords. A production system would swap this with a JWT decoder in `lib/access.ts` without modifying the core logic. |

---
*These architectural decisions reflect a focus on security, scalability, and UX—vital characteristics of production-ready AI engineering.*
