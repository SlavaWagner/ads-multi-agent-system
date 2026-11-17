import path from 'path';
import { getMemoryDir, readJsonFile, writeJsonFile } from '../memory.js';

export const AUTONOMY_TIERS = {
  TIER_0: 'TIER_0', // Read-Only Audit: detects strategy gaps, emits action briefs only
  TIER_1: 'TIER_1', // Staged Execution: creates assets/ads/keywords strictly PAUSED (Human-in-the-Loop)
  TIER_2: 'TIER_2'  // Supervised Micro-Autonomy: pauses verified fatigued assets & activates Swarm winners within guardrails
};

export const TIER_DESCRIPTIONS = {
  TIER_0: {
    label: 'Tier 0 — Read-Only Audit',
    summary: 'Zero API writes. Continuously detects strategy gaps, fatigue, anomalies, and emits Action Briefs.'
  },
  TIER_1: {
    label: 'Tier 1 — Staged Execution (Default Standard)',
    summary: 'Generates new ads/assets/keywords and uploads strictly as PAUSED (validate_only first, Human-in-the-Loop).'
  },
  TIER_2: {
    label: 'Tier 2 — Supervised Micro-Autonomy',
    summary: 'Within approved policy guardrails, pauses verified fatigued losing assets and activates pre-tested Swarm winners.'
  }
};

export const DEFAULT_POLICY = {
  tier: AUTONOMY_TIERS.TIER_1,
  tier2Authorized: false,
  tier2AuthorizedAt: null,
  tier2AuthorizedBy: null,
  guardrails: {
    maxMutationsPerCycle: 5,
    maxBudgetShiftPct: 20,
    minImpressionsBeforePause: 500,
    minClicksBeforePause: 25,
    minCtrDropPctToPause: 25,
    requireSwarmWinnerToEnable: true,
    requireValidateOnlyFirst: true,
    protectedCampaignIds: []
  },
  updatedAt: null
};

export class AutonomyGatekeeper {
  get policyPath() {
    return path.join(getMemoryDir(), 'autonomy-policy.json');
  }

  getPolicy() {
    const saved = readJsonFile(this.policyPath, {});
    return {
      ...DEFAULT_POLICY,
      ...saved,
      guardrails: {
        ...DEFAULT_POLICY.guardrails,
        ...(saved.guardrails || {})
      }
    };
  }

  savePolicy(nextPolicy) {
    const merged = {
      ...DEFAULT_POLICY,
      ...nextPolicy,
      guardrails: {
        ...DEFAULT_POLICY.guardrails,
        ...(nextPolicy.guardrails || {})
      },
      updatedAt: new Date().toISOString()
    };
    writeJsonFile(this.policyPath, merged);
    return merged;
  }

  setTier(tier, { approvedBy = null, guardrails = {} } = {}) {
    const normalized = String(tier || '').toUpperCase().trim();
    if (!AUTONOMY_TIERS[normalized]) {
      throw new Error(`Invalid Autonomy Tier "${tier}". Valid tiers: TIER_0, TIER_1, TIER_2.`);
    }
    const current = this.getPolicy();
    if (normalized === AUTONOMY_TIERS.TIER_2 && !current.tier2Authorized && !approvedBy) {
      throw new Error(
        'TIER_2 (Supervised Micro-Autonomy) requires explicit human authorization. Pass approvedBy or authorize via Governance UI.'
      );
    }

    return this.savePolicy({
      ...current,
      tier: normalized,
      tier2Authorized: normalized === AUTONOMY_TIERS.TIER_2 ? true : current.tier2Authorized,
      tier2AuthorizedAt:
        normalized === AUTONOMY_TIERS.TIER_2 && approvedBy ? new Date().toISOString() : current.tier2AuthorizedAt,
      tier2AuthorizedBy: approvedBy || current.tier2AuthorizedBy,
      guardrails: {
        ...current.guardrails,
        ...guardrails
      }
    });
  }

  authorizeTier2({ approvedBy = 'operator', guardrails = {} } = {}) {
    if (!approvedBy || !String(approvedBy).trim()) {
      throw new Error('Explicit approver identifier is required to unlock TIER_2.');
    }
    return this.setTier(AUTONOMY_TIERS.TIER_2, { approvedBy: String(approvedBy).trim(), guardrails });
  }

  revokeTier2ToStage() {
    const current = this.getPolicy();
    return this.savePolicy({
      ...current,
      tier: AUTONOMY_TIERS.TIER_1,
      tier2Authorized: false
    });
  }

