# Remote Cloudflare Pages Deployer (MCP)

**Cloud-hosted MCP server** deployed as a Cloudflare Worker. Your PC does not run the connector after deployment.

## Important starter limitations
This is a scaffold intended for review and testing, not a verified production implementation. Cloudflare Pages Direct Upload API multipart requirements and MCP Agent framework wiring can evolve; test using a throwaway project. The deployment tool accepts base64 files (no arbitrary build execution). It does not take a zipped project or execute npm build.

## Deploy in Cloudflare (one-time)
1. Create a Cloudflare account.
2. In the dashboard, create a Worker or use the Cloudflare Workers quick-start flow.
3. For easiest deployment of this scaffold, use Cloudflare's web-based Git integration to import this repository, or Cloudflare's browser-based editor if it supports the dependencies and configuration.
4. Configure `CLOUDFLARE_ACCOUNT_ID` as a Worker variable.
5. Configure `CLOUDFLARE_API_TOKEN` as a secret (Pages Edit permission). Never expose it in chat or commit it.
6. Deploy the Worker. Its MCP endpoint is `/mcp`.

## Local developer deployment (optional; not needed once deployed)
Requires Node.js and Wrangler:
- `npm install`
- `npx wrangler secret put CLOUDFLARE_API_TOKEN`
- set account ID in Wrangler variables
- `npm run deploy`

## MCP clients
Use the remote URL `https://YOUR-WORKER.your-subdomain.workers.dev/mcp` in clients that support remote MCP via Streamable HTTP. The client may require OAuth or another authentication layer; this starter currently does not implement client authentication. **Do not expose a public deployment endpoint without adding access control.** Add Cloudflare Access/OAuth or another authentication mechanism before connecting assistants.

## Tools
- `pages_list_projects`
- `pages_create_project`
- `pages_get_project`
- `pages_get_deployment`
- `pages_deploy_files`

## Security
The Worker stores Cloudflare credentials as Worker secrets. However, client authentication is not included in this scaffold. Restrict access before production use. Deployment calls are powerful. Deploy only reviewed files.
