---
name: minimalist-frontend-ui
description: Enforce a restrained, zero-jitter, icon-first modern frontend architecture and UI interaction system across any web app, mobile PWA, dashboard, form, editor, workspace, toolbar, modal, drawer, or UI component (HTML, CSS, React, Vue, TypeScript).
---
# Minimalist Frontend UI

Build restrained, zero-jitter, silky-smooth frontend interfaces for any web or mobile application—grounded in a reusable zero-business base layer (`common/` · `overlays/` · `layout/`), four functional layers, zero-redundancy iconography, proportional viewport containment (1D constrain, 2D subdivide), anchored static layouts, smooth non-snapping transitions, and overlay-only chrome. Read `references/examples.md` (runnable Good vs. Bad HTML/CSS/TSX patterns, golden workbench skeleton, and visual case studies under `assets/`) before building or refactoring UI components, and complete both automated checks (`scripts/check_motion.py`) and an interactive human smoke test before delivery.

## When to Use

- Building or refactoring any web app, mobile PWA, dashboard, editor, settings page, form, or interactive prototype
- Designing or auditing a reusable component base layer (`common/`, `overlays/`, `layout/`), design tokens, or static architecture gates
- Designing toolbars, status indicators, mode switchers, popovers, drawers, modals, pickers, or collapsible sections
- Auditing or fixing layout jitter, loading-row jumps, overlay backdrop flashes, desktop "stretched pancake" layouts, narrow-screen crowding, verbose prose dumps, bare-skeleton screens, or abrupt UI snaps

## Bundled Resources

- `references/examples.md`: General Good vs. Bad HTML/CSS/TSX patterns, a self-contained High-Frequency Workbench TSX golden skeleton, and concrete worked case studies referencing `assets/`.
- `scripts/check_motion.py`: Automated static + optional headless-browser (`--runtime`) auditor across viewport tiers (`320x680`, `1440x900`) for hard-snap CSS, synchronous DOM `.remove()` height collapses, reflow transitions, bare `<fieldset>` / prose-dump `<p>` / glued adjacent buttons, overflow, zero-transition buttons, and clipped controls.
- `assets/*.jpg`: Worked visual reference screenshots (narrow-screen icon bar, progressive vs. redundant desktop labels, headerless 3-option popover + overlay scrollbar, and 320px overflow failure).

## Core Architecture and Rules

### 1. Four Functional Layers & Reusable Zero-Business Base

Classify every UI component into one of four layers before placing it. Never mix responsibilities or let newly appearing elements push existing content around.

- **Navigation**: Context and route switching (sidebars, tabs, workspaces, back navigation). Collapses into a drawer on narrow screens when needed.
- **Anchored Chrome**: Persistent high-frequency controls and live status tied to the current task (top bar, action/toolbar, primary input bar, live meters). Position and dimensions stay locked.
- **Core Content**: The primary scrollable stage (document, feed, table, kanban board, canvas, editor, or conversation stream). Keep it visually clear and unobstructed.
- **Overlay**: Low-frequency configuration, secondary details, and transient pickers (popovers, drawers, modals). Opens on demand and leaves zero footprint when closed.

In component-based codebases (React/Vue/TS), lock these into a **three-tier zero-business base** (`common/` atoms, `overlays/` floating shells, `layout/` slot-based page frames) driven strictly by props, `children` slots, and semantic CSS tokens:

- **Strict one-way dependency**: Base layers must never import business stores, APIs, domain models, or screens—so the entire base can be copied verbatim into another project.
- **Page-Level Structural Primitives (`WorkspaceFrame` + `PanelSection` + `ActionBar`) — Anti-Bare-Skeleton**: Never dump bare `<fieldset>` forms, ungrouped `<p>` status walls, unspaced sibling `<Button>`s, or 3+ stacked workflows vertically onto a raw canvas. Every complex or high-frequency screen MUST compose inside:
  - `WorkspaceFrame`: anchored top bar (with segmented tabs whenever a screen spans 2+ distinct workflows, e.g., Config / Runs / Report) + centered reading column (`max-width: 780px`–`840px`) + optional anchored bottom action bar. Cap any single tab to at most **2 primary content blocks**.
  - `PanelSection`: bordered semantic surface with a unified header strip (`kicker` + compact `meta` + right-aligned secondary trigger/filters) and padded inner body.
  - `ActionBar`: horizontal flex/grid container with explicit `gap` and clear primary vs. secondary hierarchy—never render bare adjacent `<Button><Button>` siblings.
