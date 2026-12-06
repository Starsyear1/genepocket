/**
 * 内置文档（Markdown 原文 → 打包进 JS，离线可读）。
 *
 * 源文件仍放在项目根目录 / docs，改文案后重新构建即可，不需要在两处维护。
 */
import usageMd from '../../docs/USAGE.md?raw';

/** 使用说明（docs/USAGE.md） */
export const USAGE_MD: string = usageMd;
