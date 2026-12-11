// 把构建产物原子地换进 dist/：先写 dist.next，再用两次 rename 顶替。
// 直接在 dist 上构建会先清空目录，那 1s 里任何页面请求都会拿到 404 not found。
import {existsSync,renameSync,rmSync} from "node:fs";
import path from "node:path";

const root=path.resolve(import.meta.dirname,"..");
const web=path.join(root,"dist"),next=path.join(root,"dist.next"),prev=path.join(root,"dist.prev");

if(!existsSync(next))throw new Error("dist.next 不存在：先跑 vite build --outDir dist.next");
rmSync(prev,{recursive:true,force:true});
if(existsSync(web))renameSync(web,prev);   // 让开位置，旧目录稍后删
renameSync(next,web);
rmSync(prev,{recursive:true,force:true});