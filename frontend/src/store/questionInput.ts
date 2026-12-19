// Only the active question has an editable draft. Keep it in this tab, never in shared approval state.
import {z} from "zod";
import type {Dialog} from "../domain/protocol";

const schema=z.object({
  id:z.string(),questionId:z.string(),answer:z.string(),own:z.boolean(),choice:z.array(z.number().int().nonnegative()).max(8),
});
type Question=Extract<Dialog,{type:"ui-question"}>;
export type QuestionInput=Pick<z.infer<typeof schema>,"answer"|"own"|"choice">;

function key(file:string){return `pi-question-input:${file}`;}
function read(file:string){
  try{
    const raw=sessionStorage.getItem(key(file));
    return raw?schema.safeParse(JSON.parse(raw)).data:undefined;
  }catch{return undefined;}
}

export function readQuestionInput(dialog:Question){
  if(!dialog.sessionFile||dialog.permission)return;
  const saved=read(dialog.sessionFile);
  if(!saved||saved.id!==dialog.id||saved.questionId!==dialog.questionId)return;
  const count=dialog.options?.length??0;
  if(saved.choice.some(index=>index>=count)||new Set(saved.choice).size!==saved.choice.length)return;
  if(!dialog.multiSelect&&saved.choice.length)return;
  return {answer:saved.answer,own:saved.own,choice:saved.choice};
}

export function saveQuestionInput(dialog:Question,input:QuestionInput){
  if(!dialog.sessionFile||dialog.permission)return;
  try{sessionStorage.setItem(key(dialog.sessionFile),JSON.stringify({...input,id:dialog.id,questionId:dialog.questionId}));}
  catch{/* Editing still works when this tab blocks storage. */}
}

export function batchKey(file:string,dialog:Extract<Dialog,{type:"ui-batch"}>){
  const name=dialog.batchId??dialog.questions.map(item=>item.questionId).join(",");
  return `pi-batch:${file}:${name}`;
}

// Sending a WS frame is not a receipt. Wait for ui-dismiss, including dismissal by another device.
export function dismissQuestionInput(file:string,id:string){
  if(read(file)?.id!==id)return;
  try{sessionStorage.removeItem(key(file));}catch{/* A new dialog ID cannot restore this draft. */}
}
