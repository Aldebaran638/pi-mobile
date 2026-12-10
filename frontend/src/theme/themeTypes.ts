export type Tone="light"|"dark";
export type MotionState="space"|"loading"|"thinking"|"tool";
export type MotionFrame={sx:number;sy:number;rot:number;lw:number;spark:number};
export type Preset="slider"|"chip"|"vernier"|"bars"|"arc"|"hex";
export type WidgetContext={container:HTMLElement;levels:string[];initialIndex:number;colors:string[];icons:string[];onPreview:(index:number)=>void;onCommit:(index:number)=>void;onCancel:()=>void};
export type ThinkWidget=Preset|{type:"custom";render:(ctx:WidgetContext)=>void|(()=>void)};
export interface ThemePlugin {
  id:string;name:string;swatch?:string;css?:string;
  tokens?:Partial<Record<Tone|"common",Record<string,string>>>;
  icons?:{
    tool?:Record<string,string>;file?:Record<string,string>;models?:Record<string,string>;ui?:Record<string,string>;
    pi?:string;thinking?:string;refresh?:string;compact?:string;steer?:string;queue?:string;send?:string;stop?:string;terminal?:string;perm?:string;model?:string;
    bang?:Record<string,string>;permModes?:Record<string,string>;effort?:string[];effortColors?:string[];effortWidths?:number[];
  };
  animations?:Record<string,string>;
  piMotion?:{damp?:number;states?:Partial<Record<MotionState,(time:number,value:MotionFrame)=>Partial<MotionFrame>>>;onClick?:(current:MotionFrame,state:MotionState)=>Partial<MotionFrame>};
  widgets?:{thinkSelector?:ThinkWidget};
}