- **Theme-Agnostic Semantic Card & Section Hierarchy (`ExpandableCardRow` + `SectionBox`)**: Never cram long titles/bodies beside right-hand count chips and action icons on narrow viewports (which creates a skinny text column and an empty right half), and never dump monochrome `<p>/<ul>/<ol>` text walls on a flat canvas. Use a two-tier full-width card anatomy (Row 1: full-width meta strip with status pill + compact count chips on the left, `⋮` and chevron on the right; Row 2+: 100% full-width title and body) with a 3px semantic left accent bar, 3-tier ink tokens (`--ink-primary`/`--ink-secondary`/`--ink-muted`), subtle tinted section boxes, and **collapsed-by-default** detail editors/history logs—driven entirely by theme-agnostic semantic CSS tokens.
- **No Hand-Rolled `role="menu"` Popovers**: All row/action menus MUST use the base `Popover` overlay (with smooth scale/translate enter + `closing` exit animation and `Escape` capture); enforce via static architecture gate banning raw `role="menu"` overlays in business components.
- **FormField, TextArea, DocumentViewer & DocumentEditor Base Primitives**: Never scatter raw `<textarea>` or inline `<label>` wrappers across feature screens (chat composer excepted). Provide a block-level vertical `FormField` (label above, 100% full-width control, optional helper/error text), a themed `TextArea` for short 3–5 line inputs (no default browser grey background or resize handle), and dedicated `DocumentViewer` + `DocumentEditor` for long-text/Markdown/config editing. Enforce via static architecture gate banning raw `<textarea>` in business screens.
- **Unified Status Primitives (2 Atoms × 5 Tones)**: Consolidate all app status indicators into just two base atoms—`StatusDot` (compact leading indicator with optional `pulse`, circle or sharp square per theme) and `StatusBadge` (concise trailing status label)—mapped to 5 semantic tones (`active`, `ok`, `warn`, `err`, `muted`). When an error/failure has a structured backend reason (e.g., `timeout`, `over-limit`, `check-failed`), surface the short compound badge (`失败 · 超时` / `必检未过`) instead of a vague single-word `失败`. Business layers only translate domain states into these two atoms; never invent per-page status icons or unlabeled color dots.
- **Controlled Escape Hatch (`CustomModule`)**: Wrap one-off bespoke visualizations or canvases in a base `CustomModule` shell that enforces borders, header, padding, radius/theme tokens, and overflow containment while keeping the bespoke inner implementation in its business directory. Require an explicit `registryId` allowlist so automated coding agents cannot wrap entire pages to bypass standard controls.
- **Full-Tree Static Gate Coverage**: Architecture lint/tests must scan **all** business subdirectories (`components/tasks/`, `components/usage/`, `components/ideas/`, etc.), not only `screens/`, and forbid business CSS from overriding base overlay motion (`animation: none` / `transition: none`).

### 2. Zero-Redundancy, Anti-Prose-Dump & Progressive Disclosure

Decide whether to show text on the main surface strictly by **information gain**, not by filling available horizontal space or copying backend docs into UI prose.

- **Anti-Prose-Dump & Concise Copy Budget**: Never render bare explanatory `<p>` sentences (full sentences with `。`/`；` or >15 CJK chars) directly on the primary canvas—delete redundant explanations or tuck them into a headerless trigger `Popover`. In Chinese-primary projects, keep chrome labels to **2–4 char ultra-concise Chinese** (`配置 / 批次 / 报告`, `限额 / 题库`, `检查 / 保存 / 试跑`) while retaining universal minimal English technical tokens (`MAX`, `HIGH`, `L1–L3`, `Token`, `rev`).
- **Overview-First & Collapsed-by-Default Lists**: Every selectable list or test suite header MUST show total/selected counts and distribution filters (e.g., `已选 1/3`, `全部 / L1 / L2 / L3`) on the first screen. Rows containing `<TextArea>` or multi-field editors MUST start **collapsed by default**—never `defaultOpen` a large editor onto the landing viewport.
- **Self-explanatory icon controls stay icon-only at all widths**: If an icon's shape and color already express the exact state (for example, theme toggle, lock/security tier, sort/view mode, level bars, binary switches), never append redundant labels or explanatory subtitles even on wide desktop screens.
- **Category-only icons disclose entity text only when viewport budget allows**: If an icon only identifies a category or provider (for example, a workspace, account, source, or compact metric), show icon-only or compact figure on narrow phones, and progressively reveal the specific entity label or full unit on wide screens.
- **Keep prose and low-frequency actions in secondary overlays**: Explanatory copy and low-frequency row management actions (move up/down, rename, clone, reset, delete, status override) belong inside a `⋮` popover menu or detail modal—never tiled raw at the bottom of expanded rows or as dynamic banners above primary inputs.

