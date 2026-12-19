import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import Cockpit from "../src/screens/Cockpit";

const flow="70341e0c-849b-44b3-8872-c5acf77c188d";
const authUrl="https://auth.openai.com/oauth/authorize?state=mock";
const callback="http://localhost:1455/auth/callback?state=mock&code=private-marker";
const row={id:"original",email:"mock@example.test",plan:null,membership:"paused",requiresReauth:true,quotaFailed:false,hourlyPercent:null,weeklyPercent:null};
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

async function setup(target:boolean,outcome:string,expiresIn=300){
  let accounts=[row];
  const calls:unknown[]=[];
  vi.stubGlobal("fetch",async(url:string,init:RequestInit)=>{
    if(url==="/api/apps/cockpit")return Response.json({running:true,accounts});
    expect(url).toBe("/api/apps/cockpit/login");
    const body=JSON.parse(String(init.body));calls.push(body);
    if(body.kind==="start")return Response.json({kind:"started",flow,authUrl,expiresIn});
    if(body.kind==="cancel")return Response.json({kind:"cancelled"});
    if(outcome==="saved")accounts=target?[{...row,requiresReauth:false}]:[row,{...row,email:"new@example.test",id:"added",membership:"outside",requiresReauth:false}];
    return Response.json({kind:outcome,accountId:target?row.id:"added"});
  });
  render(<Cockpit/>);
  if(target)fireEvent.click(await screen.findByText("账号详情"));
  fireEvent.click(await screen.findByText(target?"重新授权":"添加账号"));
  fireEvent.click(screen.getByText("开始官方登录"));
  expect((await screen.findByRole("link")).getAttribute("href")).toBe(authUrl);
  return calls;
}

test("manual callback is sent once by POST, new account is outside",async()=>{
  const calls=await setup(false,"saved");
  const input=screen.getByLabelText("回调地址") as HTMLInputElement;
  fireEvent.change(input,{target:{value:callback}});
  fireEvent.click(screen.getByText("完成授权"));
  expect(input.value).toBe("");
  expect((await screen.findByText("new@example.test")).closest("article")?.textContent).toContain("未入池");
  expect(calls).toEqual([{kind:"start"},{kind:"finish",flow,callback}]);
  expect(location.href).not.toContain("private-marker");
});

for(const outcome of ["saved","mismatch"]){
  test(`reauth ${outcome}: target bound at start, no membership write`,async()=>{
    const calls=await setup(true,outcome);
    fireEvent.click(screen.getByText("完成授权"));
    await screen.findByText(outcome==="saved"?/已重新授权/:/登录身份不匹配/);
    expect(screen.getByRole("article").textContent).toContain("已暂停");
    expect(calls).toEqual([{kind:"start",accountId:"original"},{kind:"finish",flow}]);
  });
}

for(const timeout of [false,true]){
  test(timeout?"timeout clears login":"cancel clears login",async()=>{
    const calls=await setup(false,"waiting",timeout?1:300);
    fireEvent.change(screen.getByLabelText("回调地址"),{target:{value:callback}});
    if(!timeout)fireEvent.click(screen.getByText("取消登录"));
    await waitFor(()=>expect(screen.queryByLabelText("回调地址")).toBeNull(),{timeout:2200});
    expect(calls).toEqual([{kind:"start"},{kind:"cancel",flow}]);
  });
}
