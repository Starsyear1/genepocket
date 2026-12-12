/**
 * GenePocket 全量数据模型（唯一真相源）。
 *
 * 坐标铁律（ARCHITECTURE §4）：内部一律 0-based 半开区间 [start, end)。
 * 只有 `io/`（解析入口）与 `core/format.ts`（显示出口）允许接触 1-based。
 */

/** 拓扑 */
export type Topology = 'linear' | 'circular';

/** 链方向：1 = 正链/forward，-1 = 负链/reverse，0 = 无方向 */
export type Strand = 1 | -1 | 0;

/**
 * 区间：0-based 半开区间 [start, end)。
 * 不变量（由 core/coords.ts 的 normalizeRange 保证）：
 *   linear  : 0 <= start < end <= length
 *   circular: 0 <= start < length && start < end <= start + length   ← end 允许 > length，表示跨原点
 */
export interface Range {
  start: number;
  end: number;
}

/** 视口坐标（屏幕像素） */
export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---------------------------------------------------------------------------
// 文档
// ---------------------------------------------------------------------------

export type DocId = string;

export type FileFormat = 'genbank' | 'fasta' | 'snapgene-dna';

export interface DocNotes {
  accession?: string;
  description?: string;
  organism?: string;
  date?: string;
  comments?: string[];
}

export interface SourceInfo {
  format: FileFormat;
  /** 原始人类可读文件名（含扩展名） */
  fileName: string;
  mime: string;
  /** epoch ms */
  importedAt: number;
  /** gp-files 中的 key，格式 `${docId}:${format}` */
  blobKey: string;
  byteSize: number;
  /** 原始字节 FNV-1a 十六进制，用于校验完整性 */
  fnv1a: string;
}

/** 碱基着色段（0-based 半开区间，与选区同一坐标系） */
export interface PaintSpan {
  start: number;
  end: number;
  /** 1 = 上链（正向链）；-1 = 下链（反向互补链） */
  strand: 1 | -1;
  /** '#RRGGBB'（大写十六进制） */
  color: string;
}

export interface SequenceDoc {
  id: DocId;
  /** 显示名（默认 = 源文件名，可重命名，含扩展名） */
  name: string;
  /** 大写，仅含 A-Z 与 '-'，无空白；长度 = seqLength */
  sequence: string;
  /** 冗余字段，必须 === sequence.length */
  seqLength: number;
  topology: Topology;
  features: Feature[];
  primers: Primer[];
  /** 碱基着色（v1.1.6 起）：按链保存的着色段，undefined / 空数组 = 未着色 */
  paint?: PaintSpan[];
  notes: DocNotes;
  source: SourceInfo;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
  /** 相对「最近一次持久化」是否有未保存修改 */
  dirty: boolean;
  /** 当前 1，用于 IndexedDB 迁移 */
  schemaVersion: number;
  /**
   * 解析规则版本：旧版文档缺少该字段（视为 0）。
   * 打开文档时若低于当前版本且用户没编辑过，会从原始字节自动重新解析，
   * 让坐标修复（如跨原点区间）无需删文件重导即可生效。
   */
  parseRevision?: number;
  /** 用户是否编辑过（序列 / 标注 / 引物）；编辑过则跳过自动重解析，避免覆盖用户数据 */
  userEdited?: boolean;
  /** 用户保存的酶切反应记录（按序列持久化） */
  digests?: SavedDigest[];
  /**
   * 修改历史版本号：每次可撤销编辑 +1。
   * 修改历史缓存文件记录同一版本号，打开文档时用于校验两者是否一致。
   */
  editSeq?: number;
}

/** 保存的酶切反应记录 */
export interface SavedDigest {
  id: string;
  /** 参与的酶名（大写，已排序去重） */
  enzymes: string[];
  createdAt: number;
}

// ---------------------------------------------------------------------------
// 特征与引物
// ---------------------------------------------------------------------------

