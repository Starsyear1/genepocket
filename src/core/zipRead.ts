/**
 * ZIP 读取（导入测序 / 比对文件时用，免去用户手动解压）。
 *
 * 用 fflate 的同步解压：压缩包一般只有几 MB，同步解压耗时可以接受；
 * 跳过目录项、__MACOSX 与 ._ 开头的资源分叉文件。
 */
import { strFromU8, unzipSync } from 'fflate';

export interface ArchiveEntry {
  name: string;
  data: Uint8Array;
}

/** 常见测序 / 比对文件扩展名 */
export const ALIGN_FILE = /\.(fa|fasta|fna|fas|txt|ab1|abi|gb|gbk|gbff|genbank)$/i;

/** 多序列比对只接受 FASTA / 纯文本 */
export const FASTA_FILE = /\.(fa|fasta|fna|fas|txt)$/i;

export function isZipName(name: string): boolean {
  return /\.zip$/i.test(name);
}

/** 读取压缩包内所有普通文件；不是有效 ZIP 时返回 null */
export function readZip(bytes: Uint8Array): ArchiveEntry[] | null {
  try {
    const files = unzipSync(bytes, {
      filter: (file) =>
        file.name !== '' &&
        !file.name.endsWith('/') &&
        !/(^|\/)__MACOSX\//.test(file.name) &&
        !/(^|\/)\._/.test(file.name),
    });
    const entries = Object.entries(files).map(([name, data]) => ({ name, data }));
    return entries.length === 0 ? null : entries;
  } catch {
    return null;
  }
}

/** 压缩包内文件转文本 */
export function entryText(entry: ArchiveEntry): string {
  return strFromU8(entry.data);
}
