import type {AndroidWindow} from "./androidBridge";

export function bootPwa(host:Window&AndroidWindow){
  if(!("serviceWorker" in navigator))return;
  if(host.PiSessionSocket){
    void navigator.serviceWorker.getRegistrations().then(registrations=>Promise.all(registrations.map(worker=>worker.unregister()))).catch(()=>{});
  }else if(import.meta.env.PROD){
    host.addEventListener("load",()=>void navigator.serviceWorker.register("/sw.js").catch(()=>{}),{once:true});
  }
}
