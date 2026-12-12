// 动效时长令牌：数值只住在 styles/tokens.css（主题插件可覆写），这里读回来给 JS 驱动的
// 滚动动画用，避免改了 CSS 展开时长后 JS 的锚定/回底时长与它脱节。
export type MotionTokens={enter:number;exit:number;jump:number;chase:number;reduced:boolean};

const REDUCED="(prefers-reduced-motion: reduce)";
const fallback:MotionTokens={enter:260,exit:200,jump:260,chase:90,reduced:false};

/** 解析 CSS 时长："0.26s"、"90ms"、裸数字（按毫秒）都接受，空值或非法值用兜底。 */
export function durationMs(raw:string, fallbackMs:number):number {
  const trimmed=raw.trim();
  const value=Number.parseFloat(trimmed);
  if (!Number.isFinite(value) || value < 0) return fallbackMs;
  if (trimmed.endsWith("ms")) return value;
  return trimmed.endsWith("s") ? value*1000 : value;
}

let cached:MotionTokens|undefined;
let watching=false;

// 主题切换改的是 <html> 上的属性，reduced-motion 随系统偏好变，两者都要让缓存失效。
function watch():void {
  if (watching || typeof MutationObserver==="undefined") return;
  watching=true;
  const invalidate=()=>{cached=undefined;};
  new MutationObserver(invalidate).observe(document.documentElement,{attributes:true,attributeFilter:["class","style","data-theme","data-theme-plugin"]});
  reducedQuery()?.addEventListener?.("change",invalidate);
}
// jsdom 里没有 matchMedia，浏览器才有；缺了就只能按"不减弱动效"处理。
const reducedQuery=()=>typeof matchMedia==="function" ? matchMedia(REDUCED) : undefined;

/** 当前生效的动效时长（毫秒）与 reduced-motion 状态。 */
export function motionTokens():MotionTokens {
  if (cached) return cached;
  watch();
  const style=getComputedStyle(document.documentElement);
  const read=(name:string,fallbackMs:number)=>durationMs(style.getPropertyValue(name),fallbackMs);
  cached={
    enter:read("--dur-enter",fallback.enter),
    exit:read("--dur-exit",fallback.exit),
    jump:read("--dur-jump",fallback.jump),
    chase:read("--dur-chase",fallback.chase),
    reduced:reducedQuery()?.matches===true,
  };
  return cached;
}
