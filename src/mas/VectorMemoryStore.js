import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { getConfig } from '../config.js';
import { hasGeminiKey } from '../gemini.js';
import { getMemoryDir, readJsonFile, writeJsonFile } from '../memory.js';

const VECTOR_DIM = 384;

const SEMANTIC_CONCEPT_CLUSTERS = {
  CONCEPT_SKEPTIC_HYPE: [
    'guarantee', 'guaranteed', 'instant', 'immediately', 'roi', 'boost', 'secret',
    'magic', 'unproven', 'hype', 'overnight', 'easy', 'get-rich', 'sofort', 'jetzt', 'bewiesen'
  ],
  CONCEPT_TRUST_PROOF: [
    'verified', 'audited', 'transparent', 'certified', 'evidence', 'benchmark',
    'data-backed', 'fixed-price', 'case-study', 'client-proof', 'compliance', 'sla'
  ],
  CONCEPT_FATIGUE_DECAY: [
    'fatigue', 'decay', 'burnout', 'declining', 'ctr-drop', 'saturated', 'stale',
    'frequency', 'overexposed', 'low-performing', 'underperforming'
  ],
  CONCEPT_COST_CPA: [
    'cpa', 'cpl', 'cost-per-lead', 'cac', 'spend', 'wasted', 'bleed', 'expensive',
    'budget-exhausted', 'lost-is-budget', 'inefficient', 'margin', 'roas'
  ],
  CONCEPT_SPEED_FRICTION: [
    'fast', 'days', 'minutes', 'onboarding', 'zero-friction', 'calculator',
    'audit', 'assessment', 'framework', 'setup', 'step-by-step'
  ],
  CONCEPT_CONTRARIAN_PAIN: [
    'mistake', 'myth', 'warning', 'stop', 'hidden-cost', 'broken', 'losing',
    'competitor', 'blindspot', 'bottleneck', 'leakage', 'failure'
  ]
};

