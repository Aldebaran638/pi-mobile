// 受控逃生舱：只包全 App 出现一次的特殊可视化（热力图、任务依赖流程图）。
// 壳锁死边框、标题栏、内边距、直角化与防溢出；registryId 必须在 uiArchitecture.test.ts 的
// APPROVED_CUSTOM_MODULES 里登记，没登记会被门禁拦下。禁止拿它包整页或替代顶栏/侧栏/弹窗。
import type {ReactNode} from "react";
import "./atoms.css";

export function CustomModule({registryId, title, subtitle, action, children}:{
  registryId: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}){
  return <section className="surface ui-custom-module" data-custom-module={registryId}>
    <header className="ui-custom-head">
      <div className="ui-custom-titles">
        <h3 className="ui-custom-title">{title}</h3>
        {subtitle && <p className="ui-custom-sub">{subtitle}</p>}
      </div>
      {action && <div className="ui-custom-action">{action}</div>}
    </header>
    <div className="ui-custom-body">{children}</div>
  </section>;
}
