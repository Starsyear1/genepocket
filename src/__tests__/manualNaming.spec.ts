import { describe, expect, it } from 'vitest';

import {
  isManualFileName,
  manualFileName,
  manualNameKey,
} from '../core/manualNaming';

describe('manualNaming', () => {
  it('同一酶的不同产品形态使用不同文件名', () => {
    expect(manualFileName('EcoRI', 'Yugong', 'LightNing')).toBe(
      'EcoRI-愚公生物-LightNing-说明书.pdf',
    );
    expect(manualFileName('EcoRI', 'Yugong', 'ADCF')).toBe(
      'EcoRI-愚公生物-ADCF-说明书.pdf',
    );
  });

  it('去掉系统自动追加的 (1)(2) 与说明书后缀后仍能匹配', () => {
    expect(manualNameKey('EcoRI-愚公生物-LightNing-说明书 (1).pdf')).toBe(
      'ecori-愚公生物-lightning',
    );
    expect(manualNameKey('EcoRI-愚公生物-ADCF（2）.pdf')).toBe('ecori-愚公生物-adcf');
  });

  it('按酶 / 供应商 / 形态判断是否为目标说明书', () => {
    expect(isManualFileName('EcoRI-愚公生物-LightNing-说明书.pdf', 'EcoRI', 'Yugong', 'LightNing')).toBe(
      true,
    );
    expect(isManualFileName('EcoRI-愚公生物-LightNing (3).pdf', 'EcoRI', 'Yugong', 'ADCF')).toBe(
      false,
    );
    expect(isManualFileName('BamHI-愚公生物-ADCF.pdf', 'EcoRI')).toBe(false);
  });
});
