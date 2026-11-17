import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { pathToFileURL } from 'url';
import axios from 'axios';
import * as cheerio from 'cheerio';
import chalk from 'chalk';
import { getConfig, resolveStorageDir } from '../config.js';
import { hasGeminiKey, generateText } from '../gemini.js';
import { getMemoryDir, readJsonFile, writeJsonFile, ensureDir } from '../memory.js';
import { BaseCliAgent, truncStr } from '../agents/BaseCliAgent.js';
import vectorMemory from './VectorMemoryStore.js';
import autonomyGatekeeper from './AutonomyGatekeeper.js';

const CURATED_FALLBACK_TRENDS = [
  {
    title: 'Google Ads PMax Asset Group Signal Diversification & Search Themes Optimization',
    source: 'offline_resilient_fallback',
    publishedAt: new Date().toISOString(),
    signalTag: 'pmax_signals',
    summary: 'Separating narrow First-Party/In-Market audience signals from broad exploration reduces PMax wasted CPA.'
  },
  {
    title: 'Automated Negative Keyword Harvesting for Broad Match & Search Intent Drift',
    source: 'offline_resilient_fallback',
    publishedAt: new Date().toISOString(),
    signalTag: 'search_waste',
    summary: 'Real-time search term n-gram mining isolates non-converting spend pockets across broad match keywords.'
  },
  {
    title: 'Hyper-Local Geo Efficiency & Budget Lost Impression Share Rebalancing',
    source: 'offline_resilient_fallback',
    publishedAt: new Date().toISOString(),
    signalTag: 'geo_budget',
    summary: 'Reallocating spend out of low-ROAS postal zones toward budget-constrained high-intent locations improves CPL.'
  },
  {
    title: 'Quality Score & Ad Strength Telemetry Diagnostics with Staged RSA Refresh',
    source: 'offline_resilient_fallback',
    publishedAt: new Date().toISOString(),
    signalTag: 'rank_qs',
    summary: 'Detecting Search Rank Lost IS alongside Ad Strength deficits guides targeted PAUSED RSA challengers.'
  }
];

function getSynthesizedRootDir() {
  return path.resolve(resolveStorageDir(), 'synthesized-agents');
}

function getStagingDir() {
  return path.join(getSynthesizedRootDir(), 'staging');
}

function getActiveDir() {
  return path.join(getSynthesizedRootDir(), 'active');
}

function getProposalsPath() {
  return path.join(getSynthesizedRootDir(), 'proposals.json');
}

/**
 * Queries daily Google Search / Google News / Google Trends RSS feeds for Google Ads AI automation trends,
 * falling back cleanly to resilient curated snapshots when offline/firewalled.
 */
export async function fetchDailyGoogleSearchTrends({ timeoutMs = 4500, skipNetwork = false } = {}) {
  const collected = [];

  if (!skipNetwork) {
    const urls = [
      'https://news.google.com/rss/search?q=Google+Ads+API+PMax+bidding+automation&hl=en-US&gl=US&ceid=US:en',
      'https://trends.google.com/trending/rss?geo=US'
    ];

    for (const url of urls) {
      try {
        const res = await axios.get(url, {
          timeout: timeoutMs,
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AdsMultiAgentSystemBot/1.0)' }
        });
        const $ = cheerio.load(res.data, { xmlMode: true });
        $('item')
          .slice(0, 6)
          .each((_, el) => {
            const title = $(el).find('title').text().trim();
            const link = $(el).find('link').text().trim();
            const pubDate = $(el).find('pubDate').text().trim();
            if (title) {
              collected.push({
                title,
                link,
                publishedAt: pubDate || new Date().toISOString(),
                source: url.includes('trends.google.com') ? 'google_trends_rss' : 'google_news_search_rss',
                signalTag: /pmax|performance max|asset/i.test(title)
                  ? 'pmax_signals'
                  : /keyword|search|negative/i.test(title)
                    ? 'search_waste'
                    : /budget|cpc|cpa|roas/i.test(title)
                      ? 'geo_budget'
                      : 'market_general'
              });
            }
          });
      } catch {
        // Resilient fallback handled below
      }
    }
  }

  const finalTrends = collected.length ? collected : CURATED_FALLBACK_TRENDS;
  for (const t of finalTrends.slice(0, 5)) {
    vectorMemory.upsertSync({
      customerId: 'global',
      type: 'market_trend',
      text: `${t.title} — ${t.summary || ''}`,
      metadata: t
    });
  }

  return {
    sourceMode: collected.length ? 'live_google_rss' : 'offline_resilient_fallback',
    fetchedAt: new Date().toISOString(),
    trends: finalTrends
  };
}

