import {describe,expect,it} from "vitest";
import {parseAnsi} from "../src/domain/ansi";

const joined=(text:string)=>parseAnsi(text).map(run=>run.text).join("");

describe("parseAnsi",()=>{
  it("keeps the sixteen palette colours",()=>{
    expect(parseAnsi("\u001b[31mred\u001b[0m plain")).toEqual([{fg:1,bold:undefined,dim:undefined,italic:undefined,underline:undefined,bg:undefined,text:"red"},{text:" plain"}].map(run=>Object.fromEntries(Object.entries(run).filter(([,value])=>value!==undefined))));
  });

  it("maps 256-colour and true colour onto the palette",()=>{
    const [palette]=parseAnsi("\u001b[38;5;2mgreen");
    expect(palette?.fg).toBe(2);
    const [trueColor]=parseAnsi("\u001b[38;2;255;0;0mred");
    expect(trueColor?.fg).toBe(1);
  });

  it("stacks styles and clears them on reset",()=>{
    const runs=parseAnsi("\u001b[1;4mhead\u001b[22;24m tail");
    expect(runs[0]).toMatchObject({text:"head",bold:true,underline:true});
    expect(runs[1]).toEqual({text:" tail"});
  });

  it("returns the text unchanged when there are no escapes",()=>{
    expect(joined("plain 中文 text")).toBe("plain 中文 text");
  });

  it("never loses or reorders characters",()=>{
    const text="\u001b[1;32mok\u001b[0m\n\u001b[41mwarn\u001b[0m \u001b[38;5;9m中文\u001b[39m";
    expect(joined(text)).toBe("ok\nwarn 中文");
  });

  it("merges neighbouring runs with the same style",()=>{
    expect(parseAnsi("\u001b[31ma\u001b[31mb")).toHaveLength(1);
  });
});