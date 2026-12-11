// 动效令牌回归：JS 侧时长必须跟着 tokens.css（含主题覆写）走，缺省时有兜底。
import {afterEach,expect,test} from "vitest";
import {durationMs,motionTokens} from "../src/theme/motionTokens";

const root=document.documentElement;
// 缓存失效靠 MutationObserver，回调在 jsdom 里要等一个宏任务才投递
const flush=async()=>{await new Promise(resolve=>setTimeout(resolve,0));};
afterEach(()=>{for(const name of ["--dur-enter","--dur-jump","--dur-chase"])root.style.removeProperty(name);});

test("durationMs 解析 s / ms / 裸数字，非法值用兜底",async()=>{
  expect(durationMs("0.26s",260)).toBe(260);
  expect(durationMs(" 90ms ",260)).toBe(90);
  expect(durationMs("120",260)).toBe(120);
  expect(durationMs("",260)).toBe(260);
  expect(durationMs("fast",260)).toBe(260);
  expect(durationMs("-5ms",260)).toBe(260);
  expect(durationMs("0s",260)).toBe(0);
});

test("motionTokens 读 <html> 上的覆写值",async()=>{
  root.style.setProperty("--dur-enter","0.4s");
  root.style.setProperty("--dur-jump","350ms");
  await flush();
  const tokens=motionTokens();
  expect(tokens.enter).toBe(400);
  expect(tokens.jump).toBe(350);
});

test("令牌缺失或撤销覆写后回落到兜底值",async()=>{
  root.style.setProperty("--dur-chase","200ms");
  await flush();
  expect(motionTokens().chase).toBe(200);
  root.style.removeProperty("--dur-chase");
  await flush();
  expect(motionTokens().chase).toBe(90);
});