### 3. State Switching, Pickers, and Overlay Tiers

Match the control pattern to the number of states: **few states change form in place; many states open a menu**.

- **2 states (binary toggle, e.g., dark/light, grid/list, pin/unpin)**: Use a single borderless button in place that swaps icon glyph and accent state. Never create a dedicated modal or a full-width single-item menu row for a binary toggle.
- **3 states (lightweight enum, e.g., density, visibility, security/permission tier)**: Show a single pure icon on the main bar. Clicking opens a **light popover anchored directly above or beside its trigger** (never hardcoded `left: 50%` floating away to screen center on desktop) with symmetric horizontal columns and concise labels. Light popovers have **no header and no close `x` button**; clicking an option applies and closes immediately, and clicking outside dismisses.
- **4+ states or complex lists (e.g., item pickers, date pickers, multi-level selectors, logs/inspectors, detail views)**: Open a smooth **drawer or standard rectangular modal** with a **fixed square `x` close button in the top-right corner** (borderless, with unified press feedback). On wide desktop screens, **never stretch a bottom sheet full-width across `100vw`**—cap its centered width (`420px–560px` for option pickers, `<= 780px` for log/inspector panels) or adapt it to a centered modal.
- **Mobile WebView native picker replacement**: Do not rely on native `<select>` or `<input type="date">` in mobile WebViews (where system pickers frequently fail to open). Provide reusable base `ChoiceSheet` / `DateSheet` pickers built on `ModalSheet` with the standard animated exit (`closing` hook).
- **Form-wrapped dialog grids, symmetric paired icons & uniform footer language**: If a grid dialog card wraps its fields in a `<form>`, apply `display: grid; grid-template-columns: minmax(0, 1fr); gap` to the `<form>` itself so options and inputs never shrink into staircase widths with zero border gap. Every free-text input must carry a clear `placeholder`. Paired directional icons must be strictly mirror-symmetric (`‹`/`›` or `←`/`→` — never `←` paired with `>`), and never mix frameless icon buttons with bordered text buttons in the same flat footer row.
- **Dialog & footer bar discipline**: Inside choice/question dialogs, every option button and free-text input must span `width: 100%; text-align: left`, inputs must carry a `placeholder`, and footer bars should hold at most 3 visual groups with `white-space: nowrap`. On dark themes, style primary submit buttons with low-glare tinted surfaces (`var(--accent-soft)` + accent border/text) rather than glaring solid neon blocks.

### 4. Borderless Atomic Buttons and Physical Feedback

- **No bubble clutter**: Default action buttons have no background fill and no border bubble so the surface stays airy.
- **Unified tactile press**: Every clickable control shares consistent active feedback (`transform: scale(0.92)` or `translateY(1px)` with fast transition).
- **Composable atom**: Abstract toolbar triggers into a single atomic button pattern accepting icon, active state, and fixed slot width.

### 5. Static Anchoring, Proportional Viewport Containment, and Density

- **Zero jitter within a breakpoint**: A control must keep the exact same width and height across all states. Use `font-variant-numeric: tabular-nums` for live numbers (counters, percentages, timers). Never dynamically add or remove sibling buttons on a toolbar based on background state.
- **Zero-layout-shift loading states**: Never conditionally insert a transient `"Loading..."` row above a list that vanishes and snaps content upward. Render loading indicators inside a fixed zero-shift header/toolbar slot (`opacity` fade in/out) or as an absolute `2px` edge progress line.
- **Top-anchored expandable rows & bounded accordions**: Expandable multi-line rows must use `align-items: flex-start` on the header line so leading status dots and trailing expand icons stay pinned to line 1 instead of drifting downward when text expands. Never dump unbounded multi-select checkbox lists (8+ items) inside an inline accordion—show only the bound summary plus a `+ Manage` trigger opening a searchable picker overlay.
- **Proportional viewport containment (1D Constrain, 2D Subdivide — Anti-Pancake)**: Wide desktop screens are **not** linear horizontal stretches of mobile layouts:
  - **1D linear elements (constrain width)**: Single-line inputs/forms, continuous reading streams/articles/conversations, and two-column option lists/menus/drawers must stay within a comfortable centered column (`max-width: 60ch–75ch` / `720px–840px`; `420px–560px` for compact picker sheets). Numeric budget grids should pack 4 compact columns on desktop (2×2 on narrow mobile) with live human-readable unit hints (`100K`, `1.0M`).
  - **2D spatial workspaces (subdivide width)**: Multi-column data tables, card grids / kanban boards (`~260px–340px` per card), canvases, and split-pane editors may fill wide screens by adding columns or panes—never by stretching a single card, form input, or sparse button bar edge-to-edge.
  - **Column alignment consistency**: When top/bottom chrome bars are constrained to a centered reading column, core content inside `<main>` must align to the same column width—never leave a "half-pancake" mismatch.
  - **Spatial proximity**: Keep logically paired controls visually proximate on wide screens instead of flinging sparse icons to opposite corners.
