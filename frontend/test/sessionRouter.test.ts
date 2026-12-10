import { beforeEach,expect,test } from "vitest";
import {consumeToken,rememberTarget,restoreRoute,routeHash} from "../src/domain/sessionRouter";

beforeEach(()=>localStorage.clear());
test("two tabs never overwrite an explicit session across refreshes",()=>{
  const a={cwd:"/甲",sessionFile:"/state/a?.jsonl"};
  const b={cwd:"/乙",sessionFile:"/state/b.jsonl"};
  const aRoute={screen:"chat" as const,target:a},bRoute={screen:"chat" as const,target:b};
  const aUrl=new URL(routeHash(aRoute),"http://localhost/");
  const bUrl=new URL(routeHash(bRoute),"http://localhost/");
  for(let i=0;i<4;i++){
    rememberTarget(localStorage,b);
    expect(restoreRoute(aUrl,localStorage,b)).toEqual(aRoute);
    rememberTarget(localStorage,a);
    expect(restoreRoute(bUrl,localStorage,a)).toEqual(bRoute);
  }
  expect(restoreRoute(new URL("http://localhost/"),localStorage,b)).toEqual(aRoute);
  expect(restoreRoute(new URL("http://localhost/#/home"),localStorage,b)).toEqual({screen:"home"});
});
test("consumes only URL token and preserves routing parameters",()=>{
  const url=new URL("http://localhost/?x=1&token=a%2Bb#/chat?cwd=%2Fx&session=%2Fy");
  expect(consumeToken(url,localStorage,current=>expect(current.search).toBe("?x=1"))).toBe("a+b");
  expect(restoreRoute(url,localStorage)).toEqual({screen:"chat",target:{cwd:"/x",sessionFile:"/y"}});
});
