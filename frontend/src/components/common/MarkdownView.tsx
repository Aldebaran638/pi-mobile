import {memo,isValidElement,type ReactNode} from "react";
import Markdown,{defaultUrlTransform} from "react-markdown";
import remarkGfm from "remark-gfm";
import {balanceFences,summaryMarkdown} from "../../domain/markdown";
import {api} from "../../store/runtime";
import {notify,useOverlayStore} from "../../store/stores";
import {Icon} from "./Icon";

const imagePattern=/\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i;
function fileCategory(path:string){
  const name=path.split("/").at(-1)?.toLowerCase()??"";
  if(imagePattern.test(name))return "image";
  if(/\.pdf$/.test(name))return "pdf";
  if(/\.(zip|gz|tar|7z|rar)$/.test(name))return "archive";
  if(/\.(mp3|wav|m4a|ogg|flac)$/.test(name))return "audio";
  if(/\.(mp4|mkv|mov|webm)$/.test(name))return "video";
  if(/\.(docx?|odt)$/.test(name))return "word";
  if(/\.(xlsx?|ods)$/.test(name))return "sheet";
  if(/\.(pdf|pptx?|odp)$/.test(name))return "slides";
  if(/\.(jsonl?|ya?ml|ini|xml|toml|csv)$/.test(name))return "data";
  if(/\.(txt|md|log)$/.test(name))return "text";
  if(/^(dockerfile|makefile|\.gitignore)$|\.(js|mjs|ts|tsx|py|sh|cpp|rs|css|html|java)$/.test(name))return "code";
  return "generic";
}
export function FileLink({path,sessionFile,children}:{path:string;sessionFile:string;children:ReactNode}){
  const url=api.fileUrl(path,sessionFile);
  return <a className="file-dl" href={url} download><Icon slot={`file.${fileCategory(path)}`}/><span>{children}</span></a>;
}
export function ImageButton({src,alt}:{src:string;alt:string}){
  return <button className="image-button" onClick={()=>useOverlayStore.setState({image:{src,alt}})}><img loading="lazy" src={src} alt={alt}/></button>;
}
function mediaUrl(value:string,sessionFile:string){
  if(!value.startsWith("file:"))return value;
  let path=value.slice(5);try{path=decodeURIComponent(path);}catch{/* Keep literal path. */}
  return api.fileUrl(path,sessionFile);
}
function plain(children:ReactNode):string {
  if(typeof children==="string")return children;
  if(Array.isArray(children))return children.map(plain).join("");
  return isValidElement<{children?:ReactNode}>(children)?plain(children.props.children):"";
}
export const MarkdownView=memo(function MarkdownView({source,sessionFile,summary=false}:{source:string;sessionFile:string;summary?:boolean}){
  return <div className="md"><Markdown skipHtml remarkPlugins={[remarkGfm]} urlTransform={url=>url.startsWith("file:")?url:defaultUrlTransform(url)} components={{
    a:({href,children})=>{
      if(!href)return <span>{children}</span>;
      if(href.startsWith("file:")){
        if(imagePattern.test(plain(children)))return <ImageButton src={mediaUrl(href,sessionFile)} alt={plain(children)}/>;
        let path=href.slice(5);try{path=decodeURIComponent(path);}catch{/* Keep literal path. */}
        return <FileLink path={path} sessionFile={sessionFile}>{children}</FileLink>;
      }
      return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
    },
    img:({src,alt})=>typeof src==="string"&&src?<ImageButton src={mediaUrl(src,sessionFile)} alt={alt??"图片"}/>:null,
    pre:({children})=><div className="codeblock"><div className="codeblock-head"><span>{isValidElement<{className?:string}>(children)?children.props.className?.replace(/^language-/,"")??"代码":"代码"}</span><button className="icon-btn" aria-label="复制代码" onClick={()=>void navigator.clipboard?.writeText(plain(children)).then(()=>notify("已复制"),()=>notify("无法访问剪贴板"))}><Icon slot="ui.copy" size={16}/></button></div><pre>{children}</pre></div>,
  }}>{balanceFences(summary?summaryMarkdown(source):source)}</Markdown></div>;
});
