import { AccountExplorerAgent } from './mcp/AccountExplorerAgent.js';
import { CampaignAgent } from './mcp/CampaignAgent.js';
import { AdGroupAgent } from './mcp/AdGroupAgent.js';
import { AdCreativeAgent } from './mcp/AdCreativeAgent.js';
import { PMaxAssetGroupAgent } from './mcp/PMaxAssetGroupAgent.js';
import { KeywordAgent } from './mcp/KeywordAgent.js';
import { SearchTermAgent } from './mcp/SearchTermAgent.js';
import { ChangeHistoryListenerAgent } from './mcp/ChangeHistoryListenerAgent.js';
import { AudienceAgent } from './mcp/AudienceAgent.js';
import { PlacementAgent } from './mcp/PlacementAgent.js';
import { LocationGeoAgent } from './mcp/LocationGeoAgent.js';
import { BiddingBudgetAgent } from './mcp/BiddingBudgetAgent.js';
import { DaypartingScheduleAgent } from './mcp/DaypartingScheduleAgent.js';
import { AssetExtensionsAgent } from './mcp/AssetExtensionsAgent.js';
import { ConversionAttributionAgent } from './mcp/ConversionAttributionAgent.js';
import { RecommendationsAgent } from './mcp/RecommendationsAgent.js';

import { AngleDiscoveryAgent } from './rd/AngleDiscoveryAgent.js';
import { AiAssetGeneratorAgent } from './rd/AiAssetGeneratorAgent.js';
import { AssetTestingAgent } from './rd/AssetTestingAgent.js';
import { AssetIntelligenceAgent } from './rd/AssetIntelligenceAgent.js';
import { BudgetScalingAgent } from './rd/BudgetScalingAgent.js';
import { SearchTermIntelAgent } from './rd/SearchTermIntelAgent.js';
import { AnomalyHealthAgent } from './rd/AnomalyHealthAgent.js';
import { FormatPlacementAgent } from './rd/FormatPlacementAgent.js';
import { PredictiveForecastAgent } from './rd/PredictiveForecastAgent.js';

import { HeartbeatMonitorAgent } from './mas/HeartbeatMonitorAgent.js';
import { SwarmPreproductionAgent } from './mas/SwarmPreproductionAgent.js';
import { ClosedLoopCalibrationAgent } from './mas/ClosedLoopCalibrationAgent.js';
import { AutonomyGovernanceAgent } from './mas/AutonomyGovernanceAgent.js';
import { ElevenStrategiesAgent } from './mas/ElevenStrategiesAgent.js';
import { AgentsBuildAgents } from './mas/AgentsBuildAgents.js';
import { BigQuerySyncAgent } from './mas/BigQuerySyncAgent.js';

import SelfBuilderEngine from '../mas/SelfBuilderEngine.js';

export function createAgentInstances() {
  return [
    // 6 Overarching Central Multi-Agent-System & Self-Replicating Meta Agents
    new HeartbeatMonitorAgent(),
    new SwarmPreproductionAgent(),
    new ClosedLoopCalibrationAgent(),
    new AutonomyGovernanceAgent(),
    new ElevenStrategiesAgent(),
    new AgentsBuildAgents(),
    new BigQuerySyncAgent(),

    // 16 Paired MCP Domain Agents (covering all 56 Google Ads Reporting + Research + Core + Mutate tools)
    new AccountExplorerAgent(),
    new CampaignAgent(),
    new AdGroupAgent(),
    new AdCreativeAgent(),
    new PMaxAssetGroupAgent(),
    new KeywordAgent(),
    new SearchTermAgent(),
    new ChangeHistoryListenerAgent(),
    new AudienceAgent(),
    new PlacementAgent(),
    new LocationGeoAgent(),
    new BiddingBudgetAgent(),
    new DaypartingScheduleAgent(),
    new AssetExtensionsAgent(),
    new ConversionAttributionAgent(),
    new RecommendationsAgent(),

    // 9 API-Grounded R&D Intelligence Agents
    new AngleDiscoveryAgent(),
    new AiAssetGeneratorAgent(),
    new AssetTestingAgent(),
    new AssetIntelligenceAgent(),
    new BudgetScalingAgent(),
    new SearchTermIntelAgent(),
    new AnomalyHealthAgent(),
    new FormatPlacementAgent(),
    new PredictiveForecastAgent()
  ];
}

export class AgentRegistry {
  constructor() {
    this.agents = new Map();
    for (const agent of createAgentInstances()) {
      this.agents.set(agent.id, agent);
    }
  }

  registerDynamicAgent(agentInstance) {
    this.agents.set(agentInstance.id, agentInstance);
    return agentInstance;
  }

  async mountSynthesizedAgents() {
    const approved = await SelfBuilderEngine.loadActiveSynthesizedAgents();
    for (const agent of approved) {
      this.registerDynamicAgent(agent);
    }
    return approved;
  }

  get(id) {
    return this.agents.get(id);
  }

  has(id) {
    return this.agents.has(id);
  }

  list(group = 'ALL') {
    const all = Array.from(this.agents.values());
    if (!group || group === 'ALL') return all;
    return all.filter((a) => a.group === group);
  }

  describeAll() {
    return Array.from(this.agents.values()).map((a) => a.getDescriptor());
  }
}

export function createAgentRegistry() {
  return new AgentRegistry();
}

export async function createAgentRegistryWithSynthesized() {
  const reg = new AgentRegistry();
  await reg.mountSynthesizedAgents();
  return reg;
}
