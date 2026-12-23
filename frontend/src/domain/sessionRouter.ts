export type Target = {cwd:string;sessionFile:string};
export type Route = {screen:"chat"; target:Target}
  | {screen:"cockpit"} | {screen:"qwen"} | {screen:"opencode-go"} | {screen:"prompts";tab?:"prompts"|"tools"} | {screen:"skills"} | {screen:"session-skills";sessionFile:string} | {screen:"ideas";sessionFile:string;cwd:string} | {screen:"network"} | {screen:"requests"} | {screen:"feedback"} | {screen:"lab"} | {screen:"lab-review";batchId:string} | {screen:"lab-report";batchId:string} | {screen:"home"|"token"|"ports"|"settings"} | {screen:"sessions"|"browse"; cwd?:string};
const lastKey="pi-mobile-last-session";
export const TOKEN_KEY="pi-mobile-token";
type StoragePort=Pick<Storage,"getItem"|"setItem"|"removeItem">;

export function parseRoute(url:URL):Route|undefined {
  const [room,encoded]=url.hash.slice(1).split("?");
  const query=new URLSearchParams(encoded);
  const cwd=query.get("cwd")||undefined;
  const file=query.get("session");
  if(room==="/cockpit")return {screen:"cockpit"};
  if(room==="/qwen")return {screen:"qwen"};
  if(room==="/opencode-go")return {screen:"opencode-go"};
  if(room==="/prompts")return {screen:"prompts",...(query.get("tab")==="tools"?{tab:"tools" as const}:{})};
  if(room==="/skills")return {screen:"skills"};
  if(room==="/session-skills")return file?{screen:"session-skills",sessionFile:file}:undefined;
  // The pool belongs to a directory, so the link carries the cwd it was opened from.
  if(room==="/ideas")return file&&cwd?{screen:"ideas",sessionFile:file,cwd}:undefined;
  if(room==="/network")return {screen:"network"};
  // The tools view is a tab of the sources screen now; old links still open that tab.
  if(room==="/tools")return {screen:"prompts",tab:"tools"};
  if(room==="/requests")return {screen:"requests"};
  if(room==="/lab")return {screen:"lab"};
  if(room==="/lab-review")return query.get("batch")?{screen:"lab-review",batchId:query.get("batch")!}:undefined;
  if(room==="/lab-report")return query.get("batch")?{screen:"lab-report",batchId:query.get("batch")!}:undefined;
  if(room==="/feedback")return {screen:"feedback"};
  if(room==="/chat")return cwd&&file?{screen:"chat",target:{cwd,sessionFile:file}}:undefined;
  if(room==="/home"||room==="/token"||room==="/ports"||room==="/settings")return {screen:room.slice(1) as "home"|"token"|"ports"|"settings"};
  if(room==="/sessions"||room==="/browse")return {screen:room==="/sessions"?"sessions":"browse",cwd};
  return undefined;
}
export function routeHash(route:Route){
  const query=new URLSearchParams();
  if(route.screen==="chat"){query.set("cwd",route.target.cwd);query.set("session",route.target.sessionFile);}
  else if(route.screen==="session-skills")query.set("session",route.sessionFile);
  else if(route.screen==="ideas"){query.set("session",route.sessionFile);query.set("cwd",route.cwd);}
  else if(route.screen==="lab-review"||route.screen==="lab-report")query.set("batch",route.batchId);
  else if(route.screen==="prompts"&&route.tab)query.set("tab",route.tab);
  else if((route.screen==="sessions"||route.screen==="browse")&&route.cwd)query.set("cwd",route.cwd);
  const suffix=query.toString();return `#/${route.screen}${suffix?`?${suffix}`:""}`;
}
export function storedTarget(storage:StoragePort):Target|undefined {
  try {
    const value:unknown=JSON.parse(storage.getItem(lastKey)||"null");
    if(value && typeof value==="object"&&"cwd" in value&&"sessionFile" in value&& typeof value.cwd==="string"&&typeof value.sessionFile==="string"&&value.cwd&&value.sessionFile)return {cwd:value.cwd,sessionFile:value.sessionFile};
  }catch{/* Invalid or blocked storage. */}
}
export function restoreRoute(url:URL,storage:StoragePort,snapshot?:Target):Route {
  const explicit=parseRoute(url);
  if(explicit)return explicit;
  const target=storedTarget(storage)??snapshot;
  return target ? {screen:"chat",target}:{screen:"home"};
}
export function consumeToken(url:URL,storage:StoragePort,replace:(url:URL)=>void) {
  const provided=url.searchParams.get("token");
  if(url.searchParams.has("token")){url.searchParams.delete("token");replace(url);}
  try{if(provided)storage.setItem(TOKEN_KEY,provided);return provided||storage.getItem(TOKEN_KEY)||"";}catch{return provided??"";}
}
export function rememberTarget(storage:StoragePort,target:Target|undefined){
  try{if(target)storage.setItem(lastKey,JSON.stringify(target));else storage.removeItem(lastKey);}catch{/* URL remains authoritative. */}
}
export function targetOf(value:{cwd?:string;sessionFile?:string}|undefined):Target|undefined {
  return value?.cwd && value.sessionFile?{cwd:value.cwd,sessionFile:value.sessionFile}:undefined;
}
