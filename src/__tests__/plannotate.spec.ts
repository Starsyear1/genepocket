import { describe, expect, it } from 'vitest';

import {
  checkPlannotateRow,
  decodePlannotateDownloadLink,
  evaluatePlannotateRow,
  includeStopCodon,
  isDuplicateOfExisting,
  isPlannotateRowPerfect,
  parsePlannotateCsv,
  plannotateRowNote,
  plannotateTypeToFeatureType,
  type PlannotateRow,
} from '../core/plannotate';
import { translate } from '../core/geneticCode';

function row(patch: Partial<PlannotateRow>): PlannotateRow {
  return {
    seqId: '',
    start: 0,
    end: 10,
    strand: 1,
    identity: null,
    coverage: null,
    database: '',
    name: '',
    genbankType: '',
    description: '',
    sequence: '',
    ...patch,
  };
}

const SAMPLE_CSV = `\uFEFFsseqid,start location,end location,strand,percent identity,full length of feature in db,length of found feature,percent match length,fragment,database,Feature,Type,Description,sequence
pET28a,0,588,1,99.66,589,589,100.0,False,featuredb,ori,rep_origin,"high-copy origin, ""ori""",AACCGGTT
pET28a,4382,4431,-1,100,49,49,100.0,False,featuredb,fd terminator,terminator,"central
terminator",TTTTAAAA
pET28a,bad,1,1,100,10,10,100,False,featuredb,Bad,bad,bad,ACGT
pET28a,10,20,?,100,10,10,100,False,featuredb,Bad strand,bad,bad,ACGT
pET28a,0,588,1,99.66,589,589,100.0,False,featuredb,ori,rep_origin,"high-copy origin, ""ori""",AACCGGTT
`;

describe('pLannotate CSV 解析', () => {
  it('解析 BOM / 引号 / 换行，并用 start + length 计算终点', () => {
    const result = parsePlannotateCsv(SAMPLE_CSV);
    expect(result.invalidHeader).toBe(false);
    expect(result.rows).toHaveLength(2);
    expect(result.skipped).toBe(3);

    expect(result.rows[0]).toMatchObject({
      start: 0,
      end: 589,
      strand: 1,
      database: 'featuredb',
      name: 'ori',
      genbankType: 'rep_origin',
      description: 'high-copy origin, "ori"',
      identity: 99.66,
      coverage: 100,
    });
    expect(result.rows[1]).toMatchObject({
      start: 4382,
      end: 4431,
      strand: -1,
      name: 'fd terminator',
      genbankType: 'terminator',
      description: 'central terminator',
    });
  });

  it('缺少必需列时报告表头无效', () => {
    expect(parsePlannotateCsv('foo,bar\n1,2').invalidHeader).toBe(true);
    expect(parsePlannotateCsv('').invalidHeader).toBe(true);
  });
});

describe('pLannotate 类型映射', () => {
  it('CDS 按名称细分抗性 / 标签，不误判物种名', () => {
    expect(plannotateTypeToFeatureType(row({ genbankType: 'CDS', name: 'ApmR' }))).toBe('resistance');
    expect(plannotateTypeToFeatureType(row({ genbankType: 'CDS', name: '6xHis' }))).toBe('tag');
    expect(plannotateTypeToFeatureType(row({ genbankType: 'CDS', name: 'EGFP' }))).toBe('cds');
    expect(
      plannotateTypeToFeatureType(row({ genbankType: 'CDS', name: 'Streptococcus pyogenes Cas9' })),
    ).toBe('cds');
    expect(plannotateTypeToFeatureType(row({ genbankType: 'CDS', name: 'lac repressor' }))).toBe('cds');
  });

  it('非 CDS 类型映射到对应特征类型', () => {
    expect(plannotateTypeToFeatureType(row({ genbankType: 'promoter' }))).toBe('promoter');
    expect(plannotateTypeToFeatureType(row({ genbankType: 'terminator' }))).toBe('terminator');
    expect(plannotateTypeToFeatureType(row({ genbankType: 'rep_origin' }))).toBe('ori');
    expect(plannotateTypeToFeatureType(row({ genbankType: 'oriT' }))).toBe('ori');
    expect(plannotateTypeToFeatureType(row({ genbankType: 'protein_bind' }))).toBe('misc');
    expect(plannotateTypeToFeatureType(row({ genbankType: 'primer_bind' }))).toBe('primer_bind');
    expect(plannotateTypeToFeatureType(row({ genbankType: 'RBS' }))).toBe('rbs');
    expect(plannotateTypeToFeatureType(row({ genbankType: 'polyA_signal' }))).toBe('polyA');
    expect(plannotateTypeToFeatureType(row({ genbankType: 'LTR' }))).toBe('ltr');
    expect(plannotateTypeToFeatureType(row({ genbankType: 'misc_feature' }))).toBe('misc');
  });
});

