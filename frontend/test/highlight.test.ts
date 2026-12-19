import {describe,expect,it} from "vitest";
import {highlight,languageOf,type Language,type TokenKind} from "../src/domain/highlight";

const kinds=(code:string,language:Language,kind:TokenKind)=>highlight(code,language).filter(token=>token.kind===kind).map(token=>token.text);
const roundTrip=(code:string,language:Language)=>highlight(code,language).map(token=>token.text).join("");

describe("languageOf",()=>{
  it("maps fence tags onto rule sets",()=>{
    expect(languageOf("ts")).toBe("ts");
    expect(languageOf("Bash")).toBe("sh");
    expect(languageOf("python")).toBe("py");
    expect(languageOf(undefined)).toBe("text");
    expect(languageOf("brainfuck")).toBe("text");
  });
});

describe("highlight",()=>{
  const ts="// note\nconst x: Foo = fn(42, \"s\"); // tail\n";
  const json="{\"a\": 1, \"b\": [true, null], \"c\": \"x\"}";
  const sh="# note\nexport FOO=1\nif [ \"$FOO\" = 1 ]; then ls -la | grep a; fi\n";
  const py="# note\ndef run(x):\n    return {\"k\": True}  # tail\n";
  const css=".a { color: #fff; margin: 4px; } /* note */";
  const html="<!-- note --><div class=\"a\">text</div>";
  const md="# title\n`code` **bold**\n- item\n[link](http://x)\n";
  const diff="--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new\n";
  const samples: [Language,string][]=[["ts",ts],["json",json],["sh",sh],["py",py],["css",css],["html",html],["md",md],["diff",diff]];

  it("never loses or reorders characters",()=>{
    for (const [language,code] of samples) expect(roundTrip(code,language)).toBe(code);
  });

  it("finds the main kinds in every language",()=>{
    expect(kinds(ts,"ts","keyword")).toContain("const");
    expect(kinds(ts,"ts","string")).toEqual(["\"s\""]);
    expect(kinds(ts,"ts","number")).toEqual(["42"]);
    expect(kinds(ts,"ts","comment").length).toBeGreaterThan(0);
    expect(kinds(json,"json","property")).toEqual(["\"a\"","\"b\"","\"c\""]);
    expect(kinds(sh,"sh","keyword")).toContain("if");
    expect(kinds(py,"py","keyword")).toContain("def");
    expect(kinds(css,"css","property")).toContain("margin");
    expect(kinds(html,"html","tag")).toContain("<div");
    expect(kinds(md,"md","keyword")).toEqual(["# title"]);
    expect(kinds(diff,"diff","added")).toContain("+new");
    expect(kinds(diff,"diff","removed")).toContain("-old");
  });

  it("returns one plain token for unknown languages and for very long code",()=>{
    expect(highlight("const x = 1",languageOf("brainfuck"))).toEqual([{text:"const x = 1",kind:"plain"}]);
    const long="const x = 1;\n".repeat(4000);
    expect(highlight(long,"ts")).toHaveLength(1);
  });

  it("keeps an empty block empty",()=>{
    expect(highlight("","ts")).toEqual([]);
  });
});