import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createIncidentMcpServer } from "./server";

export interface McpConnection {
  client: Client;
  listTools: () => Promise<{ name: string; description?: string; inputSchema: unknown }[]>;
  callTool: (name: string, args: Record<string, unknown>) => Promise<{ text: string; isError: boolean }>;
  close: () => Promise<void>;
}

/**
 * Connects an MCP client to our MCP server over an in-memory transport.
 * Same protocol as stdio/HTTP, but works inside a serverless function (no child process, no network hop).
 * The same server is also exposed over Streamable HTTP at /api/mcp for external MCP clients.
 */
export async function connectMcp(
  scenarioId: string,
  opts: { includeActions?: boolean } = {},
): Promise<McpConnection> {
  const server = createIncidentMcpServer(scenarioId, opts);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "incident-agent", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  return {
    client,
    async listTools() {
      const res = await client.listTools();
      return res.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
    },
    async callTool(name, args) {
      const res = await client.callTool({ name, arguments: args });
      const parts = Array.isArray(res.content) ? res.content : [];
      const out = parts.map((p) => (p && typeof p === "object" && "text" in p ? String((p as { text: unknown }).text) : "")).join("\n");
      return { text: out, isError: Boolean(res.isError) };
    },
    async close() {
      await client.close();
      await server.close();
    },
  };
}
