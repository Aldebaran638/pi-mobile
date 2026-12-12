import { z } from "zod";
import { browseSchema, historyItemSchema, historyPageSchema, modelSchema, packSchema, portsSchema, sessionsSchema, stateSchema } from "../domain/protocol";

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function createApi(getToken: () => string, request: typeof fetch = (...args) => fetch(...args)) {
  const query = (path: string, values: Record<string,string> = {}) => `${path}?${new URLSearchParams(values)}`;
  async function json<S extends z.ZodType>(url: string, schema: S, options: {body?:unknown; signal?:AbortSignal} = {}): Promise<z.infer<S>> {
    const headers = new Headers();
    const token = getToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const post = options.body !== undefined;
    if (post) headers.set("Content-Type", "application/json");
    const response = await request(url, {method:post ? "POST" : "GET",headers,
      ...(post ? {body:JSON.stringify(options.body)} : {}), signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000)});
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      const parsed = z.object({error:z.string()}).safeParse(body);
      throw new ApiError(response.status, parsed.success ? parsed.data.error : `HTTP ${response.status}`);
    }
    const data: unknown = await response.json();
    const result = schema.safeParse(data);
    if (!result.success) throw new Error(`服务器响应格式不匹配：${url.split("?")[0]}`);
    return result.data;
  }
  return {
    browse: (path: string, signal?:AbortSignal) => json(query("/api/browse", {path}),browseSchema,{signal}),
    // limit 只有跨目录查询用得上：侧栏「最近会话」只要最近几条，老服务端会忽略它
    sessions: (cwd?:string, signal?:AbortSignal, limit?:number) => json(cwd ? query("/api/sessions",{cwd}) : query("/api/sessions-all",limit?{limit:String(limit)}:undefined),sessionsSchema,{signal}),
    state: (sessionFile?:string,signal?:AbortSignal) => json(sessionFile?query("/api/state",{sessionFile}):"/api/state",stateSchema,{signal}),
    open: (cwd:string, sessionFile?:string, signal?:AbortSignal) => json("/api/open",stateSchema.extend({ok:z.literal(true)}),{body:{cwd,sessionFile},signal}),
    close: () => json("/api/close",z.object({ok:z.literal(true)}),{body:{}}),
    models: () => json("/api/models",z.object({models:z.array(modelSchema)})),
    history: (sessionFile:string,before?:string,signal?:AbortSignal) => json(query("/api/history",before ? {sessionFile,before} : {sessionFile}),historyPageSchema,{signal}),
    historyItem: (sessionFile:string,item:string,signal?:AbortSignal) => json(query("/api/history",{sessionFile,item}),z.object({item:historyItemSchema}),{signal}),
    ports: (signal?:AbortSignal) => json("/api/portproxy",portsSchema,{signal}),
    themePack: (body:{mode:"new"}|{mode:"edit";theme:unknown}) => json("/api/theme-pack",packSchema,{body}),
    themePackUrl: (ticket:string) => query("/api/theme-pack",{ticket,token:getToken()}),
    fileUrl: (path:string,sessionFile?:string) => query("/api/file",{path,token:getToken(),...(sessionFile ? {sessionFile} : {})}),
    apkUrl: () => query("/api/apk",{token:getToken()}),
    androidShell: () => json("/api/android-shell",z.object({files:z.record(z.string(),z.string())})),
    // Native service consumes the NDJSON stream. Expose an authenticated URL for other stream clients.
    completionsUrl: () => query("/api/completions",{token:getToken()}),
  };
}