export type FeatureType =
  | 'promoter'
  | 'cds'
  | 'terminator'
  | 'ori'
  | 'resistance'
  | 'tag'
  | 'primer_bind'
  | 'rbs'
  | 'polyA'
  | 'ltr'
  | 'misc'
  | 'other';

export interface Feature {
  id: string;
  name: string;
  type: FeatureType;
  /** 0-based 含 */
  start: number;
  /** 0-based 不含；环状可 > seqLength（跨原点） */
  end: number;
  strand: Strand;
  /** '#RRGGBB'（大写十六进制） */
  color: string;
  colorSource: 'file' | 'default' | 'user';
  note?: string;
  /** 未映射的 GenBank qualifier 原样保留，导出时写回 */
  qualifiers: Record<string, string | string[]>;
  /** 导入自带 = true（图谱标签优先级低于用户新增） */
  fromFile: boolean;
  /** join/order 解析出的原始分段（P0 展示仍用外壳 start..end） */
  segments?: Range[];
  /**
   * 该特征是否在序列页渲染翻译行（标注编辑器「显示氨基酸」开关）。
   * - 默认 undefined（视为 false）：只有 CDS 类型按既有逻辑渲染翻译；
   * - true：即使非 CDS 类型，序列页也要对该特征做翻译渲染（消费端在 seq 页）。
   */
  showTranslation?: boolean;
  /**
   * 该特征的第一个密码子是否一律翻译为甲硫氨酸（M）。
   * 仅在 showTranslation 开启时生效；与全局设置无关。
   */
  startCodonAsMet?: boolean;
  /**
   * true = 该特征在图谱与序列页都不渲染（标注编辑器「在图谱和序列中显示」开关关闭时置位）。
   * 渲染端（seq/map）应先过滤 hidden === true 的特征。
   */
  hidden?: boolean;
  /** 仅在图谱中隐藏（标注表「图谱」勾选框关闭时置位）；序列页仍显示 */
  hideOnMap?: boolean;
}

export interface Primer {
  id: string;
  /** 如 'F-primer-601' */
  name: string;
  /** 引物自身 5'→3' 序列（反向引物已是反向互补结果） */
  sequence: string;
  /** 在模板正链坐标系的结合区间起点（0-based 含） */
  bindStart: number;
  /** 0-based 不含 */
  bindEnd: number;
  /** 1 = forward（5' 端在 bindStart）；-1 = reverse（5' 端在 bindEnd-1） */
  strand: Strand;
  tm: number | null;
  color: string;
  createdAt: number;
  /** 仅在图谱中隐藏（引物表「图谱」勾选框关闭时置位）；序列页仍显示 */
  hideOnMap?: boolean;
  /** 关联的自定义引物库条目（从引物库选用/自动注释时写入） */
  libraryId?: string;
  /** 通用引物注释元数据：只存在于应用内，不写入 GenBank、不进入引物库 */
  universal?: {
    libraryId: string;
    libraryName: string;
    entryId: string;
    /**
     * 同名序列在多个通用库中出现时，记录全部来源。
     * 第一个元素与上面的 libraryId / libraryName / entryId 一致。
     */
    sources?: UniversalPrimerSourceRef[];
  };
}

/** 通用引物注释的一个来源（库 + 条目） */
export interface UniversalPrimerSourceRef {
  libraryId: string;
  libraryName: string;
  entryId: string;
  /** 该来源库中的引物名称（用于详情页切换显示） */
  name: string;
}

/** 自定义引物库条目的来源序列 */
export interface PrimerLibrarySource {
  docId: string;
  docName: string;
  /** 该引物在来源序列中的创建/导入时间 */
  createdAt: number;
}

