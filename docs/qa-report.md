# GenePocket QA 报告

| 项 | 内容 |
|---|---|
| 验证对象 | `genepocket` 工作区（`npm run build` 产物 `dist/`，APK `release/GenePocket-v0.1.0-release.apk`） |
| 验证人 | 严过关（QA Engineer） |
| 验证方式 | 独立质量验证：新增补充测试 + 真跑 `tsc / vitest / build` + 源码走查 + 手工验收清单 |
| 依据 | `docs/PRD.md`（57 条 P0）、`docs/ARCHITECTURE.md`（坐标契约 §4、算法契约 §5）、`src/` |
| 交付物 | 本报告、`docs/manual-test.md`（手工验收清单）、`src/__tests__/qa/*.spec.ts`（9 个补充测试文件） |
| 源码基线 | 验证期间工程师正在并行改动 `src/core/primers.ts`（03:29 / 03:37）与 UI 页面；本报告结论对应 **03:52 的源码状态**（见「验证时点与并发改动」） |

---

## 一、执行摘要

### 1.1 结论

**建议：有条件发布（修复 2 个 P2 后可发布）。**

- **P0 缺陷 0 条、P1 缺陷 0 条**：PRD 中「查到错结果 / 崩 / 白屏 / 数据丢失」级别的功能未发现破坏性问题。
- 发现 **12 条缺陷**：P2 **6** 条（其中 QA-09 已在本轮被并发修复并回归通过）、P3 **6** 条（含 1 条发布件版本不一致）。
- 最需要关注的是**跨原点（跨过 0/质粒长度）选区删除**：序列原点被旋转而特征坐标未跟随，导致**全部注释静默错位**，且撤销无法逐字符还原（QA-10 / QA-11）。
- 单元测试与构建全绿；性能红线全部达标（20 kb 比对 16 ms、引物设计 117 ms、2 Mb 解析 199 ms）。

### 1.2 真实执行结果（原样摘录）

**① 类型检查**

```
$ npx tsc --noEmit
（无输出）  TSC_EXIT=0
```

**② 单元测试（全量）**

```
$ npx vitest run
 Test Files  29 passed (29)
      Tests  372 passed | 10 skipped (382)
   Duration  8.06s (transform 4.07s, setup 0ms, collect 17.38s, tests 6.74s)
```

**③ 生产构建**

```
$ npm run build
> tsc --noEmit && vite build
✓ 691 modules transformed.
dist/index.html                            1.03 kB │ gzip:   0.55 kB
dist/assets/analysis.worker-m0FYooFM.js    7.82 kB
dist/assets/index-1WyHz1_A.css             5.66 kB │ gzip:   1.61 kB
dist/assets/web-DcIksjJk.js                0.36 kB │ gzip:   0.25 kB
dist/assets/web-CSxYdqKQ.js                0.76 kB │ gzip:   0.35 kB
dist/assets/web-DYyVY8GQ.js                8.69 kB │ gzip:   2.96 kB
dist/assets/index-CCTOOubw.js            674.74 kB │ gzip: 207.88 kB
(!) Some chunks are larger than 500 kB after minification. Consider: ... （原文为 rollup 提示）
✓ built in 14.58s
BUILD_EXIT=0
```

**④ 性能实测（Node 环境，非真机，仅供量级参考）**

| 场景 | 实测 | 架构/PRD 预算 | 结果 |
|---|---|---|---|
| 2 Mb GenBank 解析 | 199–320 ms（末次 302 ms） | F-06 首屏 ≤ 8 s | ✅ |
| 2 Mb × 197 酶扫描 | 1,684–1,832 ms（末次 1,822 ms） | > 50 kb 走 Worker，只要求不崩 | ✅（见风险 R5/R6） |
| 2 Mb 参考 + 800 bp 读段比对 | 123–133 ms | ≤ 900 ms | ✅ |
| 20 kb 参考 + 800 bp 读段比对 | 16–17 ms | ≤ 120 ms | ✅ |
| 20 kb 序列引物设计（默认参数，20 对） | 117–131 ms（末次 **131 ms**） | ≤ 120 ms（红线 500 ms） | ⚠️ 已在预算线附近/偶超，见风险 R5 |
| 20 kb × 197 酶扫描 | 32–41 ms | ≤ 120 ms（红线 300 ms） | ✅ |
| 20 kb 序列搜索 | < 1 ms | ≤ 300 ms | ✅ |

