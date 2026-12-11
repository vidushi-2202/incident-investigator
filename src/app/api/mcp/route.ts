import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createIncidentMcpServer } from "@/lib/mcp/server";
import { SCENARIOS } from "@/lib/data/scenarios";

/**
 * The same MCP server, exposed over Streamable HTTP so ANY MCP client
 * (Claude Desktop, MCP Inspector, ...) can use it:
 *
 *   POST /api/mcp?scenario=checkout-timeouts
 *
 * Read-only tools only. The rollback action is never exposed here.
 * Stateless mode: a fresh server+transport per request (serverless friendly).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(req: Request): Promise<Response> {
  const scenario = new URL(req.url).searchParams.get("scenario") ?? SCENARIOS[0].id;
  if (!SCENARIOS.some((s) => s.id === scenario)) {
    return Response.json({ error: `unknown scenario '${scenario}'`, known: SCENARIOS.map((s) => s.id) }, { status: 400 });
  }
  const server = createIncidentMcpServer(scenario);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(req);
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
