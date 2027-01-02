import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { readAnyDocument } from '../io/docReader';

const enc = (text: string): Uint8Array => strToU8(text);

describe('通用文件读取（docReader）', () => {
  it('纯文本 / CSV 原样读出，不加提示', async () => {
    const result = await readAnyDocument('primers.csv', enc('名称,序列\npGM1190-F,ATGGCT'));
    expect(result.text).toContain('ATGGCT');
    expect(result.note).toBeUndefined();
  });

  it('docx 抽出段落与表格', async () => {
    const xml = `<w:document><w:body>
      <w:p><w:r><w:t>质粒构建记录</w:t></w:r></w:p>
      <w:tbl><w:tr>
        <w:tc><w:p><w:r><w:t>引物</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>ATGC</w:t></w:r></w:p></w:tc>
      </w:tr></w:tbl>
    </w:body></w:document>`;
    const bytes = zipSync({ 'word/document.xml': enc(xml) });
    const result = await readAnyDocument('记录.docx', bytes);
    expect(result.text).toContain('质粒构建记录');
    expect(result.text).toContain('| 引物 | ATGC |');
  });

  it('pptx 按页取文本', async () => {
    const slide = '<p:sld><a:t>第一页标题</a:t><a:t>ATGCGT</a:t></p:sld>';
    const bytes = zipSync({ 'ppt/slides/slide1.xml': enc(slide) });
    const result = await readAnyDocument('deck.pptx', bytes);
    expect(result.text).toContain('[第 1 页]');
    expect(result.text).toContain('ATGCGT');
  });

  it('xlsx 逐工作表转成文本', async () => {
    const XLSX = await import('xlsx');
    const book = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ['名称', '序列'],
      ['pGM1190-F', 'ATGGCT'],
    ]);
    XLSX.utils.book_append_sheet(book, sheet, '引物');
    const written = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const result = await readAnyDocument('primers.xlsx', new Uint8Array(written));
    expect(result.text).toContain('【工作表：引物】');
    expect(result.text).toContain('ATGGCT');
  });

  it('zip 列出条目并展开文本子文件', async () => {
    const bytes = zipSync({ 'reads/a.txt': enc('ATGCATGC'), 'bin/x.bin': new Uint8Array([0, 1]) });
    const result = await readAnyDocument('pack.zip', bytes);
    expect(result.text).toContain('压缩包「pack.zip」');
    expect(result.text).toContain('ATGCATGC');
  });

  it('读不出内容的二进制给提示而不是抛错', async () => {
    const result = await readAnyDocument('x.bin', new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]));
    expect(result.text).toBe('');
    expect(result.note).toBeDefined();
  });
});