describe('pLannotate 序列核对', () => {
  const doc = 'AAGCTTTT';

  it('正链 / 反链序列均可 100% 通过', () => {
    const plus = evaluatePlannotateRow(
      row({ start: 0, end: 4, strand: 1, sequence: 'AAGC' }),
      doc,
      'linear',
    );
    expect(plus).toMatchObject({ status: 'ok', exact: true, kind: 'dna', difference: 0 });
    const minus = evaluatePlannotateRow(
      row({ start: 0, end: 4, strand: -1, sequence: 'GCTT' }),
      doc,
      'linear',
    );
    expect(minus).toMatchObject({ status: 'ok', exact: true, kind: 'dna', difference: 0 });
  });

  it('序列不一致返回 mismatch，空序列按位置放行但不自动勾选', () => {
    const bad = evaluatePlannotateRow(row({ start: 0, end: 4, sequence: 'AAAA' }), doc, 'linear');
    expect(bad.status).toBe('mismatch');
    expect(bad.exact).toBe(false);
    const empty = evaluatePlannotateRow(row({ start: 0, end: 4, sequence: '' }), doc, 'linear');
    expect(empty).toMatchObject({ status: 'ok', exact: false, difference: null });
  });

  it('带 gap 的比对序列不做逐位核对，且不自动勾选', () => {
    const check = evaluatePlannotateRow(row({ start: 0, end: 4, sequence: 'AA-C' }), doc, 'linear');
    expect(check.status).toBe('ok');
    expect(check.exact).toBe(false);
  });

  it('同长度允许 ≤5% 差异；超过 5% 判 mismatch', () => {
    const longDoc = 'ACGT'.repeat(50);
    const exact = longDoc.slice(0, 100);
    const oneMismatch = exact.slice(0, 99) + (exact[99] === 'A' ? 'C' : 'A');
    const ok = evaluatePlannotateRow(
      row({ start: 0, end: 100, sequence: oneMismatch }),
      longDoc,
      'linear',
    );
    expect(ok.status).toBe('ok');
    expect(ok.exact).toBe(false);
    expect(ok.difference).toBeCloseTo(0.01, 5);

    const sixMismatch = 'A'.repeat(100);
    const bad = evaluatePlannotateRow(
      row({ start: 0, end: 100, sequence: sixMismatch }),
      longDoc,
      'linear',
    );
    expect(bad.status).toBe('mismatch');
  });

  it('氨基酸序列优先按六框翻译比对，100% 一致才算 exact', () => {
    const dna = `ATG${'GCT'.repeat(30)}TAA`;
    const protein = translate(dna, 0);
    const exact = evaluatePlannotateRow(
      row({ start: 0, end: dna.length, sequence: protein }),
      dna,
      'linear',
    );
    expect(exact).toMatchObject({ status: 'ok', exact: true, kind: 'protein', difference: 0 });

    const mutated = `${protein.slice(0, 5)}W${protein.slice(6)}`;
    const near = evaluatePlannotateRow(
      row({ start: 0, end: dna.length, sequence: mutated }),
      dna,
      'linear',
    );
    expect(near.status).toBe('ok');
    expect(near.exact).toBe(false);
    expect(near.kind).toBe('protein');
  });

  it('线性越界跳过，环状允许跨原点', () => {
    expect(checkPlannotateRow(row({ start: 0, end: 10 }), doc, 'linear')).toBe('outside');
    expect(checkPlannotateRow(row({ start: 0, end: 10, sequence: 'AAGCTTTTAA' }), doc, 'circular')).toBe(
      'ok',
    );
    expect(checkPlannotateRow(row({ start: 9, end: 10 }), doc, 'circular')).toBe('outside');
  });
});