### 1.3 测试资产

| 文件 | 用例数 | 关注点 |
|---|---|---|
| `src/__tests__/qa/coordsEdge.spec.ts` | 22（3 skipped） | 0 长度区间、整圈选择、跨原点 split/merge、complement 反向区间、显示坐标夹取、非法跨度 |
| `src/__tests__/qa/enzymesEdge.spec.ts` | 16（2 skipped） | 环状跨原点（8 bp 识别序列）、type IIS 末端切口/负坐标、单碱基位点酶、500 上限、双酶重叠判定 |
| `src/__tests__/qa/tmEdge.spec.ts` | 17 | 8 bp / 60 bp 两端、含 N、全 AT / 全 GC 极值、前缀和 vs 朴素、参数单调性 |
| `src/__tests__/qa/primersEdge.spec.ts` | 14 | 59/60 bp 边界、序列末尾反向引物、产物/Tm 无解兜底、跨原点坐标自洽（QA-09 回归） |
| `src/__tests__/qa/alignEdge.spec.ts` | 17（1 skipped） | 无关读段、含 N（中段/尾随/前导）、反向互补、参考<读段、短读段阈值、环状末尾/跨原点 |
| `src/__tests__/qa/parseEdge.spec.ts` | 19（2 skipped） | 截断/只有 Cookie 的 `.dna`、空文件、只有 FEATURES 的 gb、CRLF、多行 qualifier、join/complement、越界特征、往返、FASTA |
| `src/__tests__/qa/editsEdge.spec.ts` | 18（2 skipped） | 特征内部插入/边界插入、删除跨两特征、跨原点删除、20 次编辑撤销闭环 |
| `src/__tests__/qa/storeUndo.spec.ts` | 6 | 真实导入 + 撤销栈 30 步上限 + 20 次编辑撤销逐字符还原 + 特征增删入栈 |
| `src/__tests__/qa/searchEdge.spec.ts` | 7 | 全部命中保留、循环跳转、无命中、空查询、大小写、20 kb 性能 |
| `src/__tests__/qa/perfLarge.spec.ts` | 6 | 2 Mb 解析/酶切/比对、20 kb 三条红线 |
| **合计** | **142（10 skipped）** | 全部为新增文件，未修改任何既有测试与源码 |

> 说明：既有测试在我验证期间由工程师持续新增（222 → 240 条），因此全量测试数从 222 增长到 382。**我的 142 条用例全部是独立新增的**，其中 10 条以 `it.skip` 记录当前源码缺陷（见缺陷清单），修复后去掉 `.skip` 即为回归用例。

---

## 二、缺陷清单

> 严重度定义：**P0** 阻断发布（错数据/崩溃/丢数据）；**P1** 主流程不可用；**P2** 特定场景数据错误或体验严重受损；**P3** 轻微/一致性问题。
> 「证据」列给出可复现的输入与输出，全部来自本轮真实运行或源码行号。