/** 自定义引物库条目：名称 + 序列唯一 */
export interface PrimerLibraryEntry {
  id: string;
  name: string;
  sequence: string;
  /** 最早来源的创建时间；手动编辑后刷新为当前时间 */
  createdAt: number;
  /** 手动编辑 / 新建时的时间戳：存在时优先于来源时间，重新扫描文件也不会被回退 */
  manualCreatedAt?: number;
  sources: PrimerLibrarySource[];
}

/** 通用引物库中的一条引物 */
export interface UniversalPrimerEntry {
  id: string;
  name: string;
  sequence: string;
  /** 最近一次导入 / 编辑时间；旧数据没有该字段时按 0 处理 */
  updatedAt?: number;
}

/** 测序公司通用引物库（如擎科、生工） */
export interface UniversalPrimerLibrary {
  id: string;
  /** 用户自定义的库名 */
  name: string;
  createdAt: number;
  entries: UniversalPrimerEntry[];
}

// ---------------------------------------------------------------------------
// 酶
// ---------------------------------------------------------------------------

export interface Enzyme {
  /** 'EcoRI' */
  name: string;
  /** IUPAC 识别序列 */
  site: string;
  /** f5：正链切口 = siteStart + cutTop，可为负或 > site.length（类型 IIS） */
  cutTop: number;
  /** f3 原值：>=0 时绝对偏移 = f3；<0 时绝对偏移 = site.length + f3 */
  cutBottom: number;
  /** 派生并缓存：f3 >= 0 ? f3 : site.length + f3 */
  cutBottomAbs: number;
  /** o：<0 → 5' 突出 |o| nt；>0 → 3' 突出 o nt；0 → 平末端 */
  overhang: number;
  /** os：可含 N，长度可能与 |o| 不一致，禁止据此推导 o */
  overhangSeq: string;
  optimalTemp: number;
  inactiveTemp: number;
  common: boolean;
  source: string;
  /** 派生：site === reverseComplement(site) */
  isPalindromic: boolean;
  /** 派生：少见酶（识别序列过短或切口远离识别序列） */
  isExotic: boolean;
}

export interface EnzymeSite {
  enzyme: string;
  /** 1 = 位点在正链；-1 = 位点在负链（识别序列出现在 rc 上） */
  strand: Strand;
  /** 识别序列在正链的起点（0-based） */
  siteStart: number;
  /** = siteStart + site.length */
  siteEnd: number;
  /** 正链切口绝对坐标，已规范到 [0, seqLength) */
  cutTop: number;
  /** 负链切口绝对坐标，已规范到 [0, seqLength) */
  cutBottom: number;
  /** 位点内出现简并/未知碱基，结果为「可能位点」 */
  ambiguous: boolean;
}

// ---------------------------------------------------------------------------
// 选区 / 视图 / 设置
// ---------------------------------------------------------------------------

export interface Selection {
  range: Range | null;
  activeHandle: 'start' | 'end' | null;
  dragging: boolean;
}

export type SeqViewMode = 'multi' | 'single';
/** 序列碱基显示大小写 */
export type BaseCase = 'upper' | 'lower' | 'original';

export interface SeqViewPrefs {
  mode: SeqViewMode;
  /** 8..32，默认 14 */
  fontSizePx: number;
  colorBases: boolean;
  /** 碱基大小写显示：大写 / 小写 / 按原始序列 */
  baseCase: BaseCase;
  showTranslation: boolean;
  showFeatureTrack: boolean;
  showEnzymeTrack: boolean;
  showRuler: boolean;
  translationFrames: Array<0 | 1 | 2>;
}

export type ThemeMode = 'light' | 'dark' | 'system';
export type Language = 'zh' | 'en';

export interface TmOptions {
  /** µM，0.05..5，默认 0.25 */
  primerConc: number;
  /** mM，1..1000，默认 50 */
  naConc: number;
  /** mM，0..20，默认 0 */
  mgConc: number;
  /** mM，0..5，默认 0 */
  dntpConc: number;
}

export interface PrimerParams {
  lenMin: number;
  lenMax: number;
  tmMin: number;
  tmMax: number;
  gcMin: number;
  gcMax: number;
  productMin: number;
  productMax: number;
}