/**
 * Analyzes live Google Ads telemetry, Strategy gaps, and historical Meta-Agent feedback
 * to identify extreme-leverage opportunities (>= 70/100 score) warranting new specialized CLI Agents.
 */
export async function detectExtremeLeverageOpportunities(
  registry,
  {
    customerId = 'default',
    loginCustomerId = '',
    existingAgentIds = [],
    dateRange = 'LAST_30_DAYS',
    trendResult = null
  } = {}
) {
  const common = { customer_id: customerId, login_customer_id: loginCustomerId };

  const [campRes, stRes, adsRes, kwRes, pmaxRes, locRes] = await Promise.all([
    registry.invoke('report_campaigns', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] })),
    registry.invoke('report_search_terms', { ...common, date_range: dateRange, limit: 150 }).catch(() => ({ results: [] })),
    registry.invoke('report_ads', { ...common, date_range: dateRange, limit: 150 }).catch(() => ({ results: [] })),
    registry.invoke('report_keywords', { ...common, date_range: dateRange, limit: 150 }).catch(() => ({ results: [] })),
    registry.invoke('report_asset_groups', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] })),
    registry.invoke('report_locations', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] }))
  ]);

  const campaigns = campRes.results || [];
  const searchTerms = stRes.results || [];
  const ads = adsRes.results || [];
  const keywords = kwRes.results || [];
  const assetGroups = pmaxRes.results || [];
  const locations = locRes.results || [];

  const pastFeedback = vectorMemory.listEntries({ customerId, type: 'proposal_feedback', limit: 50 });
  const feedbackBonusByArchetype = {};
  for (const fb of pastFeedback) {
    const arch = fb.metadata?.archetype;
    if (arch) {
      feedbackBonusByArchetype[arch] = (feedbackBonusByArchetype[arch] || 0) + Number(fb.metadata?.deltaBonus || 0);
    }
  }

  const totalCost = campaigns.reduce((s, r) => s + Number(r.computed?.cost ?? (r.metrics?.costMicros || 0) / 1e6), 0) || 1;
  const searchWasteCost = searchTerms
    .filter((r) => Number(r.metrics?.conversions || 0) === 0)
    .reduce((s, r) => s + Number(r.computed?.cost ?? (r.metrics?.costMicros || 0) / 1e6), 0);
  const wasteShare = searchWasteCost / totalCost;

  const pmaxCost = campaigns
    .filter((c) => c.campaign?.advertisingChannelType === 'PERFORMANCE_MAX')
    .reduce((s, r) => s + Number(r.computed?.cost ?? (r.metrics?.costMicros || 0) / 1e6), 0);
  const budgetLostHigh = campaigns.filter((c) => Number(c.metrics?.searchBudgetLostImpressionShare || 0) >= 0.20 && Number(c.metrics?.conversions || 0) > 0);
  const rankLostHigh = campaigns.filter((c) => Number(c.metrics?.searchRankLostImpressionShare || 0) >= 0.25);
  const lowQsKeywords = keywords.filter((k) => Number(k.adGroupCriterion?.qualityInfo?.qualityScore || 10) <= 5);
  const poorAds = ads.filter((a) => a.adGroupAd?.adStrength === 'POOR' || a.adGroupAd?.adStrength === 'AVERAGE');

  const opportunities = [];
  const trends = trendResult?.trends || CURATED_FALLBACK_TRENDS;

  // Archetype 1: Search Term Bleed & Intent N-Gram Harvester
  if (!existingAgentIds.includes('synth-search-waste-harvester')) {
    const baseScore = Math.min(98, Math.round(52 + wasteShare * 110 + (searchTerms.length >= 2 ? 12 : 0) + (feedbackBonusByArchetype.search_waste || 0)));
    opportunities.push({
      archetype: 'search_waste',
      suggestedAgentId: 'synth-search-waste-harvester',
      agentName: 'Autonomous Search-Term N-Gram Bleed Harvester',
      category: 'Self-Built Search Defense',
      leverageScore: baseScore,
      pairedTools: ['report_search_terms', 'report_keywords', 'exclude_negative_search_terms', 'create_keywords'],
      estimatedImpact: `Detects ${(wasteShare * 100).toFixed(1)}% zero-conversion search term spend (€${searchWasteCost.toFixed(2)}) for staged negative exclusion & exact-match promotion.`,
      accountEvidence: {
        zeroConversionSearchCost: Number(searchWasteCost.toFixed(2)),
        wasteSharePct: Number((wasteShare * 100).toFixed(1)),
        searchTermsAnalyzed: searchTerms.length
      },
      matchedTrend: trends.find((t) => t.signalTag === 'search_waste') || trends[0]
    });
  }

  // Archetype 2: PMax Signal Diversification & Asset Group Auditor
  if (!existingAgentIds.includes('synth-pmax-signal-architect')) {
    const pmaxShare = pmaxCost / totalCost;
    const baseScore = Math.min(
      96,
      Math.round(48 + pmaxShare * 70 + (assetGroups.length <= 2 && pmaxShare > 0.2 ? 25 : 8) + (feedbackBonusByArchetype.pmax_signals || 0))
    );
    opportunities.push({
      archetype: 'pmax_signals',
      suggestedAgentId: 'synth-pmax-signal-architect',
      agentName: 'PMax 5-Tier Signal Architect & Strength Guard',
      category: 'Self-Built PMax Optimization',
      leverageScore: baseScore,
      pairedTools: ['report_asset_groups', 'report_audiences', 'search_audience_segments', 'create_asset_group'],
      estimatedImpact: `Audits ${(pmaxShare * 100).toFixed(1)}% PMax spend share against Strategy 08 (Narrow / 30s Visitor / Broad audience signals) and stages PAUSED expansion groups.`,
      accountEvidence: {
        pmaxSpendSharePct: Number((pmaxShare * 100).toFixed(1)),
        assetGroupsCount: assetGroups.length
      },
      matchedTrend: trends.find((t) => t.signalTag === 'pmax_signals') || trends[0]
    });
  }

  // Archetype 3: Budget Headroom & Geo Efficiency Rebalancer
  if (!existingAgentIds.includes('synth-budget-geo-rebalancer')) {
    const baseScore = Math.min(
      95,
      Math.round(50 + budgetLostHigh.length * 18 + (locations.length < 10 ? 14 : 6) + (feedbackBonusByArchetype.geo_budget || 0))
    );
    opportunities.push({
      archetype: 'geo_budget',
      suggestedAgentId: 'synth-budget-geo-rebalancer',
      agentName: 'Budget-Lost IS & Micro-Geo Rebalancer',
      category: 'Self-Built Budget & Geo Leverage',
      leverageScore: baseScore,
      pairedTools: ['report_campaigns', 'report_impression_share', 'report_locations', 'create_budget_and_adjust_bidding'],
      estimatedImpact: `Captures lost converting impression share across ${budgetLostHigh.length} budget-capped campaign(s) + isolates regional CPA pockets.`,
      accountEvidence: {
        budgetConstrainedConvertingCampaigns: budgetLostHigh.length,
        locationRowsAnalyzed: locations.length
      },
      matchedTrend: trends.find((t) => t.signalTag === 'geo_budget') || trends[0]
    });
  }

  // Archetype 4: Quality Score & Search Rank IS Remediation Agent
  if (!existingAgentIds.includes('synth-rank-qs-remediator')) {
    const baseScore = Math.min(
      94,
      Math.round(45 + rankLostHigh.length * 15 + lowQsKeywords.length * 6 + poorAds.length * 5 + (feedbackBonusByArchetype.rank_qs || 0))
    );
    opportunities.push({
      archetype: 'rank_qs',
      suggestedAgentId: 'synth-rank-qs-remediator',
      agentName: 'Quality Score & Ad-Strength Remediator',
      category: 'Self-Built Search Rank Recovery',
      leverageScore: baseScore,
      pairedTools: ['report_keywords', 'report_ads', 'report_impression_share', 'create_ad'],
      estimatedImpact: `Addresses ${rankLostHigh.length} Search Rank-constrained campaign(s), ${lowQsKeywords.length} low-QS keyword(s), and ${poorAds.length} weak RSA(s).`,
      accountEvidence: {
        rankLostCampaigns: rankLostHigh.length,
        lowQualityKeywords: lowQsKeywords.length,
        weakAdsCount: poorAds.length
      },
      matchedTrend: trends.find((t) => t.signalTag === 'rank_qs') || trends[0]
    });
  }

  opportunities.sort((a, b) => b.leverageScore - a.leverageScore);
  return {
    customerId,
    analyzedAt: new Date().toISOString(),
    opportunities,
    extremeLeverageCandidates: opportunities.filter((o) => o.leverageScore >= 70)
  };
}