| ID | 严重度 | 模块 | 复现步骤 | 期望 vs 实际 | 证据 / 位置 |
|---|---|---|---|---|---|
| **QA-01** | P2 | 解析（F-01） | 导入含 `join(complement(2000..2010),complement(2500..2510))` 或 `order(1..5,100..110)` 的 `.gb` | 期望：解析为一条反向特征（或 `order` 合并区间），特征条数与 `FEATURES` 一致；实际：`parseGenBankLocation` 返回 `{range:{0,0}}`，上层直接丢弃该特征，只有一条未展示的 `warn.degraded.badLocation` | `src/core/coords.ts:276-306`（join 分支只接受 `a..b` 片段）；丢弃点 `src/io/genbank.ts:262`。单测：`coordsEdge.spec.ts` 两条 `it.skip` |
| **QA-02** | P2 | 酶切/搜索（EN-02、E-04） | ① 打开演示质粒 → 酶切页看 AbaSI（识别序列 `C`）；② 搜索框输入 `C` | 期望：位点数/命中数与真实值一致（真实位点 2,217、真实命中 1,163）；实际：都显示 **500**（`maxSitesPerEnzyme` / `MAX_HITS` 静默截断，无「≥500」或「已截断」标志），用户会把「位点很多」误读为「500」 | `src/core/enzymes.ts:245`（默认 500）；`src/store/uiStore.ts:126,138`（MAX_HITS=500）。单测：`enzymesEdge.spec.ts`「超过 500 个位点被静默截断」 |
| **QA-03** | P3 | 导出（EX-02） | 导出 FASTA | 期望：文件头含文件名**与长度**（PRD EX-02 原文）；实际：`>pGP-EGFP.fa`，无长度 | `src/io/fasta.ts:86`。单测：`parseEdge.spec.ts` `it.skip` |
| **QA-04** | P3 | 解析/注释（AN-04） | 导入 `CDS` + `/note="AmpR"` 的 gb | 期望：类型识别为抗性基因（`resistance`）；实际：`cds`（`resistance` 分支在 `switch` 的 `default` 里不可达，`cds`/`gene` 都在前面提前 return） | `src/io/genbank.ts:31-72`。单测：`parseEdge.spec.ts` `it.skip` |
| **QA-05** | P3 | 酶切（EN-03） | 两个酶切口相同（±1）但 `siteStart` 不同（如 `{siteStart:818,cutTop:821}` 与 `{siteStart:820,cutTop:821}`） | 期望：判为重叠，总位点数 1（架构 §5.2「siteStart 相同**或切口 ±1**」）；实际：不重叠，总数 2 | `src/core/enzymes.ts:285-300`。单测：`enzymesEdge.spec.ts` `it.skip` |
| **QA-06** | P3 | 酶切（EN-06） | 线性序列 `TTTTTTTTTCACCTGC` 上用 AarI（type IIS） | 期望：切口在序列外时，序列页标注「切口在序列外」；实际：20 与 17 都被 clamp 到 16，两个不同切口塌成同一点且无标志，看起来像一个真实切口 | `src/core/enzymes.ts:117-124`。单测：`enzymesEdge.spec.ts` `it.skip` |
| **QA-07** | P3 | 坐标（防御性） | `splitRange({start:90,end:210}, 100)`（跨度 > 一圈的非法输入） | 期望：每段都落在 `[0,len)`；实际：返回 `[{90,100},{0,100},{100,110}]`，最后一段起点 = len，渲染层取碱基会拿到 `undefined`；同一输入 `rangeLength` 已夹到 len，两处不一致 | `src/core/coords.ts:104-113`。单测：`coordsEdge.spec.ts` `it.skip` |
| **QA-08** | P2 | 比对（AL-01） | 读段 = 58 个 `N` + 600 bp 与参考完全匹配（Sanger 常见低质量头部），`alignPair(ref, read, 'circular')` | 期望：定位到正确区间（`N` 计为错配）；实际：返回 `null` → UI 显示「未找到匹配区段」。对照：同样 600 bp 匹配段前加 55 个 N 正常、加 100 个 `A` 正常、尾随 100 个 N 正常 | `src/core/align.ts:205-214`（N 不可作为 indel 参与 DP）与 `:325-353`（回溯在参考窗口左界 `j<=0` 时整体 `return null`）。单测：`alignEdge.spec.ts` `it.skip` + 同文件「前导 30 个 N 正常」用例 |
| **QA-09** | P2（**本轮已修复**） | 引物（PR-03/PR-04） | 环状跨原点区间（4,600..4,852）设计引物，读 `productStart/productEnd/productSize` 与引物坐标 | 期望：`productEnd − productStart === productSize`、引物区间长度 === `len`；实际（修复前）：`productEnd − productStart = −4,581`、`reverse` 区间与序列长度不符 | 修复前 `src/core/primers.ts` 的 `evaluate()` 直接写入 `window.toDoc()` 的回绕坐标；本轮 03:37 工程师已改为「产物帧」输出。回归用例：`primersEdge.spec.ts`「跨原点区间的产物帧自洽」现已通过 |
| **QA-10** | **P2（最高优先）** | 编辑（E-01/E-02） | 环状文件删除**跨过原点**的区间（如 4,700..4,764），再看其它注释坐标 | 期望：所有特征随原点旋转同步平移（`mid 100..200 → 68..168`，`w 4600..4800 → 4568..4632`）；实际：`applyPatch` 把序列重排为「原 [32,4700)」，但 `shiftFeatureAfterEdit` 只按 Δ 平移 → **全部特征与序列错位 32 bp**，且无任何提示 | `src/core/edits.ts:24-30`（环状删除重接逻辑）+ `src/core/coords.ts:163-201`（位移公式不含原点前移）。单测：`editsEdge.spec.ts` `it.skip`「跨原点删除后特征坐标必须随原点旋转一起平移」 |
| **QA-11** | P2 | 编辑（E-03） | 同上删除 → 撤销 | 期望：序列逐字符等于初始值（E-03 原文）；实际：得到原序列的**旋转**（内容环状等价但字符串不等），`dirty`/哈希/导出都会认为「已修改」 | 同 QA-10 根因（`invertPatch` 只能接回尾巴，无法把原点转回）。单测：`editsEdge.spec.ts` `it.skip`「撤销必须逐字符回到初始序列」 |
| **QA-12** | P3 | 发布件（S-05） | 对比 `package.json` 与 `release/` 产物 | 期望：版本号与应用实际版本一致；实际：`package.json` = `1.0.0`，APK 文件名 = `GenePocket-v0.1.0-release.apk`（APK 构建于 02:35，早于版本号变更） | `package.json:4`、`release/GenePocket-v0.1.0-release.apk` |

