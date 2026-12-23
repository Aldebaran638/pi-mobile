# 正反例图鉴与代码模板（理论 + 代码 + 视觉对照）

以下每一节都包含「设计理论 + 视觉参考图（位于 `../assets/`）+ 正反例代码」，供实现或审查前端界面时直接对照。

---

## 1. 按钮去气泡化与统一物理反馈

**理论**：常驻工具栏按钮默认不画背景块与边框气泡，靠图标形态、强调色与统一按压物理反馈建立秩序。

### ✅ 正例（CSS 原子按钮）

```css
.atom-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: transparent;
  border: none;
  border-radius: 6px;
  color: var(--text-secondary);
  cursor: pointer;
  flex-shrink: 0;
  transition: transform 0.14s cubic-bezier(0.2, 0, 0, 1), color 0.18s ease;
}
.atom-btn:hover { color: var(--text); }
.atom-btn:active { transform: scale(0.92) translateY(1px); }
```

### ❌ 反例（气泡堆砌）

```css
/* 禁止给每个常驻按钮都套圆角边框和灰色背景块 */
.toolbar-btn {
  background: #1f2937;
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 9999px;
  padding: 6px 12px;
}
```

---

## 2. 零冗余与渐进披露（按信息增量出字）

**理论**：图标已能独立穷尽语义的控件永远纯图标（宽屏也不补字）；仅当图标只能表示类别/供应商时，才在宽屏预算充足下渐进显示实体名称。

- 手机窄屏纯图标正例：`../assets/good-mobile-icon-bar.jpg`
- 桌面宽屏正反对照：`../assets/desktop-progressive-vs-redundant.jpg`（图中 `Qwen3.8 27B 内网` 为正例，旁边的 `放行` 和 `最大` 为反例）

### ✅ 正例（纯图标状态 + 宽屏渐进模型名）

```tsx
{/* 权限与思考强度：图标本身已穷尽语义，桌面与手机均不加文字 */}
<button className="atom-btn slot-icon" aria-label="Permission">
  <Icon slot={`permModes.${mode}`} />
</button>
<button className="atom-btn slot-icon" aria-label="Thinking">
  <Icon slot={`thinkLevels.${effort}`} />
</button>

{/* 模型：图标仅代表供应商，窄屏纯图标，宽屏按空间预算展开具体型号 */}
<button className="atom-btn slot-model" aria-label="Model">
  <ModelMark model={model} />
  <span className="hidden md:inline truncate">{model.name}</span>
</button>
```

### ❌ 反例（宽屏强行补冗余文字）

```tsx
{/* 错误：盾牌闪电和满格电池已表达全部语义，再加"放行/最大"纯属噪音 */}
<button className="atom-btn">
  <Icon slot="permModes.allow" />
  <span className="hidden md:inline">放行</span>
</button>
<button className="atom-btn">
  <Icon slot="thinkLevels.max" />
  <span className="hidden md:inline">最大</span>
</button>
```

---

## 3. 态数选型与浮层分层（多状态菜单，少状态多形态）

**理论**：2 态原位变形；3 态用无标题栏、无 `x` 的三列轻量浮层；4 态及以上或复杂详情用带右上角方形 `x` 的矩形弹窗/抽屉。

- 3 态轻量权限浮层正例：`../assets/good-permission-popover-no-close.jpg`

### ✅ 正例 A：3 态轻量权限浮层（无标题栏、无 `x`，点选即关）

```tsx
const permissions = [
  { id: "strict", label: "严格" },
  { id: "ask", label: "询问" },
  { id: "allow", label: "放行" },
] as const;

export function PermissionPopover({ current, onSelect, onClose }) {
  return (
    <div className="grid grid-cols-3 gap-1.5 p-2 rounded-md border hairline bg-[var(--bg-elev)]">
      {permissions.map((p) => (
        <button
          key={p.id}
          type="button"
          aria-pressed={p.id === current}
          onClick={() => { onSelect(p.id); onClose(); }}
          className="atom-btn flex-col py-2.5 px-3"
        >
          <Icon slot={`permModes.${p.id}`} />
          <span className="text-xs">{p.label}</span>
        </button>
      ))}
    </div>
  );
}
```

### ✅ 正例 B：标准矩形详情弹窗（右上角固定方形 `x`）

```html
<section class="rect-modal">
  <div class="h-12 px-4 border-b hairline flex items-center justify-between">
    <span class="text-xs font-semibold">上下文长度详情</span>
    <button class="atom-btn w-8 h-8 rounded" aria-label="关闭">×</button>
  </div>
  <div class="p-4"><!-- 详细指标与操作 --></div>
</section>
```

### ❌ 反例（单行孤立开关 + 给小浮层加 `x`）

```html
<!-- 错误 1：菜单里一整行只放一个计划模式开关 -->
<div class="flex items-center justify-between py-3">
  <span>计划模式</span>
  <input type="checkbox" />
</div>

<!-- 错误 2：给 3 选 1 轻量权限浮层硬加标题栏和右上角关闭 × -->
<div class="popover-header">
  <span>选择权限</span>
  <button>×</button>
</div>
```

