export function diffLines(diff:string){
  return diff.split("\n").map(line=>({text:line,kind:line.startsWith("+")&&!line.startsWith("+++")?"add":line.startsWith("-")&&!line.startsWith("---")?"del":/^(@@|\+\+\+|---)/.test(line)?"meta":"plain"}));
}