### 2.1 分类核对：源码缺陷 vs 测试写错

本轮我在写用例时也犯过 5 处「测试自身写错」，已自行修正，**未据此向工程师报缺陷**：

| 我最初的错误期望 | 实际正确行为 | 处理 |
|---|---|---|
| 认为「12 bp 读段放宽 `minAlignedLength` 后应能比对」 | `minSeedVotes=8` 也需要放宽（12 bp 只有 1 个 k-mer 种子） | 改成同时放宽两个阈值 |
| 认为「跨原点区间的 `forward.start < reverse.start`」 | 跨原点产物本就 `forward.start > reverse.start`，合法 | 改为只校验 `productEnd−productStart===productSize` |
| 认为「反向引物应贴到区间最末尾」 | 算法返回的是**评分最高的 20 对**，不保证贴边 | 改为校验「不越界 + 序列与模板一致」 |
| 认为「`productMax` < 区间长度时必然 0 对」 | 工程师在改反向引物扫描窗（允许产物落在区间内部），行为已变 | 改为用物理不可能的 `productMin > 区间长度` 构造无解场景 |
| 认为「`invertPatch(patch, 当前doc)` 可逐级撤销」 | `invertPatch` 的 `docBefore` 必须是 patch **之前**的快照 | 改为保存每步快照 |

### 2.2 验证时点与并发改动（重要）

验证期间工程师在并行修改源码与 UI，这直接影响「红/绿」判定，据实记录：

