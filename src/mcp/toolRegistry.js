import { z } from 'zod';
import { registerCoreTools } from './tools/coreTools.js';
import { registerResearchTools } from './tools/researchTools.js';
import { registerReportingTools } from './tools/reportingTools.js';
import { registerMutateTools } from './tools/mutateTools.js';
import { registerMasTools } from './tools/masTools.js';

/**
 * Dual-purpose registry wrapping all 56 Google Ads MCP tools + 7 Multi-Agent-System tools (63 total)
 * so both the Stdio MCP Server and all CLI Agents invoke identical zod-validated handlers.
 */
export class ToolRegistry {
  constructor() {
    this.tools = new Map();
  }

  registerTool(name, definition, handler) {
    const schemaShape = definition.inputSchema || {};
    const zodValidator = z.object(schemaShape);
    const category = this.#inferCategory(name, definition);
    this.tools.set(name, {
      name,
      category,
      definition,
      zodValidator,
      handler
    });
  }

  #inferCategory(name, definition) {
    if (name.startsWith('mas_')) return 'MAS';
    if (definition?.annotations?.readOnlyHint === false || !definition?.annotations?.readOnlyHint) {
      if (
        name.startsWith('create_') ||
        name.startsWith('adjust_') ||
        name.startsWith('update_') ||
        name.startsWith('exclude_') ||
        name.startsWith('attach_') ||
        name.startsWith('link_') ||
        name.startsWith('manage_') ||
        name.startsWith('upload_') ||
        name.startsWith('apply_')
      ) {
        return 'MUTATE';
      }
    }
    if (name.startsWith('report_')) return 'REPORT';
    if (
      name.startsWith('keyword_planner_') ||
      name.startsWith('suggest_') ||
      name.startsWith('search_audience_')
    ) {
      return 'RESEARCH';
    }
    return 'CORE';
  }

  has(name) {
    return this.tools.has(name);
  }

  get(name) {
    return this.tools.get(name);
  }

  list(category = 'ALL') {
    const all = Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      category: t.category,
      title: t.definition.title || t.name,
      description: t.definition.description || '',
      readOnly: t.category !== 'MUTATE' && t.definition?.annotations?.readOnlyHint !== false
    }));
    if (!category || category === 'ALL') return all;
    if (category.toUpperCase() === 'GOOGLE_ADS') {
      return all.filter((t) => t.category !== 'MAS');
    }
    return all.filter((t) => t.category === category.toUpperCase());
  }

  async invoke(name, rawArgs = {}) {
    const tool = this.tools.get(name);
    if (!tool) {
      throw new Error(`Unknown MCP tool: "${name}"`);
    }
    const validatedArgs = tool.zodValidator.parse(rawArgs || {});
    const mcpResult = await tool.handler(validatedArgs);
    const textPayload = mcpResult?.content?.[0]?.text;
    let parsed;
    try {
      parsed = textPayload ? JSON.parse(textPayload) : mcpResult;
    } catch {
      parsed = { rawText: textPayload };
    }
    if (mcpResult?.isError || parsed?.error) {
      throw new Error(parsed?.message || `Tool "${name}" execution failed.`);
    }
    return parsed;
  }

  attachToMcpServer(mcpServer) {
    for (const tool of this.tools.values()) {
      mcpServer.registerTool(tool.name, tool.definition, tool.handler);
    }
  }
}

export function createToolRegistry() {
  const registry = new ToolRegistry();
  registerCoreTools(registry);
  registerReportingTools(registry);
  registerResearchTools(registry);
  registerMutateTools(registry);
  registerMasTools(registry);
  return registry;
}
