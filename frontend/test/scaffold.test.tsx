import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,test} from "vitest";
import {App} from "../src/App";
import {ThemeGrid} from "../src/components/overlays/ThemeGrid";
import {themeEngine} from "../src/theme/themeEngine";

afterEach(cleanup);
test("renders the token screen before authentication",()=>{
  render(<App/>);expect(screen.getByLabelText("访问令牌")).toBeTruthy();
});
test("theme tile activates on ordinary click (separate from swipe)",()=>{
  themeEngine.register({id:"probe",name:"测试主题",tokens:{dark:{"--accent":"rebeccapurple"}}});
  render(<ThemeGrid/>);
  const tile=screen.getByRole("button",{name:"测试主题"});
  fireEvent.click(tile);
  expect(themeEngine.getActive().id).toBe("probe");
  expect(tile.getAttribute("aria-pressed")).toBe("true");
});
