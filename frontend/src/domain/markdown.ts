// CommonMark accepts unterminated fences at EOF. Add the matching terminator
// to the presentation value only so streaming and final rendering share a path.
export function balanceFences(source:string){
  let fence:string|undefined;
  for(const line of source.split("\n")){
    const match=line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    const marker=match?.[1];if(!marker)continue;
    if(!fence){if(marker[0]!=="`"||!match?.[2]?.includes("`"))fence=marker;}
    else if(marker[0]===fence[0]&&marker.length>=fence.length&&!match?.[2]?.trim())fence=undefined;
  }
  return fence?`${source}\n${fence}`:source;
}
export function summaryMarkdown(source:string){
  return source.replace(/<(read-files|modified-files)>\n([\s\S]*?)\n<\/\1>/g,(_match,tag:string,body:string)=>`**${tag==="read-files"?"读过的文件":"改过的文件"}**\n\n${body.split("\n").filter(x=>x.trim()).map(x=>"- `"+x+"`").join("\n")}`);
}
