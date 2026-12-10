import { expect, test, vi } from "vitest";
import { androidSocket } from "../src/transport/androidBridge";
import type { AndroidWindow, SocketHandlers } from "../src/transport/androidBridge";
import { createWsClient } from "../src/transport/wsClient";
import { createApi } from "../src/transport/apiClient";

test("browser transport reconnects once, drops stale frames and stops on 4401", () => {
  vi.useFakeTimers();
  const sockets:SocketHandlers[]=[];
  const onMessage=vi.fn(), onConnection=vi.fn(), send=vi.fn();
  try {
    const ws=createWsClient({location:{host:"local",protocol:"https:"},onMessage,onConnection,factory:(url,handlers)=>{
      expect(url).toBe("wss://local/ws?history=paged&token=a%2Bb");sockets.push(handlers);return {send,close:vi.fn()};
    }});
    ws.connect("a+b");
    sockets[0]?.open();
    expect(ws.send({type:"rename",name:"name"})).toBe(true);
    sockets[0]?.close(1006);
    vi.advanceTimersByTime(500);
    sockets[0]?.message('{"type":"closed"}');
    sockets[1]?.message('{"type":"error","message":"new"}');
    expect(onMessage).toHaveBeenCalledTimes(1);
    sockets[1]?.close(4401);
    vi.runAllTimers();
    expect(sockets).toHaveLength(2);
    expect(onConnection).toHaveBeenLastCalledWith("unauthorized");
  } finally {vi.useRealTimers();}
});

test("native bridge joins UTF-16 spool chunks and does not consume old-id chunks", () => {
  const open=vi.fn<(id:string,port:number)=>void>();
  const readChunk=vi.fn().mockReturnValueOnce('{"text":"\uD83D').mockReturnValueOnce('\uDE00"}').mockReturnValueOnce('');
  const win:AndroidWindow={location:{port:"14780"},PiSessionSocket:{open,readChunk,send:vi.fn(),close:vi.fn()}};
  const message=vi.fn();
  const handle=androidSocket(win,{open:vi.fn(),close:vi.fn(),message});
  const id=open.mock.calls[0]?.[0] ?? "";
  expect(open).toHaveBeenCalledWith(id,14780);
  expect(win.__piSocketEvent?.("old","message-file","x")).toBe(true);
  expect(readChunk).not.toHaveBeenCalled();
  expect(win.__piSocketEvent?.(id,"message-file","x")).toBe(true);
  expect(message).toHaveBeenCalledWith('{"text":"😀"}');
  handle?.close();
  expect(win.__piSocketEvent?.(id,"open","")).toBe(true);
});

test("HTTP bearer is separate from JSON payload and status is surfaced", async () => {
  const request=vi.fn<typeof fetch>().mockResolvedValue(new Response('{"error":"unauthorized"}',{status:401}));
  const api=createApi(()=>"secret",request);
  await expect(api.browse("/a & b")).rejects.toMatchObject({status:401,message:"unauthorized"});
  expect(request.mock.calls[0]?.[0]).toBe("/api/browse?path=%2Fa+%26+b");
  expect(new Headers(request.mock.calls[0]?.[1]?.headers).get("Authorization")).toBe("Bearer secret");
});