  /**
   * Evaluates whether a proposed mutation is permitted under the active Tier & Guardrails.
   * May downgrade status to 'PAUSED' under TIER_1 staging or block unsafe TIER_2 mutations.
   */
  authorizeMutation({
    actionType = 'CREATE_ASSET', // CREATE_ASSET | PAUSE_FATIGUED | ENABLE_WINNER | BUDGET_SHIFT | GENERIC_MUTATE
    targetStatus = 'PAUSED',
    campaignId = null,
    impressions = 0,
    clicks = 0,
    ctrDropPct = 0,
    budgetShiftPct = 0,
    swarmTestedWinner = false,
    mutationsUsedInCycle = 0,
    tierOverride = null
  } = {}) {
    const policy = this.getPolicy();
    const effectiveTier = tierOverride || policy.tier;
    const g = policy.guardrails;
    const cid = campaignId ? String(campaignId) : null;

    if (effectiveTier === AUTONOMY_TIERS.TIER_0) {
      return {
        allowed: false,
        tier: effectiveTier,
        decision: 'BLOCKED_TIER_0_READ_ONLY',
        reason: 'Tier 0 (Read-Only Audit) forbids all Google Ads mutations. Emit Action Brief only.',
        forcedStatus: null
      };
    }

    if (cid && (g.protectedCampaignIds || []).map(String).includes(cid)) {
      return {
        allowed: false,
        tier: effectiveTier,
        decision: 'BLOCKED_PROTECTED_CAMPAIGN',
        reason: `Campaign ${cid} is on the protected blocklist.`,
        forcedStatus: null
      };
    }

    if (mutationsUsedInCycle >= g.maxMutationsPerCycle) {
      return {
        allowed: false,
        tier: effectiveTier,
        decision: 'BLOCKED_CYCLE_MUTATION_CAP',
        reason: `Reached maxMutationsPerCycle cap (${g.maxMutationsPerCycle}).`,
        forcedStatus: null
      };
    }

    if (effectiveTier === AUTONOMY_TIERS.TIER_1) {
      if (actionType === 'ENABLE_WINNER' || String(targetStatus).toUpperCase() === 'ENABLED') {
        return {
          allowed: true,
          tier: effectiveTier,
          decision: 'DOWNGRADED_TO_STAGED_PAUSED',
          reason: 'Tier 1 (Staged Execution) forces new assets/entities to PAUSED pending Human-in-the-Loop review.',
          forcedStatus: 'PAUSED',
          requireValidateOnlyFirst: true
        };
      }
      if (actionType === 'PAUSE_FATIGUED') {
        return {
          allowed: false,
          tier: effectiveTier,
          decision: 'DEFERRED_TO_HUMAN_APPROVAL',
          reason: 'Tier 1 does not auto-pause live ads; queued recommendation for operator review (enable Tier 2 for micro-autonomy).',
          forcedStatus: null
        };
      }
      return {
        allowed: true,
        tier: effectiveTier,
        decision: 'ALLOWED_STAGED_PAUSED',
        reason: 'Permitted under Tier 1 Staged Execution (PAUSED + validate_only preflight).',
        forcedStatus: 'PAUSED',
        requireValidateOnlyFirst: true
      };
    }

    // TIER_2: Supervised Micro-Autonomy checks
    if (!policy.tier2Authorized && !tierOverride) {
      return {
        allowed: false,
        tier: effectiveTier,
        decision: 'BLOCKED_TIER2_UNAPPROVED',
        reason: 'Tier 2 selected without explicit operator authorization.',
        forcedStatus: null
      };
    }

    if (actionType === 'PAUSE_FATIGUED') {
      if (impressions < g.minImpressionsBeforePause) {
        return {
          allowed: false,
          tier: effectiveTier,
          decision: 'BLOCKED_INSUFFICIENT_IMPRESSIONS',
          reason: `Impressions (${impressions}) below statistical guardrail (${g.minImpressionsBeforePause}) before auto-pause.`,
          forcedStatus: null
        };
      }
      if (clicks < g.minClicksBeforePause && ctrDropPct < g.minCtrDropPctToPause) {
        return {
          allowed: false,
          tier: effectiveTier,
          decision: 'BLOCKED_INSUFFICIENT_FATIGUE_EVIDENCE',
          reason: `Needs clicks >= ${g.minClicksBeforePause} or CTR decay >= ${g.minCtrDropPctToPause}% to auto-pause.`,
          forcedStatus: null
        };
      }
      return {
        allowed: true,
        tier: effectiveTier,
        decision: 'ALLOWED_TIER2_PAUSE_FATIGUED',
        reason: 'Verified creative fatigue meets statistical Tier 2 pause criteria.',
        forcedStatus: 'PAUSED',
        requireValidateOnlyFirst: g.requireValidateOnlyFirst
      };
    }

    if (actionType === 'ENABLE_WINNER' || String(targetStatus).toUpperCase() === 'ENABLED') {
      if (g.requireSwarmWinnerToEnable && !swarmTestedWinner) {
        return {
          allowed: false,
          tier: effectiveTier,
          decision: 'BLOCKED_REQUIRES_SWARM_VALIDATION',
          reason: 'Tier 2 permits autonomous activation ONLY for pre-tested Swarm winner assets (Grade A/B).',
          forcedStatus: null
        };
      }
      return {
        allowed: true,
        tier: effectiveTier,
        decision: 'ALLOWED_TIER2_ACTIVATE_WINNER',
        reason: 'Swarm-validated winner authorized for Tier 2 activation.',
        forcedStatus: 'ENABLED',
        requireValidateOnlyFirst: g.requireValidateOnlyFirst
      };
    }

    if (actionType === 'BUDGET_SHIFT' && Math.abs(Number(budgetShiftPct || 0)) > g.maxBudgetShiftPct) {
      return {
        allowed: false,
        tier: effectiveTier,
        decision: 'BLOCKED_BUDGET_DELTA_CAP',
        reason: `Requested budget delta (${budgetShiftPct}%) exceeds maxBudgetShiftPct (${g.maxBudgetShiftPct}%).`,
        forcedStatus: null
      };
    }

    return {
      allowed: true,
      tier: effectiveTier,
      decision: 'ALLOWED_TIER2_SUPERVISED',
      reason: 'Permitted under Tier 2 Supervised Micro-Autonomy guardrails.',
      forcedStatus: targetStatus,
      requireValidateOnlyFirst: g.requireValidateOnlyFirst
    };
  }
}

export default new AutonomyGatekeeper();
