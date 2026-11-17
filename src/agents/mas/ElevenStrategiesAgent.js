import chalk from 'chalk';
import { select, input } from '@inquirer/prompts';
import { BaseCliAgent, truncStr } from '../BaseCliAgent.js';
import ElevenStrategiesAuditor, { ELEVEN_STRATEGIES } from '../../mas/ElevenStrategiesAuditor.js';
import { generateText } from '../../gemini.js';

export class ElevenStrategiesAgent extends BaseCliAgent {
  constructor() {
    super({
      id: 'mas-11-strategies',
      name: '11-Strategy Live Auditor & SOP Strategy Advisor',
      group: 'MULTI_AGENT_SYSTEM',
      category: 'Strategies 01–11 — Full ai-ads-pipeline Compliance & Advisory',
      description:
        'Audits your Google Ads account against all 11 core Google Ads strategies (01 Conversion Value Hierarchy through 11 Controlled Budget Elevation) and provides interactive SOP advisory.',
      pairedTools: [
        'report_campaigns',
        'report_ad_groups',
        'report_ads',
        'report_assets',
        'report_conversion_actions',
        'report_locations',
        'report_asset_groups',
        'report_audiences'
      ]
    });
  }

  async run(registry, ctx = {}) {
    this.printBanner(ctx);
    const cid = ctx.customerId || 'default';
    const common = { customer_id: cid, login_customer_id: ctx.loginCustomerId };
    const dateRange = ctx.dateRange || 'LAST_30_DAYS';

    const [campRes, agRes, adsRes, assetsRes, convRes, locRes, pmaxRes, audRes] = await Promise.all([
      registry.invoke('report_campaigns', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] })),
      registry.invoke('report_ad_groups', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] })),
      registry.invoke('report_ads', { ...common, date_range: dateRange, limit: 150 }).catch(() => ({ results: [] })),
      registry.invoke('report_assets', { ...common, date_range: dateRange, limit: 150 }).catch(() => ({ results: [] })),
      registry.invoke('report_conversion_actions', { ...common }).catch(() => ({ results: [] })),
      registry.invoke('report_locations', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] })),
      registry.invoke('report_asset_groups', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] })),
      registry.invoke('report_audiences', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] }))
    ]);

    const audit = ElevenStrategiesAuditor.audit({
      customerId: cid,
      campaigns: campRes.results || [],
      adGroups: agRes.results || [],
      ads: adsRes.results || [],
      assets: assetsRes.results || [],
      conversions: convRes.results || [],
      locations: locRes.results || [],
      assetGroups: pmaxRes.results || [],
      audiences: audRes.results || []
    });

    this.saveArtifact(audit, Boolean(ctx.json));

    if (ctx.json) {
      console.log(JSON.stringify(audit, null, 2));
      return audit;
    }

    console.log(chalk.bold.green(`Overall 11-Strategy Compliance Score: ${audit.overallComplianceScore}/100\n`));
    this.printTable(
      ['#', 'Strategy', 'Status', 'Score', 'Action Brief'],
      audit.strategies.map((s) => [
        s.number,
        truncStr(s.name, 34),
        s.status,
        `${s.score}/100`,
        truncStr(s.actionBrief, 52)
      ]),
      { title: '11-Strategy Diagnostic Matrix' }
    );

    if (ctx.nonInteractive) return audit;

    const chosen = await select({
      message: 'Inspect SOP or ask Strategy Advisor about one of the 11 strategies:',
      choices: [
        ...ELEVEN_STRATEGIES.map((st) => ({ name: `${String(st.number).padStart(2, '0')} — ${st.name}`, value: st.id })),
        { name: 'Done', value: '__DONE__' }
      ]
    });

    if (chosen !== '__DONE__') {
      const def = ELEVEN_STRATEGIES.find((s) => s.id === chosen);
      const liveFinding = audit.strategies.find((s) => s.id === chosen);
      console.log(chalk.cyan(`\n=== Strategy #${def.number}: ${def.name} ===`));
      console.log(chalk.white(`Summary: ${def.summary}`));
      def.sopGuidance.forEach((g, idx) => console.log(chalk.gray(`  ${idx + 1}. ${g}`)));
      console.log(chalk.yellow(`\nLive Account Finding: [${liveFinding.status}] ${liveFinding.actionBrief}\n`));

      const question = await input({
        message: 'Optional question for Strategy Advisor (blank to skip):',
        default: ''
      });
      if (question.trim()) {
        const reply = await generateText({
          systemPrompt: `You are the Google Ads 11-Strategy Advisor. Active Strategy: ${def.name}\nSOP: ${def.summary}\n${def.sopGuidance.join('\n')}`,
          userPrompt: `Account Evidence: ${JSON.stringify(liveFinding.evidence)}\nQuestion: ${question}`
        });
        console.log(chalk.bold.green('\n--- STRATEGY ADVISOR REPLY ---\n') + reply + '\n');
      }
    }

    return audit;
  }
}
