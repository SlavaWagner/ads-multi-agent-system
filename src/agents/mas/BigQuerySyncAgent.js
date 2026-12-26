import chalk from 'chalk';
import { BaseCliAgent } from '../BaseCliAgent.js';
import { getConfig } from '../../config.js';
import { checkGcloudPrerequisite, GcloudBigQueryExporter } from '../../mas/GcloudBigQueryExporter.js';

export class BigQuerySyncAgent extends BaseCliAgent {
  constructor() {
    super({
      id: 'mas-bigquery-sync',
      name: 'Google Cloud BigQuery Sync & Export Agent (gcloud SDK)',
      group: 'MULTI_AGENT_SYSTEM',
      category: 'Cloud Data Warehouse',
      description:
        'Optional customer BigQuery sync via Google Cloud SDK ("gcloud"): provisions uniform swa_ads_mas dataset/tables/views and exports generated AI assets, agent responses, event listener logs, swarm predictions, and angle tests.',
      pairedTools: ['mas_bigquery_sync']
    });
  }

  async run(registry, ctx = {}) {
    this.printBanner(ctx);
    const cfg = getConfig();
    const bqCfg = cfg.bigQuery || {};
    const pre = checkGcloudPrerequisite({ gcloudAccount: bqCfg.gcloudAccount });

    if (!ctx.json) {
      console.log(chalk.bold.cyan('=== Google Cloud SDK (gcloud) Prerequisite Check ==='));
      console.log(`  gcloud installed: ${pre.installed ? chalk.green(`YES (${pre.version})`) : chalk.red('NO')}`);
      console.log(`  authenticated:    ${pre.authenticated ? chalk.green(`YES (${pre.account})`) : chalk.yellow('NO')}`);
      console.log(`  GCP Project:      ${chalk.white(bqCfg.projectId || pre.defaultProject || '(unset)')}`);
      console.log(`  BigQuery Dataset: ${chalk.white(`${bqCfg.datasetId || 'swa_ads_mas'} (${bqCfg.location || 'us-central1'})`)}`);
      console.log(`  Sync Enabled:     ${bqCfg.enabled ? chalk.green('YES') : chalk.yellow('OPT-IN (disabled until configured)')}\n`);
    }

    if (!pre.ready && !ctx.dryRunOnly) {
      if (!ctx.json) {
        console.log(chalk.yellow('Prerequisites required before pushing to BigQuery:'));
        pre.instructions.forEach((line) => console.log(chalk.gray(`  ${line}`)));
        console.log('');
      }
      const dryRes = await new GcloudBigQueryExporter(bqCfg).pushAll({ triggerMode: 'MANUAL', dryRun: true });
      if (ctx.json) console.log(JSON.stringify({ prerequisite: pre, dryRunPreview: dryRes }, null, 2));
      return { prerequisite: pre, dryRunPreview: dryRes };
    }

    const dryRun = Boolean(ctx.dryRunOnly || ctx.nonInteractive || !bqCfg.enabled);
    const result = await this.invoke(
      registry,
      'mas_bigquery_sync',
      {
        action: dryRun ? 'dry_run' : 'push',
        project_id: bqCfg.projectId || pre.defaultProject || undefined,
        dataset_id: bqCfg.datasetId || 'swa_ads_mas',
        location: bqCfg.location || 'us-central1'
      },
      ctx
    );

    if (ctx.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(chalk.bold.green(`✔ BigQuery Sync (${dryRun ? 'DRY-RUN PREVIEW' : 'PUSHED'}): ${result.totalRows || 0} rows across ${(result.tables || []).length} tables.`));
      for (const t of result.tables || []) {
        console.log(`  - ${t.target_table.padEnd(32)} -> ${String(t.rows_written).padStart(5)} rows (${t.status})`);
      }
      console.log('');
    }
    return result;
  }
}
