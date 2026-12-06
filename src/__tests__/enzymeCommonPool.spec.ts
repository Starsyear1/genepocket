import { beforeEach, describe, expect, it } from 'vitest';

import { getEnzyme } from '../data/enzymes';
import { BUILTIN_COMMON_NAMES, useEnzymeCommonStore } from '../store/enzymeCommonStore';
import { useEnzymeDisplayStore, type EnzymeLib } from '../store/enzymeDisplayStore';
import { enzymeIsVisible, enzymeLibOptions, libEnzymeCount } from '../ui/map/enzymeDisplay';

const BASE_PREFS = {
  manualMode: false,
  manualSelected: [] as string[],
  custom: [] as string[],
  archived: [] as string[],
  priceMax: 20,
};

describe('酶池「常用酶」', () => {
  beforeEach(() => {
    useEnzymeDisplayStore.getState().reset();
  });

  it('选项排在供应商之后、全部之前', () => {
    const values = enzymeLibOptions().map((option) => option.value);
    expect(values).toEqual(['neb', 'thermo', 'takara', 'yugong', 'common', 'all']);
  });

  it('与全部及各供应商互斥', () => {
    const toggle = (lib: EnzymeLib) => useEnzymeDisplayStore.getState().toggleLib(lib);

    toggle('common');
    expect(useEnzymeDisplayStore.getState().libs).toEqual(['common']);

    toggle('neb');
    expect(useEnzymeDisplayStore.getState().libs).toEqual(['neb']);

    toggle('common');
    expect(useEnzymeDisplayStore.getState().libs).toEqual(['common']);

    toggle('all');
    expect(useEnzymeDisplayStore.getState().libs).toEqual(['all']);

    toggle('common');
    expect(useEnzymeDisplayStore.getState().libs).toEqual(['common']);

    toggle('common');
    expect(useEnzymeDisplayStore.getState().libs).toEqual([]);
  });

  it('只显示五角星名单中的酶，且仍受筛选方案约束', () => {
    const ecoRI = getEnzyme('EcoRI');
    const bamHI = getEnzyme('BamHI');
    const prefs = {
      ...BASE_PREFS,
      libs: ['common'] as const,
      filters: ['all'] as const,
      commonNames: ['ECORI'],
    };
    expect(enzymeIsVisible('EcoRI', ecoRI, 1, prefs)).toBe(true);
    expect(enzymeIsVisible('BamHI', bamHI, 1, prefs)).toBe(false);
    expect(
      enzymeIsVisible('EcoRI', ecoRI, 2, { ...prefs, filters: ['single'] as const }),
    ).toBe(false);
  });

  it('计数只统计真实存在于酶库中的常用酶', () => {
    expect(libEnzymeCount('common', ['EcoRI', 'BamHI', 'NotAnEnzyme'])).toBe(2);
  });

  it('CSV 导入的名单可整体替换，内置默认仍归一为 null', () => {
    useEnzymeCommonStore.getState().setNames(['ecori', 'BamHI', 'ECORI']);
    expect(useEnzymeCommonStore.getState().custom).toEqual(['ECORI', 'BAMHI']);

    useEnzymeCommonStore.getState().setNames(BUILTIN_COMMON_NAMES);
    expect(useEnzymeCommonStore.getState().custom).toBeNull();
  });
});
