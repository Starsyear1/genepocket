/**
 * 极简 i18n（不引入 i18next，ARCHITECTURE §12.3）。
 *
 * - 缺 key：返回 key 本身并 console.warn（开发期 i18n.spec.ts 会断言 zh/en key 集合一致，
 *   因此缺 key 不可能进生产）；
 * - 插值：`{{name}}`；
 * - 数字格式化统一走 `core/format.ts` 后再传入，字典里不做计算。
 */
import type { Language } from '../types';
import { en } from './en';
import { zh, type Dict, type I18nKey } from './zh';

export type { Dict, I18nKey };

export const DICTS: Readonly<Record<Language, Dict>> = { zh, en };

let currentLanguage: Language = 'zh';

/** 切换语言（同步生效，无需重载） */
export function setLanguage(lang: Language): void {
  currentLanguage = lang === 'en' ? 'en' : 'zh';
}

/** 当前语言 */
export function getLanguage(): Language {
  return currentLanguage;
}

/** `'{{n}} bp'` + `{n: 4732}` → `'4732 bp'` */
export function interpolate(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (params === undefined) {
    return template;
  }
  return template.replace(/\{\{(\w+)\}\}/g, (whole, key: string) => {
    const value = params[key];
    return value === undefined ? whole : String(value);
  });
}

/**
 * 取文案。key 不存在时返回 key 本身并 warn —— 让 UI 至少不出现空白。
 */
export function t(key: I18nKey | string, params?: Record<string, string | number>): string {
  const dict = DICTS[currentLanguage] as Record<string, string>;
  const template = dict[key];
  if (template === undefined) {
    console.warn(`[gp:i18n] missing key: ${key}`);
    return key;
  }
  return interpolate(template, params);
}

/** 字典 key 集合（单测断言 zh/en 一致用） */
export function keysOf(lang: Language): string[] {
  return Object.keys(DICTS[lang]).sort();
}