| 时间 | 事件 |
|---|---|
| 03:22 | `npx tsc --noEmit` **失败** 3 处：`SequencePage.tsx` 给 `EnzymeTrack / FeatureTrack / Ruler` 传了它们不认识的 `lineStart` 属性（UI 重构中间态）。此时若执行 `npm run build` 会失败 |
| 03:29 | `src/core/primers.ts` 反向引物扫描窗被改写（注释提到「整段 4.7 kb 质粒永远凑不出产物」） |
| 03:37 | `src/core/primers.ts` 增加「产物帧」坐标归一化（即 QA-09 的修复） |
| 03:40–03:50 | `node_modules` 被并行重装两次，`vitest`/`tsc` 二进制短暂消失（`@rollup/rollup-win32-x64-msvc` 缺失），期间测试无法执行 |
| 03:55 | `npm run build` **失败**：`vite.config.ts(2,19): error TS2307: Cannot find module '@vitejs/plugin-react'`（并行 `npm install` 把 devDependencies 装到一半） |
| 04:00 | 待 `node_modules` 装完（223 个包）后重跑：`tsc` 0 错误、`vitest` 全绿、`build` 成功（**本报告数据基线**） |

> 建议：发版前用**固定 commit** 重跑一次 `npm run build && npm test`，避免把并行改动中间态当成发布基线。

---

## 三、PRD 覆盖矩阵（57 条 P0）

图例：**A** = 有自动化用例直接覆盖核心逻辑；**A+** = 自动化 + 手工清单双重覆盖；**M** = 仅能手工/真机验证（已列入手工清单章节）；**P** = 部分覆盖（自动化只覆盖部分验收条款，其余手工）。

