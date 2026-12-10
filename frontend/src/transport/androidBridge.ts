export interface SocketHandlers { open():void; close(code:number):void; message(data:string):void; }
export interface SocketHandle { send(data:string):void; close():void; }
interface NativeBridge { open(id:string,port:number):void; send(id:string,data:string):void; close(id:string):void; readChunk(id:string,key:string):string; }
export interface AndroidWindow {
  PiSessionSocket?:NativeBridge;
  PiMobileAndroid?:{viewing(sessionFile:string):void};
  __piSocketEvent?:(id:string,type:string,data:string)=>boolean;
  location: Pick<Location, "port">;
}
let sequence = 0;
export function androidSocket(win:AndroidWindow, handlers:SocketHandlers): SocketHandle | undefined {
  const native = win.PiSessionSocket;
  if (!native) return;
  const id = `${Date.now()}-${++sequence}`;
  const onEvent:NonNullable<AndroidWindow["__piSocketEvent"]> = (incoming,type,data) => {
    if (incoming !== id) return true;
    if (type === "open") handlers.open();
    else if (type === "close") handlers.close(Number(data));
    else if (type === "message") handlers.message(data);
    else if (type === "message-file") {
      const chunks: string[] = [];
      try {
        for (let chunk = native.readChunk(id,data); chunk; chunk = native.readChunk(id,data)) chunks.push(chunk);
      } catch (error) {
        console.warn("Cannot read Android WS frame", error);
        return true; // Not retryable: native releases the corrupt spool item on ACK.
      }
      handlers.message(chunks.join(""));
    }
    return true;
  };
  win.__piSocketEvent = onEvent;
  native.open(id,Number(win.location.port));
  return {send:data=>native.send(id,data),close:()=>{
    native.close(id);
    if (win.__piSocketEvent === onEvent) win.__piSocketEvent = () => true;
  }};
}

export function reportViewing(win:AndroidWindow, sessionFile?:string) {
  win.PiMobileAndroid?.viewing(sessionFile ?? "");
}
