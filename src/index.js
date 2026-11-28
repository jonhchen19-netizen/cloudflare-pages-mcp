import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpAgent } from "agents/mcp";

export class PagesDeployer extends McpAgent {
  server = new McpServer({ name: "Cloudflare Pages Deployer", version: "1.0.0" });

  async init() {
    this.server.tool("pages_list_projects", "List Cloudflare Pages projects.", {}, async () => {
      const result = await cf(this.env, `/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects`);
      return { content: [{ type: "text", text: JSON.stringify(result.map(p => ({name:p.name,domains:p.domains,production_branch:p.production_branch})), null, 2) }] };
    });

    this.server.tool("pages_create_project", "Create a Pages project.", { project_name: {type:"string"} }, async ({project_name}) => {
      const name = safeName(project_name);
      const result = await cf(this.env, `/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects`, {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({name,production_branch:"main"})
      });
      return {content:[{type:"text",text:JSON.stringify({name:result.name,subdomain:result.subdomain},null,2)}]};
    });

    this.server.tool("pages_get_project", "Get project details and deployment information.", { project_name: {type:"string"} }, async ({project_name}) => {
      const result=await cf(this.env,`/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects/${safeName(project_name)}`);
      return {content:[{type:"text",text:JSON.stringify(result,null,2)}]};
    });

    this.server.tool("pages_get_deployment", "Inspect a deployment.", {project_name:{type:"string"},deployment_id:{type:"string"}}, async ({project_name,deployment_id}) => {
      const d=await cf(this.env,`/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects/${safeName(project_name)}/deployments/${deployment_id}`);
      return {content:[{type:"text",text:JSON.stringify({id:d.id,url:d.url,status:d.latest_build?.status,created_on:d.created_on},null,2)}]};
    });

    this.server.tool("pages_deploy_files", "Deploy a collection of website files supplied as base64 content. Use small batches if needed. Each file has path and content_base64. This deploys static files and does not run build scripts.", {
      project_name:{type:"string"},
      files:{type:"array",items:{type:"object",properties:{path:{type:"string"},content_base64:{type:"string"}},required:["path","content_base64"]}},
      production:{type:"boolean"}
    }, async ({project_name,files,production=true}) => {
      const name=safeName(project_name);
      if(!Array.isArray(files)||files.length===0) throw new Error("Provide files.");
      if(files.length>1000) throw new Error("Maximum 1000 files per request in this starter implementation.");
      let projects=await cf(this.env,`/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects`);
      if(!projects.some(p=>p.name===name)) {
        await cf(this.env,`/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,production_branch:"main"})});
      }
      const project=await cf(this.env,`/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects/${name}`);
      const branch=production ? (project.production_branch||"main") : "preview";
      const fileMap={};
      for(const f of files) {
        const p=cleanPath(f.path);
        const bytes=Uint8Array.from(atob(f.content_base64),c=>c.charCodeAt(0));
        fileMap[p]=bytes;
      }
      // Pages deployment API uses multipart upload for file contents and manifest metadata.
      const form=new FormData();
      for(const [p,bytes] of Object.entries(fileMap)) form.append(p,new Blob([bytes]),p);
      form.append("manifest",JSON.stringify(Object.keys(fileMap)));
      const res=await fetch(`https://api.cloudflare.com/client/v4/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects/${name}/deployments`,{
        method:"POST",headers:{Authorization:`Bearer ${this.env.CLOUDFLARE_API_TOKEN}`},body:form
      });
      const data=await res.json();
      if(!res.ok||data.success===false) throw new Error(JSON.stringify(data.errors||data,null,2));
      const d=data.result;
      return {content:[{type:"text",text:JSON.stringify({project:name,deployment_id:d.id,url:d.url,status:d.latest_build?.status||d.status},null,2)}]};
    });
  }
}

function safeName(s){return String(s).toLowerCase().replace(/[^a-z0-9-]/g,"-").replace(/^-+|-+$/g,"").slice(0,58)||"site";}
function cleanPath(s){
  const p=String(s).replaceAll("\\","/").replace(/^\/+/, "");
  if(!p||p.split("/").includes("..")) throw new Error("Unsafe file path.");
  return p;
}
async function cf(env,path,options={}) {
  if(!env.CLOUDFLARE_API_TOKEN||!env.CLOUDFLARE_ACCOUNT_ID) throw new Error("Missing Cloudflare credentials. Configure Worker secrets and account ID.");
  const res=await fetch("https://api.cloudflare.com/client/v4"+path,{...options,headers:{Authorization:`Bearer ${env.CLOUDFLARE_API_TOKEN}`,...(options.headers||{})}});
  const data=await res.json();
  if(!res.ok||data.success===false) throw new Error(JSON.stringify(data.errors||data,null,2));
  return data.result;
}
export default {
  fetch(request,env,ctx) {
    return PagesDeployer.serve("/mcp", {binding:"MCP", corsOptions:{origin:"*"}})(request,env,ctx);
  }
};
