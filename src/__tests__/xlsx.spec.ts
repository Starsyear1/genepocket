import { describe, expect, it } from 'vitest';

import { buildXlsx } from '../core/xlsx';

describe('buildXlsx', () => {
  it('生成带本地文件头的 ZIP，并写入工作表 XML', () => {
    const bytes = buildXlsx({
      name: '密码子',
      rows: [
        ['序号', '密码子'],
        [1, 'ATG'],
      ],
      colWidths: [6, 10],
    });

    // ZIP local file header
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);

    // store 方式，XML 以 UTF-8 明文可见
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('xl/worksheets/sheet1.xml');
    expect(text).toContain('<sheet name="密码子"');
    expect(text).toContain('<t xml:space="preserve">密码子</t>');
    expect(text).toContain('<row r="2"><c r="A2"><v>1</v></c>');
    expect(text).toContain('<col min="1" max="1" width="6" customWidth="1"/>');
  });
});
