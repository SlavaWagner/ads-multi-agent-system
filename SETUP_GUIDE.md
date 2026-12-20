# SETUP GUIDE — `ads-multi-agent-system`

> **Created with Google Antigravity CLI (`agy`)** — Unofficial Google Ads **Multi-Agent-System**, MCP Server (63 Tools), and Self-Replicating Control Plane.

---

## 1. Prerequisites & Google Cloud OAuth2 Setup (Google Ads API v26)

> **Developer Token Retired (September 9, 2026):** Google officially retired Google Ads API Developer Tokens on **September 9, 2026**. **No Developer Token and no MCC (Manager) account are required.** API access and quotas are managed directly via your **Google Cloud Project**.

1. **Node.js `>= 18.0.0`**
2. **Google Antigravity CLI (`agy`)** installed in your terminal environment.
   *(Standalone non-Antigravity terminals trigger a prerequisite notice and exit unless `--inside-agy` or `--force` is supplied for development/CI.)*
3. **Google Cloud Project & OAuth2 Credentials** (targeting **Google Ads API v26**, drop-in compatible with `SlavaWagner/ai-ads-pipeline` and `SlavaWagner/ads-automation-kit`):
   * Google Cloud OAuth2 **Client ID** & **Client Secret** (Desktop app, or Web application with redirect URI `http://localhost:8085`)
   * Target **Customer ID** (10 digits, optional hyphens stripped automatically) and optional **MCC Login Customer ID** (only if accessing through an MCC)
   * **Gemini API Key** OR `"antigravity"` to route AI copy/advisory tasks through the interactive **Antigravity Agent Bridge**

### Step-by-Step Google Cloud Console & OAuth Consent Screen Setup

1. **Create or select a Google Cloud Project** at [https://console.cloud.google.com/](https://console.cloud.google.com/).
2. **Enable the Google Ads API**: Go to **APIs & Services → Library**, search for **Google Ads API**, and click **Enable**.
3. **Choose your API Access Level** in **Google Cloud Console → Google Ads API → Overview**:
   * **Test Access** is automatic (15,000 operations/day on Google Ads test accounts).
   * Apply directly in Cloud Console for **Explorer Access** (2,880 ops/day on live accounts, usually auto-approved), **Basic Access** (15,000 ops/day, requires brand verification), or **Standard Access** (unlimited).
4. **Configure the OAuth Consent Screen** (**Google Auth Platform → Branding / Audience / Data Access**):
   * Select **External** (or **Internal** for Google Workspace organizations).
   * Enter your **App name** and **Contact email**.
   * Under **Data Access**, add the scope `https://www.googleapis.com/auth/adwords`.
   * Under **Audience → Test users**, add your Google Ads email (required while in External Testing mode).
5. **Create an OAuth 2.0 Client ID** (**Google Auth Platform → Clients → Create Client**):
   * Select **Desktop app** (recommended), or **Web application** with Authorized redirect URI `http://localhost:8085`.
   * Copy `clientId` and `clientSecret`.
6. **Connect with `customerId`**: Run `ads-multi-agent-system setup` with your `customerId` (and optional `loginCustomerId` only if accessing via an MCC) — **no Developer Token needed!**

---

## 2. Installation

```bash
git clone https://github.com/SlavaWagner/ads-multi-agent-system.git
cd ads-multi-agent-system
npm install
npm link   # Optional: exposes `ads-multi-agent-system` and `ads-multi-agent-mcp` globally
```

---

## 3. Authentication (Drop-In Compatible with `ai-ads-pipeline`)

### Option A: Interactive Setup + Port `8085` OAuth2 Flow
Inside Antigravity CLI (`agy`):

```bash
ads-multi-agent-system setup
```

This wizard stores `config.json` in the exact `ai-ads-pipeline` schema, opens your browser to authorize scope `https://www.googleapis.com/auth/adwords` via `http://localhost:8085`, persists your offline `refreshToken`, and optionally registers the MCP server in `~/.gemini/config/mcp_config.json`.

### Option B: Import Existing `config.json`

```bash
ads-multi-agent-system config-import ../ai-ads-pipeline/config.json
ads-multi-agent-system status --live
```

Environment variable overrides are also supported:
`ADS_MAS_CONFIG`, `ADS_MAS_STORAGE_DIR`, `GOOGLE_ADS_CUSTOMER_ID`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN`, `GOOGLE_ADS_LOGIN_CUSTOMER_ID`, `GOOGLE_ADS_API_VERSION` (default: `v26`), `GEMINI_API_KEY` (and optional legacy `GOOGLE_ADS_DEVELOPER_TOKEN` if explicitly needed).

---

## 4. Registering the 63-Tool MCP Server in Antigravity

Run automatically:
```bash
ads-multi-agent-system install-agy
```

Or inspect the generated snippet first with `--dry-run`:
```json
{
  "mcpServers": {
    "ads-multi-agent-system": {
      "command": "node",
      "args": ["/path/to/ads-multi-agent-system/bin/mcp-server.js"],
      "env": {
        "AGY_SESSION": "1",
        "ADS_MAS_CONFIG": "/path/to/ads-multi-agent-system/config.json"
      }
    }
  }
}
```

Restart or reload Antigravity (`agy`) so all **56 Google Ads MCP Tools** and **7 Multi-Agent-System Tools** become callable inside chat.

---

## 5. Operating the 5-Pillar Multi-Agent-System & Guardrails

### Tiered Autonomy Safety Defaults
By default, **`ads-multi-agent-system` boots into `TIER_1` (Staged Execution)**:
* Switch to **Read-Only Audit (`TIER_0`)**:
  ```bash
  ads-multi-agent-system tier --set TIER_0
  ```
* Remain in **Staged Execution (`TIER_1`)**:
  ```bash
  ads-multi-agent-system tier --set TIER_1
  ```
  All created RSAs, PMax Asset Groups, Keywords, and Negative Exclusions are staged strictly as `PAUSED` with `validate_only=true` pre-flight check first.
* Authorize **Supervised Micro-Autonomy (`TIER_2`)**:
  ```bash
  ads-multi-agent-system tier --set TIER_2 --approve-by "your-name"
  ```
  Unlocks autonomous pausing of verified fatigued ads and activation of Swarm-approved winners while strictly enforcing `protectedCampaignIds`, `minImpressionsBeforePause`, `maxMutationsPerCycle`, and `maxBudgetShiftPct`.

### Continuous Heartbeat Event Listener
```bash
ads-multi-agent-system heartbeat --once
ads-multi-agent-system heartbeat --watch --interval 60
```

### Pre-Production + 5-Persona Calibrated Swarm + 14-Day Calibration
```bash
ads-multi-agent-system preproduce -t "B2B Lead Generation" -o "48h Performance Audit" -c 200
ads-multi-agent-system calibrate --min-age 14
ads-multi-agent-system memory --walter
```

### Self-Replicating `agents-build-agents` Workflow
```bash
# Scan live leverage bottlenecks & daily market trends -> stage sandboxed code
ads-multi-agent-system proposals scan

# Inspect staged proposal code & rationale
ads-multi-agent-system proposals list

# Explicitly approve & mount into live Agent Registry (never auto-activated without consent)
ads-multi-agent-system proposals approve <PROPOSAL_ID> --by "your-name"
```

---

## 6. Automated Verification

Run the offline verification suite anytime:
```bash
npm test
```
