/**
 * GenePad 外壳的浮层总线（由 team lead 维护，其他模块只调用、不要修改本文件）。
 *
 * 目的：把「顶部 ⋯ / 长按选区 / 行内酶名 / 图谱 chips」等
 * 分散在不同页面里的触发点，统一接到一个浮层渲染器上，避免并行改造
 * 争抢同一个页面文件或 uiStore。
 *
 * 注：按用户 2026-11-15 修订，CRISPR / 电泳 / 上色 / BLAST 四个增强功能
 * 已取消，对应浮层 id 与实现一并移除，此处不再保留。
 *
 * 浮层全部用 viewport 坐标 + position:fixed 定位，因此不依赖页面 DOM 层级。
 */
import { create } from 'zustand';

import type { Range } from '../types';

export type GpOverlayId =
  | null
  | 'more' // 顶部 ⋯：文件 / 编辑 / 注释 菜单
  | 'context' // 长按选区浮动菜单
  | 'enzyme' // 内切酶详情（全屏弹窗）
  | 'enzymeQuick' // 单击酶名的就近信息卡（酶名 / 位点数 / 识别序列 / 详情入口）
  | 'enzymeSettings' // 酶切显示设置（GenePad 式：酶池 / 筛选方案 / 添加酶 / 区域开关）
  | 'primerEditor' // 手动添加 / 评估引物
  | 'featureEditor' // 添加标注
  | 'replace' // 替换选区
  | 'insert' // 插入碱基
  | 'history' // 撤销 / 重做 历史
  | 'properties' // 文档属性
  | 'annotations' // 标注表
  | 'primers' // 引物表
  | 'settings' // 显示 / 应用设置
  | 'goto'; // 跳转到坐标

export interface GpEnzymeSiteRef {
  /** 0-based 含 */
  start: number;
  /** 0-based 不含 */
  end: number;
  strand: 1 | -1;
}

export interface GpOverlayPayload {
  /** viewport 坐标，浮动菜单 / 信息泡定位用 */
  anchor?: { x: number; y: number } | null;
  /** 触发该浮层的选区 */
  range?: Range | null;
  /** 酶名（'enzyme' / 酶位点点击时用） */
  enzymeName?: string | null;
  /** 具体位点（用于酶详情显示 Position / Top cut / Bottom cut） */
  enzymeSite?: GpEnzymeSiteRef | null;
  /** 通用标题覆盖 */
  title?: string;
  /** 已有特征 id：featureEditor 打开时载入该特征进入编辑模式（null/缺省 = 新建） */
  featureId?: string | null;
  /** 引物 id：primers 引物表打开时直接展示该引物详情（长按引物进入） */
  primerId?: string | null;
}

export interface GpOverlayState {
  id: GpOverlayId;
  payload: GpOverlayPayload;
  open: (id: Exclude<GpOverlayId, null>, payload?: GpOverlayPayload) => void;
  close: () => void;
}

export const useGpOverlayStore = create<GpOverlayState>()((set) => ({
  id: null,
  payload: {},
  open: (id, payload = {}) => set({ id, payload }),
  close: () => set({ id: null, payload: {} }),
}));