function normalizeText(raw = '') {
  return String(raw || '')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9\s%-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fnv1aHash(str, seed = 2166136261) {
  let hash = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}

function addWeightedFeature(vec, feature, weight) {
  const h1 = fnv1aHash(feature, 2166136261);
  const h2 = fnv1aHash(feature, 2654435761);
  const idx = h1 % VECTOR_DIM;
  const sign = (h2 & 1) === 0 ? 1 : -1;
  vec[idx] += sign * weight;
}

/**
 * Zero-native 384-dimensional hybrid token + n-gram + semantic-concept embedding vector.
 */
export function computeLocalVector(rawText) {
  const norm = normalizeText(rawText);
  const vec = new Float64Array(VECTOR_DIM);
  if (!norm) return Array.from(vec);

  const tokens = norm.split(' ').filter((t) => t.length >= 2);
  for (const tok of tokens) {
    addWeightedFeature(vec, `w:${tok}`, 2.2);
    if (tok.length >= 4) {
      for (let i = 0; i <= tok.length - 3; i++) {
        addWeightedFeature(vec, `c3:${tok.slice(i, i + 3)}`, 0.9);
      }
    }
  }

  for (let i = 0; i < tokens.length - 1; i++) {
    addWeightedFeature(vec, `bi:${tokens[i]}_${tokens[i + 1]}`, 2.6);
  }

  for (const [concept, keywords] of Object.entries(SEMANTIC_CONCEPT_CLUSTERS)) {
    let hits = 0;
    for (const kw of keywords) {
      if (norm.includes(kw)) hits += 1;
    }
    if (hits > 0) {
      addWeightedFeature(vec, `sem:${concept}`, 2.5 * Math.min(3, hits));
    }
  }

  let mag = 0;
  for (let i = 0; i < VECTOR_DIM; i++) {
    mag += vec[i] * vec[i];
  }
  mag = Math.sqrt(mag) || 1;

  const out = new Array(VECTOR_DIM);
  for (let i = 0; i < VECTOR_DIM; i++) {
    out[i] = Number((vec[i] / mag).toFixed(6));
  }
  return out;
}

export function cosineSimilarity(vecA = [], vecB = []) {
  if (!vecA.length || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i] || 0;
    const b = vecB[i] || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

async function tryGeminiEmbedding(text) {
  const cfg = getConfig();
  if (!hasGeminiKey(cfg.geminiApiKey)) return null;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${encodeURIComponent(cfg.geminiApiKey)}`;
    const res = await axios.post(
      url,
      {
        model: 'models/text-embedding-004',
        content: { parts: [{ text: String(text || '').slice(0, 6000) }] }
      },
      { timeout: 6000 }
    );
    const values = res.data?.embedding?.values;
    return Array.isArray(values) && values.length ? values : null;
  } catch {
    return null;
  }
}

export class VectorMemoryStore {
  get storePath() {
    return path.join(getMemoryDir(), 'vector-store.json');
  }

  _load() {
    return readJsonFile(this.storePath, {
      version: 1,
      updatedAt: null,
      entries: []
    });
  }

  _save(store) {
    store.updatedAt = new Date().toISOString();
    if (store.entries.length > 5000) {
      store.entries = store.entries.slice(0, 5000);
    }
    writeJsonFile(this.storePath, store);
  }

  /**
   * Stores an episodic or semantic record into the Vector Memory store.
   */
  async upsert({
    id = null,
    customerId = 'default',
    type = 'general',
    text = '',
    metadata = {},
    timestamp = null,
    enableRemoteEmbedding = false
  }) {
    const store = this._load();
    const localVec = computeLocalVector(text);
    const geminiVec = enableRemoteEmbedding ? await tryGeminiEmbedding(text) : null;
    const createdAt = timestamp || new Date().toISOString();

    const record = {
      id: id || `VEC-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      customerId: String(customerId || 'default'),
      type,
      text: String(text || '').slice(0, 4000),
      metadata,
      createdAt,
      localVec,
      ...(geminiVec ? { geminiVec } : {})
    };

    const existingIdx = id ? store.entries.findIndex((e) => e.id === id) : -1;
    if (existingIdx >= 0) {
      store.entries[existingIdx] = record;
    } else {
      store.entries.unshift(record);
    }
    this._save(store);
    return record;
  }

  /**
   * Synchronous vector upsert for deterministic pipelines & high-speed batch recording.
   */
  upsertSync({
    id = null,
    customerId = 'default',
    type = 'general',
    text = '',
    metadata = {},
    timestamp = null
  }) {
    const store = this._load();
    const localVec = computeLocalVector(text);
    const createdAt = timestamp || new Date().toISOString();
    const record = {
      id: id || `VEC-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      customerId: String(customerId || 'default'),
      type,
      text: String(text || '').slice(0, 4000),
      metadata,
      createdAt,
      localVec
    };
    const existingIdx = id ? store.entries.findIndex((e) => e.id === id) : -1;
    if (existingIdx >= 0) {
      store.entries[existingIdx] = record;
    } else {
      store.entries.unshift(record);
    }
    this._save(store);
    return record;
  }

  /**
   * Cosine similarity search across Episodic & Semantic Vector Memory with fine-grained metadata filters.
   * Enables the AI Agent to query past learnings, test outcomes, or Walter rejections with high precision.
   */
  searchSemantic({
    customerId = null,
    queryText = '',
    types = null,
    targetAudience = null,
    framework = null,
    outcomes = null,
    campaignId = null,
    adGroupId = null,
    angleName = null,
    category = null,
    tags = null,
    minCtr = null,
    maxCpl = null,
    minRoas = null,
    minAgeDays = null,
    maxAgeDays = null,
    minSimilarity = 0.08,
    topK = 8,
    filters = null
  } = {}) {
    const store = this._load();
    const qVec = computeLocalVector(queryText);
    const nowMs = Date.now();
    const typeSet = Array.isArray(types) && types.length ? new Set(types) : null;
    const outcomeSet = Array.isArray(outcomes) && outcomes.length ? new Set(outcomes) : null;
    const tagList = Array.isArray(tags) ? tags : typeof tags === 'string' ? tags.split(',').map((t) => t.trim()) : null;

    const scored = [];
    for (const entry of store.entries) {
      const meta = entry.metadata || {};

      if (customerId && entry.customerId !== customerId && entry.customerId !== 'global') continue;
      if (typeSet && !typeSet.has(entry.type)) continue;

      if (campaignId && meta.campaignId && String(meta.campaignId) !== String(campaignId)) continue;
      if (adGroupId && meta.adGroupId && String(meta.adGroupId) !== String(adGroupId)) continue;

      if (targetAudience && meta.targetAudience) {
        const aud = String(meta.targetAudience).toLowerCase();
        const qAud = String(targetAudience).toLowerCase();
        if (!aud.includes(qAud) && !qAud.includes(aud)) continue;
      }

      if (framework && meta.framework && String(meta.framework).toLowerCase() !== String(framework).toLowerCase()) {
        continue;
      }

      if (angleName && meta.angleName) {
        const aName = String(meta.angleName).toLowerCase();
        const qAngle = String(angleName).toLowerCase();
        if (!aName.includes(qAngle) && !qAngle.includes(aName)) continue;
      }

      if (category && meta.category && String(meta.category).toLowerCase() !== String(category).toLowerCase()) {
        continue;
      }

      if (outcomeSet && meta.outcome && !outcomeSet.has(meta.outcome)) continue;

      if (tagList && tagList.length > 0) {
        const entryTags = (Array.isArray(meta.tags) ? meta.tags : []).map((t) => String(t).toLowerCase());
        const hasMatchingTag = tagList.some((t) => entryTags.includes(String(t).toLowerCase()));
        if (!hasMatchingTag) continue;
      }

      // Metric threshold filters (supports flat metadata or nested metrics object)
      const ctrVal = Number(meta.ctrPercent ?? meta.metrics?.ctr ?? -1);
      if (minCtr !== null && ctrVal >= 0 && ctrVal < minCtr) continue;

      const cplVal = Number(meta.cplEuro ?? meta.metrics?.cpl ?? -1);
      if (maxCpl !== null && cplVal >= 0 && cplVal > maxCpl) continue;

      const roasVal = Number(meta.roas ?? meta.metrics?.roas ?? -1);
      if (minRoas !== null && roasVal >= 0 && roasVal < minRoas) continue;

      // Custom key-value dictionary or custom predicate function filter
      if (filters && typeof filters === 'function') {
        if (!filters(entry)) continue;
      } else if (filters && typeof filters === 'object') {
        let matchAll = true;
        for (const [k, v] of Object.entries(filters)) {
          if (meta[k] === undefined || meta[k] !== v) {
            matchAll = false;
            break;
          }
        }
        if (!matchAll) continue;
      }

      const ageDays = (nowMs - new Date(entry.createdAt).getTime()) / 86_400_000;
      if (minAgeDays !== null && ageDays < minAgeDays) continue;
      if (maxAgeDays !== null && ageDays > maxAgeDays) continue;

      const sim = cosineSimilarity(qVec, entry.localVec || []);
      if (sim < minSimilarity) continue;

      scored.push({
        id: entry.id,
        type: entry.type,
        customerId: entry.customerId,
        createdAt: entry.createdAt,
        ageDays: Number(ageDays.toFixed(1)),
        similarity: Number(sim.toFixed(4)),
        text: entry.text,
        metadata: entry.metadata
      });
    }

    scored.sort((a, b) => b.similarity - a.similarity);
    return scored.slice(0, topK);
  }

  /**
   * Records a granular episodic learning / optimization insight directly into the vector database
   * with structured metadata for precise filtering by the AI Agent.
   */
  recordEpisodicLearning({
    customerId = 'default',
    campaignId = null,
    adGroupId = null,
    title = '',
    learning = '',
    category = 'General',
    angleName = '',
    targetAudience = 'General Audience',
    framework = 'Unknown',
    outcome = 'NEUTRAL', // WINNER | FAILED | NEUTRAL | SCALED | PAUSED
    tags = [],
    metrics = {}, // { ctr, cpl, roas, conversions, spend }
    severity = 'INFO',
    metadata = {},
    timestamp = null
  }) {
    const text = [
      title ? `Title: ${title}` : '',
      `Learning: ${learning}`,
      category ? `Category: ${category}` : '',
      angleName ? `Angle: ${angleName}` : '',
      targetAudience ? `Audience: ${targetAudience}` : '',
      framework ? `Framework: ${framework}` : '',
      outcome ? `Outcome: ${outcome}` : '',
      tags?.length ? `Tags: ${Array.isArray(tags) ? tags.join(', ') : tags}` : '',
      metrics?.cpl ? `CPL: €${metrics.cpl}` : '',
      metrics?.ctr ? `CTR: ${metrics.ctr}%` : '',
      metrics?.roas ? `ROAS: ${metrics.roas}x` : ''
    ]
      .filter(Boolean)
      .join(' | ');

    const combinedMetadata = {
      campaignId,
      adGroupId,
      title,
      learning,
      category,
      angleName,
      targetAudience,
      framework,
      outcome,
      tags: Array.isArray(tags) ? tags : [tags].filter(Boolean),
      metrics,
      severity,
      ctrPercent: metrics?.ctr ?? null,
      cplEuro: metrics?.cpl ?? null,
      roas: metrics?.roas ?? null,
      ...metadata
    };

    return this.upsertSync({
      customerId,
      type: 'episodic_learning',
      text,
      timestamp,
      metadata: combinedMetadata
    });
  }

  /**
   * Records whether a specific metaphor, angle, or copywriting framework succeeded or failed for Audience X.
   */
  recordMetaphorOutcome({
    customerId = 'default',
    campaignId = null,
    targetAudience = 'General Audience',
    framework = 'Unknown',
    angleName = '',
    metaphor = '',
    ctrPercent = null,
    cplEuro = null,
    conversionRate = null,
    outcome = 'NEUTRAL', // WINNER | FAILED | NEUTRAL
    notes = '',
    testedAt = null
  }) {
    const text = [
      `Audience: ${targetAudience}`,
      `Framework: ${framework}`,
      angleName ? `Angle: ${angleName}` : '',
      metaphor ? `Metaphor: ${metaphor}` : '',
      notes ? `Notes: ${notes}` : '',
      `Outcome: ${outcome}`
    ]
      .filter(Boolean)
      .join(' | ');

    return this.upsertSync({
      customerId,
      type: 'metaphor_outcome',
      text,
      timestamp: testedAt,
      metadata: {
        campaignId,
        targetAudience,
        framework,
        angleName,
        metaphor,
        ctrPercent,
        cplEuro,
        conversionRate,
        outcome
      }
    });
  }

  /**
   * Logs angles/claims rejected by Walter (the Skeptic) and merges recurrence counters.
   */
  recordWalterRejection({
    customerId = 'default',
    angleName = '',
    metaphor = '',
    reason = 'Skeptic rejection: unsubstantiated claim or hype',
    headlinesSample = [],
    campaignId = null,
    targetAudience = 'General Audience',
    walterScore = 3.5,
    rejectedAt = null
  }) {
    const query = `${angleName} ${metaphor} ${(headlinesSample || []).join(' ')}`.trim();
    const similar = this.searchSemantic({
      customerId,
      queryText: query,
      types: ['walter_rejection'],
      minSimilarity: 0.72,
      topK: 1
    });

    const priorCount = similar.length ? Number(similar[0].metadata?.rejectionCount || 1) : 0;
    const text = [
      `Walter Rejected Angle: ${angleName}`,
      metaphor ? `Metaphor: ${metaphor}` : '',
      `Audience: ${targetAudience}`,
      `Reason: ${reason}`,
      headlinesSample?.length ? `Headlines: ${headlinesSample.slice(0, 4).join(' / ')}` : ''
    ]
      .filter(Boolean)
      .join(' | ');

    return this.upsertSync({
      id: similar.length ? similar[0].id : null,
      customerId,
      type: 'walter_rejection',
      text,
      timestamp: rejectedAt,
      metadata: {
        angleName,
        metaphor,
        reason,
        headlinesSample: (headlinesSample || []).slice(0, 6),
        campaignId,
        targetAudience,
        walterScore,
        rejectionCount: priorCount + 1,
        lastRejectedAt: rejectedAt || new Date().toISOString()
      }
    });
  }

  /**
   * Checks semantic memory for similar metaphors/angles that Walter (the Skeptic) previously rejected.
   */
  recallWalterRejections({
    customerId = 'default',
    queryText = '',
    targetAudience = null,
    threshold = 0.35,
    topK = 5
  }) {
    return this.searchSemantic({
      customerId,
      queryText,
      types: ['walter_rejection'],
      targetAudience,
      minSimilarity: threshold,
      topK
    });
  }

  /**
   * Recalls historical test outcomes (e.g. failed metaphors 90+ days ago for Audience X).
   */
  recallHistoricalOutcomes({
    customerId = 'default',
    queryText = '',
    targetAudience = null,
    framework = null,
    outcomes = null,
    minAgeDays = 0,
    minSimilarity = 0.2,
    topK = 8
  }) {
    return this.searchSemantic({
      customerId,
      queryText,
      types: ['metaphor_outcome'],
      targetAudience,
      framework,
      outcomes,
      minAgeDays,
      minSimilarity,
      topK
    });
  }

  listEntries({ customerId = null, type = null, limit = 50 } = {}) {
    const store = this._load();
    return store.entries
      .filter((e) => (!customerId || e.customerId === customerId) && (!type || e.type === type))
      .slice(0, limit)
      .map(({ localVec, geminiVec, ...rest }) => rest);
  }

  getStats(customerId = null) {
    const store = this._load();
    const filtered = store.entries.filter((e) => !customerId || e.customerId === customerId);
    const byType = {};
    const olderThan90Days = filtered.filter((e) => (Date.now() - new Date(e.createdAt).getTime()) / 86_400_000 >= 90).length;
    for (const e of filtered) {
      byType[e.type] = (byType[e.type] || 0) + 1;
    }
    return {
      totalEntries: filtered.length,
      byType,
      olderThan90Days,
      walterRejectionsCount: byType.walter_rejection || 0,
      metaphorOutcomesCount: byType.metaphor_outcome || 0,
      updatedAt: store.updatedAt
    };
  }
}

export default new VectorMemoryStore();