export interface AppSettings {
  schemaVersion: number;
  themeMode: ThemeMode;
  language: Language;
  tm: TmOptions;
  primerParams: PrimerParams;
  enzymeSet: 'common' | 'all';
  /** 「我的酶」= 用户勾选的酶名 */
  myEnzymes: string[];
  seqView: SeqViewPrefs;
  /** 导出时每行碱基数：30–120，0 = 不换行；默认 60 */
  exportLineWidth: number;
  copyWithLineBreaks: boolean;
  seenLongSeqWarning: boolean;
}

export interface RecentEntry {
  docId: DocId;
  name: string;
  seqLength: number;
  topology: Topology;
  format: FileFormat;
  lastOpenedAt: number;
  /** 文档最后修改时间（排序用；旧记录缺失时回退到 lastOpenedAt） */
  updatedAt?: number;
  /** 原始文件字节数（v1.1.5 起记录；旧记录在启动时由 documents 回填） */
  byteSize?: number;
}

// ---------------------------------------------------------------------------
// 引物设计结果
// ---------------------------------------------------------------------------

export type PrimerWarning =
  | 'homopolymer'
  | 'gcClampWeak'
  | 'gcClampHeavy'
  | 'hairpin'
  | 'selfDimer'
  | 'endDimer';

export interface CandidatePrimer {
  /** 0-based（模板正链坐标） */
  start: number;
  end: number;
  /** 5'→3' */
  sequence: string;
  /** ℃，1 位小数 */
  tm: number;
  /** %，1 位小数 */
  gc: number;
  len: number;
  /** 1 = forward，-1 = reverse */
  strand: Strand;
  warnings: PrimerWarning[];
}

export interface PrimerPair {
  id: string;
  /** 0..100 整数 */
  score: number;
  forward: CandidatePrimer;
  reverse: CandidatePrimer;
  productStart: number;
  productEnd: number;
  productSize: number;
  /** |TmF − TmR|，1 位小数 */
  tmDelta: number;
  warnings: PrimerWarning[];
}

export interface RelaxHint {
  param: 'tm' | 'gc' | 'len' | 'product' | 'region';
  suggested: { min: number; max: number };
}

export interface PrimerDesignResult {
  pairs: PrimerPair[];
  relaxedHints: RelaxHint[];
  regionTooShort: boolean;
  evaluatedPairs: number;
  elapsedMs: number;
}

// ---------------------------------------------------------------------------
// 比对结果
// ---------------------------------------------------------------------------

/** 参考为基准：I = 读段相对参考有插入；D = 缺失 */
export type AlignOpKind = 'M' | 'X' | 'I' | 'D';

export interface AlignOp {
  kind: AlignOpKind;
  length: number;
}

export interface AlignDiff {
  kind: 'mismatch' | 'insertion' | 'deletion';
  /** 0-based，环状已取模到 [0, len) */
  refPos: number;
  /** 0-based，读段坐标（已还原到原始读段方向） */
  queryPos: number;
  /** 可能多字符（连续 indel 已合并） */
  refBase: string;
  queryBase: string;
  /** 1 = 单碱基 */
  length: number;
}

export interface AlignResult {
  /** 读段相对参考的方向 */
  strand: Strand;
  /** 覆盖区间（环状可 end > len） */
  refRange: Range;
  queryRange: Range;
  /** %，1 位小数 */
  identity: number;
  matchCount: number;
  mismatchCount: number;
  insertionCount: number;
  deletionCount: number;
  alignedLength: number;
  cigar: AlignOp[];
  /** 按 refPos 升序 */
  diffs: AlignDiff[];
  /** 主对角线 refPos - queryPos */
  diagonal: number;
  seedVotes: number;
  elapsedMs: number;
  /** 读段起点前被软剪切（不参与比对）的碱基数，例如测序读段的 N 头 */
  clippedStart?: number;
  /** 读段末尾被软剪切的碱基数（低质量尾部） */
  clippedEnd?: number;
}