/**
 * Generates clean, self-contained, sandbox-safe ESM code for a newly proposed CLI Agent.
 */
export async function synthesizeAgentModuleSource(opportunity, registeredToolNames = new Set()) {
  const validTools = (opportunity.pairedTools || []).filter((t) => registeredToolNames.has(t));
  const primaryReportTool = validTools.find((t) => t.startsWith('report_')) || 'report_campaigns';
  const secondaryTool = validTools.find((t) => t !== primaryReportTool && t.startsWith('report_')) || primaryReportTool;

  const cfg = getConfig();
  if (hasGeminiKey(cfg.geminiApiKey)) {
    try {
      const llmCode = await generateText({
        systemPrompt: `You synthesize a single safe ESM JavaScript factory module for ads-multi-agent-system.
Must export: export function createSynthesizedAgent({ BaseCliAgent, chalk, truncStr, vectorMemory, autonomyGatekeeper }) { ... return new GeneratedAgent(); }
NO external imports, NO fs/child_process/eval/process.exit. Only invoke tools from ${JSON.stringify(validTools)}. Return raw JS code only without markdown fences.`,
        userPrompt: `Opportunity: ${JSON.stringify(opportunity)}\nID: ${opportunity.suggestedAgentId}\nName: ${opportunity.agentName}`,
        jsonMode: false,
        allowInteractiveBridge: false
      });
      if (llmCode && llmCode.includes('export function createSynthesizedAgent')) {
        const clean = llmCode.replace(/^```(?:javascript|js)?/i, '').replace(/```$/i, '').trim();
        const check = validateSynthesizedAgentCode(clean, registeredToolNames);
        if (check.valid) return clean;
      }
    } catch {
      // Fallback cleanly to deterministic blueprint synthesizer
    }
  }

  // Deterministic parameterized ESM agent code generator
  return `/**
 * Autonomously synthesized CLI Agent generated by agents-build-agents (Meta-Agent)
 * Trend Basis: ${String(opportunity.matchedTrend?.title || 'Account Telemetry').replace(/\*\//g, '')}
 * Leverage Score: ${opportunity.leverageScore}/100
 */
export function createSynthesizedAgent({ BaseCliAgent, chalk, truncStr, vectorMemory, autonomyGatekeeper }) {
  class SynthesizedLeverageAgent extends BaseCliAgent {
    constructor() {
      super({
        id: ${JSON.stringify(opportunity.suggestedAgentId)},
        name: ${JSON.stringify(opportunity.agentName)},
        group: 'SYNTHESIZED',
        category: ${JSON.stringify(opportunity.category)},
        sourceSkillFolder: 'agents-build-agents (${opportunity.archetype})',
        description: ${JSON.stringify(opportunity.estimatedImpact)},
        pairedTools: ${JSON.stringify(validTools)}
      });
    }

    async run(registry, ctx = {}) {
      this.printBanner(ctx);
      const cid = ctx.customerId || 'default';
      const dateRange = ctx.dateRange || 'LAST_30_DAYS';
      const policy = autonomyGatekeeper.getPolicy();

      const primary = await this.invoke(registry, ${JSON.stringify(primaryReportTool)}, { date_range: dateRange, limit: 80 }, ctx)
        .catch(() => ({ results: [] }));
      const secondary = await this.invoke(registry, ${JSON.stringify(secondaryTool)}, { date_range: dateRange, limit: 80 }, ctx)
        .catch(() => ({ results: [] }));

      const rows = primary.results || [];
      const secondaryRows = secondary.results || [];

      const report = {
        agentId: this.id,
        customerId: cid,
        executedAt: new Date().toISOString(),
        activeTier: policy.tier,
        leverageScoreAtSynthesis: ${opportunity.leverageScore},
        primaryTool: ${JSON.stringify(primaryReportTool)},
        primaryRowCount: rows.length,
        secondaryRowCount: secondaryRows.length,
        sampleFindings: rows.slice(0, 10),
        recommendedNextStep:
          policy.tier === 'TIER_0'
            ? 'Read-Only Audit Mode active: review findings and stage PAUSED actions under Tier 1.'
            : 'Ready for staged PAUSED optimization or supervised Tier 2 execution within guardrails.'
      };

      vectorMemory.upsertSync({
        customerId: cid,
        type: 'synthesized_agent_run',
        text: 'Executed self-built agent ' + this.id + ' (' + rows.length + ' primary rows evaluated)',
        metadata: { agentId: this.id, primaryRowCount: rows.length }
      });

      this.saveArtifact(report, Boolean(ctx.json));
      if (ctx.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(chalk.green('Self-built agent "' + this.id + '" analyzed ' + rows.length + ' records via ${primaryReportTool}.'));
        console.log(chalk.cyan('Active Autonomy Tier: ' + policy.tier + ' | ' + truncStr(report.recommendedNextStep, 76)));
      }
      return report;
    }
  }

  return new SynthesizedLeverageAgent();
}
`;
}

