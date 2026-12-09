#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createClient, readConfig } from "./src/client.mjs";
import { registerTools } from "./src/tools.mjs";

let config;
try {
  config = readConfig();
} catch (error) {
  // stderr only: stdout is the MCP channel. The message never contains the token.
  console.error(`d-me-mcp: ${error.message}`);
  process.exit(1);
}

const server = new McpServer({ name: "ganti", version: "1.0.0" });
registerTools(server, createClient(config));
await server.connect(new StdioServerTransport());
