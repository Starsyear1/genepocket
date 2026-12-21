import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ALIGN_FILE, FASTA_FILE, entryText, isZipName, readZip } from '../core/zipRead';

const fasta = '>read_1\nACGTACGT\n';

describe('zipRead｜压缩包内序列文件读取', () => {
  it('读取普通条目并跳过目录、__MACOSX 与 ._ 文件', () => {
    const bytes = zipSync({
      'reads/': new Uint8Array(0),
      'reads/a.consensus.fasta': strToU8(fasta),
      '__MACOSX/reads/._a.consensus.fasta': strToU8('junk'),
      'reads/._b.ab1': strToU8('junk'),
      'reads/b.ab1': new Uint8Array([65, 66, 73, 70]),
    });
    const entries = readZip(bytes);
    expect(entries).not.toBeNull();
    expect(entries?.map((item) => item.name).sort()).toEqual([
      'reads/a.consensus.fasta',
      'reads/b.ab1',
    ]);
    expect(entryText(entries!.find((item) => item.name.endsWith('.fasta'))!)).toBe(fasta);
  });

  it('不是 ZIP 时返回 null', () => {
    expect(readZip(strToU8('>not a zip\nACGT'))).toBeNull();
  });

  it('扩展名判断', () => {
    expect(isZipName('results.zip')).toBe(true);
    expect(isZipName('results.ZIP')).toBe(true);
    expect(isZipName('results.fasta')).toBe(false);
    expect(ALIGN_FILE.test('x.ab1')).toBe(true);
    expect(ALIGN_FILE.test('x.consensus.fasta')).toBe(true);
    expect(FASTA_FILE.test('x.ab1')).toBe(false);
    expect(FASTA_FILE.test('notes.txt')).toBe(true);
  });
});