---

## 4. 320px 超窄屏防重叠与主动作锚定

**理论**：同断点内定宽防抖，跨断点按 320px 预算分配；发送/停止键锚定在输入容器内部，绝不和次级工具挤在同一行。

- 320px 碰撞裁切反例：`../assets/bad-narrow-320px-overflow.jpg`

### ✅ 正例（顶栏单弹性槽位 + 发送键锚定在输入框内）

```html
<header class="h-12 px-2 flex items-center justify-between gap-1.5 overflow-hidden">
  <div class="flex items-center gap-1 flex-1 min-w-0 overflow-hidden">
    <button class="atom-btn w-8 h-8">☰</button>
    <button class="atom-btn flex-initial min-w-0">
      <span class="truncate">Claude 3.7 Sonnet</span>
    </button>
  </div>
  <div class="flex items-center gap-1 shrink-0">
    <button class="atom-btn w-[72px] tabular-nums">35%</button>
    <button class="atom-btn w-8 h-8">☼</button>
  </div>
</header>

<div class="flex items-end gap-1 pl-3 pr-1 py-1 rounded-lg border hairline">
  <textarea class="flex-1 min-w-0 bg-transparent outline-none resize-none" rows="1"></textarea>
  <button class="atom-btn w-8 h-8 shrink-0" aria-label="Send">↑</button>
</div>
```

---

## 5. 零占位悬浮滚动条（隐藏原生轨道 + 悬浮滑块）

**理论**：隐藏占位原生滚动条，用 `scroll` + `ResizeObserver` 驱动右侧悬浮滑块，桌面悬停/滚动显现、移动端滑动显现，静止后平滑隐去。

```css
.scroll-viewport {
  overflow-y: auto;
  scrollbar-width: none;
}
.scroll-viewport::-webkit-scrollbar { display: none; }

.overlay-track {
  position: absolute;
  top: 4px; right: 2px; bottom: 4px; width: 12px;
  opacity: 0;
  transition: opacity 0.28s ease;
}
.overlay-track.visible,
.overlay-track:hover { opacity: 1; }
.overlay-thumb {
  position: absolute; right: 2px; width: 4px; min-height: 28px;
  border-radius: 9999px; background: var(--thumb);
}
```

---

## 6. 丝滑展开收起与非突变退场（拒绝硬切与高度塌陷）

**理论**：`display: none <-> block` 无法插值；点击后同步 `.remove()` 会导致父容器在 1 帧内高度塌陷并顶跳下方所有消息。所有纵向显隐都应使用 `grid-template-rows: 0fr <-> 1fr` + `opacity` 平滑过渡。

### ✅ 正例 A：思考过程折叠块（`0fr -> 1fr` 平滑展开）

```css
.thought-collapse {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}
.thought-box.expanded .thought-collapse {
  grid-template-rows: 1fr;
  opacity: 1;
}
.thought-collapse-inner {
  overflow: hidden;
}
```

### ❌ 反例 A：用 `display: none` 硬切思考过程

```css
/* 错误：0ms 瞬移，毫无过渡 */
.thought-content { display: none; }
.thought-box.expanded .thought-content { display: block; }
```

### ✅ 正例 B：权限确认按钮平滑收起后再退场

```css
.approval-actions-wrap {
  display: grid;
  grid-template-rows: 1fr;
  opacity: 1;
  margin-top: 10px;
  transition: grid-template-rows 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.16s ease, margin-top 0.22s ease;
}
.approval-actions-wrap.collapsed {
  grid-template-rows: 0fr;
  opacity: 0;
  margin-top: 0;
  pointer-events: none;
}
.approval-actions-inner {
  overflow: hidden;
}
```

```js
btnAllow.addEventListener("click", () => {
  statusEl.textContent = "已允许";
  actionsWrap.classList.add("collapsed");
  actionsWrap.addEventListener("transitionend", () => actionsWrap.remove(), { once: true });
});
```

### ❌ 反例 B：点击后同步 `.remove()` 导致卡片瞬间塌陷

```js
/* 错误：0ms 撕掉节点，卡片高度骤降并让下方消息剧烈抖动 */
btnAllow.addEventListener("click", () => {
  statusEl.textContent = "已允许";
  actionsEl.remove();
});
```

---

## 7. 高频工作台页面标准骨架范本（Anti-Bare-Skeleton）

**理论**：任何包含 2 个以上独立工作流（如配置 / 批次 / 报告）或复杂表单+列表的页面，都必须使用 `WorkspaceFrame` + `PanelSection` + `ActionBar` 三件套锁死信息架构：顶栏 Tab 分流、单 Tab 最多 2 个带标题头的语义区块、列表头部一眼展示总数与筛选、含 `<TextArea>` 的详情默认折叠、底栏固定高频操作、主画布禁止出现带句号的解释性 `<p>` 说明书。中文项目优先使用 2–4 字极简中文标签，保留 `MAX`、`HIGH`、`L1–L3`、`Token`、`rev` 等极简英文技术词。

