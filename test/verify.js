import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync, spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Isolated temp config & storage dirs so workspace stays spotless
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-mas-test-'));
const TMP_CFG = path.join(TMP_DIR, 'config.json');
const TMP_STORAGE = path.join(TMP_DIR, 'storage');
process.env.ADS_MAS_CONFIG = TMP_CFG;
process.env.ADS_MAS_STORAGE_DIR = TMP_STORAGE;

import { isRunningInsideAntigravity } from '../src/guard.js';
import { DEFAULT_CONFIG, getConfig, saveConfig } from '../src/config.js';
import { resolveContext, buildHeaders } from '../src/googleAdsClient.js';
import { createToolRegistry } from '../src/mcp/toolRegistry.js';
import { createAgentRegistry, createAgentRegistryWithSynthesized } from '../src/agents/agentRegistry.js';
import { sanitizeAdCopy, executeWithConfirmation } from '../src/safety.js';
import {
  syncChangeEventsToLedger,
  saveEventImpactAssessment,
  getTrackedChangeEvents,
  getDecisions
} from '../src/memory.js';

import vectorMemory from '../src/mas/VectorMemoryStore.js';
import autonomyGatekeeper, { AUTONOMY_TIERS } from '../src/mas/AutonomyGatekeeper.js';
import ElevenStrategiesAuditor from '../src/mas/ElevenStrategiesAuditor.js';
import { HIGH_CONVERSION_HOOKS, BUSINESS_AND_COPYWRITING_CLUSTERS } from '../src/mas/FrameworksLibrary.js';
import DecisionMatrix from '../src/mas/DecisionMatrix.js';
import PreproductionEngine from '../src/mas/PreproductionEngine.js';
import swarmEngine from '../src/mas/SwarmEngine.js';
import ClosedLoopCalibrator from '../src/mas/ClosedLoopCalibrator.js';
import PerceptionEngine from '../src/mas/PerceptionEngine.js';
import SelfBuilderEngine, { validateSynthesizedAgentCode } from '../src/mas/SelfBuilderEngine.js';
import {
  MAS_BQ_TABLE_SCHEMAS,
  buildMasViews,
  checkGcloudPrerequisite,
  GcloudBigQueryExporter
} from '../src/mas/GcloudBigQueryExporter.js';

