/**
 * 连接反应（Gibson 组装 / T4 DNA 连接酶等按摩尔比加样）的体积计算。
 *
 * 计算模型（把碱基数近似当作摩尔质量单位）：
 *   - 双链 DNA 平均 1 bp ≈ 660 g/mol，所以「摩尔浓度」与「质量浓度 / 碱基数」成正比：
 *       c_molar(pmol/μL) = c_mass(ng/μL) × 1000 / (660 × bp)
 *   - 给定的摩尔比 r_i（载体通常记为 1）要落到体积上，体积与「摩尔比 / 摩尔浓度」成正比：
 *       V_i ∝ r_i / c_molar_i
 *     代入上式，660 与 1000 都是常数，可约掉：
 *       V_i ∝ r_i × bp_i / c_mass_i
 *   - 用户给定 DNA 合计加入体积 V_dna（默认 = 反应总体积），按上面的相对量归一化：
 *       V_i = V_dna × (r_i × bp_i / c_mass_i) / Σ_j (r_j × bp_j / c_mass_j)
 *
 * 例：载体 2686 bp / 50 ng/μL / 摩尔比 1，片段 500 bp / 50 ng/μL / 摩尔比 2，
 *     DNA 合计 10 μL → 载体 7.29 μL、片段 2.71 μL（摩尔比正好 1:2）。
 */

/** 双链 DNA 每碱基对的平均分子量（g/mol） */
export const GIBSON_BP_MOLAR_MASS = 660;

export interface GibsonComponent {
  id: string;
  /** 展示名（载体 / 片段 1 …） */
  name: string;
  /** 质量浓度 ng/μL */
  concentration: number;
  /** 碱基数 bp */
  length: number;
  /** 摩尔比（相对量，载体一般给 1） */
  ratio: number;
}

export interface GibsonInput {
  components: readonly GibsonComponent[];
  /** 反应总体积 μL */
  totalVolume: number;
  /**
   * 片段 + 载体合计加入体积 μL。
   * 缺省 / 非法时取反应总体积（其余组分体积 = 0，即整管都是 DNA）。
   */
  dnaVolume?: number;
}

export interface GibsonRow {
  id: string;
  name: string;
  /** 摩尔浓度 pmol/μL（输入非法时为 null） */
  molarConc: number | null;
  /** 需要加入的体积 μL（输入非法时为 null） */
  volume: number | null;
  /** 该体积对应的物质量 pmol（输入非法时为 null） */
  pmol: number | null;
  /** 实际摩尔比（以载体 = 第一项 归一，便于核对 1:n；无有效值时 null） */
  actualRatio: number | null;
}

export interface GibsonResult {
  rows: GibsonRow[];
  /** 片段 + 载体合计体积 μL */
  dnaVolume: number;
  /** 剩余体积 μL（Gibson Master Mix / 水） */
  remainderVolume: number;
  /** DNA 合计物质量 pmol */
  totalPmol: number;
  /** 是否至少有一个组分能算出体积 */
  valid: boolean;
}

/** 质量浓度 ng/μL + 碱基数 bp → 摩尔浓度 pmol/μL；非法输入返回 null */
export function molarConcentration(ngPerUl: number, bp: number): number | null {
  if (!Number.isFinite(ngPerUl) || !Number.isFinite(bp) || ngPerUl <= 0 || bp <= 0) {
    return null;
  }
  // ng/μL ÷ (660 g/mol × bp) 得到 nmol/μL 的量级再换算成 pmol/μL
  return (ngPerUl * 1000) / (GIBSON_BP_MOLAR_MASS * bp);
}

/** 体积权重（与真实体积成正比，常数项已约掉） */
function volumeWeight(component: GibsonComponent): number | null {
  const conc = component.concentration;
  const bp = component.length;
  const ratio = component.ratio;
  if (!Number.isFinite(conc) || !Number.isFinite(bp) || !Number.isFinite(ratio)) {
    return null;
  }
  if (conc <= 0 || bp <= 0 || ratio <= 0) {
    return null;
  }
  return (ratio * bp) / conc;
}

/** Gibson 加样体积计算 */
export function computeGibson(input: GibsonInput): GibsonResult {
  const totalVolume =
    Number.isFinite(input.totalVolume) && input.totalVolume > 0 ? input.totalVolume : 0;
  const requestedDna =
    input.dnaVolume !== undefined && Number.isFinite(input.dnaVolume) && input.dnaVolume > 0
      ? input.dnaVolume
      : totalVolume;
  const dnaVolume = totalVolume > 0 ? Math.min(requestedDna, totalVolume) : requestedDna;

  const weights = input.components.map(volumeWeight);
  const weightSum = weights.reduce<number>((sum, weight) => sum + (weight ?? 0), 0);

  const rows: GibsonRow[] = input.components.map((component, index) => {
    const weight = weights[index];
    const molarConc = molarConcentration(component.concentration, component.length);
    if (weight === null || weightSum <= 0) {
      return { id: component.id, name: component.name, molarConc, volume: null, pmol: null, actualRatio: null };
    }
    const volume = (dnaVolume * weight) / weightSum;
    return {
      id: component.id,
      name: component.name,
      molarConc,
      volume,
      pmol: molarConc === null ? null : molarConc * volume,
      actualRatio: null,
    };
  });

  // 实际摩尔比以载体（第一项）为 1 归一，方便核对用户填的 1:n
  const basePmol = rows[0]?.pmol ?? 0;
  for (const row of rows) {
    row.actualRatio = row.pmol !== null && basePmol > 0 ? row.pmol / basePmol : null;
  }

  const totalPmol = rows.reduce<number>((sum, row) => sum + (row.pmol ?? 0), 0);

  return {
    rows,
    dnaVolume,
    remainderVolume: Math.max(0, totalVolume - dnaVolume),
    totalPmol,
    valid: rows.some((row) => row.volume !== null),
  };
}

/** 体积按 0.01 μL 取整后的显示串（≤0 或非法 → '—'） */
export function formatVolume(volume: number | null, digits = 2): string {
  if (volume === null || !Number.isFinite(volume) || volume <= 0) {
    return '—';
  }
  return volume.toFixed(digits);
}
