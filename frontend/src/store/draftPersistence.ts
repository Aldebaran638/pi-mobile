import type {Attachment} from "../domain/protocol";
export interface PersistedDraft {text:string;files:Attachment[];bang:0|1|2;messageId?:string;queue?:"steer"|"followUp"}
let database:Promise<IDBDatabase|undefined>|undefined;
function connect(){
  if(typeof indexedDB==="undefined")return Promise.resolve(undefined);
  return database??=new Promise(resolve=>{
    const request=indexedDB.open("pi-mobile-cache",2);
    request.onupgradeneeded=()=>{
      for(const name of ["sessions","drafts"])if(!request.result.objectStoreNames.contains(name))request.result.createObjectStore(name,{keyPath:"sessionFile"});
    };
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();database=undefined;};resolve(db);};
    request.onerror=()=>resolve(undefined);
    request.onblocked=()=>resolve(undefined);
  });
}
export async function persistedDraft(sessionFile:string):Promise<PersistedDraft|undefined>{
  try{
    const db=await connect();if(!db)return;
    const data=await new Promise<unknown>(resolve=>{
      const request=db.transaction("drafts").objectStore("drafts").get(sessionFile);
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>resolve(undefined);
    });
    if(!data||typeof data!=="object")return;
    const value=data as Partial<PersistedDraft>;
    return {messageId:typeof value.messageId==="string"&&/^[a-f0-9]{32}$/.test(value.messageId)?value.messageId:undefined,queue:value.queue==="steer"||value.queue==="followUp"?value.queue:undefined,text:typeof value.text==="string"?value.text:"",files:Array.isArray(value.files)?value.files.filter(file=>file&&typeof file.name==="string"&&typeof file.data==="string"&&typeof file.mime==="string"&&typeof file.isImage==="boolean"):[],bang:value.bang===1||value.bang===2?value.bang:0};
  }catch{return;}
}
export async function persistDraft(sessionFile:string,draft:PersistedDraft){
  try{
    const db=await connect();if(!db)return false;
    const tx=db.transaction("drafts","readwrite");
    const store=tx.objectStore("drafts");
    if(draft.text||draft.files.length||draft.bang)store.put({sessionFile,...draft,at:Date.now()});else store.delete(sessionFile);
    return await new Promise<boolean>(resolve=>{
      tx.oncomplete=()=>resolve(true);
      tx.onabort=()=>resolve(false);
    });
  }catch{return false;}
}
