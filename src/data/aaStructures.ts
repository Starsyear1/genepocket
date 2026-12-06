/**
 * 20 种天然氨基酸的化学结构（骨架式，对标 ChemDraw ACS Document 1996 风格）。
 *
 * 约定：
 *  - 单位坐标：键长 = 1，α-碳在原点，y 轴向下（SVG 坐标系）。
 *  - 骨架：α-C → 羰基 C（右上 30°）、C=O（竖直向上，双线）、C–OH（右下 30°）；
 *    α-NH₂ 用实楔形键向下（表示手性，指向读者）；侧链从 α-C 向左上方伸出。
 *  - Gly 无手性：H₂N–CH₂–COOH 平移画法，不画楔形键。
 *  - 第二个手性中心：Ile 的 β-甲基用虚楔形（向后）；Thr 的 β-OH 用实楔形。
 *  - 实楔形键 = 从 α-C 窄端到取代基宽端；虚楔形 = 一组逐渐变长的短横线。
 *  - 所有结构共用同一键长与角度，渲染端按整体包围盒水平居中。
 */

export type AaBondKind = 'plain' | 'double' | 'wedge' | 'hash';

export interface AaBond {
  a: readonly [number, number];
  b: readonly [number, number];
  kind: AaBondKind;
}

export interface AaAtom {
  p: readonly [number, number];
  text: string;
  anchor: 'start' | 'middle' | 'end';
}

export interface AaStructure {
  bonds: AaBond[];
  atoms: AaAtom[];
}

type Pt = readonly [number, number];

const UL: Pt = [-0.866, -0.5];
const UR: Pt = [0.866, -0.5];
const DL: Pt = [-0.866, 0.5];
const DR: Pt = [0.866, 0.5];
const U: Pt = [0, -1];
const D: Pt = [0, 1];

function add(p: Pt, q: Pt, k = 1): Pt {
  return [p[0] + q[0] * k, p[1] + q[1] * k];
}

class Builder {
  readonly bonds: AaBond[] = [];
  readonly atoms: AaAtom[] = [];

  bond(a: Pt, b: Pt, kind: AaBondKind = 'plain'): this {
    this.bonds.push({ a, b, kind });
    return this;
  }

  atom(p: Pt, text: string, anchor: AaAtom['anchor'] = 'middle'): this {
    this.atoms.push({ p, text, anchor });
    return this;
  }
}

/**
 * 公共骨架（不含 α-氨基）：返回羰基碳坐标。
 * 所有氨基酸的羧基都画成中性游离形式 C(=O)OH（与参考图一致）。
 */
function carboxyl(b: Builder, alpha: Pt): Pt {
  const c = add(alpha, UR);
  const o = add(c, U);
  const oh = add(c, DR);
  // α-碳与羧基碳之间的 C–C 键（骨架主链）
  b.bond(alpha, c);
  b.bond(c, o, 'double');
  b.bond(c, oh);
  b.atom(o, 'O');
  b.atom(add(oh, [0.12, 0.1]), 'OH', 'start');
  return c;
}

/** 正六边形（含交替双键），返回顶点；phase 控制整体旋转，顶点 0 默认在右侧 */
function benzene(b: Builder, center: Pt, radius = 0.866, phase = 0): Pt[] {
  const vs: Pt[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = phase + (Math.PI / 3) * i;
    vs.push([center[0] + Math.cos(angle) * radius, center[1] + Math.sin(angle) * radius]);
  }
  for (let i = 0; i < 6; i += 1) {
    b.bond(vs[i], vs[(i + 1) % 6]);
  }
  // 交替双键：向内偏移 0.16 的平行短线
  for (const i of [0, 2, 4]) {
    const p = vs[i];
    const q = vs[(i + 1) % 6];
    const inner = innerParallel(p, q, center, 0.15);
    b.bond(inner[0], inner[1]);
  }
  return vs;
}

/** 多边形环（含指定边的内平行双键），返回顶点 */
function polygonRing(b: Builder, vs: Pt[], doubleEdges: number[], center: Pt): void {
  for (let i = 0; i < vs.length; i += 1) {
    b.bond(vs[i], vs[(i + 1) % vs.length]);
  }
  for (const i of doubleEdges) {
    const p = vs[i];
    const q = vs[(i + 1) % vs.length];
    const inner = innerParallel(p, q, center, 0.14);
    b.bond(inner[0], inner[1]);
  }
}