/**
 * Security & Contract Validator Sandbox:
 * Blocks dangerous Node primitives, checks JS compilation syntax, and verifies all pairedTools exist.
 */
export function validateSynthesizedAgentCode(codeSource, registeredToolNames = new Set()) {
  const issues = [];
  const forbiddenPatterns = [
    { re: /\bchild_process\b/i, msg: 'Forbidden primitive: child_process' },
    { re: /\beval\s*\(/i, msg: 'Forbidden primitive: eval()' },
    { re: /\bnew\s+Function\b/i, msg: 'Forbidden primitive: Function constructor' },
    { re: /\bprocess\.exit\b/i, msg: 'Forbidden primitive: process.exit' },
    { re: /\b(rmSync|unlinkSync|rmdirSync)\b/i, msg: 'Forbidden destructive filesystem call' },
    { re: /\bimport\s*\(/i, msg: 'Forbidden dynamic import()' }
  ];

  for (const rule of forbiddenPatterns) {
    if (rule.re.test(codeSource)) {
      issues.push(rule.msg);
    }
  }

  if (!codeSource.includes('export function createSynthesizedAgent')) {
    issues.push('Missing required export: export function createSynthesizedAgent(...)');
  }

  // Strip ESM `export ` keyword and verify JS compilation cleanly in VM without running it
  const transformed = codeSource.replace(/export\s+function\s+createSynthesizedAgent/, 'function createSynthesizedAgent') +
    '\n;createSynthesizedAgent;';
  let factoryFn;
  try {
    const script = new vm.Script(transformed, { filename: 'synthesized-agent-sandbox.js' });
    factoryFn = script.runInNewContext({ JSON, Date, Math, Array, Object, String, Number, Boolean, Set, Map });
  } catch (err) {
    issues.push(`Syntax / VM compilation failed: ${err.message}`);
  }

  let agentInstance = null;
  if (typeof factoryFn === 'function') {
    try {
      agentInstance = factoryFn({ BaseCliAgent, chalk, truncStr, vectorMemory, autonomyGatekeeper });
      if (!(agentInstance instanceof BaseCliAgent)) {
        issues.push('Factory return value must inherit from BaseCliAgent.');
      }
      if (typeof agentInstance.run !== 'function') {
        issues.push('Synthesized agent must define async run(registry, ctx).');
      }
      if (registeredToolNames.size > 0) {
        for (const t of agentInstance.pairedTools || []) {
          if (!registeredToolNames.has(t)) {
            issues.push(`Hallucinated or unregistered MCP tool: "${t}"`);
          }
        }
      }
    } catch (err) {
      issues.push(`Contract instantiation error: ${err.message}`);
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    descriptor: agentInstance ? agentInstance.getDescriptor() : null
  };
}

export class SelfBuilderEngine {
  static listProposals(statusFilter = null) {
    const data = readJsonFile(getProposalsPath(), { proposals: [] });
    const list = data.proposals || [];
    if (!statusFilter) return list;
    return list.filter((p) => p.status === statusFilter);
  }

  static _saveProposals(proposals) {
    writeJsonFile(getProposalsPath(), { updatedAt: new Date().toISOString(), proposals });
  }

  /**
   * End-to-end Self-Replicating cycle:
   * 1) Researches daily Google Search/Trends for newest automation methods
   * 2) Inspects Google Ads Account telemetry for extreme-leverage gaps (>= threshold)
   * 3) Synthesizes sandbox-verified agent code into staging/
   * 4) Dispatches Human-in-the-Loop Activation Proposals (never auto-activates unapproved code)
   */
  static async runSelfReplicationCycle(
    registry,
    {
      customerId = 'default',
      loginCustomerId = '',
      existingAgentIds = [],
      leverageThreshold = 68,
      skipNetworkTrends = false
    } = {}
  ) {
    const trendResult = await fetchDailyGoogleSearchTrends({ skipNetwork: skipNetworkTrends });
    const oppScan = await detectExtremeLeverageOpportunities(registry, {
      customerId,
      loginCustomerId,
      existingAgentIds,
      trendResult
    });

    const registeredTools = new Set(registry.list().map((t) => t.name));
    const proposals = this.listProposals();
    const pendingOrActiveIds = new Set(
      proposals.filter((p) => p.status === 'PENDING_APPROVAL' || p.status === 'APPROVED').map((p) => p.agentId)
    );

    const eligible = oppScan.opportunities.filter(
      (o) => o.leverageScore >= leverageThreshold && !pendingOrActiveIds.has(o.suggestedAgentId)
    );

    // Fallback to top opportunity if caller lowered/custom threshold missed everything & nothing pending yet
    const targets = eligible.length ? eligible.slice(0, 2) : [];
    const createdProposals = [];

    ensureDir(getStagingDir());

    for (const opp of targets) {
      const code = await synthesizeAgentModuleSource(opp, registeredTools);
      const sandbox = validateSynthesizedAgentCode(code, registeredTools);
      if (!sandbox.valid) {
        continue;
      }

      const proposalId = `PROP-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const stagingPath = path.join(getStagingDir(), `${opp.suggestedAgentId}.mjs`);
      fs.writeFileSync(stagingPath, code, 'utf8');

      const record = {
        proposalId,
        createdAt: new Date().toISOString(),
        status: 'PENDING_APPROVAL',
        customerId,
        agentId: opp.suggestedAgentId,
        agentName: opp.agentName,
        archetype: opp.archetype,
        category: opp.category,
        leverageScore: opp.leverageScore,
        estimatedImpact: opp.estimatedImpact,
        pairedTools: sandbox.descriptor.pairedTools,
        accountEvidence: opp.accountEvidence,
        marketTrendBasis: opp.matchedTrend,
        stagingPath,
        activePath: null,
        sandboxVerified: true,
        approvedAt: null,
        approvedBy: null,
        feedback: null
      };

      proposals.unshift(record);
      createdProposals.push(record);
    }

    if (createdProposals.length) {
      this._saveProposals(proposals);
    }

    return {
      customerId,
      ranAt: new Date().toISOString(),
      trendSourceMode: trendResult.sourceMode,
      trendsDiscovered: trendResult.trends.slice(0, 5),
      opportunitiesEvaluated: oppScan.opportunities,
      newProposalsCreated: createdProposals,
      pendingProposalsTotal: proposals.filter((p) => p.status === 'PENDING_APPROVAL').length
    };
  }

  static approveProposal(proposalId, { approvedBy = 'operator', registeredToolNames = new Set() } = {}) {
    const proposals = this.listProposals();
    const idx = proposals.findIndex((p) => p.proposalId === proposalId);
    if (idx < 0) {
      throw new Error(`Proposal "${proposalId}" not found.`);
    }
    const prop = proposals[idx];
    if (!fs.existsSync(prop.stagingPath)) {
      throw new Error(`Staging code missing for "${proposalId}": ${prop.stagingPath}`);
    }

    const code = fs.readFileSync(prop.stagingPath, 'utf8');
    const sandbox = validateSynthesizedAgentCode(code, registeredToolNames);
    if (!sandbox.valid) {
      throw new Error(`Sandbox security validation failed before activation: ${sandbox.issues.join(' | ')}`);
    }

    ensureDir(getActiveDir());
    const activePath = path.join(getActiveDir(), `${prop.agentId}.mjs`);
    fs.writeFileSync(activePath, code, 'utf8');

    proposals[idx] = {
      ...prop,
      status: 'APPROVED',
      activePath,
      approvedBy,
      approvedAt: new Date().toISOString()
    };
    this._saveProposals(proposals);

    vectorMemory.upsertSync({
      customerId: prop.customerId || 'default',
      type: 'proposal_feedback',
      text: `Operator APPROVED self-built agent ${prop.agentId} (archetype=${prop.archetype}, leverage=${prop.leverageScore})`,
      metadata: {
        proposalId,
        agentId: prop.agentId,
        archetype: prop.archetype,
        decision: 'APPROVED',
        deltaBonus: 8
      }
    });

    return proposals[idx];
  }

  static rejectProposal(proposalId, { reason = 'Rejected by operator', rejectedBy = 'operator' } = {}) {
    const proposals = this.listProposals();
    const idx = proposals.findIndex((p) => p.proposalId === proposalId);
    if (idx < 0) {
      throw new Error(`Proposal "${proposalId}" not found.`);
    }
    const prop = proposals[idx];
    proposals[idx] = {
      ...prop,
      status: 'REJECTED',
      rejectedBy,
      rejectedAt: new Date().toISOString(),
      rejectionReason: reason
    };
    this._saveProposals(proposals);

    vectorMemory.upsertSync({
      customerId: prop.customerId || 'default',
      type: 'proposal_feedback',
      text: `Operator REJECTED self-built agent ${prop.agentId} (${prop.archetype}): ${reason}`,
      metadata: {
        proposalId,
        agentId: prop.agentId,
        archetype: prop.archetype,
        decision: 'REJECTED',
        deltaBonus: -15
      }
    });

    return proposals[idx];
  }

  /**
   * Self-improving reinforcement feedback once an approved self-built agent proves real account leverage.
   */
  static recordOutcomeFeedback(proposalId, { actualLeverageGain = 10, notes = '' } = {}) {
    const proposals = this.listProposals();
    const idx = proposals.findIndex((p) => p.proposalId === proposalId);
    if (idx < 0) {
      throw new Error(`Proposal "${proposalId}" not found.`);
    }
    const prop = proposals[idx];
    proposals[idx].feedback = {
      recordedAt: new Date().toISOString(),
      actualLeverageGain: Number(actualLeverageGain),
      notes
    };
    this._saveProposals(proposals);

    vectorMemory.upsertSync({
      customerId: prop.customerId || 'default',
      type: 'proposal_feedback',
      text: `Self-built agent ${prop.agentId} outcome feedback: leverageGain=${actualLeverageGain} | ${notes}`,
      metadata: {
        proposalId,
        agentId: prop.agentId,
        archetype: prop.archetype,
        deltaBonus: Number(actualLeverageGain) >= 5 ? 12 : -8
      }
    });

    return proposals[idx];
  }

  /**
   * Dynamically loads all operator-approved self-built agents from storage/synthesized-agents/active/.
   */
  static async loadActiveSynthesizedAgents() {
    const activeDir = getActiveDir();
    if (!fs.existsSync(activeDir)) return [];

    const files = fs.readdirSync(activeDir).filter((f) => f.endsWith('.mjs') || f.endsWith('.js'));
    const loaded = [];
    for (const file of files) {
      const fullPath = path.join(activeDir, file);
      try {
        const mod = await import(`${pathToFileURL(fullPath).href}?v=${fs.statSync(fullPath).mtimeMs}`);
        if (typeof mod.createSynthesizedAgent === 'function') {
          const instance = mod.createSynthesizedAgent({
            BaseCliAgent,
            chalk,
            truncStr,
            vectorMemory,
            autonomyGatekeeper
          });
          if (instance instanceof BaseCliAgent) {
            loaded.push(instance);
          }
        }
      } catch {
        // Skip broken active modules safely without taking down the CLI
      }
    }
    return loaded;
  }
}

export default SelfBuilderEngine;
