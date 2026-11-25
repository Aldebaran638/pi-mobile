# `pi mobile` AI 动态图标开发规格书：呼吸π核（Breathing Pi · 60fps）

> **用途**：直接交付给前端 / 移动端开发工程师或 AI 编程助手实现。  
> **核心铁律**：全程 **60fps 丝滑渲染**，四态视觉语义明确区分，**任意两个形态之间切换必须通过连续参数插值无缝过渡，严禁出现任何跳变、闪烁、重置或卡顿。**

---

## 1. 视觉与几何基线（Space 基准态）

- **逻辑画布**：`48 × 48`（`viewBox="0 0 48 48"`），矢量无损缩放，实测在 `16px / 24px / 32px / 48px / 64px` 均清晰锐利。
- **非对称造型设计**：
  - 顶部横梁轻微上拱并向右上延展，打破僵硬对称；
  - 左腿微斜直立稳住重心；
  - 右腿底部轻盈向右外勾，体现创造力与灵动感。
- **精确路径坐标**（基准线宽 `stroke-width = 4.6`，端点与拐角均为 `round`）：
  - **顶梁**：`M 10 15 Q 24 12 38 13.5`
  - **左腿**：`M 18 14.5 L 16.5 36.5`
  - **右腿**：`M 29.5 14 Q 29 32 35 35.5`
  - **工具态顶部微光点**：中心 `cx = 24`，`cy = 7.5 - spark * 2.5`，半径 `r = 2.6 * spark`（静止态 `spark = 0` 不可见）。
- **变换锚点（Transform Origin）**：`(24, 25)`（视觉重心）。
- **配色规范（贴合 `pi mobile` 浅色克莱因蓝体系）**：
  - 浅色模式主色（π 主体）：`#2563EB`（支持通过 `currentColor` 继承）
  - 浅色模式点缀色（Tool Use 顶部微光点）：`#06B6D4`（或同色系 `#3B82F6`）
  - 深色模式推荐：主体 `#60A5FA` 或 `#F8FAFC`，点缀 `#38BDF8`