/** 边 p→q 向 center 方向偏移 offset 的内侧平行线（两端各收 0.1） */
function innerParallel(p: Pt, q: Pt, center: Pt, offset: number): [Pt, Pt] {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const len = Math.hypot(dx, dy) || 1;
  let nx = -dy / len;
  let ny = dx / len;
  // 法线朝向环心（m−center 指向环外，法线与其反向即为向内）
  const mx = (p[0] + q[0]) / 2 - center[0];
  const my = (p[1] + q[1]) / 2 - center[1];
  if (nx * mx + ny * my > 0) {
    nx = -nx;
    ny = -ny;
  }
  const t = 0.1;
  return [
    [p[0] + nx * offset + (dx / len) * t, p[1] + ny * offset + (dy / len) * t],
    [q[0] + nx * offset - (dx / len) * t, q[1] + ny * offset - (dy / len) * t],
  ];
}

/**
 * 单键末端的氨基（写在左侧的 H₂N）：N 字心落在键轴上，H₂ 紧排在 N 左侧。
 * dir 为「从键端指向氨基」的单位方向。
 */
function aminoLeft(b: Builder, p: Pt, dir: Pt): void {
  const n: Pt = [p[0] + dir[0] * 0.1, p[1] + dir[1] * 0.1];
  b.atom(n, 'N');
  b.atom([n[0] - 0.17, n[1]], 'H₂', 'end');
}

/** 连两根 C–N 键的仲胺 N：N 落在键的顶点，H 在 N 正下方。 */
function amineVertex(b: Builder, p: Pt): void {
  b.atom(p, 'N');
  b.atom([p[0], p[1] + 0.4], 'H');
}

/** C=N 上的 N：N 落在双键轴上，H 在 N 右侧。 */
function imineN(b: Builder, p: Pt): void {
  b.atom(p, 'N');
  b.atom([p[0] + 0.17, p[1]], 'H', 'start');
}

/** 公共骨架（除 Gly 外的 19 种）：α-C + NH₂ 实楔形 + 羰基 + 侧链起点 */
function backbone(b: Builder): { alpha: Pt; beta: Pt } {
  const alpha: Pt = [0, 0];
  const beta = add(alpha, UL);
  carboxyl(b, alpha);
  b.bond(alpha, beta);
  b.bond(alpha, add(alpha, D), 'wedge');
  // α-氨基：N 字心落在楔形键端（距 α-C 恰好一个键长，与侧链 C=O 的 O 一致），H₂ 排在 N 右侧
  b.atom([0, 1], 'N');
  b.atom([0.17, 1], 'H₂', 'start');
  return { alpha, beta };
}