- **Budget for 320px narrow screens & mobile viewport height**: Allow at most one flexible truncating slot (`flex: 1; min-width: 0; truncate`) per bar, keep all fixed slots summing under `320px`, anchor primary submit actions inside their input container, and use `min-height: 100vh; min-height: 100dvh;` on root app shells so mobile WebViews never collapse height to 0.
- **No single-widget rows**: Avoid leaving a single tiny switch alone on an entire row inside menus or settings. Group related controls symmetrically or align switches inline with dense grids.

### 6. Zero-Space Overlay Scrollbars and Non-Snapping Motion

- **Zero-space overlay scrollbar**: Hide native layout-consuming scrollbars (`scrollbar-width: none` and `::-webkit-scrollbar { display: none }`) and render a floating overlay thumb on top of the right edge. Always set `position: relative` on the scroll wrapper so the absolute track stays scoped inside the scroll viewport and never overlaps headers or close buttons.
- **No `display: none` toggling on collapsible content**: Never toggle accordions, detail panels, drawers, or popovers with `display: none` to `display: block`. Use `grid-template-rows: 0fr` to `1fr` (with inner `overflow: hidden; min-height: 0`) plus `opacity` for vertical collapses, and `transform` + `opacity` for drawers/modals/popovers. For async content that starts at `0px` height, wait via `ResizeObserver` (with a short fallback timeout) before transitioning `0fr -> 1fr` so content never pops open abruptly.
- **Zero outer spacing on grid collapse wrappers**: Keep `margin: 0; padding: 0` on the outer `grid-template-rows: 0fr <-> 1fr` wrapper and place spacing inside the `overflow: hidden` inner child.
- **No synchronous `.remove()` height collapse**: Collapse disappearing sub-sections smoothly to `0fr` and `opacity: 0` (disabling pointer events immediately), and remove from DOM only after the transition completes.
- **Overlay GPU compositing & backdrop separation**: Keep resting slide-in modals/drawers on `transform: translate3d(0, 0, 0)` inside the base overlay CSS (never dropping back to `transform: none` at animation end) so mobile browsers do not re-rasterize the whole sheet and flash the backdrop. Separate gentle backdrop fade-in (`~150ms`) from opaque panel slide-in (`opacity: 1`, pure `translateY`) so underlying text never bleeds through.
- **Capture-phase `Escape` isolation**: Base dismissible overlays (`ModalSheet`, `Lightbox`, `Popover`) must listen for `Escape` in the **capture phase** (`addEventListener("keydown", handler, true)`) and call `event.preventDefault(); event.stopImmediatePropagation();` before closing so dismissing an overlay never leaks `Escape` to global hotkeys (such as aborting an active AI stream).
- **Smooth viewport and live-stream motion**: Push fixed bottom inputs smoothly with `visualViewport` when the mobile soft keyboard opens, slide newly appended items in smoothly, and use damped auto-scroll during live updates that pauses immediately if the user scrolls away.

## Verification Gate (Before Delivery)

Before presenting any frontend UI, complete **both** automated auditing and a real interactive smoke test:

### A. Automated Layout, Motion & Anti-Bare-Skeleton Audit

```bash
python3 scripts/check_motion.py <path-to-file>
# Add --runtime for multi-viewport live browser checks (320x680, 1440x900):
python3 scripts/check_motion.py <path-to-html> --runtime
```

Fix reported errors and review warnings so that:

- Zero `HARD_SNAP_DISPLAY`, zero `SYNC_REMOVE_COLLAPSE`, zero `BARE_FIELDSET`, and zero horizontal overflow (`scrollWidth <= clientWidth`) or clipped controls.
- Review and resolve `PROSE_DUMP_PARAGRAPH` and `ADJACENT_GLUED_BUTTONS` warnings on business screens.

### B. Interactive Smoke Test & First-Screen Visual Density Check

