/**
 * 渲染冒烟（服务端渲染，不依赖 DOM）：
 * 目标不是验证交互，而是保证整棵组件树在「无 indexedDB / 无 ResizeObserver」的环境下
 * 也能完成一次渲染 —— 把 import 期异常、循环依赖、空态渲染崩溃挡在提交前。
 *
 * 注：zustand 5 在 SSR 下走 getServerSnapshot（= 初始状态），因此这里只断言空态，
 * 不做「注入文档后渲染」的断言（那需要 DOM 环境，本工程刻意不引入 jsdom）。
 */
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import AppShell from '../ui/AppShell';
import MapPage from '../ui/pages/MapPage';
import SequencePage from '../ui/pages/SequencePage';
import SettingsPage from '../ui/pages/SettingsPage';

describe('渲染冒烟', () => {
  it('外壳渲染出 5 个 Tab 与顶栏', () => {
    const html = renderToString(createElement(AppShell));
    for (const label of ['文件', '序列', '图谱', '工具', '设置']) {
      expect(html).toContain(label);
    }
  });

  it('无文档时序列页显示空态引导', () => {
    const html = renderToString(createElement(SequencePage));
    expect(html).toContain('还没有打开序列');
    expect(html).toContain('去导入文件');
  });

  it('无文档时图谱页显示空态引导', () => {
    const html = renderToString(createElement(MapPage));
    expect(html).toContain('没有可绘制的序列');
  });

  it('设置页渲染版本号（来自 package.json）', () => {
    const html = renderToString(createElement(SettingsPage));
    expect(html).toMatch(/0\.1\.0/);
  });
});
