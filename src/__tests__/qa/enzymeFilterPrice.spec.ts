/**
 * 价格筛选回归：
 * - 数据源必须是各品牌单次反应价（enzymeVendors），而不是只有 NcoI 一条的 enzymeMeta；
 * - 无价格数据的酶不通过价格上限；
 * - 价格是附加条件（AND），不会让其他方案命中更多酶。
 */
import { describe, expect, it } from 'vitest';

import {
  enzymeInLib,
  enzymePassesFilter,
  enzymePassesFilters,
  vendorsForLibs,
} from '../../core/enzymeFilter';
import { ENZYMES } from '../../data/enzymes';
import { cheapestReactionPrice, vendorReactionPrices } from '../../data/enzymeVendors';
import { enzymeToFilterInput } from '../../ui/map/enzymeDisplay';

describe('价格筛选', () => {
  const priced = ENZYMES.find((enzyme) => cheapestReactionPrice(enzyme.name) !== null);
  const unpriced = ENZYMES.find((enzyme) => cheapestReactionPrice(enzyme.name) === null);

  it('有品牌价格的酶可通过足够大的价格上限', () => {
    expect(priced).toBeDefined();
    if (priced === undefined) {
      return;
    }
    expect(enzymePassesFilter(enzymeToFilterInput(priced), 'price20', 0, 2000)).toBe(true);
  });

  it('没有价格数据的酶不能通过价格筛选', () => {
    expect(unpriced).toBeDefined();
    if (unpriced === undefined) {
      return;
    }
    expect(enzymePassesFilter(enzymeToFilterInput(unpriced), 'price20', 0, 2000)).toBe(false);
  });

  it('价格作为附加条件与位点方案同时生效（AND）', () => {
    expect(priced).toBeDefined();
    if (priced === undefined) {
      return;
    }
    const input = enzymeToFilterInput(priced);
    // 位点数 = 5，不满足单切点；即使价格通过，整体也不通过
    expect(enzymePassesFilters(input, ['single', 'price20'], 5, 2000)).toBe(false);
    expect(enzymePassesFilters(input, ['single', 'price20'], 1, 2000)).toBe(true);
  });

  it('只有当前酶池勾选的供应商参与最低价', () => {
    const multi = ENZYMES.find((enzyme) => vendorReactionPrices(enzyme.name).length >= 2);
    expect(multi).toBeDefined();
    if (multi === undefined) {
      return;
    }
    const prices = vendorReactionPrices(multi.name);
    // 只选第二便宜的供应商时，最低价应变为该供应商的价格
    expect(cheapestReactionPrice(multi.name, [prices[1].vendor])).toBe(prices[1].price);
    // 一个供应商都没勾选 → 没有可用价格
    expect(cheapestReactionPrice(multi.name, [])).toBeNull();
  });

  it('酶池映射到供应商', () => {
    expect(vendorsForLibs(['neb'])).toEqual(['NEB']);
    expect(vendorsForLibs(['neb', 'yugong'])).toEqual(['NEB', 'Yugong']);
    expect(vendorsForLibs(['takara'])).toEqual(['Takara']);
    expect(vendorsForLibs(['all'])).toBeNull();
    expect(vendorsForLibs([])).toBeNull();
    // 常用酶不限供应商：返回 null（而不是 []），否则价格列会被全部过滤掉
    expect(vendorsForLibs(['common'])).toBeNull();
    expect(vendorsForLibs(['common', 'neb'])).toBeNull();
  });

  it('Takara 酶池按供应商产品数据命中', () => {
    const takara = ENZYMES.find((enzyme) =>
      enzymeInLib(enzymeToFilterInput(enzyme), 'takara'),
    );
    expect(takara).toBeDefined();
  });
});