### 静态基准 SVG（Space 形态）

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="24" height="24" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <path d="M10 15Q24 12 38 13.5M18 14.5L16.5 36.5M29.5 14Q29 32 35 35.5" stroke="#2563EB" stroke-width="4.6"/>
</svg>
```

---

## 2. 四种形态的精确区别（60fps 数学定义）

设 `t` 为持续递增的秒级时间（单位：`s`，由 `requestAnimationFrame` 驱动，**切换形态时绝不归零**）。

| 形态 (`state`) | 适用业务场景 | 视觉特征与核心区别 | 目标参数公式（60fps） |
| :--- | :--- | :--- | :--- |
| **`space`** | 空闲 / 待机 / 常驻 Logo | **绝对静止**，零视觉干扰，端庄清晰的基准 `π` 剪影 | `sx = 1`<br>`sy = 1`<br>`rot = 0`<br>`lw = 4.6`<br>`spark = 0` |
| **`thinking`** | 深度思考 / 推理构思 | **全身挤压拉伸呼吸**：整只 `π` 水平变宽压扁 ↔ 纵向拔高收窄，温暖有机，无旋转、无光点 | `s = sin(t * 3.6)`<br>`sx = 1 + s * 0.16`<br>`sy = 1 - s * 0.14`<br>`rot = 0`<br>`lw = 4.6`<br>`spark = 0` |
| **`tool`** | 调用工具 / 读取目录 / 执行命令 | **灵巧左右轻倾点头 + 顶部微光点跃出**：不再做挤压变形，改为节奏更快的左右摇摆，同时顶梁正上方周期性冒出青色灵感微点 | `rot = sin(t * 5.2) * 0.16` (弧度，约 ±9.2°)<br>`spark = 0.5 - 0.5 * cos(t * 5.2)` (`0..1`)<br>`sx = 1`<br>`sy = 1`<br>`lw = 4.6` |
| **`loading`** | 网络请求 / 流式连接等待 | **线条粗细呼吸脉冲**：整体位置与角度完全稳定，仅通过笔画粗细周期性胀缩传递“数据正在涌入”的加载感 | `lw = 4.6 + sin(t * 5.5) * 1.4` (`3.2..6.0`)<br>`sx = 1`<br>`sy = 1`<br>`rot = 0`<br>`spark = 0` |

> **四态区分度总结**：
> - `space` = 静止基准
> - `thinking` = **形变维度**（整体挤压拉伸）
> - `tool` = **姿态 + 信号维度**（左右轻倾 + 顶部微光点）
> - `loading` = **笔触维度**（线宽脉冲，外轮廓位置稳定）
>
> 四个状态分别占用完全正交的视觉通道，用户在 16px–24px 小尺寸下也能一眼分辨当前 AI 处于哪种状态。

---

## 3. 强制要求：任意形态切换 100% 丝滑流畅（拒绝不丝滑）

### 严禁采用的错误实现（会导致跳变/卡顿）
1. **禁止**在切换状态时卸载/重建 `<svg>` 或 `<canvas>` DOM 节点。
2. **禁止**仅靠增删 CSS `animation` 类名来切换状态（直接移除 `@keyframes` 会让图形在 1 帧内瞬间瞬移回初始位置）。
3. **禁止**在切换状态时把时间变量 `t` 重置为 `0`。
4. **禁止**人为降帧（如 `10fps` 截断或 `setInterval` 定时器），必须锁定浏览器原生 `requestAnimationFrame`（60fps / 120fps 高刷自适应）。

### 唯一推荐架构：状态空间连续阻尼插值（Parameter Damping Engine）
维护两组实时渲染状态：
- **目标状态** `target = { sx, sy, rot, lw, spark }`：每帧根据当前 `state` 和连续时间 `t` 计算得出。
- **当前渲染状态** `cur = { sx, sy, rot, lw, spark }`：每帧通过**帧率无关的指数阻尼**平滑追赶 `target`：

```js
// dt 为两帧间隔秒数（限制 <= 0.05s 防止切后台后跳变）
// lambda = 12 约在 0.25s~0.35s 内丝滑收敛，既跟手又毫无生硬感
const alpha = 1 - Math.exp(-12 * dt);
cur.sx    += (target.sx    - cur.sx)    * alpha;
cur.sy    += (target.sy    - cur.sy)    * alpha;
cur.rot   += (target.rot   - cur.rot)   * alpha;
cur.lw    += (target.lw    - cur.lw)    * alpha;
cur.spark += (target.spark - cur.spark) * alpha;
```

- **节能优化**：当 `state === 'space'` 且所有 5 个参数与基准值误差 `< 0.001` 时，自动将 `cur` 对齐基准值并**暂停 `requestAnimationFrame` 循环**（零 CPU/电量消耗）；一旦外部调用 `setState(...)` 切入任意动态形态，立即无缝唤醒循环。

---

## 4. 可直接运行的原生代码实现

以下提供 **3 套开箱即用的完整实现**（无第三方动画库依赖），按 `pi mobile` 的技术栈任选其一即可：

### 实现 A：纯原生 SVG + Vanilla JS（推荐，DOM 轻量、无模糊、极易融入任意前端框架）

```js
/**
 * BreathingPiSvg — 60fps 丝滑四态「呼吸π核」原生 SVG 组件
 * 支持形态：'space' | 'thinking' | 'tool' | 'loading'
 */
export class BreathingPiSvg {
  constructor(container, options = {}) {
    this.container = typeof container === 'string'
      ? document.querySelector(container)
      : container;

    this.size = options.size ?? 24;
    this.primaryColor = options.primaryColor ?? '#2563EB';
    this.accentColor = options.accentColor ?? '#06B6D4';
    this.speed = options.speed ?? 1.0;
    this.damping = options.damping ?? 12; // 过渡阻尼系数（越大收敛越快）

    this.state = options.initialState ?? 'space';
    this.cur = { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 };

    this._rafId = null;
    this._startTs = null;
    this._lastTs = null;
    this._time = 0;

    this._mount();
    this._render();
    if (this.state !== 'space') this._startLoop();
  }

  _mount() {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.setAttribute('width', String(this.size));
    svg.setAttribute('height', String(this.size));
    svg.setAttribute('fill', 'none');
    svg.style.display = 'block';
    svg.style.overflow = 'visible';

    const g = document.createElementNS(NS, 'g');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M10 15Q24 12 38 13.5M18 14.5L16.5 36.5M29.5 14Q29 32 35 35.5');
    path.setAttribute('stroke', this.primaryColor);
    path.setAttribute('stroke-width', '4.6');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    g.appendChild(path);

    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('cx', '24');
    dot.setAttribute('cy', '7.5');
    dot.setAttribute('r', '0');
    dot.setAttribute('fill', this.accentColor);

    svg.appendChild(g);
    svg.appendChild(dot);

    this.svg = svg;
    this.g = g;
    this.path = path;
    this.dot = dot;

    if (this.container) {
      this.container.innerHTML = '';
      this.container.appendChild(svg);
    }
  }

  setState(nextState) {
    if (!['space', 'thinking', 'tool', 'loading'].includes(nextState)) return;
    this.state = nextState;
    this._startLoop();
  }

