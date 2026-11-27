/**
 * i18n 用法守卫（P1 回归）：
 * 字典里含 `{{占位符}}` 的 key，任何 `t('key')`（不带参数）的调用点都会把 `{{range}}`
 * 原样泄露到界面上（真实缺陷：引物页底部显示「区间 {{range}} 1」）。
 *
 * 这里直接扫源码，保证这类调用点为零；新增文案时不必靠人眼 review。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = join(process.cwd(), 'src');

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (full.includes('__tests__')) {
        continue;
      }
      walk(full, out);
      continue;
    }
    if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

/** 从 zh.ts 里解析出「value 含 {{...}}」的 key */
function placeholderKeys(): Set<string> {
  const text = readFileSync(join(SRC, 'i18n', 'zh.ts'), 'utf8');
  const keys = new Set<string>();
  const re = /^ {2}'([^']+)':\s*'((?:[^'\\]|\\.)*)'/gm;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match[2].includes('{{')) {
      keys.add(match[1]);
    }
  }
  return keys;
}

describe('i18n 调用点', () => {
  it('没有「带占位符的 key 却不传参数」的调用点', () => {
    const needsParam = placeholderKeys();
    expect(needsParam.size).toBeGreaterThan(5);

    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const text = readFileSync(file, 'utf8');
      const re = /\bt\('([^']+)'\)/g;
      let match: RegExpExecArray | null;
      while ((match = re.exec(text)) !== null) {
        if (needsParam.has(match[1])) {
          const line = text.slice(0, match.index).split('\n').length;
          offenders.push(`${file.replace(SRC, 'src')}:${line} → ${match[1]}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('t( ) 调用的 key 都存在于字典里（防拼错）', () => {
    const text = readFileSync(join(SRC, 'i18n', 'zh.ts'), 'utf8');
    const allKeys = new Set<string>();
    const keyRe = /^ {2}'([^']+)':/gm;
    let keyMatch: RegExpExecArray | null;
    while ((keyMatch = keyRe.exec(text)) !== null) {
      allKeys.add(keyMatch[1]);
    }

    const missing: string[] = [];
    for (const file of walk(SRC)) {
      const content = readFileSync(file, 'utf8');
      const re = /\bt\('([a-zA-Z][\w.]*)'/g;
      let match: RegExpExecArray | null;
      while ((match = re.exec(content)) !== null) {
        const key = match[1];
        // 模板前缀（如 `err.parse.${code}` / `feat.type.${t}`）跳过
        if (key.endsWith('.')) {
          continue;
        }
        if (!allKeys.has(key) && !content.includes(`t('${key}.'`)) {
          const line = content.slice(0, match.index).split('\n').length;
          missing.push(`${file.replace(SRC, 'src')}:${line} → ${key}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
