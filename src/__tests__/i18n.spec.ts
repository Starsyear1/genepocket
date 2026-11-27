import { describe, expect, it } from 'vitest';

import { DICTS, getLanguage, interpolate, keysOf, setLanguage, t } from '../i18n';

describe('i18n', () => {
  it('zh 与 en 的 key 集合完全一致（缺 key 即失败）', () => {
    expect(keysOf('en')).toEqual(keysOf('zh'));
  });

  it('key 数量达标（批次 1 覆盖约 150 条）', () => {
    expect(keysOf('zh').length).toBeGreaterThanOrEqual(150);
  });

  it('同一 key 在中英下返回不同文案', () => {
    setLanguage('zh');
    expect(t('nav.seq')).toBe('序列');
    setLanguage('en');
    expect(t('nav.seq')).toBe('Sequence');
    setLanguage('zh');
  });

  it('setLanguage / getLanguage 生效', () => {
    setLanguage('en');
    expect(getLanguage()).toBe('en');
    setLanguage('zh');
    expect(getLanguage()).toBe('zh');
  });

  it('interpolate 替换 {{name}}', () => {
    expect(interpolate('{{n}} bp', { n: 4732 })).toBe('4732 bp');
    expect(interpolate('{{a}}-{{b}}', { a: 'x', b: 2 })).toBe('x-2');
    expect(interpolate('no params')).toBe('no params');
    // 未知占位符原样保留
    expect(interpolate('{{missing}}', { n: 1 })).toBe('{{missing}}');
  });

  it('带参数取文案', () => {
    setLanguage('zh');
    expect(t('seq.length', { value: '4,732 bp' })).toBe('长度 4,732 bp');
    setLanguage('en');
    expect(t('map.moreLabels', { n: 3 })).toBe('+3');
    setLanguage('zh');
  });

  it('缺失 key 返回 key 本身', () => {
    expect(t('does.not.exist')).toBe('does.not.exist');
  });

  it('两套字典都没有空值', () => {
    for (const lang of ['zh', 'en'] as const) {
      const dict = DICTS[lang] as Record<string, string>;
      for (const [key, value] of Object.entries(dict)) {
        expect(value.length, `${lang}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('英文文案里不残留中文字符（防中英混排）', () => {
    const dict = DICTS.en as Record<string, string>;
    for (const [key, value] of Object.entries(dict)) {
      expect(/[\u4e00-\u9fff]/.test(value), `en:${key}`).toBe(false);
    }
  });
});