### ✅ 正例（自给自足的 TSX 高频工作台黄金骨架）

```tsx
export function WorkbenchScreen() {
  const [tab, setTab] = useState<"config" | "runs" | "report">("config");
  const [level, setLevel] = useState<"all" | "1" | "2" | "3">("all");

  return (
    <WorkspaceFrame
      maxWidth={780}
      topBar={
        <>
          <BrandMark icon="lab" title="实验室" providerTrigger={<ProviderPopoverChip label="qwen-lan" />} />
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            items={[
              { id: "config", label: "配置", count: `${selected}/${total}` },
              { id: "runs", label: "批次", count: batches.length },
              { id: "report", label: "报告" },
            ]}
          />
          <ThemeToggleButton />
        </>
      }
      bottomBar={
        <>
          <StatusReadout tone={valid ? (dirty ? "warn" : "ok") : "err"} text={`就绪 · ${selected}/${total} 题 · MAX ${totalRuns}×`} />
          <ActionBar gap={6}>
            <Button variant="outline" onClick={onCheck}>检查</Button>
            <Button variant="tinted" onClick={onSave}>保存</Button>
            <Button variant="outline" icon="play" onClick={onTrial}>试跑</Button>
          </ActionBar>
        </>
      }
    >
      {tab === "config" && (
        <>
          <PanelSection
            kicker="限额"
            meta="串行 · 单次上限"
            right={<ConstraintsPopoverTrigger label="约束 · 2" />}
            footer={<span className="tabular-nums">MAX {totalRuns}× · {maxReq} 请求 · {maxMin} 分 · {fmtTokens(maxTok)} Token</span>}
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <CompactNumberField label="次数" hint="1–20" value={repeat} onChange={setRepeat} />
              <CompactNumberField label="分钟" hint="1–60" value={minutes} onChange={setMinutes} />
              <CompactNumberField label="请求" hint="1–100" value={requests} onChange={setRequests} />
              <CompactNumberField label="Token" hint={fmtTokens(tokens)} value={tokens} onChange={setTokens} />
            </div>
          </PanelSection>

          <PanelSection
            kicker="题库"
            meta={`已选 ${selected}/${total}`}
            filters={<LevelFilterChips value={level} onChange={setLevel} counts={levelCounts} />}
            right={
              <ActionBar gap={4}>
                <Button onClick={toggleAll}>{allSelected ? "仅首题" : "全选"}</Button>
                <Button variant="tinted" onClick={cloneSelected}>+ 复制</Button>
              </ActionBar>
            }
          >
            {visibleCases.map((item) => (
              <ExpandableCardRow
                key={item.id}
                defaultOpen={false}
                selected={item.selected}
                accentTone={item.needsConfirm ? "warn" : item.selected ? "active" : "muted"}
                metaLeft={
                  <>
                    <Checkbox checked={item.selected} onChange={() => toggleSelect(item.id)} />
                    <StatusBadge tone={levelTone(item.level)} label={`L${item.level}`} />
                    <StatusBadge tone="muted" label={item.category} />
                  </>
                }
                title={item.title}
                menuItems={rowMenuItems(item)}
              >
                <FormField label="题面"><TextArea value={item.prompt} onChange={...} /></FormField>
                <SpecGrid items={[{ label: "初始数据", value: item.data }, { label: "自动验收", value: item.check }]} />
              </ExpandableCardRow>
            ))}
          </PanelSection>
        </>
      )}
    </WorkspaceFrame>
  );
}
```

### ❌ 反例（测试通过型裸骨架：零容器 + 说明书 `<p>` + 黏连按钮 + 垂直堆砌）

```tsx
/* 错误 1：裸 <fieldset> 直接糊在背景上，无 PanelSection 容器 */
/* 错误 2：相邻 <Button> 无 ActionBar gap 容器，边框贴死 */
/* 错误 3：defaultOpen={i===0} 首屏强行摊开大号 <TextArea> */
/* 错误 4：三个独立工作流（配置 + 试跑 + 批次）垂直堆成无尽长页，且满屏解释性 <p> */
<section className="screen">
  <p>预设约束：minimalist-frontend-ui · 项目前端规范</p>
  <fieldset>
    <legend>串行 · 每次独立限额</legend>
    <Button onClick={check}>检查参数</Button>
    <Button onClick={save}>保存配置</Button>
    {questions.map((q, i) => (
      <Disclosure key={i} defaultOpen={i === 0} summary="题面与验收">
        <TextArea value={q.prompt} />
      </Disclosure>
    ))}
  </fieldset>
  <p className="muted">未确认不会发起任何模型请求；确认后最多两次串行，只使用内网 qwen-lan。</p>
  <LabTrial />
  <LabBatches />
</section>
```
