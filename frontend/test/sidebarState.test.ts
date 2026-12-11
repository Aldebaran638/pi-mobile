// 侧栏状态回归：桌面端折叠是用户偏好（切路由必须保留），移动端抽屉是临时状态（切路由关闭）。
import {afterEach,expect,test,vi} from "vitest";

vi.mock("../src/transport/wsClient",()=>({createWsClient:()=>({send:vi.fn(()=>true),connect:vi.fn()})}));
vi.mock("../src/transport/apiClient",()=>({createApi:()=>({})}));
vi.mock("../src/transport/androidBridge",()=>({reportViewing:vi.fn()}));

const {useNavigationStore}=await import("../src/store/stores");
const {navigate}=await import("../src/store/runtime");

afterEach(()=>{localStorage.clear();useNavigationStore.setState({desktopSidebarCollapsed:false,mobileDrawerOpen:false});});

test("桌面端折叠侧栏在路由切换后保持收起",()=>{
  useNavigationStore.setState({desktopSidebarCollapsed:true,mobileDrawerOpen:true});
  navigate({screen:"sessions",cwd:"/repo"});
  expect(useNavigationStore.getState().desktopSidebarCollapsed).toBe(true);
  expect(useNavigationStore.getState().mobileDrawerOpen).toBe(false);
});