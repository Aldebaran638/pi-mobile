// 有退场动画的关闭：先播退场（closing 交给浮层壳），到点再真正卸载。
// 弹窗直接卸载就是"闪灭"，这个 hook 让关闭也走同一条缓动。
import {useCallback, useEffect, useRef, useState} from "react";

export function useAnimatedClose(onClosed: () => void, durationMs = 210){
  const [closing, setClosing] = useState(false);
  const timer = useRef<number | null>(null);
  const closed = useRef(onClosed);
  closed.current = onClosed;
  const requestClose = useCallback(() => {
    // 只排一次：StrictMode 会重复调用更新函数，重复排定时器会把 onClosed 触发两遍。
    if (timer.current !== null) return;
    timer.current = window.setTimeout(() => closed.current(), durationMs);
    setClosing(true);
  }, [durationMs]);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  return {closing, requestClose};
}
