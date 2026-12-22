import { messageSchema, type ClientMessage, type ServerMessage } from "../domain/protocol";
import { androidSocket, type AndroidWindow, type SocketHandle, type SocketHandlers } from "./androidBridge";

export type Connection = "connecting"|"online"|"offline"|"unauthorized";
export type SocketFactory = (url:string, handlers:SocketHandlers)=>SocketHandle;
const browserFactory:SocketFactory = (url, handlers) => {
  const ws = new WebSocket(url);
  ws.onopen = () => handlers.open();
  ws.onclose = ({code}) => handlers.close(code);
  ws.onmessage = ({data}) => { if (typeof data === "string") handlers.message(data); };
  return {send:data=>ws.send(data),close:()=>ws.close()};
};

export function createWsClient(options:{location:Pick<Location,"protocol"|"host">; nativeWindow?:AndroidWindow; factory?:SocketFactory;
    onConnection:(state:Connection)=>void;onMessage:(message:ServerMessage)=>void;}) {
  let socket:SocketHandle|undefined, generation=0, timer:ReturnType<typeof setTimeout>|undefined;
  // 被 schema 拒收的帧会整条丢弃：每种 type 只告警一次，否则「字段对不上」看起来像服务端没回。
  const warned=new Set<string>();
  let state:Connection="offline", delay=500;
  const publish = (next:Connection) => { state=next; options.onConnection(next); };
  function stop() { generation++; clearTimeout(timer); socket?.close(); socket=undefined; }
  function connect(token:string) {
    stop();
    const current=generation;
    const native=options.nativeWindow?.PiSessionSocket !== undefined;
    publish("connecting");
    const handlers:SocketHandlers = {
      open:()=>{if(current===generation){delay=500;publish("online");}},
      close:code=>{
        if(current!==generation)return;
        if (code===4401){stop();publish("unauthorized");return;}
        publish("offline");
        if (!native) {
          timer=setTimeout(()=>connect(token),delay);
          delay=Math.min(delay*2,8000);
        }
      },
      message:data=>{
        if(current!==generation)return;
        let value:unknown;
        try { value=JSON.parse(data); } catch { return; }
        const parsed=messageSchema.safeParse(value);
        if(parsed.success) options.onMessage(parsed.data);
        // A frame the schema rejects is dropped whole. Say so once per type, otherwise a stale field
        // looks exactly like a server that never answered.
        else if(!warned.has(String((value as {type?:unknown})?.type))){
          warned.add(String((value as {type?:unknown})?.type));
          console.warn("无法识别的服务端消息", (value as {type?:unknown})?.type, parsed.error?.issues[0]?.path?.join("."), parsed.error?.issues[0]?.message);
        }
      },
    };
    try {
      socket = options.nativeWindow && androidSocket(options.nativeWindow,handlers)
        || (options.factory ?? browserFactory)(`${options.location.protocol==="https:" ? "wss:" : "ws:"}//${options.location.host}/ws?${new URLSearchParams({history:"paged",token})}`,handlers);
    } catch { handlers.close(1006); }
  }
  return {connect, disconnect:()=>{stop();delay=500;state="offline";},send:(message:ClientMessage)=>{
    if (state!=="online" || !socket) return false;
    try { socket.send(JSON.stringify(message));return true; } catch { return false; }
  }};
}
