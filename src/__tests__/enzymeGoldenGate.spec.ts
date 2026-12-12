import { beforeEach, describe, expect, it } from 'vitest';

import { enzymePassesFilter, isTypeIis } from '../core/enzymeFilter';
import { getEnzyme } from '../data/enzymes';
import { useEnzymeDisplayStore } from '../store/enzymeDisplayStore';
import {
  BUILTIN_GOLDEN_GATE_NAMES,
  goldenGateEnzymeNames,
  useEnzymeGoldenGateStore,
} from '../store/goldenGateStore';
import {
  enzymeFilterOptions,
  enzymeIsVisible,
  enzymeToFilterInput,
} from '../ui/map/enzymeDisplay';

/** 内置 9 个 Golden Gate 酶（显示名） */
const BUILTIN_DISPLAY_NAMES = [
  'BbsI',
  'BfuAI',
  'BsaI',
  'BsmBI',
  'BspQI',
  'BtgZI',
  'Esp3I',
  'PaqCI',
  'SapI',
];

const BASE_PREFS = {
  libs: ['all'] as const,
  filters: ['goldenGate'] as const,
  manualMode: false,
  manualSelected: [] as string[],
  custom: [] as string[],
  archived: [] as string[],
  priceMax: 20,
};

function visible(name: string, siteCount = 1): boolean {
  return enzymeIsVisible(name, getEnzyme(name), siteCount, BASE_PREFS);
}

describe('Golden Gate 筛选方案', () => {
  beforeEach(() => {
    useEnzymeDisplayStore.getState().reset();
    useEnzymeGoldenGateStore.getState().reset();
  });

  it('内置 9 个酶名与默认名单一致，且都是 IIS 型酶', () => {
    expect(BUILTIN_GOLDEN_GATE_NAMES).toHaveLength(9);
    expect([...BUILTIN_GOLDEN_GATE_NAMES].sort()).toEqual(
      BUILTIN_DISPLAY_NAMES.map((name) => name.toUpperCase()).sort(),
    );
    for (const name of BUILTIN_DISPLAY_NAMES) {
      const enzyme = getEnzyme(name);
      expect(enzyme, name).toBeDefined();
      expect(isTypeIis(enzymeToFilterInput(enzyme!)), name).toBe(true);
    }
  });

  it('默认只命中内置 9 个，其余酶不显示', () => {
    for (const name of BUILTIN_DISPLAY_NAMES) {
      expect(visible(name), name).toBe(true);
    }
    expect(visible('EcoRI')).toBe(false);
    expect(visible('FokI')).toBe(false);
    // 位点数不参与 Golden Gate 判定
    expect(visible('BsaI', 3)).toBe(true);
  });

  it('用户自定义后命中随之变化（删除 / 新增即时生效）', () => {
    const store = useEnzymeGoldenGateStore.getState();
    store.toggle('BsaI');
    expect(useEnzymeGoldenGateStore.getState().custom).not.toBeNull();
    expect(visible('BsaI')).toBe(false);
    expect(visible('BbsI')).toBe(true);

    useEnzymeGoldenGateStore.getState().toggle('FokI');
    expect(goldenGateEnzymeNames(useEnzymeGoldenGateStore.getState().custom)).toContain('FOKI');
    expect(visible('FokI')).toBe(true);
  });

  it('非 Golden Gate 的 IIS 酶不命中', () => {
    const fokI = getEnzyme('FokI');
    expect(fokI).toBeDefined();
    // FokI 是 type IIS（切口 GGATG 之外），但未被标记为 Golden Gate
    expect(isTypeIis(enzymeToFilterInput(fokI!))).toBe(true);
    expect(visible('FokI')).toBe(false);
    expect(
      enzymePassesFilter(enzymeToFilterInput(fokI!), 'goldenGate', 1),
    ).toBe(false);
    // 显式传入自定义名单时才命中
    expect(
      enzymePassesFilter(enzymeToFilterInput(fokI!), 'goldenGate', 1, 20, null, ['FOKI']),
    ).toBe(true);
  });

  it('筛选方案选项包含 Golden Gate，且是独立持久化值（不再并入 iis）', () => {
    const values = enzymeFilterOptions().map((option) => option.value);
    expect(values).toContain('goldenGate');
    expect(values).toContain('iis');

    useEnzymeDisplayStore.getState().setFilters(['goldenGate']);
    expect(useEnzymeDisplayStore.getState().filters).toEqual(['goldenGate']);
    useEnzymeDisplayStore.getState().toggleFilter('goldenGate');
    expect(useEnzymeDisplayStore.getState().filters).toEqual([]);
  });

  it('恢复默认回到内置 9 个', () => {
    useEnzymeGoldenGateStore.getState().toggle('BsaI');
    useEnzymeGoldenGateStore.getState().toggle('FokI');
    useEnzymeGoldenGateStore.getState().reset();
    expect(useEnzymeGoldenGateStore.getState().custom).toBeNull();
    expect(visible('BsaI')).toBe(true);
    expect(visible('FokI')).toBe(false);
  });
});