1. **First-screen density check (390px + 1440px)**: Can the user immediately see global counts/status and major blocks without scrolling? Are there zero multi-line explanatory `<p>` paragraphs on the main canvas and zero zero-gap glued buttons?
2. **Run the primary end-to-end flow**: Enter realistic input, submit/trigger the main action, and inspect the populated state—confirm content aligns with chrome, never overlaps, loading states cause zero vertical jump, and transitions never snap.
3. **Open and dismiss every overlay**: Click every popover, drawer, and modal trigger; verify trigger anchoring, desktop width restraint, zero backdrop flash, and clean dismissal via option select, outside click, capture-phase `Escape`, or `x`.
4. **Check for dead buttons and visual collisions**: Confirm every visible button is wired to real behavior, dual-state slots never ghost-overlap, and browser console stays free of runtime errors.


### 7. Single-Shell, Structured Confirmation & Long-Running Task Contract

- **Single-shell boundary (`AppShell` vs page chrome)**: A page embedded in `AppShell` (chat, workspace apps, observation screens) must reuse the outer top bar (back, menu, global theme toggle). Never render a second app top bar or a second theme toggle inside the page. A workspace content bar may carry tabs/status only. Anchored bottom action bars are **tab-scoped**: render only actions belonging to the active tab (e.g. Config: check/save/start; Runs: start/stop; Report: none) — never leak config-only buttons into other tabs.
- **Structured `ConfirmSheet`**: High-risk confirmations use the `overlays/ConfirmSheet` contract: title, `{label, value}[]` summary rows, an optional single-line concise note (never multiple long `<p>` sentences repeating the summary), and Cancel/Confirm actions. Tests assert by role/structured fields instead of fragile prose sentences, so future UI edits cannot be held hostage by duplicate copy.
- **Strong-typed `Icon` + empty-button gate**: `Icon` `slot` is a literal union derived from the icon registry; unknown literal slots must fail the type check and static architecture test. Every icon-only button (native or base) must carry `aria-label` or `title`; no silent empty square buttons.
- **Long-running async task contract**: Any background operation expected to exceed a couple of seconds must expose a reusable observable state: elapsed time, current phase/stage short label, progress counts/limits where known, recent step/tool events, and a confirmed `stop` action that aborts in-flight work, releases resources and clears the blocking lock. Live UI must label unknowns as unknown, never invent counts; use smooth `0fr <-> 1fr` expansion for live traces and a confirmation step for destructive stop/cleanup actions.
- **Overview-first KPI & filter hierarchy**: Show a hero total plus a symmetric KPI grid (no 4+2 lame row); high-frequency presets stay as inline chips, low-frequency range/model pickers open anchored sheets/popovers. Never use browser-native `<progress>` or `<details>` on business canvases — use theme-token progress bars and base `CollapsePanel`/`ModalSheet`.
- **Static gate**: `scripts/check_motion.py` additionally flags native `<progress>/<details>`, empty/icon-only buttons without accessible names, and prose-dump `<span>` text with sentence punctuation; run it against Lab and AI Usage screens before shipping.

## Gotchas

- **"Test-Driven Prose Dump" bypassing base-component gates**: A screen can use every base atom (`FormField`, `TextArea`, `ListRow`, `ModalSheet`) and pass all unit tests while still looking awful if it stacks 3 workflows on one page, leaves `<fieldset>` bare on the canvas, glues sibling `<Button>`s with zero gap, or dumps backend docs as `<p>` paragraphs. Always wrap screens in `WorkspaceFrame` + `PanelSection` + `ActionBar` and reference Section 7 of `references/examples.md`.
- **Verifying only the empty screen**: Many bugs (unaligned content columns, loading-row jumps, drifting icons on expanded rows, dead buttons, stretched popovers) only appear once you type, submit, and click through every control.
- **Backdrop flash on mobile sheets**: Dropping from `transform: translateY(...)` to `transform: none` at animation end forces main-thread re-rasterization and flashes the screen; keep `transform: translate3d(0, 0, 0)` on the base overlay shell.
- **Leaking `Escape` from modals**: Listening on `document` in the bubble phase lets `Escape` trigger underlying global shortcuts before or alongside closing the modal; always use `capture: true` + `stopImmediatePropagation()`.
- **Native `<select>` / `<input type="date">` in mobile WebViews**: System pickers often fail to open inside embedded mobile WebViews; use base self-drawn `ChoiceSheet` / `DateSheet` overlays instead.
- **Outer `margin`/`padding` on `0fr` collapse wrappers**: Put spacing inside the `overflow: hidden` inner child so `0fr` collapses to a true `0px` with zero snap.
- **Unscoped overlay scrollbar tracks & center-floating popovers**: Always set `position: relative` on scroll wrappers and anchor lightweight popovers to their triggers.
