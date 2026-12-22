import {memo,useMemo,useState,isValidElement,type ReactNode} from "react";
import Markdown,{defaultUrlTransform,type Components} from "react-markdown";
import remarkGfm from "remark-gfm";
import {balanceFences,summaryMarkdown} from "../../domain/markdown";
import {highlight,languageOf} from "../../domain/highlight";
import {api} from "../../store/runtime";
import {notify,useOverlayStore} from "../../store/stores";
import {Icon} from "../common/Icon";
import {IconButton} from "../common/IconButton";
import '../common/media.css';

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
export function FileLink({path,sessionFile,children,deliveryFor}:{path:string;sessionFile:string;children:ReactNode;deliveryFor?:DeliveryFor}){
  const url=api.fileUrl(path,sessionFile,deliveryFor?.(path));
  const category=fileCategory(path);
  if(category==='image'||imagePattern.test(plain(children)))return <ImageButton key={url} src={url} alt={plain(children)||path.split('/').at(-1)||'图片'} probe/>;
  return <a className="file-dl" href={url} download><Icon slot={`file.${category}`}/><span>{children}</span></a>;
}
export function ImageButton({src,alt,probe=false}:{src:string;alt:string;probe?:boolean}){
  const [failure,setFailure]=useState('');
  const [attempt,setAttempt]=useState(0);
  return <span className="media-preview">
    {failure?<button className="ui-btn" onClick={()=>{setFailure('');setAttempt(n=>n+1);}}>{failure} · 重试</button>:
      <button className="image-button" onClick={event=>{
        const gallery=Array.from(event.currentTarget.closest('.md')?.querySelectorAll<HTMLImageElement>('.image-button img')??[],img=>({src:img.getAttribute('src')??'',alt:img.alt}));
        useOverlayStore.setState({image:{src,alt,gallery}});
      }}><img key={attempt} loading="lazy" src={src} alt={alt||'图片'} onError={()=>{
        setFailure('图片无法加载');
        if(probe)void api.fileStatus(src).then(response=>{
          if(response.status===404)setFailure(current=>current?'文件不存在':'');
          else if(!response.ok)setFailure(current=>current?`图片请求失败 (${response.status})`:'');
          else setFailure(current=>current?'无法解码图片':'');
        }).catch(()=>setFailure(current=>current?'网络连接失败':''));
      }}/></button>}
  </span>;
}
type DeliveryFor=(path:string)=>string|undefined;
function mediaUrl(value:string,sessionFile:string,deliveryFor?:DeliveryFor){
  if(!value.startsWith("file:"))return value;
  let path=value.slice(5);try{path=decodeURIComponent(path);}catch{/* Keep literal path. */}
  // A recorded delivery opens its saved copy; a loose file link still reads the current file.
  return api.fileUrl(path,sessionFile,deliveryFor?.(path));
}
function plain(children:ReactNode):string {
  if(typeof children==="string")return children;
  if(Array.isArray(children))return children.map(plain).join("");
  return isValidElement<{children?:ReactNode}>(children)?plain(children.props.children):"";
}
// 这两个 prop 必须是稳定引用：每次渲染新建数组/函数会让 remark 重新建处理器。
const remarkPlugins=[remarkGfm];
const urlTransform=(url:string)=>url.startsWith("file:")?url:defaultUrlTransform(url);

// 代码块着色：token 拼回等于原文，所以选中复制、搜索都不受影响。
function CodeBody({code,language}:{code:string;language:string}){
  const tokens=useMemo(()=>highlight(code,languageOf(language)),[code,language]);
  return <code>{tokens.map((token,index)=>token.kind==="plain"?token.text:<span key={index} className={`syn-${token.kind}`}>{token.text}</span>)}</code>;
}

// components 里每条都是自定义组件类型。如果每次渲染新建这些函数，react-markdown 会把
// 它们当成新类型整棵重建——流式每吐一个字代码块就被卸载重挂（动画重播、滚动复位、疯狂闪烁）。
function markdownComponents(sessionFile:string,deliveryFor?:DeliveryFor):Components{
  return {
    a:({href,children})=>{
      if(!href)return <span>{children}</span>;
      if(href.startsWith("file:")){
        let path=href.slice(5);try{path=decodeURIComponent(path);}catch{/* Keep literal path. */}
        return <FileLink path={path} sessionFile={sessionFile} deliveryFor={deliveryFor}>{children}</FileLink>;
      }
      return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
    },
    img:({src,alt})=>typeof src==="string"&&src?<ImageButton key={src} src={mediaUrl(src,sessionFile,deliveryFor)} alt={alt??"图片"} probe={src.startsWith('file:')}/>:null,
    pre:({children})=>{
      const language=isValidElement<{className?:string}>(children)?children.props.className?.replace(/^language-/,"")??"":"";
      const code=plain(children);
      return <div className="codeblock"><div className="codeblock-head"><span>{language||"代码"}</span><IconButton aria-label="复制代码" onClick={()=>void navigator.clipboard?.writeText(code).then(()=>notify("已复制"),()=>notify("无法访问剪贴板"))}><Icon slot="ui.copy" size={16}/></IconButton></div><pre><CodeBody code={code} language={language}/></pre></div>;
    },
  };
}

export const MarkdownView=memo(function MarkdownView({source,sessionFile,summary=false,deliveryFor}:{source:string;sessionFile:string;summary?:boolean;deliveryFor?:DeliveryFor}){
  const components=useMemo(()=>markdownComponents(sessionFile,deliveryFor),[sessionFile,deliveryFor]);
  return <div className="md"><Markdown skipHtml remarkPlugins={remarkPlugins} urlTransform={urlTransform} components={components}>{balanceFences(summary?summaryMarkdown(source):source)}</Markdown></div>;
});
