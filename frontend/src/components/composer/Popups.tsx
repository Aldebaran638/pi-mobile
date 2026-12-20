import type {PermissionMode} from "../../domain/protocol";
import {send} from "../../store/runtime";
import {Icon} from "../common/Icon";
import {ModelPicker} from "./ModelPicker";
import {PullUpTray} from "../overlays/PullUpTray";
export const permissionNames:Record<PermissionMode,string>={strict:"严格",ask:"询问",allow:"放行"};
export const ModelsPopup=ModelPicker;
export const permissionModes:PermissionMode[]=["strict","ask","allow"];
export function PermissionPopup({current,close,closing}:{current:PermissionMode;close:()=>void;closing?:boolean}){
  return <PullUpTray className="ct-pop-perm" id="perm-pop" closing={closing} label="权限模式">
    <div className="pop-body perm-row">{permissionModes.map(mode=><button type="button" className="popover-row perm-option" aria-pressed={mode===current} onClick={()=>{send({type:"permission-mode",mode});close();}} key={mode}><Icon slot={`permModes.${mode}`} size={22}/><span>{permissionNames[mode]}</span></button>)}</div>
  </PullUpTray>;
}
