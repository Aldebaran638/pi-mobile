#!/usr/bin/env python3
"""
check_motion.py - Automated Motion, Restraint & Anti-Bare-Skeleton Auditor for minimalist-frontend-ui.

Usage:
  python3 check_motion.py <path-to-html-or-css-or-tsx>
  python3 check_motion.py <path-to-html> --runtime
"""

import os
import re
import sys


def audit_static(path: str):
    text = open(path, "r", encoding="utf-8", errors="ignore").read()
    errors = []
    warnings = []
    is_markup = path.lower().endswith((".html", ".htm", ".tsx", ".jsx", ".vue"))

    # 1. Detect display: none <-> display: block/flex/grid hard snap on toggle states
    snap_css = re.finditer(
        r"(\.(?:expanded|open|active|show|visible)[^{]*\{[^}]*display\s*:\s*(?:block|flex|grid))",
        text,
        re.IGNORECASE | re.DOTALL,
    )
    for m in snap_css:
        line = text.count("\n", 0, m.start()) + 1
        snippet = " ".join(m.group(1).split())[:90]
        errors.append(
            f"[LINE {line}] HARD_SNAP_DISPLAY: Toggling visibility via `display: none <-> block/flex/grid` "
            f"cannot interpolate. Use `grid-template-rows: 0fr -> 1fr` + `opacity` or `transform` + `opacity`. ({snippet})"
        )

    # 2. Detect synchronous .remove() inside click handlers (causes instant height collapse)
    click_blocks = re.finditer(
        r"addEventListener\(\s*['\"]click['\"][\s\S]{0,600}?\}\s*\)",
        text,
    )
    for m in click_blocks:
        block = m.group(0)
        if re.search(r"\b\w+\.remove\(\)", block) and not re.search(r"transitionend|setTimeout|collapse|closing", block, re.IGNORECASE):
            line = text.count("\n", 0, m.start()) + 1
            errors.append(
                f"[LINE {line}] SYNC_REMOVE_COLLAPSE: Synchronous `.remove()` inside a click handler causes "
                f"0ms layout height collapse. Collapse with a `0fr` + `opacity: 0` transition first, then remove on `transitionend`."
            )

    # 3. Detect layout-thrashing transition properties (width/height/top/left/margin/all)
    bad_trans = re.finditer(
        r"transition(?:-property)?\s*:\s*([^;}{]+);",
        text,
        re.IGNORECASE,
    )
    for m in bad_trans:
        val = m.group(1).strip()
        if re.search(r"\b(all|height|top|left|margin|padding)\b", val, re.IGNORECASE):
            if "grid-template-rows" in val:
                continue
            line = text.count("\n", 0, m.start()) + 1
            warnings.append(
                f"[LINE {line}] REFLOW_TRANSITION: `transition: {val}` may trigger layout reflow. "
                f"Prefer GPU-composited `transform`, `opacity`, or `grid-template-rows` for accordions."
            )

    # 4. Detect deprecated overflow: overlay
    for m in re.finditer(r"overflow(?:-[xy])?\s*:\s*overlay", text, re.IGNORECASE):
        line = text.count("\n", 0, m.start()) + 1
        warnings.append(
            f"[LINE {line}] DEPRECATED_OVERLAY_SCROLL: `overflow: overlay` is deprecated in Chromium. "
            f"Use hidden native scrollbar + custom JS/CSS overlay thumb."
        )

    # 5. Anti-Bare-Skeleton checks for TSX/JSX/HTML screens
    if is_markup:
        # 5a. Bare <fieldset> dumped directly onto screen
        for m in re.finditer(r"<fieldset\b", text, re.IGNORECASE):
            line = text.count("\n", 0, m.start()) + 1
            errors.append(
                f"[LINE {line}] BARE_FIELDSET: Avoid bare `<fieldset>` on screen canvases. "
                f"Wrap form groups in a semantic `PanelSection` container with header and border tokens."
            )

        # 5b. Long explanatory <p> prose dumps (>20 CJK chars with sentence punctuation)
        for m in re.finditer(r"<p\b([^>]*)>([^<{]{18,})</p>", text, re.IGNORECASE):
            attrs, body = m.group(1), m.group(2).strip()
            if re.search(r'role\s*=\s*["\'](?:status|alert)["\']', attrs, re.IGNORECASE):
                continue
            cjk = re.findall(r"[\u4e00-\u9fff]", body)
            if len(cjk) >= 20 and re.search(r"[。；]", body):
                line = text.count("\n", 0, m.start()) + 1
                warnings.append(
                    f"[LINE {line}] PROSE_DUMP_PARAGRAPH: Explanatory `<p>` ({len(cjk)} CJK chars) on primary canvas. "
                    f"Replace with 2-4 char labels or move explanation into an anchored Popover. ({body[:36]}...)"
                )

        # 5b-2. Prose dump in <span> (including interpolated long sentences ending with 。/；)
        for m in re.finditer(r"<span\b([^>]*)>(.*?)</span>", text, re.IGNORECASE | re.DOTALL):
            attrs, body = m.group(1), m.group(2).strip()
            if len(body) > 360 or re.search(r'role\s*=\s*["\'](?:status|alert)["\']', attrs, re.IGNORECASE):
                continue
            cjk = re.findall(r"[\u4e00-\u9fff]", body)
            if len(cjk) >= 18 and re.search(r"[。；]", body):
                line = text.count("\n", 0, m.start()) + 1
                warnings.append(
                    f"[LINE {line}] PROSE_DUMP_PARAGRAPH: Explanatory `<span>` ({len(cjk)} CJK chars) on primary canvas. "
                    f"Use 2-4 char labels or a headerless Popover. ({body[:36]}...)"
                )

        # 5f. Native <progress>/<details> on business canvases and empty icon-only buttons
        for m in re.finditer(r"<(progress|details)\b", text, re.IGNORECASE):
            line = text.count("\n", 0, m.start()) + 1
            errors.append(
                f"[LINE {line}] NATIVE_{m.group(1).upper()}: Native `<{m.group(1)}>` is banned on business screens; "
                f"use the base progress bar / CollapsePanel / ModalSheet instead."
            )
        for m in re.finditer(r"<(button|Button|IconButton)\b([^>]*)>(.*?)</\1>", text, re.IGNORECASE | re.DOTALL):
            attrs, inner = m.group(2), m.group(3)
            plain = re.sub(r"<[^>]+>|\{[^{}]*\}", "", inner).strip()
            has_icon = bool(re.search(r"<Icon\b", inner))
            has_name = bool(re.search(r"aria-label\s*=|aria-labelledby\s*=|title\s*=", attrs, re.IGNORECASE))
            if not plain and not has_icon and not re.search(r"\{", inner):
                line = text.count("\n", 0, m.start()) + 1
                errors.append(f"[LINE {line}] EMPTY_BUTTON: Button has no visible text, icon or accessible content.")
            elif not plain and has_icon and not has_name:
                line = text.count("\n", 0, m.start()) + 1
                errors.append(f"[LINE {line}] EMPTY_ICON_BUTTON: Icon-only button needs an aria-label or title.")

        # 5c. Adjacent glued <Button>...</Button><Button in JSX (missing ActionBar gap container)
        for m in re.finditer(r"</Button>\s*<Button\b", text):
            ctx_start = max(0, m.start() - 180)
            ctx = text[ctx_start:m.start()]
            if not re.search(r"(?:ActionBar|gap|row|actions|foot|strip|controls)", ctx, re.IGNORECASE):
                line = text.count("\n", 0, m.start()) + 1
                warnings.append(
                    f"[LINE {line}] ADJACENT_GLUED_BUTTONS: Adjacent `<Button>` siblings without an explicit "
                    f"`ActionBar` / gapped flex container risk zero-gap border collision."
                )

    # 6. Check for tabular-nums when numeric indicators exist
    if "tabular-nums" not in text:
        warnings.append(
            "[GLOBAL] MISSING_TABULAR_NUMS: No `tabular-nums` found. Dynamic counters and context meters "
            "should use `font-variant-numeric: tabular-nums` to prevent horizontal jitter."
        )

    return errors, warnings


