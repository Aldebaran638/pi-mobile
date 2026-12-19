// Turns terminal SGR escapes into styled runs so the terminal panel can draw colour without HTML.
// Only the sixteen palette colours are kept; 256-colour and true colour are mapped down to it.

export type AnsiRun = {
  text: string;
  fg?: number;
  bg?: number;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
};

type Style = Omit<AnsiRun, "text">;

// 256-colour fixed palette folded onto the sixteen stops by hue family; exactness is not the point,
// reading colour on a phone at sixteen stops is.
const palette256: number[] = (() => {
	const table: number[] = new Array(256).fill(7);
	for (let i = 0; i < 16; i++) table[i] = i;
	for (let i = 0; i < 216; i++) {
		const r = Math.floor(i / 36);
		const g = Math.floor((i % 36) / 6);
		const b = i % 6;
		const bright = r + g + b >= 9 ? 8 : 0;
		const base = r > g + 2 && r > b + 2 ? 1 : g > r + 2 && g > b + 2 ? 2 : b > r + 2 && b > g + 2 ? 4 : r > 3 && g > 3 && b > 3 ? 7 : 0;
		table[16 + i] = base === 0 ? 7 : base + bright;
	}
	for (let i = 0; i < 24; i++) table[232 + i] = i < 8 ? 0 : i < 16 ? 8 : 7;
	return table;
})();

function colorOf(code: number): number | undefined {
  if (code >= 30 && code <= 37) return code - 30;
  if (code >= 90 && code <= 97) return code - 90 + 8;
  if (code >= 40 && code <= 47) return code - 40;
  if (code >= 100 && code <= 107) return code - 100 + 8;
  return undefined;
}

function backgroundOf(code: number): number | undefined {
  if (code >= 40 && code <= 47) return code - 40;
  if (code >= 100 && code <= 107) return code - 100 + 8;
  return undefined;
}

/** Applies one SGR parameter list to a style and returns the style for the text that follows. */
function applySgr(style: Style, params: string): Style {
  const next: Style = { ...style };
  const numbers = params.split(";").map(part => part.split(":")[0]).filter(part => part !== "");
  if (!numbers.length) return {};
  for (let i = 0; i < numbers.length; i++) {
    const code = Number(numbers[i]);
    if (code === 0) {
      delete next.fg;
      delete next.bg;
      delete next.bold;
      delete next.dim;
      delete next.italic;
      delete next.underline;
    } else if (code === 1) next.bold = true;
    else if (code === 2) next.dim = true;
    else if (code === 3) next.italic = true;
    else if (code === 4) next.underline = true;
    else if (code === 22) {
      delete next.bold;
      delete next.dim;
    } else if (code === 23) delete next.italic;
    else if (code === 24) delete next.underline;
    else if (code === 39) delete next.fg;
    else if (code === 49) delete next.bg;
    else if (code === 38 || code === 48) {
      // Extended colour: 38;5;n (palette) or 38;2;r;g;b (true colour, folded to the cube).
      const kind = Number(numbers[i + 1]);
      const key = code === 38 ? "fg" : "bg";
      if (kind === 5) {
        const index = Number(numbers[i + 2]);
        const color = palette256[index];
        if (color !== undefined) next[key] = color;
        i += 2;
      } else if (kind === 2) {
        const [r, g, b] = [Number(numbers[i + 2]), Number(numbers[i + 3]), Number(numbers[i + 4])];
        next[key] = palette256[16 + 36 * Math.round(r / 51) + 6 * Math.round(g / 51) + Math.round(b / 51)];
        i += 4;
      } else i += 1;
    } else {
      const fg = colorOf(code);
      if (fg !== undefined && code < 40) next.fg = fg;
      else {
        const bg = backgroundOf(code);
        if (bg !== undefined) next.bg = bg;
      }
    }
  }
  return next;
}

function sameStyle(left: Style, right: Style): boolean {
  return left.fg === right.fg && left.bg === right.bg && Boolean(left.bold) === Boolean(right.bold)
    && Boolean(left.dim) === Boolean(right.dim) && Boolean(left.italic) === Boolean(right.italic)
    && Boolean(left.underline) === Boolean(right.underline);
}

function isPlain(style: Style): boolean {
  return style.fg === undefined && style.bg === undefined && !style.bold && !style.dim && !style.italic && !style.underline;
}

/** Splits terminal output into styled runs; concatenating their text returns the visible text. */
export function parseAnsi(text: string): AnsiRun[] {
  const runs: AnsiRun[] = [];
  let style: Style = {};
  let plain = "";
  const push = (value: string, current: Style) => {
    if (!value) return;
    if (isPlain(current)) {
      plain += value;
      return;
    }
    if (plain) {
      runs.push({ text: plain });
      plain = "";
    }
    const last = runs[runs.length - 1];
    if (last && sameStyle(last, current)) last.text += value;
    else runs.push({ ...current, text: value });
  };
  const sgr = /\u001b\[([0-9;:]*)m/g;
  let last = 0;
  for (let match = sgr.exec(text); match; match = sgr.exec(text)) {
    push(text.slice(last, match.index), style);
    style = applySgr(style, match[1] ?? "");
    last = match.index + match[0].length;
  }
  push(text.slice(last), style);
  if (plain) runs.push({ text: plain });
  return runs;
}