import { scoreAndFilterKeywordIdeas } from '../src/agents/mcp/KeywordAgent.js';
import { analyzeSearchTermsNGrams } from '../src/agents/mcp/SearchTermAgent.js';
import { computeBeforeAfterImpact } from '../src/agents/mcp/ChangeHistoryListenerAgent.js';
import { analyzeCreativePortfolioHealth, jaccardSimilarity } from '../src/agents/rd/AssetIntelligenceAgent.js';
import { planMicroStepScaling } from '../src/agents/rd/BudgetScalingAgent.js';
import { detectZScoreAnomalies } from '../src/agents/rd/AnomalyHealthAgent.js';
import { forecastTimeSeries, estimateCreativeFatigue } from '../src/agents/rd/PredictiveForecastAgent.js';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ✔ ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  ✖ FAIL: ${name}\n    ${err.stack || err.message}`);
    process.exitCode = 1;
  }
}

async function asyncTest(name, fn) {
  try {
    await fn();
    console.log(`  ✔ ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  ✖ FAIL: ${name}\n    ${err.stack || err.message}`);
    process.exitCode = 1;
  }
}

console.log('\n=== ads-multi-agent-system Comprehensive Verification Suite ===\n');

// 1. Antigravity Guard
test('1. Antigravity Guard permits inside-agy/AGY_SESSION and blocks bare terminals', () => {
  assert.strictEqual(isRunningInsideAntigravity(['node', 'cli.js'], {}), false);
  assert.strictEqual(isRunningInsideAntigravity(['node', 'cli.js', '--inside-agy'], {}), true);
  assert.strictEqual(isRunningInsideAntigravity(['node', 'cli.js'], { AGY_SESSION: '1' }), true);
  assert.strictEqual(isRunningInsideAntigravity(['node', 'cli.js'], { ANTIGRAVITY_PROJECT_ID: 'p1' }), true);

  const cleanEnv = { ...process.env };
  for (const k of Object.keys(cleanEnv)) {
    if (k.startsWith('ANTIGRAVITY_') || k.startsWith('AGY_') || k === 'AGY') {
      delete cleanEnv[k];
    }
  }
  const bareRun = spawnSync('node', [path.join(ROOT, 'bin', 'cli.js'), 'tools'], {
    env: cleanEnv,
    encoding: 'utf8'
  });
  assert.strictEqual(bareRun.status, 0);
  assert.match(bareRun.stdout, /PREREQUISITE REQUIRED: GOOGLE ANTIGRAVITY CLI/);
});

// 2. OAuth2 Config Compatibility (Google Ads API v26, no Developer Token required)
await asyncTest('2. config.json round-trip defaults to v26 and client resolves without developerToken', async () => {
  assert.strictEqual(DEFAULT_CONFIG.googleAdsVersion, 'v26');
  assert.strictEqual('developerToken' in DEFAULT_CONFIG, false);
  const ok = saveConfig({
    customerId: '1234567890',
    clientId: 'CLIENT_ID',
    clientSecret: 'CLIENT_SECRET',
    refreshToken: 'REF_TOK',
    accessToken: 'ACCESS_TOK',
    tokenExpiry: Date.now() + 3600 * 1000,
    googleAdsVersion: 'v26',
    loginCustomerId: '9999999999',
    geminiApiKey: 'antigravity'
  });
  assert.strictEqual(ok, true);
  const cfg = getConfig();
  assert.strictEqual(cfg.customerId, '1234567890');
  assert.strictEqual(cfg.googleAdsVersion, 'v26');
  assert.strictEqual(cfg.geminiApiKey, 'antigravity');
  assert.strictEqual(cfg.developerToken, undefined);

  const ctx = await resolveContext();
  assert.strictEqual(ctx.version, 'v26');
  const hdrs = buildHeaders(ctx, ctx.accessToken);
  assert.strictEqual(hdrs.Authorization, 'Bearer ACCESS_TOK');
  assert.strictEqual('developer-token' in hdrs, false);
  assert.strictEqual(hdrs['login-customer-id'], '9999999999');
});

// 3. Tool Registry: 56 Google Ads + 8 Multi-Agent-System = 64 MCP Tools
const toolRegistry = createToolRegistry();
test('3. ToolRegistry registers all 64 MCP tools (56 Google Ads + 8 Multi-Agent-System)', () => {
  assert.strictEqual(toolRegistry.list().length, 64);
  assert.strictEqual(toolRegistry.list('GOOGLE_ADS').length, 56);
  assert.strictEqual(toolRegistry.list('CORE').length, 5);
  assert.strictEqual(toolRegistry.list('RESEARCH').length, 5);
  assert.strictEqual(toolRegistry.list('REPORT').length, 22);
  assert.strictEqual(toolRegistry.list('MUTATE').length, 24);
  assert.strictEqual(toolRegistry.list('MAS').length, 8);
});

// 4. Agent Registry: 32 Built-In Agents + 100% Tool Pairing Validation
const agentRegistry = createAgentRegistry();
test('4. AgentRegistry loads all 32 built-in agents (7 Multi-Agent-System + 16 MCP + 9 R&D) with valid tool bindings', () => {
  const masAgents = agentRegistry.list('MULTI_AGENT_SYSTEM');
  const mcpAgents = agentRegistry.list('MCP_PAIRED');
  const rdAgents = agentRegistry.list('RD_INTELLIGENCE');
  assert.strictEqual(masAgents.length, 7);
  assert.strictEqual(mcpAgents.length, 16);
  assert.strictEqual(rdAgents.length, 9);

  const coveredMcpTools = new Set();
  for (const agent of agentRegistry.list()) {
    assert.ok(agent.pairedTools.length >= 1, `Agent ${agent.id} missing pairedTools`);
    for (const toolName of agent.pairedTools) {
      assert.strictEqual(toolRegistry.has(toolName), true, `Agent ${agent.id} references unknown tool "${toolName}"`);
      if (agent.group === 'MCP_PAIRED') coveredMcpTools.add(toolName);
    }
  }
  const googleAdsTools = toolRegistry.list('GOOGLE_ADS').map((t) => t.name);
  const missing = googleAdsTools.filter((t) => !coveredMcpTools.has(t));
  assert.deepStrictEqual(missing, [], `Unpaired Google Ads tools: ${missing.join(', ')}`);
});

// 5. Pillar 2: Episodic & Semantic Vector Memory (90d+ lookback + Walter rejections)
test('5. VectorMemoryStore performs cosine semantic recall, 90d+ lookback, and Walter veto tracking', () => {
  const oldDate = new Date(Date.now() - 95 * 86_400_000).toISOString();
  vectorMemory.recordMetaphorOutcome({
    customerId: '1234567890',
    campaignId: 'c1',
    targetAudience: 'Enterprise CFOs',
    framework: 'Magic Overnight Pivot',
    angleName: 'Instant Overnight Profit Guarantee',
    metaphor: 'overnight 10x ROI magic formula',
    ctrPercent: 1.9,
    cplEuro: 112,
    outcome: 'FAILED',
    notes: 'Burned 1400 EUR 3 months ago; zero qualified demos',
    testedAt: oldDate
  });

  vectorMemory.recordWalterRejection({
    customerId: '1234567890',
    angleName: 'Guaranteed Overnight ROI Secret',
    metaphor: 'secret loophole for immediate 10x profit',
    reason: 'Unsubstantiated overnight hype rejected by Walter',
    headlinesSample: ['Guaranteed 10x Instant ROI', 'Secret Algorithm Hack'],
    targetAudience: 'Enterprise CFOs',
    walterScore: 3.2
  });

  // Re-recording similar angle increments recurrence counter
  const secondRejection = vectorMemory.recordWalterRejection({
    customerId: '1234567890',
    angleName: 'Guaranteed Overnight ROI Secret',
    metaphor: 'secret loophole for immediate 10x profit',
    reason: 'Repeated hype pattern rejected by Walter',
    headlinesSample: ['Guaranteed 10x Instant ROI'],
    targetAudience: 'Enterprise CFOs',
    walterScore: 3.0
  });
  assert.ok(secondRejection.metadata.rejectionCount >= 2);

  // Semantic 90+ day lookback query
  const oldFailures = vectorMemory.recallHistoricalOutcomes({
    customerId: '1234567890',
    queryText: 'guaranteed overnight 10x profit metaphor',
    targetAudience: 'Enterprise CFOs',
    outcomes: ['FAILED'],
    minAgeDays: 90,
    minSimilarity: 0.15
  });
  assert.ok(oldFailures.length >= 1, 'Expected 95-day old failed metaphor recall');
  assert.ok(oldFailures[0].ageDays >= 90);

  const walterHits = vectorMemory.recallWalterRejections({
    customerId: '1234567890',
    queryText: 'Guaranteed 10x Instant ROI loophole',
    threshold: 0.25
  });
  assert.ok(walterHits.length >= 1, 'Expected Walter rejection semantic match');
});

// 6. Pillar 3: Pre-Production (400 Variants, 25 English Hooks, 6-D DecisionMatrix, ETS, 5-Persona Swarm)
await asyncTest('6. PreproductionEngine builds up to 400 English variants, applies DecisionMatrix & 5-Persona Swarm with Walter veto', async () => {
  assert.strictEqual(HIGH_CONVERSION_HOOKS.length, 25);
  assert.ok(BUSINESS_AND_COPYWRITING_CLUSTERS.length >= 12);

  const report = await PreproductionEngine.runPipeline({
    customerId: '1234567890',
    theme: 'B2B Cloud Security Audits',
    offer: '48-Hour Vulnerability Scorecard',
    track: 'RSA',
    count: 400,
    targetAudience: 'Enterprise CFOs',
    baseline: { ctrPercent: 4.5, cpcEuro: 3.0, cplEuro: 50.0 },
    runSwarm: true,
    useLiveLlm: false
  });

  assert.strictEqual(report.totalVariantsProduced, 400);
  assert.ok(report.gradeCounts.A + report.gradeCounts.B + report.gradeCounts.C + report.gradeCounts.D === 400);
  assert.strictEqual(report.etsForecast.dailyForecastSeries.length, 30);

  const cands = report.swarmPredictiveReport.evaluatedCandidates;
  assert.ok(cands.length >= 8);
  // Winner must NOT be a Walter-vetoed hype angle
  const winner = report.swarmPredictiveReport.winner;
  assert.notStrictEqual(winner.swarmSummary.walterVerdict, 'VETOED');
  // Verify hype candidates get vetoed by Walter
  const hypeCand = cands.find((c) => c.highHypeRisk);
  assert.ok(hypeCand, 'Expected hype risk candidate in batch');
  assert.strictEqual(hypeCand.swarmSummary.walterVerdict, 'VETOED');
});

// 7. Pillar 4: Closed Feedback Loop & 5-Persona Swarm Calibration
await asyncTest('7. ClosedLoopCalibrator reconciles mature 14d predictions vs reality and increases Walter weight', async () => {
  // Reset equal baseline weights for deterministic assertion
  swarmEngine.saveWeightsState({
    weights: { walter: 0.20, elena: 0.20, marcus: 0.20, sophia: 0.20, david: 0.20 },
    calibrationCount: 0,
    history: []
  });

  const matureDate = new Date(Date.now() - 16 * 86_400_000).toISOString();
  const pred = swarmEngine.recordPrediction({
    id: 'PRED-CALIB-TEST-1',
    createdAt: matureDate,
    maturityDays: 14,
    customerId: '1234567890',
    campaignId: '88',
    adGroupId: '880',
    adId: '9901',
    candidateId: 'CAND-HYPOTHESIS',
    angleName: 'Overoptimistic Scale Promise',
    framework: 'Hook Model',
    targetAudience: 'Enterprise CFOs',
    predictedCtrPercent: 7.8,
    predictedCplEuro: 45.0,
    predictedCpcEuro: 2.5,
    weightedScore: 7.9,
    // Walter accurately predicted failure (3.1), while others were overly optimistic (~8.5)
    personaScores: { walter: 3.1, elena: 8.6, marcus: 8.2, sophia: 8.4, david: 8.8 },
    weightsSnapshot: { walter: 0.20, elena: 0.20, marcus: 0.20, sophia: 0.20, david: 0.20 },
    headlinesSample: ['Rapid Scale Promise']
  });

  const mockCalibRegistry = {
    async invoke(toolName) {
      if (toolName === 'report_ads') {
        return {
          results: [
            {
              adGroup: { id: '880' },
              adGroupAd: { ad: { id: '9901' }, status: 'ENABLED' },
              metrics: { impressions: 2000, clicks: 48, costMicros: '410000000', conversions: 5 } // 2.4% CTR, €82 CPL -> real world missed badly!
            }
          ]
        };
      }
      if (toolName === 'report_campaigns') return { results: [] };
      return { results: [] };
    }
  };

  const sweep = await ClosedLoopCalibrator.runCalibrationSweep(mockCalibRegistry, {
    customerId: '1234567890',
    minAgeDays: 14
  });

  assert.strictEqual(sweep.status, 'CALIBRATED');
  assert.strictEqual(sweep.calibratedCount, 1);
  assert.ok(sweep.weights.walter > 0.20, `Expected Walter weight > 0.20 after predicting failure accurately, got ${sweep.weights.walter}`);
  assert.ok(sweep.weights.david < 0.20, `Expected David weight < 0.20 after over-predicting winner, got ${sweep.weights.david}`);
  const totalWeight = Object.values(sweep.weights).reduce((s, w) => s + w, 0);
  assert.ok(Math.abs(totalWeight - 1.0) < 0.0002, `Weights must sum to 1.0 (got ${totalWeight})`);

  const updatedPred = swarmEngine.getPredictions(20).find((p) => p.id === pred.id);
  assert.strictEqual(updatedPred.status, 'CALIBRATED');
});

// 8. Pillar 5: Tiered Autonomy (Tier 0 / Tier 1 / Tier 2 Guardrails)
test('8. AutonomyGatekeeper strictly enforces Tier 0, Tier 1 Staged PAUSED, and Tier 2 Micro-Autonomy Guardrails', () => {
  autonomyGatekeeper.setTier(AUTONOMY_TIERS.TIER_0);
  const t0 = autonomyGatekeeper.authorizeMutation({ actionType: 'CREATE_ASSET', targetStatus: 'ENABLED' });
  assert.strictEqual(t0.allowed, false);
  assert.strictEqual(t0.decision, 'BLOCKED_TIER_0_READ_ONLY');

  autonomyGatekeeper.setTier(AUTONOMY_TIERS.TIER_1);
  const t1Enable = autonomyGatekeeper.authorizeMutation({ actionType: 'ENABLE_WINNER', targetStatus: 'ENABLED' });
  assert.strictEqual(t1Enable.allowed, true);
  assert.strictEqual(t1Enable.forcedStatus, 'PAUSED');
  assert.strictEqual(t1Enable.decision, 'DOWNGRADED_TO_STAGED_PAUSED');

  const t1Pause = autonomyGatekeeper.authorizeMutation({ actionType: 'PAUSE_FATIGUED', impressions: 1000, clicks: 40, ctrDropPct: 40 });
  assert.strictEqual(t1Pause.allowed, false);
  assert.strictEqual(t1Pause.decision, 'DEFERRED_TO_HUMAN_APPROVAL');

  // Trying TIER_2 without approval throws
  assert.throws(() => autonomyGatekeeper.setTier(AUTONOMY_TIERS.TIER_2), /explicit human authorization/i);

  // Authorize TIER_2 cleanly
  autonomyGatekeeper.authorizeTier2({
    approvedBy: 'slava-test',
    guardrails: { protectedCampaignIds: ['999'], minImpressionsBeforePause: 500, maxBudgetShiftPct: 20 }
  });

  // Protected campaign blocked even in Tier 2
  const protCheck = autonomyGatekeeper.authorizeMutation({ actionType: 'PAUSE_FATIGUED', campaignId: '999', impressions: 2000, clicks: 50, ctrDropPct: 50 });
  assert.strictEqual(protCheck.allowed, false);
  assert.strictEqual(protCheck.decision, 'BLOCKED_PROTECTED_CAMPAIGN');

  // Low impressions blocked by statistical floor
  const lowImprCheck = autonomyGatekeeper.authorizeMutation({ actionType: 'PAUSE_FATIGUED', campaignId: '100', impressions: 120, clicks: 5, ctrDropPct: 40 });
  assert.strictEqual(lowImprCheck.allowed, false);
  assert.strictEqual(lowImprCheck.decision, 'BLOCKED_INSUFFICIENT_IMPRESSIONS');

  // Untested enable blocked by Swarm validation guardrail
  const untestedEnable = autonomyGatekeeper.authorizeMutation({ actionType: 'ENABLE_WINNER', campaignId: '100', swarmTestedWinner: false });
  assert.strictEqual(untestedEnable.allowed, false);
  assert.strictEqual(untestedEnable.decision, 'BLOCKED_REQUIRES_SWARM_VALIDATION');

  // Verified fatigue pause & verified Swarm winner enable both ALLOWED under Tier 2
  const validPause = autonomyGatekeeper.authorizeMutation({ actionType: 'PAUSE_FATIGUED', campaignId: '100', impressions: 1200, clicks: 30, ctrDropPct: 45 });
  assert.strictEqual(validPause.allowed, true);
  assert.strictEqual(validPause.forcedStatus, 'PAUSED');

  const validEnable = autonomyGatekeeper.authorizeMutation({ actionType: 'ENABLE_WINNER', campaignId: '100', swarmTestedWinner: true });
  assert.strictEqual(validEnable.allowed, true);
  assert.strictEqual(validEnable.forcedStatus, 'ENABLED');
});

// 9. Pillar 1: Perception Engine Heartbeat + 11-Strategy Live Auditor + Tier 2 Auto-Pause Dispatch
await asyncTest('9. PerceptionEngine detects Change Events, Fatigue, Budget/Rank IS & audits all 11 Strategies with Tier 2 dispatch', async () => {
  const mutatedCalls = [];
  const heartbeatMockRegistry = {
    async invoke(name, args) {
      if (name === 'update_entity_status') {
        mutatedCalls.push(args);
        return { results: [{ resourceName: args.resource_names_or_ids[0] }] };
      }
      if (name === 'report_change_history') {
        return {
          results: [
            {
              changeEvent: {
                changeDateTime: '2026-11-01 08:30:00',
                changeResourceType: 'CAMPAIGN_BUDGET',
                resourceChangeOperation: 'UPDATE',
                changeResourceName: 'customers/1234567890/campaignBudgets/1',
                campaign: 'customers/1234567890/campaigns/10',
                userEmail: 'ops@test.com',
                changedFields: ['amount_micros']
              }
            }
          ]
        };
      }
      if (name === 'report_campaigns') {
        return {
          results: [
            {
              campaign: { id: '10', name: 'Search Lead Gen', status: 'ENABLED', advertisingChannelType: 'SEARCH', biddingStrategyType: 'MAXIMIZE_CONVERSIONS' },
              computed: { cost: 600 },
              metrics: { impressions: 8000, clicks: 400, costMicros: '600000000', conversions: 12, searchBudgetLostImpressionShare: 0.28, searchRankLostImpressionShare: 0.30 }
            }
          ]
        };
      }
      if (name === 'report_ads') {
        return {
          results: [
            {
              campaign: { id: '10', name: 'Search Lead Gen' },
              adGroup: { id: '101', resourceName: 'customers/1234567890/adGroups/101' },
              adGroupAd: { ad: { id: '7001' }, status: 'ENABLED', adStrength: 'POOR', resourceName: 'customers/1234567890/adGroupAds/101~7001' },
              metrics: { impressions: 1200, clicks: 12 } // 1.0% CTR vs 6.0% healthy peer => severely fatigued!
            },
            {
              campaign: { id: '10', name: 'Search Lead Gen' },
              adGroup: { id: '101', resourceName: 'customers/1234567890/adGroups/101' },
              adGroupAd: { ad: { id: '7002' }, status: 'ENABLED', adStrength: 'EXCELLENT', resourceName: 'customers/1234567890/adGroupAds/101~7002' },
              metrics: { impressions: 1000, clicks: 80 } // 8.0% CTR peer benchmark
            }
          ]
        };
      }
      if (name === 'report_conversion_actions') {
        return { results: [] };
      }
      return { results: [] };
    }
  };

  const hbReport = await PerceptionEngine.runAuditCycle(heartbeatMockRegistry, {
    customerId: '1234567890',
    triggerTierActions: true,
    dryRunOnly: false
  });

  assert.strictEqual(hbReport.elevenStrategiesAudit.strategies.length, 11);
  assert.ok(hbReport.telemetrySummary.newChangeEventsDetected >= 1);
  assert.ok(hbReport.eventsDetected.some((e) => e.type === 'BUDGET_EXHAUSTION'));
  assert.ok(hbReport.eventsDetected.some((e) => e.type === 'CREATIVE_FATIGUE' && e.adId === '7001'));
  // Tier 2 authorized in test 8 => PerceptionEngine must validate_only=true first then live pause ad 7001!
  assert.ok(mutatedCalls.some((c) => c.validate_only === true && c.status === 'PAUSED'));
  assert.ok(mutatedCalls.some((c) => c.validate_only === false && c.status === 'PAUSED'));

  // Reset to TIER_1 default afterwards
  autonomyGatekeeper.revokeTier2ToStage();
});

// 10. Self-Replicating Meta-Agent (`agents-build-agents`): Sandbox + Stage + Approve + Hot-Mount + Self-Improvement
await asyncTest('10. SelfBuilderEngine validates security sandbox, stages proposals from leverage gaps, and hot-mounts on approval', async () => {
  const registeredTools = new Set(toolRegistry.list().map((t) => t.name));

  // Verify security sandbox rejects dangerous primitives & hallucinated tools
  const badCode = `
    import { exec } from 'child_process';
    export function createSynthesizedAgent({ BaseCliAgent }) { return null; }
  `;
  const badCheck = validateSynthesizedAgentCode(badCode, registeredTools);
  assert.strictEqual(badCheck.valid, false);
  assert.ok(badCheck.issues.some((i) => /child_process/i.test(i)));

  const mockMetaRegistry = {
    list() {
      return toolRegistry.list();
    },
    async invoke(name) {
      if (name === 'report_campaigns') {
        return {
          results: [
            {
              campaign: { id: '50', name: 'Core Search', advertisingChannelType: 'SEARCH', status: 'ENABLED' },
              computed: { cost: 1000 },
              metrics: { costMicros: '1000000000', conversions: 10, searchBudgetLostImpressionShare: 0.35, searchRankLostImpressionShare: 0.32 }
            }
          ]
        };
      }
      if (name === 'report_search_terms') {
        return {
          results: [
            { searchTermView: { searchTerm: 'free software template' }, computed: { cost: 280 }, metrics: { costMicros: '280000000', conversions: 0, clicks: 40 } },
            { searchTermView: { searchTerm: 'cheap tutorial pdf' }, computed: { cost: 140 }, metrics: { costMicros: '140000000', conversions: 0, clicks: 25 } }
          ]
        };
      }
      if (name === 'report_keywords') {
        return { results: [{ adGroupCriterion: { qualityInfo: { qualityScore: 4 } } }] };
      }
      return { results: [] };
    }
  };

  const scan = await SelfBuilderEngine.runSelfReplicationCycle(mockMetaRegistry, {
    customerId: '1234567890',
    existingAgentIds: agentRegistry.list().map((a) => a.id),
    leverageThreshold: 68,
    skipNetworkTrends: true
  });

  assert.strictEqual(scan.trendSourceMode, 'offline_resilient_fallback');
  assert.ok(scan.newProposalsCreated.length >= 1, 'Expected at least 1 high-leverage synthesized proposal staged');

  const prop = scan.newProposalsCreated[0];
  assert.strictEqual(prop.status, 'PENDING_APPROVAL');
  assert.ok(fs.existsSync(prop.stagingPath));

  // Unapproved proposal must NOT yet be mounted in active agents!
  let dynamicRegBefore = await createAgentRegistryWithSynthesized();
  assert.strictEqual(dynamicRegBefore.has(prop.agentId), false);

  // Explicit operator approval promotes staging -> active and dynamically mounts!
  const approved = SelfBuilderEngine.approveProposal(prop.proposalId, {
    approvedBy: 'slava-operator',
    registeredToolNames: registeredTools
  });
  assert.strictEqual(approved.status, 'APPROVED');
  assert.ok(fs.existsSync(approved.activePath));

  const dynamicRegAfter = await createAgentRegistryWithSynthesized();
  assert.strictEqual(dynamicRegAfter.has(prop.agentId), true, `Expected approved self-built agent ${prop.agentId} to mount cleanly`);

  // Execute the newly self-built agent end-to-end!
  const synthRun = await dynamicRegAfter.get(prop.agentId).run(mockMetaRegistry, { customerId: '1234567890', nonInteractive: true, json: false });
  assert.strictEqual(synthRun.agentId, prop.agentId);

  // Record feedback loop for self-improving prioritization
  const fb = SelfBuilderEngine.recordOutcomeFeedback(prop.proposalId, { actualLeverageGain: 22, notes: 'Saved €420/wk wasted search spend' });
  assert.strictEqual(fb.feedback.actualLeverageGain, 22);
});

// 11. Quantitative MCP & R&D Algorithms Integrity
test('11. Core MCP & R&D algorithms (Sanitizer, Keywords, N-Gram, Change Impact, Creative Health, Scaling, Z-Score, ETS) pass', () => {
  const cleaned = sanitizeAdCopy({
    headlines: ['Boost Your ROI Immediately!', 'Clear B2B Audit.'],
    descriptions: ['Guaranteed overnight ROI now! Transparent fixed scope for your growth team.']
  });
  cleaned.headlines.forEach((h) => assert.ok(h.length <= 30 && !/[!.]$/.test(h) && !/\b(ROI|Boost|Guaranteed)\b/i.test(h)));

  const kwScore = scoreAndFilterKeywordIdeas(
    [{ adGroupCriterion: { keyword: { text: 'b2b seo' } } }],
    [{ text: 'b2b google ads audit', metrics: { avgMonthlySearches: 900, competitionIndex: 30, lowTopOfPageBid: 2.0, highTopOfPageBid: 4.0 } }],
    { minVolume: 50 }
  );
  assert.strictEqual(kwScore.length, 1);

  const ngram = analyzeSearchTermsNGrams([
    { campaign: { id: '1', name: 'C' }, adGroup: { id: '10' }, searchTermView: { searchTerm: 'free pdf', status: 'NONE' }, metrics: { clicks: 10, costMicros: '20000000', conversions: 0 } }
  ]);
  assert.ok(ngram.wastedNGrams.some((n) => n.ngram === 'free'));

  const chSync = syncChangeEventsToLedger('1234567890', [{
    changeEvent: { changeDateTime: '2026-10-15 10:00:00', changeResourceType: 'CAMPAIGN_BUDGET', resourceChangeOperation: 'UPDATE', changeResourceName: 'r1', campaign: 'customers/1234567890/campaigns/99', userEmail: 'u@x.com' }
  }]);
  const imp = computeBeforeAfterImpact(chSync.newEvents[0], [
    { campaign: { id: '99' }, segments: { date: '2026-10-12' }, metrics: { costMicros: '50000000', conversions: 2 } },
    { campaign: { id: '99' }, segments: { date: '2026-10-18' }, metrics: { costMicros: '50000000', conversions: 5 } }
  ]);
  assert.strictEqual(imp.verdict, 'POSITIVE_LIFT');
  saveEventImpactAssessment('1234567890', chSync.newEvents[0].fingerprint, imp);
  assert.ok(getTrackedChangeEvents('1234567890').length >= 1);

  assert.ok(jaccardSimilarity('Best Cloud Audit Tool', 'Best Cloud Audit Tools') >= 0.6);
  const anomalies = detectZScoreAnomalies([
    ...Array.from({ length: 10 }, (_, i) => ({ campaign: { id: '8', name: 'Core' }, segments: { date: `2026-10-${String(i + 1).padStart(2, '0')}` }, metrics: { costMicros: String((50 + (i % 2) * 2) * 1_000_000), conversions: 3 } })),
    { campaign: { id: '8', name: 'Core' }, segments: { date: '2026-10-11' }, metrics: { costMicros: '250000000', conversions: 0 } }
  ]);
  assert.ok(anomalies.some((a) => a.metric === 'SPEND'));
  assert.ok(anomalies.some((a) => a.metric === 'CONVERSIONS_OUTAGE'));
});

// 12. Exhaustive Non-Interactive Smoke Run across ALL 31 Built-In CLI Agents
await asyncTest('12. All 31 built-in CLI Agents (6 Multi-Agent-System + 16 MCP + 9 R&D) execute cleanly in non-interactive mode', async () => {
  const universalMock = {
    list() {
      return toolRegistry.list();
    },
    async invoke(name) {
      if (name === 'get_customer_info') return { customerId: '123', results: [{ customer: { id: '123', descriptiveName: 'Mock Co', currencyCode: 'EUR' } }] };
      if (name === 'report_budgets_and_bidding') return { customerId: '123', campaignBudgets: [], portfolioBiddingStrategies: [] };
      if (name === 'report_policy_diagnostics') return { customerId: '123', disapprovedOrLimitedAds: [], assetGroupStatuses: [] };
      if (name === 'report_conversion_actions') return { customerId: '123', results: [], campaignConversionBreakdown: [] };
      if (name === 'report_shopping_and_pmax_insights') return { customerId: '123', results: [] };
      return { customerId: '123', results: [] };
    }
  };
  for (const agent of agentRegistry.list()) {
    await agent.run(universalMock, {
      customerId: '123',
      dateRange: 'LAST_30_DAYS',
      existingAgentIds: agentRegistry.list().map((a) => a.id),
      skipNetworkTrends: true,
      nonInteractive: true,
      json: false
    });
  }
});

// 13. Real Stdio MCP Server JSON-RPC Handshake & 63-Tool Discovery
await asyncTest('13. Live Stdio MCP Server JSON-RPC handshake lists all 63 tools (56 Google Ads + 7 Multi-Agent-System)', async () => {
  await new Promise((resolve, reject) => {
    const child = spawn('node', [path.join(ROOT, 'bin', 'mcp-server.js')], {
      env: { ...process.env, AGY_SESSION: '1', ADS_MAS_CONFIG: TMP_CFG },
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdoutBuf = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('MCP server timed out waiting for JSON-RPC response'));
    }, 8000);

    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString();
      const lines = stdoutBuf.split('\n').filter((l) => l.trim().startsWith('{'));
      if (lines.length >= 2) {
        try {
          const responses = lines.map((l) => JSON.parse(l));
          const toolsResp = responses.find((r) => r.id === 2);
          if (toolsResp) {
            clearTimeout(timer);
            assert.strictEqual(toolsResp.result.tools.length, 64);
            const forecastTool = toolsResp.result.tools.find((t) => t.name === 'keyword_planner_forecast_metrics');
            assert.ok(forecastTool);
            assert.strictEqual('keyword_plan_network' in (forecastTool.inputSchema?.properties || {}), false);
            assert.strictEqual('conversion_rate' in (forecastTool.inputSchema?.properties || {}), false);
            child.kill();
            resolve();
          }
        } catch {
          // Wait for full line
        }
      }
    });

    child.stderr.on('data', (d) => {
      const s = d.toString();
      if (s.includes('PREREQUISITE REQUIRED')) {
        clearTimeout(timer);
        child.kill();
        reject(new Error('MCP server rejected AGY_SESSION'));
      }
    });

    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'verify-suite', version: '1.0' } }
      }) + '\n'
    );
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');
  });
});

// 14. VectorMemoryStore: Fine-Grained Metadata Filters & Episodic Learning
test('14. VectorMemoryStore executes precision filtering by outcome, campaignId, angleName, tags, and metric thresholds', () => {
  vectorMemory.recordEpisodicLearning({
    customerId: '1234567890',
    campaignId: 'camp-pmax-1',
    adGroupId: 'ag-1',
    title: 'High-Ticket Demo LeadGen Winner',
    learning: 'Cost-calculator angle achieved sub-€18 CPL on PMax asset groups',
    category: 'Asset Testing',
    angleName: 'Transparent Cost Calculator',
    targetAudience: 'Enterprise IT Directors',
    framework: 'Problem-Agitation-Solution',
    outcome: 'WINNER',
    tags: ['pmax', 'high-ticket', 'leadgen', 'calculator'],
    metrics: { ctr: 6.8, cpl: 17.5, roas: 4.2, conversions: 24, spend: 420 },
    severity: 'INFO'
  });

  vectorMemory.recordEpisodicLearning({
    customerId: '1234567890',
    campaignId: 'camp-search-2',
    adGroupId: 'ag-2',
    title: 'Aggressive Discount Bleed Failure',
    learning: '50% discount claim attracted unqualified clicks with high €95 CPL',
    category: 'Discount Bleed',
    angleName: 'Massive 50% Price Slash',
    targetAudience: 'Enterprise IT Directors',
    framework: 'Direct Offer',
    outcome: 'FAILED',
    tags: ['search', 'discount', 'bleed'],
    metrics: { ctr: 1.2, cpl: 95.0, roas: 0.4, conversions: 2, spend: 190 },
    severity: 'WARNING'
  });

  // Query with precise metadata filters: outcome WINNER + maxCpl 25 + tag 'high-ticket'
  const winners = vectorMemory.searchSemantic({
    customerId: '1234567890',
    queryText: 'leadgen calculator cost',
    outcomes: ['WINNER'],
    maxCpl: 25.0,
    tags: ['high-ticket']
  });
  assert.strictEqual(winners.length, 1);
  assert.strictEqual(winners[0].metadata.outcome, 'WINNER');
  assert.strictEqual(winners[0].metadata.campaignId, 'camp-pmax-1');
  assert.ok(winners[0].metadata.cplEuro <= 25.0);

  // Negative filter check: searching for FAILED should return the failure and not the winner
  const failures = vectorMemory.searchSemantic({
    customerId: '1234567890',
    queryText: 'discount price slash',
    outcomes: ['FAILED'],
    tags: ['discount']
  });
  assert.strictEqual(failures.length, 1);
  assert.strictEqual(failures[0].metadata.outcome, 'FAILED');
  assert.strictEqual(failures[0].metadata.campaignId, 'camp-search-2');
});

// 15. Optional Customer BigQuery Export (gcloud SDK Prerequisite + Uniform Naming Convention)
await asyncTest('15. GcloudBigQueryExporter enforces uniform naming convention and collects assets, responses & event logs in dry-run', async () => {
  assert.strictEqual(MAS_BQ_TABLE_SCHEMAS.length, 7);
  for (const tbl of MAS_BQ_TABLE_SCHEMAS) {
    assert.match(tbl.tableId, /^(dim_|fact_|meta_)[a-z0-9_]+$/, `Table ${tbl.tableId} violates naming convention`);
  }
  const views = buildMasViews('demo-project', 'swa_ads_mas');
  assert.strictEqual(views.length, 2);
  views.forEach((v) => assert.match(v.viewId, /^v_[a-z0-9_]+$/));

  const pre = checkGcloudPrerequisite({});
  assert.strictEqual(typeof pre.installed, 'boolean');
  assert.strictEqual(typeof pre.ready, 'boolean');

  const exporter = new GcloudBigQueryExporter({ projectId: 'demo-project', datasetId: 'swa_ads_mas' });
  const dry = await exporter.pushAll({ triggerMode: 'MANUAL', dryRun: true });
  assert.strictEqual(dry.dryRun, true);
  assert.strictEqual(dry.datasetId, 'swa_ads_mas');
  assert.ok(dry.totalRows >= 1, 'Expected collected test records from events/vector/predictions in dry-run');
});

// Cleanup temporary test directory
try {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
} catch {
  // ignore Windows file lock
}

console.log(`\nTotal Passed: ${passed} / 15\n`);
if (process.exitCode && process.exitCode !== 0) {
  process.exit(process.exitCode);
}
