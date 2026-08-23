<div align="center">
  <img src="https://raw.githubusercontent.com/github/explore/80688e429a7d4ef2fca1e82350fe8e3517d3494d/topics/ai/ai.png" alt="AI Icon" width="100"/>

  # ParcelPilot AI Support & Operations System
  
  **Production-grade AI agent system for B2B logistics customer support, policy reasoning, contract conflict resolution, and proactive operations telemetry.**

  [![Next.js 15](https://img.shields.io/badge/Next.js-15.5-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
  [![Gemini 2.0 Flash](https://img.shields.io/badge/Google_Gemini-2.0_Flash-4285F4?style=for-the-badge&logo=google)](https://aistudio.google.com/)
  [![Vercel Deployed](https://img.shields.io/badge/Vercel-Live_Deployment-000000?style=for-the-badge&logo=vercel)](https://parcelpilot-ai-support-agent.vercel.app)
  
</div>

---

## 🔗 Live Links
- **🌐 Live Hosted Application:** [https://parcelpilot-ai-support-agent.vercel.app](https://parcelpilot-ai-support-agent.vercel.app)
- **💻 GitHub Code Repository:** [https://github.com/ranjan-18/parcel-pilotAIAgent](https://github.com/ranjan-18/parcel-pilotAIAgent)
- **⏱ Reference Snapshot Timestamp:** `2026-08-16 11:00 Asia/Kolkata` (used for all SLA, business-hour, and delay clocks)

---

## 🌟 Executive Summary & Key Differentiators

ParcelPilot is a high-volume B2B logistics platform. This AI support system provides **two distinct operating contexts**:

1. 👤 **Customer-Facing Self-Service Agent:** Answers account queries, checks order status, calculates cancellation fees, and determines service credit eligibility with **server-enforced tenant data isolation**.
2. ⚙️ **Internal Support & Ops Telemetry Board:** Empowers support staff and operations managers to triage cross-account issues, evaluate SLA breach risks, cluster complaints against known platform bugs, and safely execute staged state-changing actions.

### 🛡️ Why This Implementation Stands Out (For Recruiters/Evaluators)
* **Server-Enforced RBAC Scoping:** Access control is strictly enforced at the database and tool layer (`lib/access.ts`), **not** through model prompt instructions alone.
* **Deterministic Math Engine:** Fee equations, credit caps, and SLA business-hour clocks are computed via deterministic TypeScript functions (`lib/policy.ts`) — **zero LLM arithmetic hallucinations**.
* **Cryptographic Confirm-Before-Action:** State mutations (escalations, ticket updates, tasks) issue an **HMAC-signed token** with a visual confirmation card before any execution occurs.
* **Dual-Engine Resilience:** Uses **Google Gemini 2.0 Flash function calling** with a seamless fallback to the deterministic engine if API limits or network issues arise.

---

## 🏗 System Architecture

The architecture utilizes a strict, multi-tiered approach separating the Agent Loop from Data Authorization. 

*(For an in-depth breakdown, please read our newly updated [ARCHITECTURE.md](./ARCHITECTURE.md))*

```mermaid
graph TD
    A[Client User Interface] -->|HTTP POST SSE Stream| B(Next.js App Router Backend /api/chat)
    B --> C{Authentication & Context}
    C -->|RBAC + Scope| D[Gemini 2.0 Flash / Heuristic Engine]
    
    D --> E[search_documents]
    D --> F[lookup_operational_data]
    D --> G[calculate_policy_outcome]
    D --> H[stage_support_action]

    E -.->|Hierarchical RAG| I[(Knowledge Base PDFs)]
    F -.->|Tenant Isolated| J[(Operational DB JSON)]
    G -.->|Math Engine| K[Deterministic Outcomes]
    H -.->|HMAC Token| L[Client Confirmation Required]
```

---

## ⚖️ Source Reliability & Conflict Precedence Hierarchy

The source base is intentionally conflicting. The agent implements a strict **4-Tier Authority Hierarchy**:

> **Tier 1: Signed Customer Agreement** > **Tier 2: Current Policies & SOPs** > **Tier 3: Deprecated Policy v2** > **Tier 4: Historical Tickets**

### Conflict Scenarios Handled:
| Scenario | Candidate Data Conflict | Authoritative Resolution | Handled By |
| :--- | :--- | :--- | :--- |
| **Northstar Cancellation** | SOP v4 charges ₹250. `TKT-450` charged ₹250. | **Northstar Enterprise Agreement §2** waives all fees. `TKT-450` is flagged as incorrect. | `calculate_policy_outcome` |
| **LumenWorks Credit** | SOP v4 default is 2h delay / min(₹500, 10%). | **LumenWorks Agreement §3** overrides to **4 hours** / capped at **₹300**. | `calculate_policy_outcome` |
| **Bulk Upload Limits** | `TKT-451` claimed limit is 3,000 rows. | **Product Guide §1 + KI-208** confirms limit is **5,000 rows**. Bugs documented. | `search_documents` |

---

## 🛠 Agent Tools & Data Scoping Architecture

### Multi-Tenant Scoping Matrix
```typescript
// Enforced strictly in lib/access.ts
export function canAccessAccount(user: UserContext, targetAccountId: string): boolean {
  if (isInternal(user)) return true; // Ops Admin has cross-account access
  return user.account_id === targetAccountId; // Customers safely isolated
}
```

---

## 🧪 Evaluator Test Matrix

Try these test scenarios directly on the [Live Application](https://parcelpilot-ai-support-agent.vercel.app):

### 1️⃣ Persona: Alice Chen (`CUSTOMER` · `ACCT-001 Northstar Logistics`)
* **Prompt:** *"Can Northstar cancel ORD-1001 without a cancellation fee? Explain why."*
* **Outcome:** States fee is **INR 0**. Highlights Enterprise Agreement override.

### 2️⃣ Persona: Bob Iyer (`CUSTOMER` · `ACCT-002 LumenWorks`)
* **Prompt:** *"A pickup is three hours late because of carrier fault. Should I get a service credit?"*
* **Outcome:** States **NOT Eligible** due to LumenWorks' custom **4-hour delay threshold**.

### 3️⃣ Persona: Carol Mendes (`SUPPORT` · `Internal Staff`)
* **Prompt:** *"Is TKT-501 approaching or past SLA? Escalate if needed."*
* **Outcome:** Detects **P1 15-minute SLA breach**. Stages an HMAC-signed escalation action with a visual Confirm Card.

---

## 💻 Local Development & Deployment Guide

### Prerequisites
- Node.js 18+ (Node.js 20+ or 24+ recommended)
- Google AI Studio API Key (Optional — fallback deterministic engine works without a key)

### Local Setup
```bash
# Clone the repository
git clone https://github.com/ranjan-18/parcel-pilotAIAgent.git
cd parcel-pilotAIAgent

# Install dependencies
npm install

# Set environment variables
cp .env.example .env.local

# Run development server
npm run dev
```

### Vercel Deployment (1-Click)
1. Import repository on [Vercel](https://vercel.com/new).
2. Configure Environment Variables (`GEMINI_API_KEY`, `ACTION_SECRET`).
3. Click **Deploy**.

---
*Created by [Ranjan Kumar](https://github.com/ranjan-18) — Built to showcase robust AI engineering, deterministic fallbacks, and serverless architectures.*