def audit_runtime(html_path: str):
    errors = []
    warnings = []
    try:
        from selenium import webdriver
        from selenium.webdriver.chrome.options import Options
    except Exception:
        warnings.append("[RUNTIME] Selenium not installed; skipped live browser checks.")
        return errors, warnings

    abs_url = "file://" + os.path.abspath(html_path)
    for label, width, height in [("desktop-1440", 1440, 900), ("mobile-320", 320, 680)]:
        opts = Options()
        opts.add_argument("--headless=new")
        opts.add_argument("--no-sandbox")
        opts.add_argument("--disable-gpu")
        opts.add_argument("--disable-dev-shm-usage")
        opts.add_argument("--ignore-certificate-errors")
        opts.add_argument(f"--window-size={width},{height}")
        driver = webdriver.Chrome(options=opts)
        try:
            driver.get(abs_url)
            res = driver.execute_script(
                """
                const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
                const zeroTransBtns = [];
                document.querySelectorAll('button, [role="button"]').forEach((el) => {
                  const s = getComputedStyle(el);
                  if (s.display === 'none' || s.visibility === 'hidden' || el.offsetWidth === 0) return;
                  if (!s.transitionDuration || s.transitionDuration === '0s') {
                    zeroTransBtns.push((el.id || el.className || el.textContent.trim()).slice(0, 40));
                  }
                });
                const clipped = [];
                document.querySelectorAll('header button, footer button').forEach((el) => {
                  const r = el.getBoundingClientRect();
                  if (r.width === 0 || r.height === 0) return;
                  if (r.right > window.innerWidth + 1 || r.left < -1) {
                    clipped.push({ id: el.id || el.className, left: Math.round(r.left), right: Math.round(r.right) });
                  }
                });
                return { overflow, zeroTransBtns: zeroTransBtns.slice(0, 8), clipped };
                """
            )
            if res["overflow"] > 0:
                errors.append(f"[RUNTIME {label}] HORIZONTAL_OVERFLOW: {res['overflow']}px overflow detected.")
            if res["clipped"]:
                errors.append(f"[RUNTIME {label}] CLIPPED_BUTTONS: {res['clipped']}")
            if res["zeroTransBtns"]:
                warnings.append(f"[RUNTIME {label}] ZERO_TRANSITION_BUTTONS: {res['zeroTransBtns']}")
        finally:
            driver.quit()
    return errors, warnings


def main():
    if len(sys.argv) < 2:
        print("Usage: python3 check_motion.py <file> [--runtime]")
        sys.exit(2)

    target = sys.argv[1]
    run_rt = "--runtime" in sys.argv[2:]
    if not os.path.exists(target):
        print(f"File not found: {target}")
        sys.exit(2)

    errors, warnings = audit_static(target)
    if run_rt and target.lower().endswith(".html"):
        rt_err, rt_warn = audit_runtime(target)
        errors.extend(rt_err)
        warnings.extend(rt_warn)

    for e in errors:
        print("ERROR  ", e)
    for w in warnings:
        print("WARNING", w)

    if not errors and not warnings:
        print("OK: motion and restraint audit passed cleanly.")
    else:
        print(f"\nSummary: {len(errors)} error(s), {len(warnings)} warning(s).")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