describe('pLannotate 默认勾选', () => {
  const exactCheck = { status: 'ok' as const, exact: true, kind: 'dna' as const, difference: 0 };

  it('序列 100% 且 identity / match length 均为 100% 才自动勾选', () => {
    expect(isPlannotateRowPerfect(row({ identity: 100, coverage: 100 }), exactCheck)).toBe(true);
    expect(isPlannotateRowPerfect(row({ identity: 99.66, coverage: 100 }), exactCheck)).toBe(false);
    expect(isPlannotateRowPerfect(row({ identity: 100, coverage: 90 }), exactCheck)).toBe(false);
    expect(
      isPlannotateRowPerfect(row({ identity: 100, coverage: 100 }), { ...exactCheck, exact: false }),
    ).toBe(false);
  });
});

describe('pLannotate 导入辅助', () => {
  it('同名且高度重叠视为已存在', () => {
    const features = [{ name: 'ori', start: 0, end: 100 }];
    expect(
      isDuplicateOfExisting(row({ name: 'ORI', start: 20, end: 80 }), features),
    ).toBe(true);
    expect(
      isDuplicateOfExisting(row({ name: 'ori', start: 95, end: 200 }), features),
    ).toBe(false);
    expect(
      isDuplicateOfExisting(row({ name: 'other', start: 0, end: 100 }), features),
    ).toBe(false);
  });

  it('注释说明包含描述与一致性指标', () => {
    const note = plannotateRowNote(
      row({ description: 'origin of replication', database: 'featuredb', identity: 99.66, coverage: 100 }),
    );
    expect(note).toContain('origin of replication');
    expect(note).toContain('featuredb');
    expect(note).toContain('99.66% identity');
    expect(note).toContain('100% match length');
  });
});

describe('终止密码子纳入注释区间', () => {
  it('正链把紧随其后的终止密码子纳入', () => {
    // GGGGGG ATG GCT TGA ...
    const seq = `GGGGGGATGGCTTGA${'A'.repeat(6)}`;
    expect(includeStopCodon(6, 12, 1, seq)).toEqual({ start: 6, end: 15 });
    expect(includeStopCodon(6, 9, 1, seq)).toEqual({ start: 6, end: 9 });
  });

  it('负链把左侧的终止密码子纳入', () => {
    // 左侧 TCA 的反向互补是 TGA（终止）
    const seq = `GGGGGGTCAAAACCCGGG`;
    expect(includeStopCodon(9, 15, -1, seq)).toEqual({ start: 6, end: 15 });
  });

  it('外侧不是终止密码子时保持不变', () => {
    const seq = `GGGGGGATGGCT${'A'.repeat(10)}`;
    expect(includeStopCodon(6, 12, 1, seq)).toEqual({ start: 6, end: 12 });
    expect(includeStopCodon(3, 9, -1, seq)).toEqual({ start: 3, end: 9 });
  });
});

describe('pLannotate 下载链接解码', () => {
  it('解码 base64 data: 链接', () => {
    const csv = 'Feature,Type\n10xHis,CDS\n';
    const link = `data:text/plain;base64,${btoa(csv)}`;
    expect(decodePlannotateDownloadLink(link)).toBe(csv);
  });

  it('解码百分号编码的明文 data: 链接，并忽略换行', () => {
    const csv = 'Feature,Type\nT7 promoter,promoter\n';
    const link = `data:text/plain,${encodeURIComponent(csv)}`;
    expect(decodePlannotateDownloadLink(link.replace(',', ',\n'))).toBe(csv);
  });

  it('非 data: 链接返回 null', () => {
    expect(decodePlannotateDownloadLink('https://example.com/a.csv')).toBeNull();
    expect(decodePlannotateDownloadLink('blob:https://plannotate.barricklab.org/abc')).toBeNull();
    expect(decodePlannotateDownloadLink('not a link')).toBeNull();
  });

  it('容忍缺失的 = 填充与链接中的换行', () => {
    const csv = 'Feature,Type\n10xHis,CDS\n';
    const base64 = btoa(csv);
    const unpadded = base64.replace(/=+$/, '');
    expect(decodePlannotateDownloadLink(`data:text/plain;base64,${unpadded}`)).toBe(csv);
    expect(decodePlannotateDownloadLink(`data:text/plain;base64,\n${base64.slice(0, 8)}\n${base64.slice(8)}`)).toBe(csv);
  });

  it('链接被截断或内容不是 CSV 时返回 null', () => {
    const csv = 'Feature,Type\n10xHis,CDS\n';
    const link = `data:text/plain;base64,${btoa(csv)}`;
    expect(decodePlannotateDownloadLink(link.slice(0, link.length - 3))).toBeNull();
    expect(decodePlannotateDownloadLink(`data:text/plain;base64,${btoa('abc')}`)).toBeNull();
  });
});
