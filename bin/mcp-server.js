#!/usr/bin/env node

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { enforceAntigravityRuntime } from '../src/guard.js';
import { createMultiAgentSystemMcpServer } from '../src/mcp/server.js';

enforceAntigravityRuntime('mcp');

const { server } = createMultiAgentSystemMcpServer();
const transport = new StdioServerTransport();

await server.connect(transport);