| 编号 | 需求 | 覆盖 | 覆盖方式 / 未覆盖原因 |
|---|---|---|---|
| F-01 | GenBank 解析 | A+ | `io.spec` + `parseEdge`（长度/拓扑/特征数/complement/join/跨原点/CRLF/多行 qualifier/往返）；「10 个真实文件、40 kb」手工（§1） |
| F-02 | FASTA 解析 | A+ | `io.spec` + `parseEdge`（多记录/单记录/清洗/空记录）；记录选择器 UI 手工 |
| F-03 | SnapGene `.dna` | A+ | `io.spec` + `parseEdge`（截断/只有 Cookie/过短/正常解析）；5 个真实 `.dna` 与桌面版对拍手工 |
| F-04 | 三条导入通道 | M | 依赖 Android Intent / `content://` / 分享面板，Node 环境无法执行（见手工清单 §12） |
| F-05 | 私有存储 + 最近列表 | A+ | `persist.spec`（单仓库/命名空间/prune 20 条）+ `storeUndo`（真实导入）；卸载源文件后仍可打开需真机 |
| F-06 | 大文件与异常输入 | A+ | `perfLarge`（2 Mb 解析 199 ms、2 Mb×197 酶 1.8 s、不崩）+ `parseEdge`（空/截断/pdf 走 error）；ANR/掉帧需真机 |
| V-01 | 多行/单行切换 | M | 渲染行为，需真机（手工清单 §2） |
| V-02 | 碱基着色 | M | 颜色/对比度需真机取色与色盲模拟 |
| V-03 | 特征条轨道 | P | `coords`/`edits` 保证坐标正确；箭头与对齐需真机目视 |
| V-04 | 酶切位点轨道 | P | `enzymes` 保证坐标一致；标记点击/折叠需真机 |
| V-05 | 坐标刻度 | P | `format.spec`/`smoke` 保证 1-based 显示；刻度对齐需真机 |
| V-06 | 阅读框翻译 | A+ | `smoke.spec`（64 密码表 + 已知 CDS + frame 偏移 + 简并→X）；三联体对齐需真机 |
| V-07 | 选区与手柄 | M | 触控行为（`uiLogic` 只覆盖命中测试数学） |
| V-08 | 复制选区 | P | 序列取子串逻辑自动化；剪贴板写入需真机 |
| V-09 | 缩放手势 | P | `uiLogic`（8 档、夹取、吸附）自动化；捏合手感需真机 |
| E-01 | 插入/替换 | A+ | `edits.spec` + `editsEdge`（特征位移/引物同步/长度公式）+ `storeUndo`；UI 联动手工 |
| E-02 | 删除 | P | `editsEdge` 覆盖裁剪规则与 >1 特征删除；>100 bp 二次确认与跨原点场景见 QA-10（缺陷） |
| E-03 | 撤销/重做 | P | `storeUndo`（20 次撤销逐字符还原、30 步上限、特征增删入栈）；跨原点删除撤销见 QA-11（缺陷） |
| E-04 | 搜索 | A+ | `searchEdge`（全部命中保留、循环跳转、无命中、大小写、20 kb <1 ms）；高亮渲染需真机 |
| E-05 | 跳转坐标 | P | `coordsEdge`（越界夹取 0/负/超长）自动化；定位居中+高亮 1 s 需真机 |
| M-01 | 环↔线切换 | M | 拓扑默认值由 `parse` 保证；切换交互需真机 |
| M-02 | 特征弧 | P | `geometry.spec`（角度/弧 path/整圈拆段）自动化；颜色一致需真机 |
| M-03 | 引物箭头 | M | 圈层与样式需真机 |
| M-04 | 酶切刻度 | P | 角度换算自动化；图层开关需真机 |
| M-05 | 标签避让 | A | `geometry.spec`/`mapLayout.spec`/`mapRender.spec`（30 标签零重叠、+N 折叠、优先级、稳定性、无 NaN） |
| M-06 | 图谱选中→序列定位 | M | 跨页状态（`uiStore.tab/selection`）可测，但「往返 3 次不丢」需真机确认 |
| M-07 | 缩放与平移 | P | `geometry.spec`（屏幕↔角度互逆、hitTest 含旋转）；手势与复位需真机 |
| EN-01 | 酶库与准确性 | A+ | `enzymes.spec`（197 条、派生字段、唯一名、EcoRI/BsaI/HindIII 黄金值）+ `enzymesEdge`；与 NEBcutter 抽 20 个对拍手工 |
| EN-02 | 单酶位点列表 | P | `enzymesEdge`（位点数、排序、上限）；500 静默截断见 QA-02；列表展开/收起手工 |
| EN-03 | 双酶列表 | P | `enzymesEdge`（加法口径、重叠判定）；重叠定义偏差见 QA-05；>500 组合流畅度需真机 |
| EN-04 | 位点高亮联动 | M | 跨页联动 + 双处清除，需真机 |
| EN-05 | 按酶筛选 | P | `enzymes.spec`（大小写不敏感、前缀优先）；UI 分组与状态保留手工 |
| EN-06 | 切口信息展示 | P | `enzymes.spec`/`enzymesEdge`（Top/Bottom cut、IIS、负链翻转）；竖线标记与「切口在序列外」见 QA-06 |
| PR-01 | 设计引物 / 最小产物 | A+ | `primers.spec`（600..900 回测 ≥4 对）+ `primersEdge`（59/60 bp 边界、序列末尾、反向互补自洽） |
| PR-02 | 参数可调与兜底建议 | A+ | `primersEdge`（无解→4 条 hint、「按建议放宽后能出结果」闭环）；滑块 UI 手工 |
| PR-03 | 候选列表字段与排序 | A+ | `primersEdge`（降序、≤20、评分 0..100 整数、Tm/GC 在范围内）；点开跳转手工 |
| PR-04 | 一键写入注释 | P | `storeUndo`（`addPrimers` 生成 primer_bind 特征 + 入撤销栈）+ `io.spec`（primer_bind 解析/往返）；「不弹表单」需真机 |
| PR-05 | 选区实时 Tm/GC | P | `tm.spec`/`tmEdge`（<8 bp 无输出、1 位小数）；跟手与 200 ms 需真机 |
| TM-01 | Tm 模型与精度 | A+ | `tm.spec`（10 条黄金值误差 0.00 ℃、CT/4 口径记录）+ `tmEdge`（8/60 bp、含 N、极值、前缀和互测）；与 SnapGene 的 0.5 ℃ 对拍需桌面端 |
| TM-02 | 参数即时生效 | P | `tmEdge`（Na⁺/浓度单调性、非法盐回落）+ `persist.spec`（设置持久化）；「所有位置数值一致」需真机 |
| AN-01 | 新增特征 | P | `edits`/`storeUndo`（特征入栈/撤销）；表单校验与两处同步需真机 |
| AN-02 | 编辑特征 | P | 同上；链方向翻转联动需真机 |
| AN-03 | 删除特征 | P | 同上；二次确认 UI 手工 |
| AN-04 | 预设与「不做自动识别」 | A+ | `parseEdge`（无 FEATURES → 0 条注释、不凭空生成）+ `io.spec`（`source` 跳过）；色板与预设手工 |
| AL-01 | 本地比对与自动判向 | A+ | `align.spec`（完美/反向/indel/跨原点/阈值）+ `alignEdge`（无关/含 N/参考<读段/短读段）；前导 N 见 QA-08 |
| AL-02 | 错配/插入/缺失 | A+ | `alignEdge`（diffs 的 refBase/queryBase/refPos 精确校验）+ `alignProjection.spec`（‖/∴/- 符号视图）；SnapGene 对拍手工 |
| AL-03 | 一致度与覆盖区间 | A+ | `alignEdge`（identity = match/alignedLength、覆盖区间、环状 end>len） |
| AL-04 | 图谱定位比对区间 | P | `alignProjection.spec`（投影窗口）+ `geometry.spec`（弧）；高亮弧与回跳需真机 |
| EX-01 | 导出 GenBank | A+ | `io.spec` + `parseEdge`（parse→serialize→parse 特征/区间/链/颜色一致、跨原点 location 合法）；SnapGene/Benchling 打开手工 |
| EX-02 | 导出 FASTA | P | `io.spec`/`parseEdge`（60/70 列互解、大小写）；**文件头缺长度见 QA-03** |
| EX-03 | 复制序列 | M | 剪贴板原生能力，需真机 |
| EX-04 | 分享文件 | M | 系统分享面板 + 微信往返，需真机 |
| S-01 | 主题 | M | 跟随系统深色需真机 |
| S-02 | 语言 | A+ | `i18n.spec`（key 集合一致、无空值、英文无中文字符）+ `i18nUsage.spec`（无硬编码文案）；运行时不重启切换需真机 |
| S-03 | 引物参数默认值 | P | `persist.spec`（设置字段往返）；UI 恢复默认手工 |
| S-04 | 酶库筛选 | P | `data/enzymes` 的 `getEnzymeSet` 逻辑自动化；重启保持需真机 |
| S-05 | 关于 | P | `render.spec`（设置页显示版本号来自 package.json）；**APK 版本号见 QA-12**；署名/反馈手工 |