// ---------------------------------------------------------------------------
// 编辑 patch（ARCHITECTURE §5.7）
// ---------------------------------------------------------------------------

/** 一条可撤销的修改记录（撤销栈 / 重做栈 / 修改历史缓存共用） */
export interface HistoryEntry {
  forward: DocPatch;
  backward: DocPatch;
  /** i18n key，用于撤销提示与修改记录列表 */
  label: string;
  at: number;
}

export interface DocPatch {
  /** 序列 splice 起点 */
  seqStart: number;
  /** 删除个数（插入为 0） */
  seqDeleteCount: number;
  /** 插入内容 */
  seqInsert: string;
  /** 变更后的**完整**特征数组 */
  features: Feature[];
  /** 变更后的**完整**引物数组 */
  primers: Primer[];
  /** 变更后的**完整**着色数组；缺省（undefined）= 保持文档现值 */
  paint?: PaintSpan[];
  /**
   * 环状跨原点编辑导致的坐标原点偏移量（新原点 = 旧坐标 originShift）。
   * 仅「删除/替换跨过 0 点」时出现：序列被重排成从删除终点起算，
   * 特征坐标必须同时减去该偏移，否则整条注释与序列错位。
   */
  originShift?: number;
  /** i18n key，用于撤销提示与调试 */
  label: string;
}

// ---------------------------------------------------------------------------
// 布局与几何
// ---------------------------------------------------------------------------

export interface SeqLayout {
  charWidth: number;
  lineHeight: number;
  basesPerLine: number;
  groupSize: number;
  gutterWidth: number;
  contentWidth: number;
  totalLines: number;
  viewportHeight: number;
}

export interface LabelInput {
  id: string;
  /** 标签锚点角度（环）或 x 比例（线） */
  angleDeg: number;
  text: string;
  /** 数值越大越优先：引物 30 > 用户特征 20 > 文件特征 10 */
  priority: number;
  anchorX: number;
  anchorY: number;
}

export interface LabelLayoutItem extends LabelInput {
  placed: boolean;
  /** 径向层号 */
  lane: number;
  x: number;
  y: number;
  leaderEndX: number;
  leaderEndY: number;
}

export interface MapViewport {
  rotationDeg: number;
  zoom: number;
  panX: number;
  panY: number;
  topology: Topology;
}

// ---------------------------------------------------------------------------
// io：解析结果联合类型（ARCHITECTURE §8.1）
// ---------------------------------------------------------------------------

export type ParseErrorCode = 'unsupported' | 'corrupt' | 'empty' | 'toolarge';

export type ParsedFile =
  | { kind: 'doc'; doc: SequenceDoc; warnings: string[] }
  | {
      kind: 'fasta-multi';
      records: Array<{ name: string; sequence: string; len: number }>;
      fileName: string;
      warnings: string[];
    }
  | { kind: 'error'; code: ParseErrorCode; detail?: string };

// ---------------------------------------------------------------------------
// workers
// ---------------------------------------------------------------------------

export interface AlignRequestPayload {
  reference: string;
  query: string;
  topo: Topology;
  opts?: Record<string, number | boolean>;
}

export interface EnzymeScanRequestPayload {
  seq: string;
  enzymes: Enzyme[];
  topo: Topology;
}

export type WorkerRequest =
  | { id: number; kind: 'align'; payload: AlignRequestPayload }
  | { id: number; kind: 'largeEnzymeScan'; payload: EnzymeScanRequestPayload };

export type WorkerResponse =
  | { id: number; ok: true; kind: 'align'; result: AlignResult | null }
  | { id: number; ok: true; kind: 'largeEnzymeScan'; result: Array<[string, EnzymeSite[]]> }
  | { id: number; ok: false; error: string };
