/**
 * 内置文档（Markdown 原文 → 打包进 JS，离线可读）。
 *
 * 源文件仍放在项目根目录 / docs，改文案后重新构建即可，不需要在两处维护。
 * 中文为主：CHANGELOG.md 与 docs/USAGE.md；英文版为 docs/en/CHANGELOG.md 与 docs/USAGE.en.md。
 */
import changelogMd from '../../CHANGELOG.md?raw';
import changelogEnMd from '../../docs/en/CHANGELOG.md?raw';
import usageMd from '../../docs/USAGE.md?raw';
import usageEnMd from '../../docs/USAGE.en.md?raw';

/** 更新日志中文版（CHANGELOG.md，最新版本在最上面） */
export const CHANGELOG_MD: string = changelogMd;

/** 更新日志英文版（docs/en/CHANGELOG.md） */
export const CHANGELOG_EN_MD: string = changelogEnMd;

/** 使用说明（docs/USAGE.md） */
export const USAGE_MD: string = usageMd;

/** 使用说明英文版 */
export const USAGE_EN_MD: string = usageEnMd;

/**
 * 从更新日志里取出指定版本号的段落（`## 2.4.4` 到下一个 `##` 之前）。
 * 英文界面用它替换 GitHub Release 的中文正文，保证更新说明不含中文。
 */
export function changelogSections(markdown: string, versions: readonly string[]): string {
  const wanted = new Set(versions);
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let keep = false;
  for (const line of lines) {
    const match = /^##\s+v?(\d+\.\d+\.\d+)\s*$/.exec(line.trim());
    if (match !== null) {
      keep = wanted.has(match[1]);
    }
    if (keep) {
      out.push(line);
    }
  }
  return out.join('\n').trim();
}
