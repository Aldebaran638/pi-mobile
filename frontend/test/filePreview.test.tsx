import {render,fireEvent,cleanup} from '@testing-library/react';
import {afterEach,expect,test,vi} from 'vitest';
import {MarkdownView} from '../src/components/common/MarkdownView';
import {ImageLightbox} from '../src/components/overlays/ImageLightbox';
vi.mock('../src/store/runtime',()=>({api:{fileUrl:(path:string)=>path,fileStatus:(src:string)=>fetch(src)}}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
test('图片按路径内联展示，不下发下载行；切图与保存都在灯箱',()=>{
  const view=render(<><MarkdownView sessionFile="a" source="[截图](file:/tmp/a%20b.PNG) ![图二](file:/tmp/c.webp) [报告](file:/tmp/a.pdf)"/><ImageLightbox/></>);
  expect(view.container.querySelectorAll('.md a[download]')).toHaveLength(1);
  expect(view.container.querySelectorAll('.md img')).toHaveLength(2);
  expect(view.container.querySelector('.media-preview .file-dl')).toBeNull();
  fireEvent.click(view.getByAltText('截图'));
  fireEvent.click(view.getByLabelText('下一张'));
  expect(view.container.querySelector('.lightbox img')?.getAttribute('src')).toBe('/tmp/c.webp');
  expect(view.container.querySelector('.lightbox a[download]')?.getAttribute('download')).toBe('');
  fireEvent.click(view.getByLabelText('关闭图片'));
});
test('缺失图片可以重试',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(null,{status:404})));
  const view=render(<MarkdownView sessionFile="a" source="[图](file:/tmp/a.png)"/>);
  fireEvent.error(view.getByAltText('图'));
  fireEvent.click(await view.findByText(/文件不存在/));
  expect(view.getByAltText('图')).toBeTruthy();
});
