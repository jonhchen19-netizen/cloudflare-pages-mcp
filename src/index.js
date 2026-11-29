
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpAgent } from "agents/mcp";
import { z } from "zod";

export class PagesDeployer extends McpAgent {
  server = new McpServer({
    name: "Cloudflare Pages Deployer",
    version: "1.0.0"
  });

  async init() {
    this.server.tool("pages_list_projects", "List Pages projects.", {}, async () => {
      const result = await cf(this.env, `/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects`);
      return { content: [{ type: "text", text: JSON.stringify(result.map(p => ({name:p.name,domains:p.domains})), null, 2) }] };
    });

    this.server.tool("pages_create_project", "Create a Pages project.", { project_name: z.string() }, async ({project_name}) => {
      const name = safeName(project_name);
      const result = await cf(this.env, `/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects`, {
        method: "POST",
        headers: {"Content-Type":"application/json"},
        body: JSON.stringify({name,production_branch:"main"})
      });
      return {content:[{type:"text",text:JSON.stringify(result,null,2)}]};
    });

    this.server.tool("pages_deploy_files", "Deploy static website files to Cloudflare Pages. Supply each file's path and base64 content. Do not include build scripts.", {
      project_name: z.string(),
      files: z.array(z.object({path:z.string(),content_base64:z.string()})).min(1).max(1000),
      production: z.boolean().optional()
    }, async ({project_name,files,production=true}) => {
      const name=safeName(project_name);
      if (!this.env.CLOUDFLARE_API_TOKEN || !this.env.CLOUDFLARE_ACCOUNT_ID) throw new Error("Missing Cloudflare credentials.");
      
      const projects=await cf(this.env,`/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects`);
      if(!projects.some(p=>p.name===name)){
        await cf(this.env,`/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects`,{
          method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,production_branch:"main"})
        });
      }

      const project=await cf(this.env,`/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects/${name}`);
      const branch=production?(project.production_branch||"main"):"preview";

      const manifest={};
      const contents={};
      for(const f of files){
        const path=cleanPath(f.path);
        const bytes=Uint8Array.from(atob(f.content_base64),c=>c.charCodeAt(0));
        const hash=await digest(bytes);
        manifest[path]={hash,size:bytes.length};
        contents[hash]=f.content_base64;
      }

      const session=await cf(this.env,`/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects/${name}/upload-token`);
      const buckets=session.buckets||[];
      for(const bucket of buckets){
        const form=new FormData();
        for(const hash of bucket){
          form.append(hash,contents[hash]);
        }
        const upload=await fetch("https://api.cloudflare.com/client/v4/pages/assets/upload?base64=true",{
          method:"POST",
          headers:{Authorization:`Bearer ${session.jwt}`},
          body:form
        });
        if(!upload.ok) throw new Error("Asset upload failed: "+await upload.text());
      }

      const deploymentManifest={};
      for(const [path,item] of Object.entries(manifest)){
        deploymentManifest[path]=item.hash;
      }

      const form=new FormData();
      form.append("manifest",JSON.stringify(deploymentManifest));
      form.append("branch",branch);

      const deploy=await fetch(`https://api.cloudflare.com/client/v4/accounts/${this.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects/${name}/deployments`,{
        method:"POST",
        headers:{Authorization:`Bearer ${this.env.CLOUDFLARE_API_TOKEN}`},
        body:form
      });
      const data=await deploy.json();
      if(!deploy.ok||data.success===false) throw new Error(JSON.stringify(data.errors||data,null,2));
      return {content:[{type:"text",text:JSON.stringify({project:name,url:data.result.url,id:data.result.id,status:data.result.status},null,2)}]};
    });
  }
}

async function digest(bytes){
  const hash=await crypto.subtle.digest("MD5",bytes);
  return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,"0")).join("");
}

function safeName(s){
  return String(s).toLowerCase().replace(/[^a-z0-9-]/g,"-").replace(/^-+|-+$/g,"").slice(0,58)||"site";
}
function cleanPath(s){
  const p=String(s).replaceAll("\\","/").replace(/^\/+/,"");
  if(!p||p.split("/").includes(".."))throw new Error("Unsafe path.");
  return "/"+p;
}
async function cf(env,path,options={}){
  const res=await fetch("https://api.cloudflare.com/client/v4"+path,{
    ...options,
    headers:{Authorization:`Bearer ${env.CLOUDFLARE_API_TOKEN}`,...(options.headers||{})}
  });
  const data=await res.json();
  if(!res.ok||data.success===false)throw new Error(JSON.stringify(data.errors||data,null,2));
  return data.result;
}

export default {
  fetch(request,env,ctx){
    return PagesDeployer.serve("/mcp",{binding:"MCP",corsOptions:{origin:"*"}})(request,env,ctx);
  }
};
