import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createToolRegistry } from './toolRegistry.js';

export function createMultiAgentSystemMcpServer() {
  const server = new McpServer({
    name: 'ads-multi-agent-system',
    version: '1.0.0'
  });

  const registry = createToolRegistry();
  registry.attachToMcpServer(server);

  return { server, registry };
}
