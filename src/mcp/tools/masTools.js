import { z } from 'zod';
import { mcpToolHandler, normalizeCustomerId } from '../../googleAdsClient.js';
import PerceptionEngine from '../../mas/PerceptionEngine.js';
import vectorMemory from '../../mas/VectorMemoryStore.js';
import PreproductionEngine from '../../mas/PreproductionEngine.js';
import swarmEngine from '../../mas/SwarmEngine.js';
import ClosedLoopCalibrator from '../../mas/ClosedLoopCalibrator.js';
import autonomyGatekeeper from '../../mas/AutonomyGatekeeper.js';
import SelfBuilderEngine from '../../mas/SelfBuilderEngine.js';
import { checkGcloudPrerequisite, GcloudBigQueryExporter } from '../../mas/GcloudBigQueryExporter.js';

export function registerMasTools(registry) {
  registry.registerTool(
    'mas_heartbeat_audit',
    {
      title: 'Run Multi-Agent-System Perception & 11-Strategy Heartbeat Audit',
      description:
        'Runs a Multi-Agent-System Perception cycle: detects Change Events, Creative Fatigue, Rising CPA, Impression Share losses, Z-score anomalies, audits all 11 Strategies, and dispatches under active Tier 0/1/2 policy.',
      inputSchema: {
        customer_id: z.string().optional(),
        login_customer_id: z.string().optional(),
        date_range: z.string().optional().default('LAST_30_DAYS'),
        trigger_tier_actions: z.boolean().optional().default(false),
        dry_run_only: z.boolean().optional().default(true)
      },
      annotations: { readOnlyHint: false }
    },
    mcpToolHandler(async (args) => {
      return await PerceptionEngine.runAuditCycle(registry, {
        customerId: normalizeCustomerId(args.customer_id) || 'default',
        loginCustomerId: normalizeCustomerId(args.login_customer_id),
        dateRange: args.date_range,
        triggerTierActions: Boolean(args.trigger_tier_actions),
        dryRunOnly: Boolean(args.dry_run_only)
      });
    })
  );

  registry.registerTool(
    'mas_memory_search',
    {
      title: 'Semantic & Episodic Vector Memory Search with Metadata Filters',
      description:
        'Searches Episodic & Semantic Vector Memory via Cosine Similarity with fine-grained metadata filters (target audience, framework, angle name, outcomes, campaign ID, tags, min CTR %, max CPL €).',
      inputSchema: {
        customer_id: z.string().optional(),
        query_text: z.string().optional().default(''),
        types: z.array(z.string()).optional(),
        target_audience: z.string().optional(),
        framework: z.string().optional(),
        outcomes: z.array(z.string()).optional(),
        campaign_id: z.string().optional(),
        ad_group_id: z.string().optional(),
        angle_name: z.string().optional(),
        category: z.string().optional(),
        tags: z.array(z.string()).optional(),
        min_ctr: z.number().optional(),
        max_cpl: z.number().optional(),
        min_roas: z.number().optional(),
        min_age_days: z.number().optional(),
        max_age_days: z.number().optional(),
        min_similarity: z.number().optional().default(0.08),
        top_k: z.number().optional().default(8)
      },
      annotations: { readOnlyHint: true }
    },
    mcpToolHandler(async (args) => {
      const matches = vectorMemory.searchSemantic({
        customerId: args.customer_id ? normalizeCustomerId(args.customer_id) : null,
        queryText: args.query_text || '',
        types: args.types || null,
        targetAudience: args.target_audience || null,
        framework: args.framework || null,
        outcomes: args.outcomes || null,
        campaignId: args.campaign_id || null,
        adGroupId: args.ad_group_id || null,
        angleName: args.angle_name || null,
        category: args.category || null,
        tags: args.tags || null,
        minCtr: args.min_ctr ?? null,
        maxCpl: args.max_cpl ?? null,
        minRoas: args.min_roas ?? null,
        minAgeDays: args.min_age_days ?? null,
        maxAgeDays: args.max_age_days ?? null,
        minSimilarity: args.min_similarity,
        topK: args.top_k
      });
      return {
        stats: vectorMemory.getStats(args.customer_id ? normalizeCustomerId(args.customer_id) : null),
        matches
      };
    })
  );

  registry.registerTool(
    'mas_memory_record_learning',
    {
      title: 'Record Episodic Learning into Vector Memory with Rich Metadata',
      description:
        'Stores an episodic learning, campaign discovery, angle test outcome, or optimization insight directly into the Vector Memory Store with structured metadata for precise filtered recall.',
      inputSchema: {
        customer_id: z.string().optional(),
        campaign_id: z.string().optional(),
        ad_group_id: z.string().optional(),
        title: z.string(),
        learning: z.string(),
        category: z.string().optional().default('General'),
        angle_name: z.string().optional(),
        target_audience: z.string().optional().default('General Audience'),
        framework: z.string().optional(),
        outcome: z.enum(['WINNER', 'FAILED', 'NEUTRAL', 'SCALED', 'PAUSED']).optional().default('NEUTRAL'),
        tags: z.array(z.string()).optional(),
        metrics: z.object({
          ctr: z.number().optional(),
          cpl: z.number().optional(),
          roas: z.number().optional(),
          conversions: z.number().optional(),
          spend: z.number().optional()
        }).optional(),
        severity: z.string().optional().default('INFO'),
        metadata: z.record(z.any()).optional()
      },
      annotations: { readOnlyHint: false }
    },
    mcpToolHandler(async (args) => {
      const record = vectorMemory.recordEpisodicLearning({
        customerId: args.customer_id ? normalizeCustomerId(args.customer_id) : 'default',
        campaignId: args.campaign_id || null,
        adGroupId: args.ad_group_id || null,
        title: args.title,
        learning: args.learning,
        category: args.category,
        angleName: args.angle_name || '',
        targetAudience: args.target_audience,
        framework: args.framework || 'Unknown',
        outcome: args.outcome,
        tags: args.tags || [],
        metrics: args.metrics || {},
        severity: args.severity,
        metadata: args.metadata || {}
      });
      return { success: true, recordId: record.id, record };
    })
  );

  registry.registerTool(
    'mas_swarm_predict',
    {
      title: 'Run Pre-Production & 5-Agent Weighted Swarm Prediction',
      description:
        'Generates ad alternatives across 6-D Decision Matrix + 25 High-Conversion Hooks, recalls Walter rejections from Vector Memory, evaluates with calibrated 5-Persona Council, and logs prediction receipt.',
      inputSchema: {
        customer_id: z.string().optional(),
        theme: z.string(),
        offer: z.string().optional().default('Free Account Audit'),
        url: z.string().optional().default(''),
        track: z.enum(['RSA', 'PMAX']).optional().default('RSA'),
        target_audience: z.string().optional().default('Decision Makers'),
        count: z.number().optional().default(40)
      },
      annotations: { readOnlyHint: false }
    },
    mcpToolHandler(async (args) => {
      const report = await PreproductionEngine.runPipeline({
        customerId: normalizeCustomerId(args.customer_id) || 'default',
        theme: args.theme,
        offer: args.offer,
        finalUrl: args.url,
        track: args.track,
        targetAudience: args.target_audience,
        count: args.count,
        runSwarm: true,
        useLiveLlm: false
      });
      const w = report.swarmPredictiveReport?.winner;
      if (w) {
        const rec = swarmEngine.recordPrediction({
          customerId: normalizeCustomerId(args.customer_id) || 'default',
          candidateId: w.candidateId,
          angleName: w.angleName,
          framework: w.framework,
          targetAudience: args.target_audience,
          predictedCtrPercent: w.swarmSummary.projectedMetrics.ctrPercent,
          predictedCplEuro: w.swarmSummary.projectedMetrics.costPerLeadEuro,
          predictedCpcEuro: w.swarmSummary.projectedMetrics.cpcEuro,
          weightedScore: w.swarmSummary.weightedScore,
          personaScores: w.personaScores,
          weightsSnapshot: report.swarmPredictiveReport.weightsUsed,
          headlinesSample: w.headlines
        });
        report.recordedPredictionId = rec.id;
      }
      return report;
    })
  );

  registry.registerTool(
    'mas_swarm_calibrate',
    {
      title: 'Closed-Loop Feedback & 5-Persona Swarm Weight Calibration',
      description:
        'Reconciles pending Swarm predictions against real Google Ads outcomes and updates the 5 Persona weights (Walter, Elena, Marcus, Sophia, David) via bounded reinforcement.',
      inputSchema: {
        customer_id: z.string().optional(),
        login_customer_id: z.string().optional(),
        min_age_days: z.number().optional().default(14),
        force_mature: z.boolean().optional().default(false)
      },
      annotations: { readOnlyHint: false }
    },
    mcpToolHandler(async (args) => {
      return await ClosedLoopCalibrator.runCalibrationSweep(registry, {
        customerId: normalizeCustomerId(args.customer_id) || 'default',
        loginCustomerId: normalizeCustomerId(args.login_customer_id),
        minAgeDays: args.min_age_days,
        forceMature: Boolean(args.force_mature)
      });
    })
  );

  registry.registerTool(
    'mas_autonomy_status',
    {
      title: 'Inspect Tiered Autonomy Policy & Guardrails',
      description:
        'Returns active Tier Policy (TIER_0 Read-Only Audit, TIER_1 Staged PAUSED Execution, TIER_2 Supervised Micro-Autonomy), guardrails, Swarm weights, and memory metrics.',
      inputSchema: {},
      annotations: { readOnlyHint: true }
    },
    mcpToolHandler(async () => {
      return {
        policy: autonomyGatekeeper.getPolicy(),
        swarmWeights: swarmEngine.getWeightsState(),
        memoryStats: vectorMemory.getStats(null)
      };
    })
  );

  registry.registerTool(
    'mas_self_build_proposals',
    {
      title: 'Run Self-Replicating agents-build-agents Scan or List Proposals',
      description:
        'Inspects pending Human-in-the-Loop proposals from agents-build-agents or triggers a leverage gap + daily Google trend synthesis cycle.',
      inputSchema: {
        customer_id: z.string().optional(),
        run_scan: z.boolean().optional().default(false),
        skip_network_trends: z.boolean().optional().default(false)
      },
      annotations: { readOnlyHint: false }
    },
    mcpToolHandler(async (args) => {
      if (args.run_scan) {
        return await SelfBuilderEngine.runSelfReplicationCycle(registry, {
          customerId: normalizeCustomerId(args.customer_id) || 'default',
          skipNetworkTrends: Boolean(args.skip_network_trends)
        });
      }
      return {
        proposals: SelfBuilderEngine.listProposals()
      };
    })
  );

  registry.registerTool(
    'mas_bigquery_sync',
    {
      title: 'Sync MAS Assets, Agent Responses & Event Listener Logs to Google Cloud BigQuery (gcloud SDK)',
      description:
        'Optional customer BigQuery exporter powered by Google Cloud SDK ("gcloud"). Checks gcloud prerequisite, provisions uniform swa_ads_mas dataset/tables/views, and loads generated AI assets, agent responses, change-history event logs, swarm predictions, decisions, and angle tests.',
      inputSchema: {
        action: z.enum(['status', 'init', 'push', 'dry_run']).optional().default('status'),
        project_id: z.string().optional(),
        dataset_id: z.string().optional(),
        location: z.string().optional()
      },
      annotations: { readOnlyHint: false }
    },
    mcpToolHandler(async (args) => {
      const override = {
        ...(args.project_id ? { projectId: args.project_id } : {}),
        ...(args.dataset_id ? { datasetId: args.dataset_id } : {}),
        ...(args.location ? { location: args.location } : {})
      };
      const exporter = new GcloudBigQueryExporter(override);
      if (args.action === 'status') {
        const pre = checkGcloudPrerequisite({ gcloudAccount: exporter.config.gcloudAccount });
        const preview = exporter.collectLocalPayloads();
        return {
          prerequisite: pre,
          config: exporter.config,
          localRowCounts: Object.fromEntries(Object.entries(preview).map(([k, v]) => [k, v.length]))
        };
      }
      if (args.action === 'init') {
        return await exporter.provisionDataset();
      }
      return await exporter.pushAll({
        triggerMode: 'MCP_TOOL',
        dryRun: args.action === 'dry_run'
      });
    })
  );
}