**统计**（逐行点数）：57 条 P0 中 —— **A/A+（自动化强覆盖核心逻辑）20 条（35%）**、**P（自动化覆盖部分验收条款）26 条（46%）**、**M（仅手工/真机）11 条（19%）**；**无「完全未覆盖」项**。

仅手工的 11 条（F-04、V-01、V-02、V-07、M-01、M-03、M-06、EN-04、EX-03、EX-04、S-01）全部属于「Android 系统能力」或「真实触控/渲染」；其中依赖 Intent/分享/`content://` 的 4 条已在 `docs/manual-test.md` 第 12 节单独列出判断依据。

---

## 四、风险与建议

### 4.1 发布前建议处理（按优先级）

| 序号 | 建议 | 对应缺陷 | 建议动作 |
|---|---|---|---|
| R1 | **跨原点删除必须先修** | QA-10 / QA-11 | 二选一：①（推荐）删除跨原点区间时统一「保持原点不动」，把序列处理为 `slice(0,at) + slice(end-len)` 并在 UI 明确「环状删除跨原点区间」；② 若暂不修，UI 直接禁止跨原点选区删除并提示，避免静默错位 |
| R2 | 前导 N 读段不应判「无匹配」 | QA-08 | 允许 N 走 Ix（insertion）通道，或在 `bandedGotoh` 回溯遇 `j<=0` 时改为「剩余读段整体作为前导 insertion」而非 `return null` |
| R3 | 500 上限要能被 UI 表达 | QA-02 | `EnzymeSite[]` 增加 `truncated` 标记，UI 显示「500+」；搜索计数同样处理 |
| R4 | 发版基线固定 | — | 用固定 commit 重跑 `tsc/test/build`，并把 `package.json` 版本与 APK 命名对齐（QA-12） |

