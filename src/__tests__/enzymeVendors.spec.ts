/**
 * 供应商数据（GenePad 内置） + 粘贴解析。
 */
import { describe, expect, it } from 'vitest';

import { parseEnzymePage } from '../core/enzymePageParser';
import {
  defaultVendor,
  hasVendorData,
  vendorProductsFor,
  vendorReactionPrices,
} from '../data/enzymeVendors';

const ABA_TEXT = `
NEB Logo
Home discontinued AbaSI
AbaSI Gray property icon for rCutSmart Gray property icon for cloned at NEB recombinant
Catalog # R0665 was discontinued on 九月 15, 2023
NEB restriction endonuclease that recognizes 5-glucosylhydroxymethylcytosine (5ghmC)
限制性内切酶酶切位点：CNNNNNNNNNNN/NNNNNNNNNNG
识别序列：x 为 ghmC、hmC、mC 或 C
反应条件
1X rCutSmart™ 缓冲液
Supplement with 1 mM DTT
Incubate at 25°C
在不同缓冲液中的活性
NEBuffer™ r1.1: 25%
NEBuffer™ r2.1: 50%
NEBuffer™ r3.1: 50%
rCutSmart™ 缓冲液: 100%
热失活
65°C for 20 minutes
甲基化敏感性
dam 甲基化: Not Sensitive
dcm 甲基化: Not Sensitive
CpG甲基化: Not Sensitive
产品类别: 已停产产品（<3年）
https://www.neb.cn/zh-cn/products/r0665-abasi
`;

describe('内置供应商数据', () => {
  it('EcoRI 有 NEB 产品记录', () => {
    const products = vendorProductsFor('EcoRI', 'NEB');
    expect(products.length).toBeGreaterThan(0);
    expect(products[0].catalogNumber.length).toBeGreaterThan(0);
  });

  it('Bsp120I 内置 Thermo 记录（截图同款）', () => {
    const products = vendorProductsFor('Bsp120I', 'Thermo');
    expect(products.length).toBe(2);
    expect(products.map((p) => p.productType)).toContain('FastDigest');
    expect(defaultVendor('Bsp120I')).toBe('Thermo');
  });

  it('Thermo FastDigest 单次反应价格按 1 μL/反应折算', () => {
    const fastDigest = vendorProductsFor('PvuII', 'Thermo').find(
      (p) => p.productType === 'FastDigest',
    );
    expect(fastDigest?.catalogNumber).toBe('FD0634');
    expect(fastDigest?.spec).toBe('400 μL');
    expect(fastDigest?.pricePerReaction).toBe('¥1.86/反应');
  });

  it('BsaI 可匹配变体 BsaI-HFv2', () => {
    expect(vendorProductsFor('BsaI', 'NEB').length).toBeGreaterThan(0);
  });

  it('AbaSI 为停产酶，无内置产品数据', () => {
    expect(hasVendorData('AbaSI')).toBe(false);
  });

  it('愚公生物有产品记录与说明书 PDF', () => {
    const products = vendorProductsFor('AatII', 'Yugong');
    expect(products.length).toBeGreaterThan(0);
    expect(products[0].catalogNumber).toContain('EG');
    expect(products[0].pdfUrl).toContain('.pdf');
  });

  it('愚公规格按 rxns 折算 μL 与单次反应价格', () => {
    const product = vendorProductsFor('AatII', 'Yugong')[0];
    expect(product.spec).toBe('30 rxns（30 μL）');
    expect(product.pricePerReaction).toBe('¥8.00/反应');
  });

  it('愚公 U 规格按酶浓度折算反应数（XmnI 不应把整管价当成单次价）', () => {
    const product = vendorProductsFor('XmnI', 'Yugong')[0];
    expect(product.spec).toBe('500 U（50 rxns）');
    expect(product.catalogPrice).toBe('￥240');
    expect(product.pricePerReaction).toBe('¥4.80/反应');
  });

  it('愚公 EcoRI 含 ADCF 版本，按 20 U/μL 折算单次反应价', () => {
    const adcf = vendorProductsFor('EcoRI', 'Yugong').find(
      (product) => product.productType === 'ADCF',
    );
    expect(adcf?.catalogNumber).toBe('EG22504S');
    expect(adcf?.spec).toBe('5000 U（250 rxns）');
    expect(adcf?.pricePerReaction).toBe('¥3.00/反应');
  });

  it('各供应商最低单次反应价按价格升序，且不含空价格品牌', () => {
    const prices = vendorReactionPrices('AatII');
    expect(prices.length).toBeGreaterThan(0);
    for (let i = 1; i < prices.length; i += 1) {
      expect(prices[i].price).toBeGreaterThanOrEqual(prices[i - 1].price);
    }
    expect(prices.every((item) => item.price > 0)).toBe(true);
    // Takara 该酶无价格数据，不应出现
    expect(prices.some((item) => item.vendor === 'Takara')).toBe(false);
  });
});

describe('供应商页面粘贴解析', () => {
  const parsed = parseEnzymePage(ABA_TEXT);

  it('识别供应商与停产状态', () => {
    expect(parsed.supplier).toBe('NEB');
    expect(parsed.discontinued).toBe(true);
    expect(parsed.discontinuedDate).toContain('2023');
  });

  it('解析货号 / 识别位点 / 温度 / 热失活', () => {
    expect(parsed.catalog).toBe('R0665');
    expect(parsed.recognition).toBe('CNNNNNNNNNNN/NNNNNNNNNNG');
    expect(parsed.reactionTemp).toBe('25°C');
    expect(parsed.inactivation).toContain('65°C');
    expect(parsed.inactivation).toContain('20');
  });

  it('解析 Buffer 活性与甲基化', () => {
    expect(parsed.buffers.map((b) => `${b.name}:${b.activity}`)).toEqual(
      expect.arrayContaining(['NEBuffer™ r1.1:25%', 'rCutSmart™ 缓冲液:100%']),
    );
    expect(parsed.methylation.dam).toBe('Not Sensitive');
    expect(parsed.methylation.dcm).toBe('Not Sensitive');
    expect(parsed.methylation.cpg).toBe('Not Sensitive');
  });

  it('提取产品页 URL', () => {
    expect(parsed.urls.some((url) => url.includes('neb.cn'))).toBe(true);
  });
});