  setColors({ primaryColor, accentColor } = {}) {
    if (primaryColor) {
      this.primaryColor = primaryColor;
      this.path.setAttribute('stroke', primaryColor);
    }
    if (accentColor) {
      this.accentColor = accentColor;
      this.dot.setAttribute('fill', accentColor);
    }
  }

  _getTarget(t) {
    if (this.state === 'thinking') {
      const s = Math.sin(t * 3.6);
      return { sx: 1 + s * 0.16, sy: 1 - s * 0.14, rot: 0, lw: 4.6, spark: 0 };
    }
    if (this.state === 'tool') {
      const p = t * 5.2;
      return {
        sx: 1,
        sy: 1,
        rot: Math.sin(p) * 0.16,
        lw: 4.6,
        spark: 0.5 - 0.5 * Math.cos(p)
      };
    }
    if (this.state === 'loading') {
      return {
        sx: 1,
        sy: 1,
        rot: 0,
        lw: 4.6 + Math.sin(t * 5.5) * 1.4,
        spark: 0
      };
    }
    // space
    return { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 };
  }

  _isSettledAtSpace() {
    const c = this.cur;
    return (
      this.state === 'space' &&
      Math.abs(c.sx - 1) < 0.001 &&
      Math.abs(c.sy - 1) < 0.001 &&
      Math.abs(c.rot) < 0.001 &&
      Math.abs(c.lw - 4.6) < 0.01 &&
      c.spark < 0.005
    );
  }

  _render() {
    const { sx, sy, rot, lw, spark } = this.cur;
    const deg = (rot * 180) / Math.PI;
    this.g.setAttribute(
      'transform',
      `translate(24 25) rotate(${deg.toFixed(3)}) scale(${sx.toFixed(4)} ${sy.toFixed(4)}) translate(-24 -25)`
    );
    this.path.setAttribute('stroke-width', lw.toFixed(3));

    if (spark > 0.01) {
      this.dot.setAttribute('cy', (7.5 - spark * 2.5).toFixed(3));
      this.dot.setAttribute('r', (2.6 * spark).toFixed(3));
      this.dot.setAttribute('opacity', Math.min(1, spark * 1.6).toFixed(3));
    } else {
      this.dot.setAttribute('r', '0');
      this.dot.setAttribute('opacity', '0');
    }
  }

  _startLoop() {
    if (this._rafId !== null) return;
    this._lastTs = null;
    const tick = (now) => {
      if (this._lastTs === null) this._lastTs = now;
      const dt = Math.max(0, Math.min((now - this._lastTs) / 1000, 0.05));
      this._lastTs = now;
      this._time += dt * this.speed;

      const target = this._getTarget(this._time);
      const alpha = 1 - Math.exp(-this.damping * dt);

      this.cur.sx    += (target.sx    - this.cur.sx)    * alpha;
      this.cur.sy    += (target.sy    - this.cur.sy)    * alpha;
      this.cur.rot   += (target.rot   - this.cur.rot)   * alpha;
      this.cur.lw    += (target.lw    - this.cur.lw)    * alpha;
      this.cur.spark += (target.spark - this.cur.spark) * alpha;

      if (this._isSettledAtSpace()) {
        this.cur = { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 };
        this._render();
        this._rafId = null;
        return; // 自动休眠，零性能开销
      }

      this._render();
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  destroy() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this.svg && this.svg.parentNode) {
      this.svg.parentNode.removeChild(this.svg);
    }
  }
}

// 使用示例：
// const icon = new BreathingPiSvg('#pi-status-icon', { size: 24, initialState: 'space' });
// icon.setState('thinking');
// icon.setState('tool');
// icon.setState('loading');
// icon.setState('space'); // 任意时刻切回均平滑回归，绝不跳变
```

---

### 实现 B：纯原生 HTML5 Canvas + Vanilla JS（适合高密度列表或 Canvas 场景）

```js
/**
 * BreathingPiCanvas — 60fps HiDPI 原生 Canvas 实现
 */