function buildAla(): AaStructure {
  const b = new Builder();
  backbone(b);
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildGly(): AaStructure {
  const b = new Builder();
  const alpha: Pt = [0, 0];
  const n = add(alpha, UL);
  carboxyl(b, alpha);
  b.bond(alpha, n);
  aminoLeft(b, n, UL);
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildVal(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  b.bond(beta, add(beta, U));
  b.bond(beta, add(beta, DL));
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildLeu(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const gamma = add(beta, DL);
  b.bond(beta, gamma);
  b.bond(gamma, add(gamma, UL));
  b.bond(gamma, add(gamma, D));
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildIle(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  // β-甲基：虚楔形（指向纸面内）；略短于普通键，避免顶端高过羧基 C=O
  b.bond(beta, add(beta, [0, -0.78]), 'hash');
  const gamma = add(beta, DL);
  b.bond(beta, gamma);
  b.bond(gamma, add(gamma, UL));
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildSer(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const o = add(beta, DL);
  b.bond(beta, o);
  b.atom(add(o, [-0.12, 0.02]), 'HO', 'end');
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildThr(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  // 第二个手性中心：β-OH 实楔形（指向读者），与参考图一致
  const oh = add(beta, U);
  b.bond(beta, oh, 'wedge');
  b.atom(add(oh, [0, -0.02]), 'OH');
  b.bond(beta, add(beta, DL));
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildCys(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const s = add(beta, DL);
  b.bond(beta, s);
  b.atom(add(s, [-0.12, 0.02]), 'HS', 'end');
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildMet(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const gamma = add(beta, DL);
  const s = add(gamma, UL);
  b.bond(beta, gamma);
  b.bond(gamma, s);
  b.atom(s, 'S');
  b.bond(s, add(s, DL));
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildPhe(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const ipso = add(beta, DL);
  b.bond(beta, ipso);
  // 苯环整体旋转 -30°，让 ipso 上的 Cβ–C(环) 键与两条环内键各成 120°
  const center = add(ipso, [-0.75, 0.433]);
  benzene(b, center, 0.866, -Math.PI / 6);
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildTyr(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const ipso = add(beta, DL);
  b.bond(beta, ipso);
  const center = add(ipso, [-0.75, 0.433]);
  const ring = benzene(b, center, 0.866, -Math.PI / 6);
  // 对位 OH：沿环外径向（150°）伸出，与两条环内键各成 120°
  const oh = add(ring[3], [-0.866, 0.5]);
  b.bond(ring[3], oh);
  b.atom(add(oh, [-0.12, 0.02]), 'HO', 'end');
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildTrp(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  // 吲哚：正六边形 + 正五边形共用一条边，整体旋转 42°，
  // 使 C3（连侧链的环碳）外键正好指向 β（-30°），与两条环内键各成 126°
  //（五元环内角 108°，外角必然是 126°，已是该环的极限）
  const c3: Pt = [-1.732, 0];
  const c2: Pt = [-1.822, 0.861];
  const n1: Pt = [-2.669, 1.041];
  const c7a: Pt = [-3.102, 0.291];
  const c3a: Pt = [-2.523, -0.352];
  const c7: Pt = [-3.949, 0.111];
  const c6: Pt = [-4.217, -0.712];
  const c5: Pt = [-3.638, -1.356];
  const c4: Pt = [-2.79, -1.176];
  b.bond(beta, c3);
  // 五元环（吡咯）：C3–C2–N1–C7a–C3a，C3=C2 为双键
  const five = [c3a, c7a, n1, c2, c3];
  polygonRing(b, five, [3], [-2.37, 0.37]);
  amineVertex(b, n1);
  // 六元环（苯）：与 c3a–c7a 稠合，交替双键含稠合边（C3a=C7a、C7=C6、C5=C4）
  const six = [c3a, c7a, c7, c6, c5, c4];
  for (let i = 0; i < six.length; i += 1) {
    b.bond(six[i], six[(i + 1) % six.length]);
  }
  for (const i of [0, 2, 4]) {
    const inner = innerParallel(six[i], six[(i + 1) % six.length], [-3.37, -0.532], 0.14);
    b.bond(inner[0], inner[1]);
  }
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildAsn(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const c = add(beta, DL);
  const o = add(c, D);
  b.bond(beta, c);
  b.bond(c, o, 'double');
  b.atom(o, 'O');
  const n = add(c, UL);
  b.bond(c, n);
  aminoLeft(b, n, UL);
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildGln(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const gamma = add(beta, DL);
  const c = add(gamma, UL);
  const o = add(c, U);
  b.bond(beta, gamma);
  b.bond(gamma, c);
  b.bond(c, o, 'double');
  b.atom(o, 'O');
  const n = add(c, DL);
  b.bond(c, n);
  aminoLeft(b, n, DL);
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildAsp(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const c = add(beta, DL);
  const o = add(c, D);
  b.bond(beta, c);
  b.bond(c, o, 'double');
  b.atom(o, 'O');
  // 酸性侧链保持中性游离形式：画 –OH，不画羧基负离子
  const oh = add(c, UL);
  b.bond(c, oh);
  b.atom(add(oh, [-0.12, -0.02]), 'HO', 'end');
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildGlu(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const gamma = add(beta, DL);
  const c = add(gamma, UL);
  // 羧基：C=O 朝上、C–OH 朝左下，与 Cγ–C(羧基) 各成 120°
  const o = add(c, U);
  b.bond(beta, gamma);
  b.bond(gamma, c);
  b.bond(c, o, 'double');
  b.atom(o, 'O');
  const oh = add(c, DL);
  b.bond(c, oh);
  b.atom(add(oh, [-0.12, 0.02]), 'HO', 'end');
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildArg(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const gamma = add(beta, DL);
  const delta = add(gamma, UL);
  const n = add(delta, DL);
  b.bond(beta, gamma);
  b.bond(gamma, delta);
  b.bond(delta, n);
  amineVertex(b, n);
  const c = add(n, UL);
  b.bond(n, c);
  b.bond(c, add(c, U), 'double');
  imineN(b, add(c, U));
  const n2 = add(c, DL);
  b.bond(c, n2);
  aminoLeft(b, n2, DL);
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildHis(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const ipso = add(beta, DL);
  b.bond(beta, ipso);
  // 咪唑环：正五边形，连接碳（C4）落在 -30° 方向，
  // 使 Cβ–C(环) 键与两条环内键各成 126°（五元环内角 108°，这已是极限）
  const center = add(ipso, [-0.736, 0.425]);
  const vs: Pt[] = [];
  for (let i = 0; i < 5; i += 1) {
    const angle = -Math.PI / 6 + (Math.PI * 2 * i) / 5;
    vs.push([center[0] + Math.cos(angle) * 0.85, center[1] + Math.sin(angle) * 0.85]);
  }
  // 环序 C4(连)-C5-N1H-C2-N3；双键 C4=C5 与 C2=N3
  polygonRing(b, vs, [0, 3], center);
  amineVertex(b, vs[2]);
  b.atom(vs[4], 'N');
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildPro(): AaStructure {
  const b = new Builder();
  const alpha: Pt = [0, 0];
  // 羧基朝右平伸：环外角平分线为 0°，羧基碳上的 C=O / C–OH 再各偏 ±120°
  const c = add(alpha, [1, 0]);
  b.bond(alpha, c);
  const o = add(c, [0.5, -0.866]);
  const oh = add(c, [0.5, 0.866]);
  b.bond(c, o, 'double');
  b.bond(c, oh);
  b.atom(o, 'O');
  b.atom(add(oh, [0.12, 0.1]), 'OH', 'start');
  // 吡咯烷五元环：正五边形，α 为最右顶点，NH 在右下
  const n: Pt = [-0.587, 0.808];
  const delta: Pt = [-1.538, 0.5];
  const gamma: Pt = [-1.538, -0.5];
  const beta: Pt = [-0.587, -0.808];
  const ring = [alpha, n, delta, gamma, beta];
  for (let i = 0; i < ring.length; i += 1) {
    b.bond(ring[i], ring[(i + 1) % ring.length]);
  }
  amineVertex(b, n);
  return { bonds: b.bonds, atoms: b.atoms };
}

function buildLys(): AaStructure {
  const b = new Builder();
  const { beta } = backbone(b);
  const gamma = add(beta, DL);
  const delta = add(gamma, UL);
  const epsilon = add(delta, DL);
  const n = add(epsilon, UL);
  b.bond(beta, gamma);
  b.bond(gamma, delta);
  b.bond(delta, epsilon);
  b.bond(epsilon, n);
  aminoLeft(b, n, UL);
  return { bonds: b.bonds, atoms: b.atoms };
}

/** 单字母 → 结构 */
export const AA_STRUCTURES: Readonly<Record<string, AaStructure>> = {
  A: buildAla(),
  G: buildGly(),
  V: buildVal(),
  L: buildLeu(),
  I: buildIle(),
  S: buildSer(),
  T: buildThr(),
  C: buildCys(),
  M: buildMet(),
  F: buildPhe(),
  Y: buildTyr(),
  W: buildTrp(),
  N: buildAsn(),
  Q: buildGln(),
  D: buildAsp(),
  E: buildGlu(),
  R: buildArg(),
  H: buildHis(),
  K: buildLys(),
  P: buildPro(),
};

/** 结构包围盒（含原子标签近似宽度），供渲染端水平居中 */
export function structureBounds(s: AaStructure): { minX: number; maxX: number } {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  const eat = (x: number): void => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  };
  for (const bond of s.bonds) {
    eat(bond.a[0]);
    eat(bond.b[0]);
  }
  for (const atom of s.atoms) {
    const w = atom.text.length * 0.24;
    if (atom.anchor === 'start') {
      eat(atom.p[0]);
      eat(atom.p[0] + w);
    } else if (atom.anchor === 'end') {
      eat(atom.p[0] - w);
      eat(atom.p[0]);
    } else {
      eat(atom.p[0] - w / 2);
      eat(atom.p[0] + w / 2);
    }
  }
  return { minX, maxX };
}
