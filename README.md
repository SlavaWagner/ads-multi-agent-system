# ads-multi-agent-system

> **Disclaimer (Unofficial Project):** This project is an **unofficial** Google Ads **Multi-Agent-System** control plane and Model Context Protocol (MCP) server built for educational and agency engineering workflows. It is not affiliated with, endorsed by, or maintained by Google LLC.
> **Built with Antigravity CLI:** Created using the **Google Antigravity CLI (`agy`)** and engineered to run **exclusively inside Antigravity CLI** (`agy`).
> **Mutate Warning:** Includes active **Google Ads API Mutate functions** governed by **Tiered Autonomy Shields (`TIER_0`, `TIER_1` Staged `PAUSED`, `TIER_2` Supervised Micro-Autonomy)** and mandatory `validate_only=true` pre-flight validation.

---

## Why a "Multi-Agent-System" Instead of Isolated Scripts?

Traditional Google Ads automation scripts execute sequentially: you run a command, pull an ad, generate variants, score them, and upload once.

**`ads-multi-agent-system`** operates **permanently between the advertiser and the Google Ads API** as a continuous **Central Multi-Agent-System Control Plane** unifying:
1. **[`SlavaWagner/ads-automation-kit`](https://github.com/SlavaWagner/ads-automation-kit)** — All **56 Google Ads MCP API Tools**, **16 Paired MCP Domain Agents**, and **9 API-Grounded R&D Intelligence Agents**, plus
2. **[`SlavaWagner/ai-ads-pipeline`](https://github.com/SlavaWagner/ai-ads-pipeline)** — All **11 Google Ads Optimization Strategies (`01–11`)**, Mass Creative Pre-Production (up to **400 variants across 40 angles**), **25 High-Conversion Hooks**, **6-D Decision Matrix**, **Holt-Winters ETS Forecaster**, **OAuth2 Port-8085 Auth**, and **Antigravity Agent Bridge**, PLUS
3. **The 5 Architectural Pillars & Self-Replicating `agents-build-agents` Swarm** described below.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/system-circuit-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/system-circuit.png">
    <img src="docs/images/system-circuit.png" alt="Multi Agent System für Google Ads — Master Architecture Circuit" width="100%">
  </picture>
  <br>
  <em>System Circuit Architecture — <a href="docs/system-circuit.html">View interactive standalone widget</a></em>
</p>

```text
                       +-------------------------------------------------------+
                       |              MULTI-AGENT-SYSTEM CORE                  |
                       |                                                       |
 Google Ads Account  <-+-> Pillar 1: Perception Engine & Event Listener       |
 (Search / PMax API)   |              (Change Events, Fatigue, 11-Strategy)    |
                       |                            |                          |
                       |                            v                          |
                       |   Pillar 2: Episodic & Semantic Vector Memory         |
                       |              (90d+ History, Walter Rejections, Cosine)|
                       |                            |                          |
                       |                            v                          |
                       |   Pillar 3: Pre-Production & 5-Agent Weighted Swarm   |
                       |              (Walter + 4 Council Personas, 400 Vars)  |
                       |                            |                          |
                       |                            v                          |
                       |   Pillar 4: Closed-Loop 14-Day Swarm Calibration      |
                       |              (Prediction vs. Reality Weight Learning) |
                       |                            |                          |
                       |                            v                          |
                       |   Pillar 5: Tiered Autonomy Gatekeeper (Tier 0 / 1 / 2)
                       +----------------------------+--------------------------+
                                                    |
                                                    v
                       +-------------------------------------------------------+
                       |   SELF-REPLICATING META-AGENT: agents-build-agents    |
                       |   Daily Google Search Trends + Leverage Gap Scanner   |
                       |   -> Sandbox Validation -> Staging -> Human Approval   |
                       |   -> Live Mount into AgentRegistry + Outcome Learning |
                       +-------------------------------------------------------+
```

---

## The 5 Architectural Pillars

### Pillar 1 — Perception Engine & Continuous Event Listener (`mas-heartbeat`)
* Rather than waiting passively for manual commands, [`PerceptionEngine`](src/mas/PerceptionEngine.js) operates as a continuous **Event Listener** polling live Google Ads telemetry (`heartbeat --once` or continuous `--watch` listener mode).
* Automatically detects **unseen `change_event` mutations** (synced into Episodic Memory), **Creative Fatigue** (CTR decay vs peer benchmarks & `POOR` Ad Strength), **Rising CPA**, **Budget Exhaustion** (`search_budget_lost_impression_share`), **Rank IS Losses**, and **statistical Z-score anomalies**.
* Continuously audits your account's live compliance and performance against all **11 Strategies (`01–11`)** via [`ElevenStrategiesAuditor`](src/mas/ElevenStrategiesAuditor.js).

### Pillar 2 — Episodic & Semantic Vector Memory (`VectorMemoryStore`)
* Zero-native-dependency 384-dimensional hybrid semantic vector engine ([`VectorMemoryStore`](src/mas/VectorMemoryStore.js)) persisted at `storage/memory/vector-store.json` (with optional Gemini `text-embedding-004` upgrade).
* **Fine-Grained Metadata Filtering**: Store and query past learnings, test outcomes, or Walter rejections with high-precision filters:
  * By Campaign / Ad Group ID (`campaignId`, `adGroupId`)
  * By Target Audience & Copywriting Framework (`targetAudience`, `framework`)
  * By Angle Name & Category (`angleName`, `category`)
  * By Outcome Status (`WINNER`, `FAILED`, `NEUTRAL`, `SCALED`, `PAUSED`)
  * By Multi-Tags (`tags: ['pmax', 'high-ticket', 'leadgen']`)
  * By Hard Metric Thresholds (`minCtr`, `maxCpl`, `minRoas`)
* **Long-Term Memory Retention**: Remembers what was tested **3+ months (`>= 90 days`) ago**, which metaphors succeeded or failed for Audience X, and **which angles Walter (The Skeptic) repeatedly rejected**.
* **Direct Agent Integration**: Accessible via CLI (`ads-multi-agent-system memory --search ... --outcome WINNER --max-cpl 25 --tags "high-ticket"`) and MCP tools (`mas_memory_search` & `mas_memory_record_learning`). Consulted automatically prior to every creative pre-production cycle.

### Pillar 3 — Pre-Production & 5-Persona Calibrated Swarm (`mas-swarm-preproduce`)
* Unifies [`PreproductionEngine`](src/mas/PreproductionEngine.js), [`DecisionMatrix`](src/mas/DecisionMatrix.js), [`ETSForecaster`](src/mas/ETSForecaster.js), and [`SwarmEngine`](src/mas/SwarmEngine.js).
* Scrapes live landing page context, recalls Walter vetoes & historical test outcomes from Vector Memory, synthesizes up to **400 English ad variants across 40 angles**, applies **25 High-Conversion Hooks** & **13 Business/Copywriting Frameworks**, scores via the **6-D Decision Matrix (`Grade A–D`)**, and projects **30-day Holt-Winters ETS trends**.
* Evaluates top contenders with the **5-Persona Council** led by **Walter (The Skeptic)** (`walter`, `elena`, `marcus`, `sophia`, `david`), logging formal CTR (%) and CPL predictions into `predictions-ledger.json`.

### Pillar 4 — Closed Feedback Loop & Swarm Auto-Calibration (`mas-calibrate`)
* Suppose the Swarm predicts **7.8% CTR** and **45 EUR CPL**. After **14 days** (configurable via `--min-age`), [`ClosedLoopCalibrator`](src/mas/ClosedLoopCalibrator.js) pulls actual Google Ads `report_ads` / `report_campaigns` performance.
* Computes Prediction-vs-Reality errors and attributes accuracy per persona via bounded multiplicative reinforcement learning (`storage/memory/swarm-weights.json`):
  * If Walter warned against hype and reality missed forecast, **Walter's decision weight automatically increases** while over-optimistic personas are down-weighted.
  * Every real-world media spend cycle makes future predictions sharper.

### Pillar 5 — Tiered Autonomy Shields & Guardrails (`AutonomyGatekeeper`)
* Enforced persistently across Heartbeat, Multi-Agent-System pipelines, and MCP safety wrappers ([`AutonomyGatekeeper`](src/mas/AutonomyGatekeeper.js)):

| Tier | Policy Name | Behavior & Safety Scope |
| :--- | :--- | :--- |
| **`TIER_0`** | **Read-Only Audit** | Zero Google Ads mutations permitted. Detects strategy gaps, fatigue, anomalies, and emits Action Briefs. |
| **`TIER_1`** | **Staged Execution *(Default)*** | Generates new ads, PMax asset groups, keywords, and negative exclusions and uploads **strictly as `PAUSED`** after `validate_only=true` pre-flight check (Human-in-the-Loop release required). |
| **`TIER_2`** | **Supervised Micro-Autonomy** | Requires explicit operator authorization (`tier --set TIER_2 --approve-by <name>`). Pauses verified fatigued assets and activates pre-tested Swarm winner assets within hard guardrails (`maxMutationsPerCycle`, `minImpressionsBeforePause`, `maxBudgetShiftPct`, `protectedCampaignIds`, `requireSwarmWinnerToEnable`). |

---

## Self-Replicating Meta-Agent: `agents-build-agents`

When the account shows **extreme-leverage bottlenecks** (e.g., high zero-conversion Search Term waste, PMax audience signal blindness, budget-constrained converting winners, or Search Rank / Quality Score crises):
1. [`SelfBuilderEngine`](src/mas/SelfBuilderEngine.js) scans live account telemetry alongside **daily Google Search & Google Trends RSS signals** (with resilient offline fallback if air-gapped).
2. Designs a targeted new ESM CLI Agent module inheriting [`BaseCliAgent`](src/agents/BaseCliAgent.js) and invoking only valid registered MCP tools.
3. Validates the synthesized code inside a **security & contract VM sandbox** (blocking `child_process`, `eval`, `Function`, `process.exit`, filesystem deletes, and hallucinated tool names).
4. Writes the agent into `storage/synthesized-agents/staging/` and raises an **Activation Proposal** (`PENDING_APPROVAL`) — **never auto-activating unreviewed code**.
5. Upon explicit operator approval (`proposals approve <proposalId>`), promotes the module to `storage/synthesized-agents/active/` and dynamically mounts it into the live [`AgentRegistry`](src/agents/agentRegistry.js). Post-execution leverage feedback teaches the Meta-Agent what to build next.

---

## Complete Built-In Inventory (`63 MCP Tools` + `31+ CLI Agents`)

### 1. Central Multi-Agent-System & Meta Agents (`6` Agents)
* `mas-heartbeat` — Perception Engine & Continuous 11-Strategy Audit Loop (`--once` / `--watch`)
* `mas-swarm-preproduce` — 400-Variant Pre-Production, 6-D Decision Matrix & 5-Persona Swarm Pipeline
* `mas-calibrate` — 14-Day Closed Feedback Loop & Persona Weight Calibrator
* `mas-governance` — Tier 0 / 1 / 2 Guardrail Manager, Semantic Vector Search & Walter Veto Log
* `mas-11-strategies` — Live 11-Strategy Compliance Auditor (`01–11`) & Interactive SOP Advisor
* `agents-build-agents` — Self-Replicating Meta-Agent (Daily Market Trends + Extreme-Leverage Agent Synthesizer)

### 2. Paired MCP Domain Agents (`16` Agents covering 1:1 all `56` Google Ads API Tools)
`account-explorer`, `campaign-agent`, `ad-group-agent`, `ad-creative-agent`, `pmax-asset-group-agent`, `keyword-agent`, `search-term-agent`, `change-history-listener`, `audience-agent`, `placement-agent`, `location-geo-agent`, `bidding-budget-agent`, `dayparting-schedule-agent`, `asset-extensions-agent`, `conversion-attribution-agent`, `recommendations-agent`

### 3. API-Grounded R&D Intelligence Agents (`9` Agents)
`rd-angle-discovery`, `rd-asset-generator`, `rd-asset-testing`, `rd-asset-intelligence`, `rd-budget-scaling`, `rd-search-term-intel`, `rd-anomaly-health`, `rd-format-placement`, `rd-predictive-forecast`

### 4. MCP Server Tools (`63` Total)
* **56 Google Ads MCP Tools**: `5 CORE`, `5 RESEARCH`, `22 REPORT`, `24 MUTATE` (complete parity with `ads-automation-kit`).
* **7 Multi-Agent-System MCP Tools**: `mas_heartbeat_audit`, `mas_memory_search`, `mas_memory_record_learning`, `mas_swarm_predict`, `mas_swarm_calibrate`, `mas_autonomy_status`, `mas_self_build_proposals`.

---

## Antigravity-Exclusive Execution & Quick Start (Google Ads API v26)

> **Developer Token Retired (September 9, 2026):** Google officially retired Google Ads API Developer Tokens on **September 9, 2026**. **No Developer Token and no MCC account are required.** API access levels and daily quotas are managed directly via your **Google Cloud Project**.

`ads-multi-agent-system` targets **Google Ads API v26** and enforces execution inside **Google Antigravity CLI (`agy`)** via `ANTIGRAVITY_*` or `AGY_*` environment context (or explicit `--inside-agy` / `--force` for CI & developer testing).

### Google Cloud Console & OAuth Consent Screen Setup

1. **Create or select a Google Cloud Project** at [https://console.cloud.google.com/](https://console.cloud.google.com/).
2. **Enable the Google Ads API**: Go to **APIs & Services → Library**, search for **Google Ads API**, and click **Enable**.
3. **Choose API Access Level** in **Google Cloud Console → Google Ads API → Overview**: **Test Access** (15,000 ops/day on test accounts) is automatic; apply for **Explorer Access** (2,880 ops/day live, usually auto-approved), **Basic Access** (15,000 ops/day, requires brand verification), or **Standard Access** (unlimited).
4. **Configure the OAuth Consent Screen** (**Google Auth Platform → Branding / Audience / Data Access**): set External or Internal, add app name & contact email, add scope `https://www.googleapis.com/auth/adwords`, and add your Google Ads email under **Test Users** if in External Testing mode.
5. **Create an OAuth 2.0 Client ID** (**Desktop app**, or **Web application** with Authorized redirect URI `http://localhost:8085`) and copy `clientId` & `clientSecret`.
6. **Run `ads-multi-agent-system setup`** with your `customerId` (and optional `loginCustomerId` only if accessing through an MCC) — **no Developer Token needed!**

```bash
git clone https://github.com/SlavaWagner/ads-multi-agent-system.git
cd ads-multi-agent-system
npm install

# Inside Antigravity CLI (or pass --inside-agy):
ads-multi-agent-system setup          # Configure credentials, Port-8085 OAuth2 & Antigravity MCP
ads-multi-agent-system status --live  # Verify OAuth2, Tier policy, Swarm weights & live Google Ads access
ads-multi-agent-system                # Launch Interactive Multi-Agent-System Central Control Plane
```

### Core CLI Commands
```bash
ads-multi-agent-system config-import ../ai-ads-pipeline/config.json   # Drop-in config migration
ads-multi-agent-system heartbeat --once                               # Single Perception + 11-Strategy audit pass
ads-multi-agent-system heartbeat --watch --interval 60                # Continuous background Event Listener
ads-multi-agent-system preproduce -t "B2B SaaS Audits" -c 200         # 200 variants + Vector recall + 5-Persona Swarm
ads-multi-agent-system calibrate --min-age 14                         # Closed-loop 5-Persona weight update
ads-multi-agent-system tier --set TIER_2 --approve-by operator        # Enable guarded Micro-Autonomy
ads-multi-agent-system memory --walter                                # Review angles rejected by Walter
ads-multi-agent-system proposals scan                                 # Run agents-build-agents synthesis
ads-multi-agent-system proposals approve <proposalId>                 # Promote & mount self-built agent
ads-multi-agent-system agents                                         # List all 31+ built-in & self-built agents
ads-multi-agent-system run <agentId>                                  # Execute any agent directly
ads-multi-agent-system tools                                          # Inspect all 63 MCP tools
ads-multi-agent-system install-agy                                    # Register MCP in ~/.gemini/config/mcp_config.json
```

---

## Verification Suite

Run the 14-part automated verification suite (covering Antigravity guard, OAuth2 config schema, 63 MCP tools, 31 built-in agents, cosine semantic memory & 90d+ lookback, Walter veto & 14-day closed-loop calibration, Tier 0/1/2 enforcement, Heartbeat + 11-Strategy audit, `agents-build-agents` security sandbox & hot-mounting, live JSON-RPC stdio MCP handshake, and fine-grained vector memory metadata filtering):

```bash
npm test
```

See [SETUP_GUIDE.md](SETUP_GUIDE.md) for detailed OAuth2, Google Cloud Console, and Antigravity MCP integration steps.

---

## ⚡ Built with Google Antigravity CLI

This project was built and optimized with the **Google Antigravity CLI** (`agy`). It features deep native integration into Antigravity IDE and CLI agent loops, structured JSON-RPC Stdio MCP protocol bindings, safety circuit breakers, and zero-leak guardrails.

---

## License

MIT License — see [LICENSE](LICENSE). Copyright (c) 2026 Slava Wagner.


---

## Optional: Customer Google Cloud BigQuery Export (`gcloud` SDK)

Clients can optionally sync all generated AI ad assets, Antigravity AI agent responses, Change History Event Listener logs, 5-Persona Swarm predictions, autonomy decisions, and angle test outcomes directly into their own **Google Cloud BigQuery** project using a uniform naming convention (`swa_ads_mas`).

### Prerequisite: Google Cloud SDK (`gcloud`)
1. Install the Google Cloud SDK: https://cloud.google.com/sdk/docs/install
2. Authenticate in your CLI: `gcloud auth login`
3. Set your GCP project: `gcloud config set project <YOUR_GCP_PROJECT_ID>`
4. Enable BigQuery API: `gcloud services enable bigquery.googleapis.com`

### Uniform Dataset & Tables (`swa_ads_mas`)
- `fact_mas_generated_assets` — Generated RSA/PMax AI variants, 6-D Decision Matrix scores, Walter veto verdicts
- `fact_mas_agent_responses` — Antigravity AI strategic analyses & agent run artifacts
- `fact_mas_event_listener_logs` — Change History Listener ledger, before/after impact assessments & Heartbeat Perception events
- `fact_mas_swarm_predictions` — 5-Persona Swarm predictions & 14-day closed-loop calibration outcomes
- `fact_mas_decisions_log` — Autonomy Tier 0/1/2 mutation & decision audit log
- `fact_mas_angle_tests` — Angle Knowledge Base, episodic learnings & Walter rejection memory
- `meta_sync_runs` — Sync audit trail
- Views: `v_mas_executive_summary`, `v_mas_learning_feed`

### CLI & Agent Commands
```bash
# Interactive setup & gcloud prerequisite check (creates dataset, 7 tables & 2 views)
ads-multi-agent-system bq-setup

# Check gcloud status & local records ready for export
ads-multi-agent-system bq-status

# Push all generated assets, responses & event logs to BigQuery (free NDJSON batch load)
ads-multi-agent-system bq-push

# Run any CLI agent and immediately push outputs to BigQuery
ads-multi-agent-system run mas-swarm-preproduction --push-bq

# Or invoke via CLI Agent / MCP Tool:
ads-multi-agent-system run mas-bigquery-sync
```