export class BreathingPiCanvas {
  constructor(canvas, options = {}) {
    this.canvas = typeof canvas === 'string' ? document.querySelector(canvas) : canvas;
    this.ctx = this.canvas.getContext('2d');
    this.size = options.size ?? 24;
    this.primaryColor = options.primaryColor ?? '#2563EB';
    this.accentColor = options.accentColor ?? '#06B6D4';
    this.speed = options.speed ?? 1.0;
    this.damping = options.damping ?? 12;

    this.state = options.initialState ?? 'space';
    this.cur = { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 };
    this._rafId = null;
    this._lastTs = null;
    this._time = 0;

    this._resize();
    this._draw();
    if (this.state !== 'space') this._startLoop();
  }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvas.style.width = `${this.size}px`;
    this.canvas.style.height = `${this.size}px`;
    this.canvas.width = Math.round(this.size * dpr);
    this.canvas.height = Math.round(this.size * dpr);
  }

  setState(nextState) {
    if (!['space', 'thinking', 'tool', 'loading'].includes(nextState)) return;
    this.state = nextState;
    this._startLoop();
  }

  _getTarget(t) {
    if (this.state === 'thinking') {
      const s = Math.sin(t * 3.6);
      return { sx: 1 + s * 0.16, sy: 1 - s * 0.14, rot: 0, lw: 4.6, spark: 0 };
    }
    if (this.state === 'tool') {
      const p = t * 5.2;
      return { sx: 1, sy: 1, rot: Math.sin(p) * 0.16, lw: 4.6, spark: 0.5 - 0.5 * Math.cos(p) };
    }
    if (this.state === 'loading') {
      return { sx: 1, sy: 1, rot: 0, lw: 4.6 + Math.sin(t * 5.5) * 1.4, spark: 0 };
    }
    return { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 };
  }

  _draw() {
    const { ctx, canvas } = this;
    const { sx, sy, rot, lw, spark } = this.cur;
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(canvas.width / 48, canvas.height / 48);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.save();
    ctx.translate(24, 25);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    ctx.translate(-24, -25);
    ctx.strokeStyle = this.primaryColor;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(10, 15); ctx.quadraticCurveTo(24, 12, 38, 13.5);
    ctx.moveTo(18, 14.5); ctx.lineTo(16.5, 36.5);
    ctx.moveTo(29.5, 14); ctx.quadraticCurveTo(29, 32, 35, 35.5);
    ctx.stroke();
    ctx.restore();

    if (spark > 0.01) {
      ctx.globalAlpha = Math.min(1, spark * 1.6);
      ctx.fillStyle = this.accentColor;
      ctx.beginPath();
      ctx.arc(24, 7.5 - spark * 2.5, 2.6 * spark, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _startLoop() {
    if (this._rafId !== null) return;
    this._lastTs = null;
    const tick = (now) => {
      if (this._lastTs === null) this._lastTs = now;
      const dt = Math.max(0, Math.min((now - this._lastTs) / 1000, 0.05));
      this._lastTs = now;
      this._time += dt * this.speed;

      const target = this._getTarget(this._time);
      const alpha = 1 - Math.exp(-this.damping * dt);
      this.cur.sx    += (target.sx    - this.cur.sx)    * alpha;
      this.cur.sy    += (target.sy    - this.cur.sy)    * alpha;
      this.cur.rot   += (target.rot   - this.cur.rot)   * alpha;
      this.cur.lw    += (target.lw    - this.cur.lw)    * alpha;
      this.cur.spark += (target.spark - this.cur.spark) * alpha;

      const settled =
        this.state === 'space' &&
        Math.abs(this.cur.sx - 1) < 0.001 &&
        Math.abs(this.cur.sy - 1) < 0.001 &&
        Math.abs(this.cur.rot) < 0.001 &&
        Math.abs(this.cur.lw - 4.6) < 0.01 &&
        this.cur.spark < 0.005;

      if (settled) {
        this.cur = { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 };
        this._draw();
        this._rafId = null;
        return;
      }

      this._draw();
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  destroy() {
    if (this._rafId !== null) cancelAnimationFrame(this._rafId);
    this._rafId = null;
  }
}
```

---

### 实现 C：React / TypeScript 开箱即用组件（`BreathingPiIcon.tsx`）

```tsx
import React, { useEffect, useRef } from 'react';

export type PiIconState = 'space' | 'thinking' | 'tool' | 'loading';

export interface BreathingPiIconProps {
  state?: PiIconState;
  size?: number;
  primaryColor?: string;
  accentColor?: string;
  speed?: number;
  className?: string;
}

export const BreathingPiIcon: React.FC<BreathingPiIconProps> = ({
  state = 'space',
  size = 24,
  primaryColor = '#2563EB',
  accentColor = '#06B6D4',
  speed = 1.0,
  className,
}) => {
  const gRef = useRef<SVGGElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const dotRef = useRef<SVGCircleElement | null>(null);

  const stateRef = useRef<PiIconState>(state);
  const speedRef = useRef<number>(speed);
  const curRef = useRef({ sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 });
  const timeRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);

  stateRef.current = state;
  speedRef.current = speed;

  useEffect(() => {
    const startLoop = () => {
      if (rafRef.current !== null) return;
      lastTsRef.current = null;

      const tick = (now: number) => {
        if (lastTsRef.current === null) lastTsRef.current = now;
        const dt = Math.max(0, Math.min((now - lastTsRef.current) / 1000, 0.05));
        lastTsRef.current = now;
        timeRef.current += dt * speedRef.current;

        const t = timeRef.current;
        const st = stateRef.current;
        let target = { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 };

        if (st === 'thinking') {
          const s = Math.sin(t * 3.6);
          target = { sx: 1 + s * 0.16, sy: 1 - s * 0.14, rot: 0, lw: 4.6, spark: 0 };
        } else if (st === 'tool') {
          const p = t * 5.2;
          target = { sx: 1, sy: 1, rot: Math.sin(p) * 0.16, lw: 4.6, spark: 0.5 - 0.5 * Math.cos(p) };
        } else if (st === 'loading') {
          target = { sx: 1, sy: 1, rot: 0, lw: 4.6 + Math.sin(t * 5.5) * 1.4, spark: 0 };
        }

        const alpha = 1 - Math.exp(-12 * dt);
        const cur = curRef.current;
        cur.sx    += (target.sx    - cur.sx)    * alpha;
        cur.sy    += (target.sy    - cur.sy)    * alpha;
        cur.rot   += (target.rot   - cur.rot)   * alpha;
        cur.lw    += (target.lw    - cur.lw)    * alpha;
        cur.spark += (target.spark - cur.spark) * alpha;

        const deg = (cur.rot * 180) / Math.PI;
        if (gRef.current) {
          gRef.current.setAttribute(
            'transform',
            `translate(24 25) rotate(${deg.toFixed(3)}) scale(${cur.sx.toFixed(4)} ${cur.sy.toFixed(4)}) translate(-24 -25)`
          );
        }
        if (pathRef.current) {
          pathRef.current.setAttribute('stroke-width', cur.lw.toFixed(3));
        }
        if (dotRef.current) {
          if (cur.spark > 0.01) {
            dotRef.current.setAttribute('cy', (7.5 - cur.spark * 2.5).toFixed(3));
            dotRef.current.setAttribute('r', (2.6 * cur.spark).toFixed(3));
            dotRef.current.setAttribute('opacity', Math.min(1, cur.spark * 1.6).toFixed(3));
          } else {
            dotRef.current.setAttribute('r', '0');
            dotRef.current.setAttribute('opacity', '0');
          }
        }

        const settled =
          st === 'space' &&
          Math.abs(cur.sx - 1) < 0.001 &&
          Math.abs(cur.sy - 1) < 0.001 &&
          Math.abs(cur.rot) < 0.001 &&
          Math.abs(cur.lw - 4.6) < 0.01 &&
          cur.spark < 0.005;

        if (settled) {
          curRef.current = { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 };
          rafRef.current = null;
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    };

    startLoop();
  }, [state]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      fill="none"
      className={className}
      style={{ display: 'block', overflow: 'visible' }}
      aria-label={`pi mobile status: ${state}`}
    >
      <g ref={gRef}>
        <path
          ref={pathRef}
          d="M10 15Q24 12 38 13.5M18 14.5L16.5 36.5M29.5 14Q29 32 35 35.5"
          stroke={primaryColor}
          strokeWidth={4.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <circle ref={dotRef} cx={24} cy={7.5} r={0} opacity={0} fill={accentColor} />
    </svg>
  );
};
```

---

## 5. 给开发 AI 的验收标准（Checklist）

- [ ] **60fps 流畅度**：严禁使用 `steps()`、`setInterval` 或低帧率采样，所有动效由 `requestAnimationFrame` 驱动并采用帧率无关的 `dt` 积分。
- [ ] **四态零跳变切换**：在任意动画运行到中途时，快速在 `thinking ↔ tool ↔ loading ↔ space` 之间反复切换，图形不得出现任何一帧瞬移、闪白或角度突变。
- [ ] **静止态零开销**：回到 `space` 并平滑收敛完成后，自动停止 `requestAnimationFrame`，不在后台空转耗电。
- [ ] **小尺寸清晰度**：在 `16px`、`20px`、`24px` 下 `stroke-linecap="round"` 边缘清晰不糊，`overflow="visible"` 防止 `tool` 态顶部微光点或 `thinking` 态拉伸被画布裁剪。
- [ ] **无障碍降级**：如需兼容系统“减少动态效果（`prefers-reduced-motion: reduce`）”，可将 `sx/sy/rot` 幅度缩减至 25% 或改为温和透明度呼吸。