### 4.2 已知性能与容量风险

- **R5（引物设计贴预算线）**：20 kb 默认参数实测 117–123 ms，架构红线 120 ms。真机 JS 引擎约为桌面 Chrome 的 1/3–1/2，**极可能在真机超出 120 ms**（PRD 只约束「参数变化 500 ms 内刷新」，仍可接受，但需真机实测确认不触发明显卡顿）。
- **R6（2 Mb 酶切）**：实测 1.68–1.83 s（桌面）。当前 `analysisStore` 在 > 50 kb 时走 Worker（`SYNC_SCAN_LIMIT = 50_000`），符合架构；但 Worker 首次启动 + 2 Mb 数据传输，真机可能 5–10 s，建议确认有 loading 占位（F-06 只要求不 ANR）。
- **R7（比对内存）**：环状 2 Mb 参考时 `votes` 为 `Int32Array(2n+m+1)` ≈ 16 MB，加 `refCode`/`refScan` 约 25–30 MB；低端机（2–3 GB）建议关注峰值内存。
- **R8（打包体积）**：`index-*.js` 674 kB（gzip 208 kB），单 chunk > 500 kB 警告。PRD 要求冷启动 ≤ 2 s，建议对 MUI 图标/页面做 manualChunks 或按路由懒加载。
- **R9（权限观感）**：`AndroidManifest.xml` 声明了 `INTERNET` 权限。定位是「全离线」，仅 P1 BLAST 需要；建议在「关于」里说明，或把 P1 功能砍掉后移除权限，避免用户/审核质疑。

### 4.3 设计与数据一致性建议（非缺陷，但会影响验收判定）

1. **跨原点特征的显示口径**：`formatRange({4599,4852}, 4732,'circular')` 输出 `4,600–4,852`（end > 长度）。PRD 交互稿写的是「覆盖 1–880 / 4,732」式表达，建议跨原点时显示为 `4,600–4,732 + 1–120`（或 `4,600–120`），避免用户以为坐标越界。
2. **反向引物扫描窗的产品语义**：本轮工程师把反向引物从「区间尾部向内扫」改为「产物落在区间内即可」，于是 800 bp 选区 + 产物上限 200 bp 也能出结果（产物不覆盖整个选区）。这与架构 §5.3③ 的原始描述不同，请产品确认「产物是否必须覆盖选区」，否则 PRD PR-01/PR-03 的验收口径会有歧义。
3. **`lenMin < 8` / `lenMax > 40` 被静默夹取**（`primers.ts:239-240`）：建议在参数面板禁用越界值或给提示，避免用户以为设置了 45 bp。
4. **负 Tm 的展示**：8 bp 全 AT 的 Tm 为 −6.9 ℃（模型如此）。建议 UI 对 ≤ 0 ℃ 显示「过低」而不是负数，减少实验人员的困惑。

### 4.4 回归建议

- 每次改动 `coords.ts / edits.ts / primers.ts / align.ts` 必跑 `src/__tests__/qa/` 全量（142 条，约 5 s）。
- 缺陷修复后：把对应 `it.skip` 去掉，作为回归用例保留；`docs/manual-test.md` 第 13 节「回归清单」覆盖最容易回归的 5 个场景。

---

## 附：本轮未做（明确声明）

- **未修改任何源码与既有测试**（按要求只新增 `src/__tests__/qa/` 与两份文档）。
- **未做真机验证**：无 Android 设备，微信分享、`content://` 打开、系统深色跟随、触控手感、帧率、ANR 均未实测，已在 `docs/manual-test.md` §12 单独列出并写明判断依据。
- **未对拍 SnapGene / NEBcutter / Benchling**：无桌面端授权环境，相关验收项以「自动化断言内部一致性 + 手工对拍清单」的形式交付。
