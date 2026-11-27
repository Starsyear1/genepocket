# GenePocket 系统架构设计 + 任务分解

| 项目 | 内容 |
|---|---|
| 产品 | GenePocket（手机端轻量级分子生物学 App） |
| 文档 | ARCHITECTURE.md v1.0（架构设计 + 任务分解，二合一） |
| 编写 | 高见远（架构师） |
| 上游输入 | `docs/PRD.md` v1.0（57 条 P0）、GenePad 交接文档、`_ref/enzymes-neb.json`（197 酶）、`.dna` packet 规范 |
| 技术栈 | Vite 6 + React 18.3 + TS 5.6 + MUI 6 + Tailwind 3.4 + zustand 5 + idb-keyval + Capacitor 8 |
| 交付目标 | Android 8.0+（minSdk 26）侧载 APK，包名 `cn.genepocket.app` |

> 本文**只给设计与任务分解**，不含应用代码；出现的代码块均为 TypeScript `interface` / 函数签名 / 配置片段，可直接被工程师照此实现。
> 全文无「待定/TBD」。所有需要产品决策但 PRD 未写死的地方，本文按「已拍板决策表」直接给出唯一答案，并在 §14（附录）登记为假设。

---

## 0. 主理人已拍板决策的落地映射

| # | 决策 | 落地位置 |
|---|---|---|
| D1 | 197 个 NEB 酶，`c=1` 默认「常用」 | §4.4 `data/enzymes.ts`（实测 `c=1` 共 **74** 个，见 §14 假设 A1）、§9.3 T04 |
| D2 | Tm = SantaLucia 1998 NN + Owczarzy 2004 盐校正，0.25 µM / 50 mM Na⁺ | §4.1 `calculateTm` 精确公式 |
| D3 | 引物评分 + 3′ 二聚体/发夹「只警示不阻断」 | §4.2 `designPrimers` / `PrimerWarning` |
| D4 | 比对一次一条读段 | §4.3 `alignPair` |
| D5 | 顶部 `*` 修改标记 + 「恢复原始文件」 | §7.1 `docStore.dirty` / `restoreOriginal` |
| D6 | 导出永远另存新文件 | §8.3 `io/naming.ts` + `native/share.ts` |
| D7 | 多记录 FASTA 弹选择（>50 带搜索） | §8.1 `fasta.parse` + T10 验收点 |
| D8 | 特征色沿用源文件，无则按类型默认 | §8.4 `io/colorMap.ts` |
| D9 | minSdk 26，不做 iOS | §9 `capacitor.config.ts` / `variables.gradle` |
| D10 | GenePocket / cn.genepocket.app / 侧载 | §9.1 |
| D11 | 深/浅同色相不同明度 | §12.2 颜色 token 表 |
| D12 | 文案全走 i18n | §12.3 i18n 规则 |

---

## 1. 实现方案总览

### 1.1 技术难点与解法选择

| 难点 | 风险 | 解法（本设计的选择） |
|---|---|---|
| **content:// 授权过期**（用户第一痛点） | 无解于 Web 层 | 导入即把字节复制进 IndexedDB（`gp-files` 存 Blob），此后一切读操作只碰本地副本；源 URI 永不复用。这是 D9 之外唯一必须的架构级承诺 |
| **2 Mb 序列 + 60 fps 滚动** | DOM 节点爆炸 | 行虚拟化（固定行高 + 绝对定位 translateY），每帧字符节点上限 3500；>20 kb 禁用单行模式；>50 kb 默认关翻译 |
| **197 酶 × 20 kb 位点扫描** | 主线程阻塞 | 位掩码 IUPAC 匹配 + 首碱基快速拒绝，O(E×n) 廉价拒绝；>50 kb 或批量双酶切时下沉 Worker |
| **测序比对（20 kb × 3 kb ≤ 1 s）** | 全 DP O(nm) = 6×10⁷ 不可接受 | k-mer(k=12) 种子投票定位对角线 → banded affine Gotoh（band=64）精修，复杂度 O(n + band·m) ≈ 2×10⁵ cell |
| **环形标签重叠** | 文字压字 | 角度区间贪心 + 径向分层 + `+N` 折叠（§5.5） |
| **.dna 二进制** | 格式不透明 | 严格 packet 循环 + 每 packet try/catch + 未知类型静默跳过（§8.2） |
| **弹层超屏 / 导航栏遮挡**（GenePad 老坑） | 反复打补丁 | 全局 `BottomSheet` 单一样板（≤85% 屏高、内部滚动、`env(safe-area-inset-bottom)`）；序列内容区底部恒定留白 32 dp |
| **手势冲突**（选区 vs 返回 vs 滚动） | 误触 | 左右各 24 dp 死区 + `touch-action: pan-y` + 长按 150 ms 触发选区 + Pointer Events 统一鼠标/触摸 |

### 1.2 框架与库

| 关注点 | 选择 | 理由 |
|---|---|---|
| 构建 | Vite 6.4 | 冷启动快、Worker/`import.meta.url` 支持好、Capacitor 官方推荐 |
| UI | React 18.3 | 需求指定；并发特性用于列表刷新不打断滚动 |
| 组件 | MUI 6 + Emotion | 内置 BottomSheet(Drawer)/Slider/Dialog/Tabs/Toast(Snackbar)，省掉手写无障碍 |
| 样式 | Tailwind 3.4（`preflight: false`） | 与 MUI CssBaseline 共存；只用于布局原子类，避免和 Emotion 抢优先级 |
| 状态 | zustand 5 | 3 个 store 场景简单，无需 immer/redux；`subscribeWithSelector` 足够 |
| 持久化 | idb-keyval 6.3 | 4 个独立 object store，无 schema 迁移负担（自定义 `version` 字段 + 手写迁移） |
| 原生 | Capacitor 8 | 唯一能同时满足「私有存储 + 系统分享 + 系统打开」且不引入原生 UI 框架的方案 |
| 图谱 | 手写 SVG | 环形/线形几何完全可控；引 d3 只为 `arc()` 不划算 |
| 导航 | **不用 router** | 8 页 4 Tab + 3 二级页 + 1 设置，用 `uiStore.tab` + `subPage` 两层即可；省一个依赖，且 Android 返回键映射更简单（§9.5） |
| 测试 | vitest 2.1 | core/io 全是纯函数，黄金用例对拍成本极低；**Tm 与酶切位点必须有测试**，否则 57 条 P0 无法验收 |

### 1.3 分层架构

```
┌─────────────────────────────────────────────────────────────┐
│  ui/          React 组件（页面 / 视图 / 弹层 / hooks）        │  ← 只消费 store 与 core，不写算法
├─────────────────────────────────────────────────────────────┤
│  store/       zustand：docStore / uiStore / analysisStore     │  ← 唯一可变状态源
│  persist.ts   IndexedDB 4 store + 自愈                        │
├─────────────────────────────────────────────────────────────┤
│  core/        纯函数：坐标 / 序列 / Tm / 酶切 / 引物 / 比对 / 几何 │  ← 无 React、无 DOM、无 store、可单测
│  io/          解析与导出：genbank / fasta / snapgene / naming  │
│  data/        静态数据：enzymes.json / presets                 │
├─────────────────────────────────────────────────────────────┤
│  native/      Capacitor 桥：intentFile / share / clipboard     │
│  workers/     分析 Worker（比对 + 大文档酶切）                  │
└─────────────────────────────────────────────────────────────┘
```

**硬性分层纪律（工程师必须遵守）**
1. `core/` 与 `io/` **禁止** import `react` / `zustand` / `@mui/*` / `@capacitor/*`。违反即视为架构违规（会破坏可单测性）。
2. `ui/` **禁止**实现算法（例如不得在组件里算 Tm、不得在组件里扫描酶切位点）。
3. 唯一允许 `native/` 被 `ui/` 直接调用的场景：`native/share.ts`（导出分享）与 `native/clipboard.ts`。其余原生能力只能经 `store/` 中转。

### 1.4 数据流

```mermaid
flowchart TD
    subgraph Input["输入"]
        A1["系统文件选择器 input type=file"]
        A2["ACTION_VIEW content:// 用其他应用打开"]
        A3["ACTION_SEND 微信/QQ 分享到"]
        A4["内置 enzymes.json"]
    end

    subgraph IOLayer["io 层 纯函数"]
        B1["detect.ts 嗅探格式"]
        B2["genbank.ts parse"]
        B3["fasta.ts parse 多记录"]
        B4["snapgene.ts packet parse"]
        B5["naming.ts 去重命名"]
    end

    subgraph Persist["persist.ts IndexedDB"]
        C1[("gp-files Blob 原始字节")]
        C2[("gp-documents SequenceDoc")]
        C3[("gp-recent 最近20")]
        C4[("gp-settings AppSettings")]
    end

    subgraph Stores["store 层"]
        D1["docStore 当前文档 + 撤销栈"]
        D2["uiStore 主题/语言/选区/视图"]
        D3["analysisStore 酶切/引物/比对"]
    end

    subgraph Core["core 层 纯函数"]
        E1["coords.ts 坐标规范化"]
        E2["seq.ts GC/反向互补/翻译"]
        E3["tm.ts Tm"]
        E4["enzymes.ts 位点扫描"]
        E5["primers.ts 引物设计"]
        E6["align.ts 比对"]
        E7["geometry.ts 环/线几何"]
        E8["edits.ts 编辑与特征联动"]
    end

    subgraph UI["ui 层"]
        F1["文件页"]
        F2["序列页 虚拟化列表"]
        F3["图谱页 SVG"]
        F4["分析页 酶切/引物/比对"]
        F5["设置页"]
    end

    A1 --> B1
    A2 --> B1
    A3 --> B1
    A4 --> D3
    B1 --> B2 --> C1
    B1 --> B3 --> C1
    B1 --> B4 --> C1
    B2 --> B5 --> C1
    C1 --> C2 --> C3
    C2 --> D1
    D1 -->|sequence features primers| E1
    E1 --> E2 & E4 & E5 & E6 & E7 & E8
    E2 --> E3
    D3 --> E4 & E5 & E6
    E4 --> D3
    E5 --> D3
    E6 --> D3
    D1 --> F1 & F2 & F3
    D3 --> F4
    D2 --> F2 & F3 & F5
    E7 --> F3
    E8 -->|DocPatch| D1
    D1 --> C2
    C4 <--> D2
    F1 -->|导入| B1
    F2 -->|导出| B2
```

---

## 2. 仓库目录结构与文件职责

根目录：`D:/WorkBuddy/2026-11-15-01-44-42/genepocket/`

```
genepocket/
├─ package.json                           # 依赖与 5 个 npm script（dev/build/test/sync/apk）
├─ package-lock.json                      # 锁定版本（必须提交）
├─ vite.config.ts                         # React 插件、worker 格式 es、base './'（Capacitor 需要相对路径）
├─ tsconfig.json                          # strict=true, noUnusedLocals=false, paths @/*
├─ tsconfig.node.json                     # 供 vite.config/capacitor.config 用
├─ tailwind.config.ts                     # preflight:false, content 覆盖 src/**/*.tsx
├─ postcss.config.js                      # tailwindcss + autoprefixer（CommonJS 写法，避免 vite 8 解析坑）
├─ index.html                             # viewport-fit=cover；根 div#root；内联首屏背景色防白闪
├─ capacitor.config.ts                    # appId/appName/webDir/plugins 配置
├─ .gitignore                             # node_modules, dist, android/app/build, *.keystore
├─ README.md                              # 构建/打包/签名三步说明
│
├─ docs/
│  ├─ PRD.md                              # 产品需求（已有）
│  ├─ ARCHITECTURE.md                     # 本文
│  ├─ class-diagram.mermaid               # §3 类图（独立文件，便于 IDE 预览）
│  ├─ sequence-diagram.mermaid            # §6 调用流程（独立文件）
│  └─ manual-test.md                      # 验收清单（T18 产出，逐条对 PRD 编号）
│
├─ public/
│  ├─ icon-192.png / icon-512.png         # 应用图标（Capacitor 资源）
│  └─ splash.png                          # 启动图
│
├─ android/                               # npx cap add android 生成；手工改 3 个文件（见 §9.1）
│  ├─ variables.gradle                    # minSdkVersion=26, compileSdk=35, targetSdk=35
│  └─ app/src/main/
│     ├─ AndroidManifest.xml              # intent-filter / 权限 / launchMode（§9.2）
│     ├─ res/values/strings.xml           # app_name = GenePocket
│     └─ java/cn/genepocket/app/
│        ├─ MainActivity.kt               # 继承 BridgeActivity，捕获 initialIntent
│        └─ IntentFilePlugin.kt           # ★ 唯一自定义原生代码（约 80 行，读 content:// 字节）
│
└─ src/
   ├─ main.tsx                            # createRoot + ThemeProvider + AppShell；启动时 persist.init()
   ├─ App.tsx                             # 顶层：Tab 容器 + 二级页栈 + 全局 Dialog/Snackbar 挂载
   ├─ vite-env.d.ts                       # /// <reference types="vite/client" />；*.json 声明
   │
   ├─ styles/index.css                    # Tailwind 3 层指令 + CSS 变量（安全区）+ 选区/滚动条微调
   │
   ├─ types/index.ts                      # ★ 全量 TS interface（唯一真相源，§3）
   │
   ├─ core/                               # 纯函数层（禁止 React/DOM/store）
   │  ├─ coords.ts                        # 坐标系规范化、跨原点拆分、GenBank location 互转、编辑位移
   │  ├─ seq.ts                           # 大小写/清洗、gcContent、complement、reverseComplement、同聚物、子串（含环状）
   │  ├─ geneticCode.ts                   # 标准遗传密码表 + translate(seq, frame)
   │  ├─ tm.ts                            # SantaLucia NN 前缀和 + Owczarzy 盐校正
   │  ├─ enzymes.ts                       # IUPAC 掩码、位点扫描（含环状/双链/类型 IIS 切口）
   │  ├─ primers.ts                       # 候选生成、过滤、配对评分、发夹/二聚体警示
   │  ├─ align.ts                         # k-mer 种子 + banded affine Gotoh + diff 归并
   │  ├─ edits.ts                         # 插入/替换/删除 + 特征/引物坐标联动 + DocPatch 生成
   │  ├─ geometry.ts                      # 环/线角度映射、arc path、标签分层避让、缩放平移
   │  └─ format.ts                        # 长度/坐标/Tm/GC/百分比的显示格式化（1-based）
   │
   ├─ io/
   │  ├─ detect.ts                         # 扩展名 + 魔数嗅探，返回 ParsedFile 联合类型
   │  ├─ genbank.ts                        # parseGenBank / serializeGenBank
   │  ├─ fasta.ts                          # parseFasta（多记录）/ serializeFasta
   │  ├─ snapgene.ts                       # parseSnapgeneDna（只读 packet 模型）
   │  ├─ colorMap.ts                       # 特征类型 → 默认色（浅/深两套）；颜色串归一化
   │  └─ naming.ts                         # 去重命名 name(2).gb、扩展名与 MIME 推断、导出文件名生成
   │
   ├─ data/
   │  ├─ enzymes.json                      # ★ 197 条 NEB/REBASE 酶（字段 n/s/f5/f3/s5/s3/o/os/t/it/c/src）
   │  ├─ enzymes.ts                        # 加载 json、构建索引、常用/我的/全部集合、IUPAC 掩码缓存
   │  └─ featurePresets.ts                 # 常见元件预设（名称/类型/颜色）12 组
   │
   ├─ store/
   │  ├─ docStore.ts                       # 当前文档、编辑命令、撤销栈（30 步）、dirty、恢复原始
   │  ├─ uiStore.ts                        # tab/subPage、主题、语言、视图偏好、选区、搜索、高亮、Dialog 栈
   │  ├─ analysisStore.ts                  # 酶切筛选与位点缓存、引物参数与结果、比对状态与结果
   │  └─ persist.ts                        # 4 个 idb-keyval store 封装、导入事务、启动自愈、配额处理
   │
   ├─ workers/
   │  ├─ analysis.worker.ts                # 处理 align / largeEnzymeScan 两类消息
   │  └─ analysisClient.ts                 # 主线程封装：Promise 化 + 请求 id + 超时/降级到主线程
   │
   ├─ i18n/
   │  ├─ index.ts                          # t(key, params)、setLanguage、当前字典（无 i18next）
   │  ├─ zh.ts                             # 中文字典（约 260 key）
   │  └─ en.ts                             # 英文字典（key 与 zh 完全一致，缺 key 由测试兜底）
   │
   ├─ theme/
   │  ├─ tokens.ts                         # 颜色/字号/间距/行高 token（浅深两套，§12.2）
   │  ├─ muiTheme.ts                       # createTheme(light/dark)，MUI 与 token 对齐
   │  └─ ThemeProvider.tsx                 # 跟随系统（matchMedia）+ CssBaseline + 读写设置
   │
   ├─ native/
   │  ├─ intentFile.ts                     # registerPlugin('IntentFile') 的 TS 包装 + 类型
   │  ├─ share.ts                          # 写 Cache 目录 + Share.share；导出唯一出口
   │  └─ clipboard.ts                      # Clipboard.write 包装（Web 回退 navigator.clipboard）
   │
   ├─ ui/
   │  ├─ AppShell.tsx                      # 安全区、TabBar、二级页返回栈、返回键处理
   │  ├─ components/
   │  │  ├─ TopBar.tsx                     # 56dp 顶栏：←/文件名 ▾/⌕/⋮
   │  │  ├─ TabBar.tsx                     # 5 项底部 Tab（56dp + 安全区）
   │  │  ├─ BottomSheet.tsx                # 统一样板：≤85% 屏高、内部滚动、把手、关闭不压 Tab
   │  │  ├─ ConfirmDialog.tsx              # 二次确认（破坏性操作用）
   │  │  ├─ EmptyState.tsx                 # 空态引导
   │  │  ├─ NumberSliderField.tsx          # 滑块 + 可点数字（引物参数双通道）
   │  │  ├─ VirtualList.tsx                # 通用定高虚拟列表（酶切/差异/记录选择复用）
   │  │  ├─ SegmentedControl.tsx           # 单酶/双酶、环/线、多行/单行
   │  │  └─ Toast.tsx                      # Snackbar 封装 + 统一 2 s 时长
   │  ├─ pages/
   │  │  ├─ FilesPage.tsx                  # 最近文件 + 导入 + 重命名/删除/分享
   │  │  ├─ SequencePage.tsx               # 序列页（组装轨道 + 虚拟列表 + 选区条）
   │  │  ├─ MapPage.tsx                    # 图谱页（环/线切换 + 图层 + 选中条）
   │  │  ├─ AnalyzePage.tsx                # 分析页 3 张卡片
   │  │  ├─ EnzymePage.tsx                 # 酶切分析页（单/双酶 + 筛选 + 位点）
   │  │  ├─ PrimerPage.tsx                 # 引物设计页（参数 + 候选 + 写入注释）
   │  │  ├─ AlignPage.tsx                  # 测序比对页（选 fasta + 结论 + 差异 + 对齐视图）
   │  │  └─ SettingsPage.tsx               # 设置 / 关于 / 反馈
   │  ├─ seq/
   │  │  ├─ SeqVirtualList.tsx             # 行虚拟化容器（滚动、rAF、命中测试、自动滚动）
   │  │  ├─ SeqLine.tsx                    # 单行：行首坐标 + 分组碱基 + 翻译行
   │  │  ├─ SeqBase.tsx                    # 单碱基 span（颜色/选中态/差异标记）
   │  │  ├─ SelectionOverlay.tsx           # 选区底色 + 两个 24dp 手柄
   │  │  ├─ Ruler.tsx                      # 与视口对齐的刻度尺（nice tick）
   │  │  ├─ FeatureTrack.tsx               # 特征条轨道（箭头 + 分道 + 点击）
   │  │  ├─ EnzymeTrack.tsx                # 酶切位点轨道（▼ 标记 + 密集折叠）
   │  │  └─ SelectionBar.tsx               # 底部选区信息条：长度/Tm/GC + 复制/设计引物
   │  ├─ map/
   │  │  ├─ CircularMap.tsx                # 环形 SVG（旋转/缩放/复位）
   │  │  ├─ LinearMap.tsx                  # 线形 SVG（按长度拉伸/平移）
   │  │  ├─ FeatureArc.tsx                 # 弧 + 方向箭头（含跨原点）
   │  │  ├─ PrimerArrow.tsx                # 外圈引物短箭头
   │  │  ├─ EnzymeTicks.tsx                # 最外圈位点刻度
   │  │  ├─ MapLabels.tsx                  # 标签 + 引线 + `+N` 折叠
   │  │  ├─ MapCenter.tsx                  # 中心信息（名称/长度/拓扑）
   │  │  └─ CoverageArc.tsx                # 比对覆盖区间高亮弧
   │  ├─ dialogs/
   │  │  ├─ SearchBar.tsx                  # 顶部下拉搜索行（不弹全屏）+ 3/17 计数
   │  │  ├─ GotoDialog.tsx                 # 跳转坐标（数字键盘）
   │  │  ├─ EditDialog.tsx                 # 插入/替换/删除
   │  │  ├─ FeatureEditor.tsx              # 特征新增/编辑（预设 + 色板）
   │  │  ├─ EnzymeSiteSheet.tsx            # 位点详情（识别序列/切口/overhang）
   │  │  ├─ MoreMenu.tsx                   # ⋮ 菜单（视图开关/跳转/编辑/导出/删除/恢复原始）
   │  │  ├─ ViewerSettingsSheet.tsx        # 序列页显示设置
   │  │  ├─ LanguageSheet.tsx              # 语言选择
   │  │  └─ FastaRecordPicker.tsx          # 多记录 FASTA 选择（>50 带搜索）
   │  └─ hooks/
   │     ├─ useDeviceInsets.ts             # 状态栏/导航栏/安全区（含键盘高度）
   │     ├─ useVirtualWindow.ts            # scrollTop → 可见行区间（overscan 2）
   │     ├─ usePointerSelect.ts            # 选区拖动（含死区、自动滚动、rAF）
   │     └─ useDebouncedValue.ts           # 参数防抖 500 ms（引物）/ 即时（Tm）
   │
   └─ __tests__/
      ├─ coords.spec.ts                    # 坐标规范化 / GenBank location 往返 / 编辑位移
      ├─ tm.spec.ts                        # 10 条参考引物黄金值
      ├─ enzymes.spec.ts                   # pUC19/pEGFP-N1 位点黄金值 / 环状跨原点 / 类型 IIS
      ├─ primers.spec.ts                   # 已知引物对回测 / 无解提示
      ├─ align.spec.ts                     # 3 个已知方向案例 / 无匹配 / 跨原点读段
      └─ io.spec.ts                        # gb/fa 往返逐字符一致 / .dna fixture
```

**文件计数**：源文件 78 个 + 配置 11 个。这个粒度是有意的——**每个文件单一职责、单次可写，避免工程师在巨型文件里反复定位**。

---

## 3. 数据模型（TypeScript 全量定义）

> 全部写在 `src/types/index.ts`。字段尽量扁平和可选，避免嵌套带来的「复制一半对象」的编辑 bug。

### 3.1 基础类型与坐标

```ts
/** 拓扑 */
export type Topology = 'linear' | 'circular';

/** 链方向：1 = 正链/forward，-1 = 负链/reverse，0 = 无方向（如 ori/primer_bind 以外的元件） */
export type Strand = 1 | -1 | 0;

/**
 * 区间：一律 0-based 半开区间 [start, end)。
 * 不变量（由 normalizeRange 保证）：
 *   linear  : 0 <= start < end <= length
 *   circular: 0 <= start < length, start < end <= start + length   ← end 允许 > length，表示跨原点
 */
export interface Range { start: number; end: number }

/** 视口坐标（屏幕像素），用于命中测试与 SVG 布局 */
export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }
```

### 3.2 文档

```ts
export type DocId = string;      // crypto.randomUUID()

export interface DocNotes {
  accession?: string;
  description?: string;
  organism?: string;
  date?: string;                 // ISO 8601（读入原样保留）
  comments?: string[];
}

export interface SourceInfo {
  format: FileFormat;            // 'genbank' | 'fasta' | 'snapgene-dna'
  fileName: string;              // 原始人类可读文件名（含扩展名）
  mime: string;
  importedAt: number;            // epoch ms
  blobKey: string;               // gp-files 中的 key，格式 `${docId}:${format}`
  byteSize: number;              // 原始字节数
  fnv1a: string;                 // 原始字节 FNV-1a 十六进制，用于校验完整性
}

export type FileFormat = 'genbank' | 'fasta' | 'snapgene-dna';

export interface SequenceDoc {
  id: DocId;
  name: string;                  // 显示名（默认 = 源文件名，可重命名，含扩展名）
  sequence: string;               // 大写，仅含 A-Z 与 '-'，无空白；长度 = seqLength
  seqLength: number;              // 冗余字段，便于校验（必须 === sequence.length）
  topology: Topology;
  features: Feature[];
  primers: Primer[];
  notes: DocNotes;
  source: SourceInfo;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
  dirty: boolean;                 // 相对「最近一次持久化」是否有未保存修改（顶部 * 依据）
  schemaVersion: number;          // 当前 1，用于 IndexedDB 迁移
}
```

### 3.3 特征与引物

```ts
export type FeatureType =
  | 'promoter' | 'cds' | 'terminator' | 'ori' | 'resistance'
  | 'tag' | 'primer_bind' | 'rbs' | 'polyA' | 'ltr' | 'misc' | 'other';

export interface Feature {
  id: string;
  name: string;                   // 非空；显示名
  type: FeatureType;
  start: number;                  // 0-based 含
  end: number;                    // 0-based 不含；环状可 > seqLength（跨原点）
  strand: Strand;
  color: string;                  // '#RRGGBB'（大写十六进制）
  colorSource: 'file' | 'default' | 'user';   // 用于「恢复原始」与设置改色时的溯源
  note?: string;
  qualifiers: Record<string, string | string[]>;  // 未映射的 GenBank qualifier 原样保留，导出时写回
  fromFile: boolean;              // 导入自带 = true（图谱标签优先级低于用户新增）
}

export interface Primer {
  id: string;
  name: string;                   // 如 'F-primer-601'
  sequence: string;               // 引物自身 5'→3' 序列（反向引物已是反向互补结果）
  bindStart: number;              // 在模板**正链**坐标系的结合区间（0-based 含）
  bindEnd: number;                // 0-based 不含
  strand: Strand;                 // 1 = forward（5' 端在 bindStart）；-1 = reverse（5' 端在 bindEnd-1）
  tm: number | null;              // 写入时按当时参数计算的 Tm（℃），null = 未计算
  color: string;
  createdAt: number;
}
```

> **Primer.sequence 与 bindStart/bindEnd 的关系（必须记住）**
> - forward：`sequence === doc.sequence.slice(bindStart, bindEnd)`
> - reverse：`sequence === reverseComplement(doc.sequence.slice(bindStart, bindEnd))`
> 这条不变量由 `__tests__/primers.spec.ts` 断言，任何 UI 代码都不得自行反转。

### 3.4 酶

```ts
export interface Enzyme {
  name: string;                   // 'EcoRI'
  site: string;                   // IUPAC 识别序列，长度 1..8（实测 1 与 2 也存在）
  cutTop: number;                 // f5：正链切口 = siteStart + cutTop，可为负或 > site.length（类型 IIS）
  cutBottom: number;              // f3 原值：>=0 时绝对偏移 = f3；<0 时绝对偏移 = site.length + f3
  cutBottomAbs: number;           // ★ 派生并缓存：f3 >= 0 ? f3 : site.length + f3（加载时算好，全库复用）
  overhang: number;               // o：<0 → 5' 突出 |o| nt；>0 → 3' 突出 o nt；0 → 平末端
  overhangSeq: string;            // os：可含 N，且长度可能与 |o| 不一致（如 TspRI），**禁止据此推导 o**
  optimalTemp: number;            // t（℃）
  inactiveTemp: number;           // it（℃）
  common: boolean;                // c === 1
  source: string;                 // 'NEB' | 'REBASE'
  isPalindromic: boolean;         // ★ 派生：site === reverseComplement(site)
  isExotic: boolean;              // ★ 派生：site.length < 4 || cutTop > site.length || cutBottomAbs > site.length || cutBottomAbs < 0
}

export interface EnzymeSite {
  enzyme: string;                 // 酶名
  strand: Strand;                 // 1 = 位点在正链；-1 = 位点在负链（识别序列出现在 rc 上）
  siteStart: number;              // 识别序列在正链的起点（0-based）
  siteEnd: number;                // = siteStart + site.length
  cutTop: number;                 // 正链切口绝对坐标，已规范到 [0, seqLength)
  cutBottom: number;              // 负链切口绝对坐标，已规范到 [0, seqLength)
  ambiguous: boolean;             // 位点内出现简并/未知碱基（N/R/Y…），结果为「可能位点」
}
```

> **为什么 `overhang` / `overhangSeq` 是权威、`cutTop` / `cutBottom` 只用于画切口**
> 实测数据自相矛盾：BsaI `f5=7, f3=5`（差 2）但 `o=-4`；SapI 差 4 但 `o=-3`；TspRI `o=10` 而 `os='NNCASTGNN'`（9 字符）。
> 结论：**突出端信息只读 `o`/`os`，切口位置只读 `f5`/`f3`，两者绝不互相推导**。
>
> **切口坐标的语义**：`cutTop` / `cutBottom` 是「切口位于该 0-based 下标的**紧前方**」，即介于 `cutTop-1` 与 `cutTop` 之间（显示为 1-based 时是 `cutTop` 与 `cutTop+1` 之间）。
> 例：EcoRI 位点 `siteStart = 820`、`site.length = 6`、`f5 = 1` → `cutTop = 821`，即在 1-based 第 821 与 822 个碱基之间切开（`G↓AATTC`）。

### 3.5 选区 / 视图 / 设置

```ts
export interface Selection {
  range: Range | null;            // 已规范化；null = 无选区
  activeHandle: 'start' | 'end' | null;   // 当前正在拖的手柄
  dragging: boolean;
}

export type SeqViewMode = 'multi' | 'single';

export interface SeqViewPrefs {
  mode: SeqViewMode;
  fontSizePx: number;             // 8..32，默认 14
  colorBases: boolean;            // 关闭后纯前景色
  showTranslation: boolean;
  showFeatureTrack: boolean;
  showEnzymeTrack: boolean;
  showRuler: boolean;
  translationFrames: Array<0 | 1 | 2>;
}

export type ThemeMode = 'light' | 'dark' | 'system';
export type Language = 'zh' | 'en';

export interface TmOptions {
  primerConc: number;             // µM，0.05..5，默认 0.25
  naConc: number;                 // mM，1..1000，默认 50
  mgConc: number;                 // mM，0..20，默认 0
  dntpConc: number;               // mM，0..5，默认 0
}

export interface PrimerParams {
  lenMin: number;   // 18（15..30）
  lenMax: number;   // 25（18..35）
  tmMin: number;    // 57（45..72）
  tmMax: number;    // 63（50..75）
  gcMin: number;    // 40（20..80）
  gcMax: number;    // 60（30..90）
  productMin: number; // 100（40..20000）
  productMax: number; // 2000（100..20000）
}

export interface AppSettings {
  schemaVersion: number;          // 1
  themeMode: ThemeMode;
  language: Language;
  tm: TmOptions;
  primerParams: PrimerParams;     // 引物设计页的「记住上次参数」
  enzymeSet: 'common' | 'all';
  myEnzymes: string[];            // 「我的酶」= 用户勾选的酶名
  seqView: SeqViewPrefs;
  exportLineWidth: 60 | 70;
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
}
```

### 3.6 引物设计结果

```ts
export type PrimerWarning =
  | 'homopolymer'    // 同聚物 >= 5
  | 'gcClampWeak'    // 3' 末端非 G/C
  | 'gcClampHeavy'   // 3' 末端连续 >= 3 个 G/C
  | 'hairpin'        // 自身发夹（茎 >= 4，环 >= 3）
  | 'selfDimer'      // 自身二聚体（互补连续 >= 5）
  | 'endDimer';      // 与配对的另一条 3' 端互补连续 >= 4

export interface CandidatePrimer {
  start: number;        // 0-based（模板正链坐标）
  end: number;
  sequence: string;     // 5'→3'
  tm: number;           // ℃，1 位小数
  gc: number;           // %，1 位小数
  len: number;
  strand: Strand;       // 1 = forward，-1 = reverse
  warnings: PrimerWarning[];
}

export interface PrimerPair {
  id: string;
  score: number;              // 0..100 整数
  forward: CandidatePrimer;
  reverse: CandidatePrimer;
  productStart: number;       // = forward.start
  productEnd: number;         // = reverse.end（正链坐标，不含）
  productSize: number;        // = productEnd - productStart
  tmDelta: number;            // |TmF - TmR|，1 位小数
  warnings: PrimerWarning[];  // 两条引物的并集 + endDimer
}

export interface RelaxHint {
  param: 'tm' | 'gc' | 'len' | 'product' | 'region';
  suggested: { min: number; max: number };
}

export interface PrimerDesignResult {
  pairs: PrimerPair[];          // 已按 score 降序，最多 20
  relaxedHints: RelaxHint[];    // 无结果时的「放宽哪个条件」建议
  regionTooShort: boolean;      // 选区 < productMin
  evaluatedPairs: number;       // 调试用
  elapsedMs: number;
}
```

### 3.7 比对结果

```ts
export type AlignOpKind = 'M' | 'X' | 'I' | 'D';   // 参考为基准：I = 读段相对参考有插入；D = 缺失
export interface AlignOp { kind: AlignOpKind; length: number }

export interface AlignDiff {
  kind: 'mismatch' | 'insertion' | 'deletion';
  refPos: number;        // 0-based，环状已取模到 [0, len)
  queryPos: number;      // 0-based，读段坐标
  refBase: string;       // 可能多字符（连续 indel 已合并）
  queryBase: string;
  length: number;        // 1 = 单碱基
}

export interface AlignResult {
  strand: Strand;              // 读段相对参考的方向
  refRange: Range;             // 覆盖区间（环状可 end > len）
  queryRange: Range;           // 读段上的有效区间
  identity: number;            // %，1 位小数
  matchCount: number;
  mismatchCount: number;
  insertionCount: number;
  deletionCount: number;
  alignedLength: number;       // = match + mismatch + insertion + deletion
  cigar: AlignOp[];
  diffs: AlignDiff[];          // 按 refPos 升序
  diagonal: number;            // 主对角线 refPos - queryPos
  seedVotes: number;           // 投票数（低于阈值即判定无匹配）
  elapsedMs: number;
}
```

### 3.8 布局与几何（视图层专用，但定义在 types 以便 core 单测）

```ts
export interface SeqLayout {
  charWidth: number;      // px，等宽字符宽
  lineHeight: number;     // px
  basesPerLine: number;   // 30..120，10 的倍数
  groupSize: number;      // 10
  gutterWidth: number;    // 行首坐标列宽
  contentWidth: number;
  totalLines: number;
  viewportHeight: number;
}

export interface LabelInput {
  id: string;
  angleDeg: number;       // 标签锚点角度（环）或 x 比例（线）
  text: string;
  priority: number;       // 数值越大越优先：引物 30 > 用户特征 20 > 文件特征 10
  anchorX: number;
  anchorY: number;
}

export interface LabelLayoutItem extends LabelInput {
  placed: boolean;
  lane: number;           // 径向层号
  x: number; y: number;   // 文字基线起点
  leaderEndX: number; leaderEndY: number;
}

export interface MapViewport {
  rotationDeg: number;    // 环形旋转角，默认 0
  zoom: number;           // 0.5..4
  panX: number; panY: number;
  topology: Topology;
}
```

---

## 4. 坐标系约定（**最高优先级契约，全员必须遵守**）

### 4.1 三条铁律

1. **内部存储一律 0-based 半开区间 `[start, end)`。** 任何 `start === end` 表示空区间。任何 `end - start` 就是碱基数。
2. **只在两个边界做转换**：解析入口（文件 → 内部）与显示/序列化出口（内部 → 1-based 闭区间）。**UI 组件、store、算法内部禁止出现 `-1` / `+1` 的手写偏移。**
3. **显示一律 1-based 闭区间**，形如 `601–626`（26 bp）。`format.ts` 是唯一格式化入口。

### 4.2 GenBank 1-based 闭区间转换规则

| 文件写法 | 含义 | 内部 Range |
|---|---|---|
| `821..1120` | 正链，含 821 与 1120 | `{start: 820, end: 1120}` |
| `complement(821..1120)` | 负链同区间 | `{start: 820, end: 1120, strand: -1}` |
| `complement(join(4600..4732,1..120))` | 跨原点 | `{start: 4599, end: 4852}`（= len + 120），strand −1 |
| `join(100..200,300..400)` | 两段（中间有真实间隙） | `{start: 99, end: 400}`，间隙**被合并**（P0 简化，见假设 A2） |
| `123` | 单碱基 | `{start: 122, end: 123}` |
| `<1..50` / `>100..200` | 不精确边界 | 去掉 `<>` 按精确处理 |

- **解析**：`parseGenBankLocation(loc, len)` 返回 `{ range, strand }`，内部用 `normRange` 规范化。
- **写出**：`formatGenBankLocation(range, len, strand, topology)`，环状跨原点时输出 `complement(join(a..len,1..b))` 形式；线性直接 `a..b`。
- GenBank **不写颜色**（`/color` 非标准），颜色用 `/ApEinfo_fwdcolor` + `/ApEinfo_revcolor` qualifier 往返（SnapGene/BenchGo 均识别），并在 `qualifiers` 中保留原始其它 qualifier。

### 4.3 环状序列跨原点的表示（唯一方案）

**采用「end 允许超过 length」的单向延长表示**，不用「start > end」：

```
序列长度 L = 4732
跨原点特征覆盖 4600..120（1-based）
  → start = 4599, end = 4732 + 120 = 4852
  → 展示长度 = 4852 - 4599 = 253 bp ✓
```

理由（写进代码注释）：
1. 只有一个不变量 `start < end`，**所有比较、排序、二分、命中测试都不需要 case 分支**。
2. 编辑位移（插入/删除）时坐标只需整体加减，**不需要重新规范化**，避免「插入后特征突然跳到另一处」这类经典 bug。
3. 跨原点特征在虚拟列表渲染时，`[start, min(end, scrollEnd)]` + `[max(start, scrollStart), end]` 自然拆成两段，无需特殊路径。

不变量：
```ts
// linear  : 0 <= start < end <= seqLength
// circular: 0 <= start < seqLength && start < end <= start + seqLength
```
**禁止**出现 `end > start + seqLength`（等于绕圈两次以上，无生物学意义）。

### 4.4 规范化与转换函数签名（`core/coords.ts`）

```ts
/** 任意输入 → 规范 Range。输入 start>end 时：linear 自动交换；circular 视为跨原点（end += L）。 */
export function normRange(start: number, end: number, len: number, topo: Topology): Range;

/** 环状语义下的真实长度（linear 时 = end - start） */
export function rangeLength(r: Range, len: number, topo: Topology): number;

/** 是否跨原点 */
export function wrapsOrigin(r: Range, len: number): boolean;

/** 拆成 1~2 段，全部落在 [0, len)：用于序列切片与分段绘制 */
export function splitRange(r: Range, len: number): Range[];

/** 环状下标取模 */
export function wrapIndex(i: number, len: number): number;

/** 取子串（自动处理环状跨原点） */
export function sliceRange(seq: string, r: Range, topo: Topology): string;

/** 0-based → 1-based 显示值 */
export function toDisplayBase(i0: number, len: number): number;

/** 1-based 用户输入 → 0-based（越界夹取到 [0, len-1]） */
export function fromDisplayBase(i1: number, len: number): number;

/**
 * 编辑联动：序列在 at 处删除 del 个碱基并插入 insLen 个碱基后，
 * 一个旧特征区间变成什么。返回 null = 该特征被完全删除。
 * 规则：完全在 at 左侧不动；完全在 at 右侧整体平移 (insLen - del)；
 *       跨越 at 时 start 夹到 at，end 平移；结果 start>=end 则返回 null。
 */
export function shiftFeatureAfterEdit(
  r: Range, at: number, delCount: number, insLen: number,
  len: number, topo: Topology
): Range | null;

/** GenBank location → 内部 Range */
export function parseGenBankLocation(loc: string, len: number, topo: Topology): { range: Range; strand: Strand };

/** 内部 Range → GenBank location 字符串 */
export function formatGenBankLocation(r: Range, len: number, strand: Strand, topo: Topology): string;

/** 「把整个序列从 start 处线性化」：用于引物设计/比对等需要一段连续序列的算法 */
export interface LinearWindow { seq: string; toDoc: (i: number) => number; fromDoc: (i: number) => number; }
export function linearize(seq: string, start: number, length: number, topo: Topology): LinearWindow;
```

### 4.5 闭合性自检清单（写在 `coords.spec.ts` 里）

- [ ] `normRange(0, L, L, 'circular')` → `{0, L}`（整圈，不是 `{0,0}`）
- [ ] `normRange(4600, 120, 4732, 'circular')` → `{4600, 4852}`
- [ ] `normRange(120, 4600, 4732, 'linear')` → `{120, 4600}`（自动交换）
- [ ] `splitRange({4600, 4852}, 4732)` → `[{4600,4732},{0,120}]`
- [ ] `sliceRange` 对上述区间返回 253 个字符，且等于 `seq.slice(4600)+seq.slice(0,120)`
- [ ] 跨原点特征插入 10 bp 于 `at=4700` 后，`end` 变为 `4922`，`rangeLength` 仍为 253
- [ ] `formatGenBankLocation` → `parseGenBankLocation` 往返 20 个 case 全部相等

---

## 5. 核心算法契约

### 5.1 `calculateTm` / `gcContent`（`core/tm.ts`、`core/seq.ts`）

```ts
export function gcContent(seq: string): number | null;      // % 0..100，1 位小数；无可计碱基返回 null
export function calculateTm(seq: string, opts: TmOptions): number | null;  // ℃，1 位小数
export function calculateTmDebug(seq: string, opts: TmOptions):
  { tm: number | null; dh: number; ds: number; fGC: number; saltTerm: number };
```

**参数与公式（写死，不接受改动）**

SantaLucia 1998 统一最近邻参数（ΔH kcal/mol，ΔS cal/(mol·K)）：

| 二核苷酸 | ΔH | ΔS |  | 二核苷酸 | ΔH | ΔS |
|---|---|---|---|---|---|---|
| AA/TT | −7.9 | −22.2 | | CT/GA | −7.8 | −21.0 |
| AT/AT | −7.2 | −20.4 | | GA/CT | −8.2 | −22.2 |
| TA/TA | −7.2 | −21.3 | | CG/CG | −10.6 | −27.2 |
| CA/GT | −8.5 | −22.7 | | GC/GC | −9.8 | −24.4 |
| GT/CA | −8.4 | −22.4 | | GG/CC | −8.0 | −19.9 |

起始项（initiation）：末端为 G/C：ΔH = +0.1，ΔS = −2.8；末端为 A/T：ΔH = +2.3，ΔS = +4.1。**两端各加一次。**

```
步骤 1（1 M 盐下的 Tm，单位 K）
  ΔH_total = Σ ΔH(NN) + Σ init(末端)
  ΔS_total = Σ ΔS(NN) + Σ init(末端)
  CT = opts.primerConc × 1e-6            // µM → M
  Tm_1M = (1000 × ΔH_total) / (ΔS_total + R × ln(CT / 4))     // R = 1.987
  ※ 若 seq 自互补（seq === revcomp(seq)）则用 ln(CT) 而非 ln(CT/4)

步骤 2（Owczarzy 2004 单价盐校正）
  [Na+]eq(mol/L) = ( naConc + 120 × sqrt(max(0, mgConc − dntpConc)) ) / 1000
  lnNa = ln([Na+]eq)
  1/Tm = 1/Tm_1M + (4.29×fGC − 3.95)×1e-5 × lnNa + 9.40e-6 × lnNa²
  Tm_C = 1/Tm − 273.15
```

**边界条件**
- `seq.length < 8` → `null`（UI 显示「过短」）。
- `seq` 含 `N` 或其他非 ACGT 字符 → `null`（宁可不说，不给错数）。
- `[Na+]eq <= 0` → 用默认 50 mM 并记 console.warn。
- 输入先 `toUpperCase()`；不做补齐、不 trim 中间空格（调用方保证已清洗）。
- **复杂度** O(n)，n ≤ 60 时 < 5 µs；不需缓存，但 `PrimerPage` 列表渲染用 `useMemo` 按 `(seq, opts)` 缓存。

**校准纪律（对 D2 的落地）**
用 10 条 18–30 bp、GC 35–65% 的参考引物与 SnapGene 对拍，目标每条误差 ≤ 0.5 ℃。
若出现**系统性**偏差（同号、量级一致）> 0.3 ℃，**只允许依次调整**：① `CT/4` 口径 ② 起始项口径（SnapGene 是否只加一次）③ 盐校正顺序。
**禁止**逐条 hack、禁止改 NN 参数、禁止引入 magic 常数。调整必须在 `tm.spec.ts` 中留下注释说明依据。

### 5.2 `findEnzymeSites`（`core/enzymes.ts`）

```ts
export function findSitesForEnzyme(seq: string, enzyme: Enzyme, topo: Topology): EnzymeSite[];
export function findEnzymeSites(
  seq: string, enzymes: Enzyme[], topo: Topology,
  opts?: { maxSitesPerEnzyme?: number /* 默认 500 */ }
): Map<string, EnzymeSite[]>;
export function cutOffsetAbs(enzyme: Enzyme): { top: number; bottom: number };
```

**IUPAC 位掩码**（A=1 C=2 G=4 T=8 → R=5 Y=10 S=6 W=9 K=12 M=3 B=14 D=13 H=11 V=7 N=15）

```ts
// 序列编码一次，全酶复用（这就是性能的关键）
seqCode: Uint8Array(n)   // A/C/G/T → 1/2/4/8；简并 → 对应掩码；未知字符 → 0
recMask: number[]        // 每个酶的识别序列掩码，加载时预计算并缓存

match(p) = ∀j<L: (seqCode[p+j] & recMask[j]) !== 0     // 语义：至少有一个可能的碱基相容
firstBaseQuickReject: (seqCode[p] & recMask[0]) === 0 → 跳过（约排除 3/4 位置）
```

**扫描流程**
1. `maxL = max(enzyme.site.length)`。
2. **线性**：缓冲 = `seq`，`p ∈ [0, n−L]`。
3. **环形**：缓冲 = `seq + seq.slice(0, min(maxL−1, n))`，**`p ∈ [0, n)`**（每个起点只算一次；允许匹配读越界，靠拼接缓冲实现）。
   - 若 `L > n` → 该酶跳过（记录 `console.warn`，UI 不显示）。
4. 双链：`isPalindromic === true` 只扫正链（正链命中即涵盖双链）；`false` 时额外用 `rc(site)` 再扫一遍，命中记为 `strand = -1`。
5. **去重**：`Set` 键 = `${enzyme}|${p}|${strand}`。回文酶在环形拼接下可能重复命中 `p` 与 `p+n`，必须在 `p ∈ [0,n)` 后按 `p` 去重。
6. `ambiguous = true` 当命中处任一 `seqCode` 的 popcount > 1。

**切口坐标**（关键，务必按此实现）

```ts
// 正链位点（strand = 1）
cutTop    = p + e.cutTop
cutBottom = p + e.cutBottomAbs        // cutBottomAbs 已在加载时派生

// 负链位点（strand = -1）：把酶自身坐标系翻转到正链坐标系
cutTop    = p + (e.site.length - e.cutBottomAbs)
cutBottom = p + (e.site.length - e.cutTop)

// 最后统一规范化
circular: wrapIndex(cut, n)           // 允许切口落在识别序列之外（类型 IIS，实测 50/197 个酶如此）
linear  : clamp(cut, 0, n)            // 越界夹取，UI 画在端点并标记为「切口在序列外」
```

**正确性验证用例（`enzymes.spec.ts`）**
- pEGFP-N1（4732 bp，环状）：EcoRI 唯一，切口 821（正链）/825（负链）——与 EnzymePage 显示一致。
- pUC19（2686 bp，环状）：`HindIII` 1 位点、`Sau3AI` 多位点，与 NEBcutter 抽检 20 个酶一致。
- 跨原点：在 4700 处插入 `GAATTC` 后 EcoRI 位点 `siteStart = 4700`，`cutTop` 应回绕为 `(4700+1) % 4738`。
- 类型 IIS：BsaI `GGTCTC` 在 100 处 → `cutTop = 107`，`cutBottom = 105`。
- 负链位点：`GGTCTC` 的反向互补 `GAGACC` 在 200 处 → BsaI `cutTop = 200 + (6−5) = 201`，`cutBottom = 200 + (6−7) = 199`。

**复杂度与预算**
- O(E × n) 首碱基拒绝 + O(命中 × L)。E=197、n=20 000 → 约 4×10⁶ 次廉价比较，**实测目标 ≤ 120 ms**（红线 300 ms）。n ≤ 5 000 时 ≤ 30 ms，主线程直接算；n > 50 000 或双酶切全组合（197²/2 ≈ 19 000 组）时走 Worker。
- 双酶切**不重扫序列**：双酶位点数 = 两酶位点数之和（无重叠时），重叠判定用 `siteStart` 相同或切口 ±1。因此双酶列表是 O(E²) 的纯算术，不触发扫描。

### 5.3 `designPrimers`（`core/primers.ts`）

```ts
export function designPrimers(input: {
  seq: string;                 // 已清洗大写
  topo: Topology;
  region: Range;               // 目标区间（0-based 半开，环状可跨原点）
  params: PrimerParams;
  tmOpts: TmOptions;
  maxPairs?: number;           // 默认 20
  scanWindow?: number;         // forward/reverse 各自从区间两端向内搜索的最大距离，默认 120
}): PrimerDesignResult;
```

**流程（六步，按序实现）**

**① 前置校验**
```
R = rangeLength(region)
if R < 60 → { pairs: [], regionTooShort: true, relaxedHints: [{param:'region', suggested:{min:60,max:R}}] }
if R > productMax → relaxedHints 追加 {param:'product', suggested:{min:R, max:R}}
```
`region` 用 `linearize()` 展开成连续字符串 `w.seq`，索引换算用 `w.toDoc / w.fromDoc`（环状必需）。

**② Tm 的 O(1) 计算（性能钥匙）**
预先对 `w.seq` 建三组前缀和：`dhPrefix`（相邻二核苷酸 ΔH 累加）、`dsPrefix`、`gcPrefix`。
任意窗口 `[i,j)` 的 Tm 由 `dhPrefix[j-1]-dhPrefix[i]` + 两端 init 项 + O(1) 盐校正得到。
→ 单次 Tm 求值从 O(L) 降到 **O(1)**，这是整个引物设计能在 100 ms 内完成的前提。

**③ 候选生成与过滤**
```
forward：for s in [region.start, min(region.end - productMin, region.start + scanWindow)]
             for len in [lenMin..lenMax]  (8 个)
               如果 s+len <= region.end → 评估
reverse：for e in [max(region.start + productMin, region.end - scanWindow), region.end]
             for len in [lenMin..lenMax]
               如果 e-len >= region.start → 评估（结合区间 [e-len, e)）
```
过滤（**硬性，不通过即丢弃**）：
1. 长度在 `[lenMin, lenMax]`
2. Tm 在 `[tmMin, tmMax]`
3. GC 在 `[gcMin, gcMax]`
4. 无 ≥ 5 连续同碱基（`AAAAA`/`TTTTT`/`GGGGG`/`CCCCC`）
5. 3′ 端最后 1 个碱基必须是 G 或 C（GC clamp，D3）；若因此无候选 → 自动放宽为「3′ 端最后 3 个碱基中至少 1 个 G/C」，并在结果里加 `gcClampWeak` 警示而非丢弃（**降级顺序写死：先放宽 clamp，再放宽 Tm，最后放宽长度**）
6. 序列与 `w.seq` 对应片段逐字符相等（自检断言，防坐标错）

候选上限：每侧 **400** 条（超额时按 `|Tm − (tmMin+tmMax)/2|` 升序取前 400）。

**④ 配对与产物约束**
```
pairs = []
for f in forwards:
  for r in reverses:
    size = r.end - f.start
    if size < productMin or size > productMax: continue
    if f.start >= r.start: continue                 // 不允许重叠
    pair = scorePair(f, r)
    if pairs.length >= 20000: break outer            // 组合上限，防爆
```
按实例规模估算：400 × 400 = 160 000 组合，其中产物约束通常滤掉 80%+。**必须按 `productMin/productMax` 先做区间二分**（reverses 按 `end` 升序，用 `lower/upper bound` 取候选子集），把有效比较压到 ~2×10⁴。

**⑤ 评分（写死公式，可解释、可测）**
```
score = 100
      − 2.5 × |TmF − TmR|                       // Tm 匹配是引物对最重要的指标
      − 0.5 × (|lenF − 20| + |lenR − 20|)       // 偏好 20 bp
      − 0.4 × (|GCF − 50| + |GCR − 50|)         // 偏好 GC 50%
      − 6   × warnings.length                   // 每条警示扣 6（D3：只扣分不阻断）
score = clamp(round(score), 0, 100)
```
`warnings` 来源：
- `hairpin`：茎长 4–6，环 ≥ 3，`seq[i..i+k) === rc(seq[j..j+k))`（O(L²·k)，L ≤ 35 可忽略）
- `selfDimer`：自身与自身反向互补滑动，最长互补连续 ≥ 5
- `endDimer`：F 末 8 bp 与 R 末 8 bp 的反向互补最长连续 ≥ 4
- `homopolymer` / `gcClampWeak` / `gcClampHeavy`（最后 3 bp 全 G/C）

**⑥ 输出**
按 `score` 降序取前 `maxPairs`（默认 20）。全部候选都不满足时：
```ts
relaxedHints = [
  { param:'tm',      suggested: { min: tmMin-4, max: tmMax+4 } },
  { param:'gc',      suggested: { min: gcMin-10, max: gcMax+10 } },
  { param:'len',     suggested: { min: lenMin-3, max: lenMax+3 } },
  { param:'product', suggested: { min: productMin, max: Math.max(productMax, R) } },
]
```
UI 只呈现第一张卡（最可能奏效的）+「一键放宽」按钮（按顺序尝试，首个出结果的生效）。

**复杂度**：候选生成 O((scanWindow+8) × 8) ≈ 1 000 次 O(1) Tm；配对 O(2×10⁴ × 25) ≈ 5×10⁵ 次比较。
**预算：20 kb 序列、默认参数下 ≤ 120 ms**（红线 500 ms，含防抖）。测试基线写进 `primers.spec.ts`。

**已知回测用例**：pEGFP-N1 上 `region = [600, 900)`（0-based），默认参数必须返回 ≥ 4 对，且第 1 对的 forward `sequence === seq.slice(A, A+len)` 精确匹配。

### 5.4 `alignPair`（`core/align.ts`）

P0 只做「一条读段 vs 参考」（D4）。必须**可落地、可在手机上 1 s 内跑完**——因此不用 Smith-Waterman 全局，而是 **种子定位 + 带状精修**。

```ts
export interface AlignOptions {
  k: number;                 // 默认 12
  band: number;              // 默认 64
  maxSeedHits: number;       // 默认 64（在 query 索引里，同一 k-mer 出现次数超此值则丢弃该 k-mer，抗重复）
  minSeedVotes: number;      // 默认 8
  matchScore: number;        // +2
  mismatchPenalty: number;   // −3
  gapOpen: number;           // −6
  gapExtend: number;         // −1
  minIdentity: number;       // 默认 0.50
  minAlignedLength: number;  // 默认 30
  tryReverseComplement: boolean; // 默认 true
}

export function alignPair(
  reference: string, query: string, topo: Topology, opts?: Partial<AlignOptions>
): AlignResult | null;      // null = 未找到匹配区段
```

**算法四阶段**

**阶段 0｜预处理**
```
refScan = topo === 'circular'
        ? reference + reference.slice(0, Math.min(query.length + k, reference.length))
        : reference
   ※ 环状参考必须补尾巴，否则跨原点的读段（临床/质粒测序很常见）会被判「无匹配」
```

**阶段 1｜k-mer 种子（在 query 上建索引，扫 reference）**
```
编 2-bit 编码（A=0 C=1 G=2 T=3），遇到 N 及以上重置窗口（k-mer 含 N 直接弃用）
index: Map<number, number[]>   // key = k-mer 编码，value = 在 query 中的所有位置
      建索引时若某 k-mer 在 query 中出现 > maxSeedHits 次 → 丢弃（低复杂度片段）
扫 refScan 的每个滚动 k-mer：
   for each qPos in index.get(code) ?? []:
        votes[refPos - qPos] += 1
```
> **为什么在 query 上建索引而不是 reference**：query 只有 ≤3 kb（索引内存 O(m)），reference 可能 2 Mb（F-06 允许）。若在 reference 上建索引，2 Mb 会产生 2×10⁶ 个 Map entry ≈ 数十 MB 且 GC 压力巨大，低端机必然 OOM。反过来扫 reference 是纯 O(n) 流水，内存恒定。
>
> **投票结构**：`Int32Array(n + m + 1)`，索引 = `diagonal + m`（diagonal ∈ [−m, n]）。避免用 Map，省 10 倍内存。

**阶段 2｜选主对角线**
取票数最高的对角线 `d1`；再把与它相差 ≤ 4 的票数合并为同一簇（容忍种子在 indel 附近的抖动）。
若簇票数 < `minSeedVotes` → 尝试反向互补（`tryReverseComplement`），仍不足则返回 `null`。
取第二簇 `d2`（相距 > band）作为备选，只在前者精修失败（identity < minIdentity）时才用。

**阶段 3｜banded affine Gotoh 精修**
- 参考窗口：`[d − band, d + m + band)`，裁剪到 `refScan` 范围内；`bw = 2·band + m`。
- **半全局（glocal）**：query 必须全长参与；参考两端 gap 不罚分（Sanger 读段是参考的子串）。首行/首列初始化为 0，终点取末行（query 末尾）最大值。
- 三矩阵 M/Ix/Iy，回溯方向压进 `Uint8Array((m+1)*(bw+1))`（每格 2 bit 存 `M/Ix/Iy` + 1 bit 存是否来自 gap open）。**内存为 1 byte/cell**：`3001 × 289 ≈ 867 KB`，可控。
- 若 `m > 10 000`（超长读段）：先按 1 000 bp 切片分别比对再拼接（P1 才需要，P0 加断言拦截并提示）。

**阶段 4｜输出**
```
cigar:    合并连续同类操作（M/X/I/D 游程）
diffs:    连续同类差异合并为一条（length > 1），refPos 环状取模
identity: (matchCount / alignedLength) × 100，1 位小数     ← 定义与 PRD AL-03 一致
refRange: [refStart, refEnd)，环状若 end > len 保留原值（表示跨原点）
strand:   用了 revcomp 则 −1，并把 queryPos 反算回原始读段坐标
```

**复杂度与性能预算（写进 README 的性能红线）**

| 场景 | 计算量 | 预算（2019 年中端 Android，Chrome 内核） |
|---|---|---|
| 20 kb 参考 + 800 bp 读段 | 种子 20 k + DP 64×800×3 | **≤ 120 ms** |
| 20 kb 参考 + 3 kb 读段 | 种子 20 k + DP 64×3000×3 | **≤ 350 ms** |
| 2 Mb 参考 + 3 kb 读段 | 种子 2 M + DP 同上 | ≤ 900 ms（F-06 只要求不崩，不要求快） |
| 完全无匹配 | 种子阶段即返回 null | ≤ 50 ms |

**必测用例（`align.spec.ts`）**
1. 正向完美匹配：`identity === 100.0`，`refRange` 起点精确。
2. 反向互补：读段取 rc 后，`strand === -1` 且 `refRange` 与原区间一致。
3. 含 1 错配 + 1 缺失 + 1 插入：三类计数各为 1，`diffs[].refPos` 与手工标注一致。
4. 环状跨原点读段（参考 4732，读段覆盖 4600..200）：`refRange = {4600, 4932}`，不返回 null。
5. 完全无关序列（随机 800 bp）：返回 `null`（UI 显示「未找到匹配区段」）。
6. 读段含 20 个 N：不崩，N 处计为 mismatch。

### 5.5 `translate` / 序列工具（`core/geneticCode.ts`、`core/seq.ts`）

```ts
export const GENETIC_CODE: Readonly<Record<string, string>>;   // 64 项，'TAA' → '*'
export function translate(seq: string, frame: 0 | 1 | 2): string;
export function complement(seq: string): string;               // 支持 IUPAC，未知字符原样
export function reverseComplement(seq: string): string;
export function sanitizeSequence(raw: string): string;         // 去空白/数字/换行，转大写，非 [A-Z-] 丢弃
export function hasHomopolymer(seq: string, n?: number): boolean;   // 默认 5
export function longestRun(seq: string): number;
export function fnv1a(bytes: Uint8Array): string;              // 用于 SourceInfo 完整性校验
```

- `translate` 从 `frame` 位置起三联体读取，末尾不足 3 个碱基丢弃；简并/未知密码子 → `'X'`。
- 显示层终止符用 `'*'`（避免与字母混淆），UI 上渲染为醒目方块（`#B3261E` 底色）。
- **翻译与碱基三联体对齐**由 `SeqLine` 保证：翻译字符宽 = 3 × charWidth，用 `letter-spacing` 而不是单独 div。

### 5.6 环形/线形图谱几何（`core/geometry.ts`）

```ts
/** 碱基下标 → 角度（度）。0 号碱基在 12 点方向（−90°），顺时针增长 */
export function angleOfBase(index: number, len: number, rotationDeg: number): number;

export function polarToXY(cx: number, cy: number, r: number, angleDeg: number): Point;

/** 弧 path。跨度 >= 359.99° 时自动拆两段（SVG A 命令不能画整圆）。
 *  startAngle/endAngle 任意（可跨 360/负数），内部已规范化。 */
export function arcPath(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string;

/** 带方向箭头的弧（在 endAngle 处加三角），用于特征与引物 */
export function arrowArcPath(cx: number, cy: number, r: number, startAngle: number, endAngle: number, arrowSize: number): string;

/** 标签布局：径向分层 + 角度区间贪心 + 冲突折叠 */
export function layoutLabels(
  items: LabelInput[],
  opts: {
    cx: number; cy: number; radius: number;
    laneGap: number;          // 径向层间距 px，默认 18
    maxLanes: number;         // 默认 6
    minAngularGapDeg: (lane: number) => number;  // (labelWidth + 8) * 360 / (2πr)
    labelWidth: (text: string) => number;        // 用 canvas measureText 预算，禁止运行时逐帧测
  }
): { placed: LabelLayoutItem[]; overflow: Array<{ startAngle: number; endAngle: number; count: number; midAngle: number }> };

/** 缩放平移：把视口变换应用到一个「屏幕坐标 → 碱基」的反查函数上，供点击命中 */
export function screenToAngle(p: Point, cx: number, cy: number, rotationDeg: number): number;
export function angleToBase(angleDeg: number, len: number, rotationDeg: number): number;
```

**关键实现约定**

| 项 | 约定 |
|---|---|
| 起始角 | `−90°`（12 点），顺时针。`angleOfBase(i) = −90 + 360·i/len + rotationDeg` |
| 弧半径分层（由内到外） | 骨架 `r` → 特征弧 `r`（`strokeWidth` 14）→ 引物箭头 `r+16` → 酶切刻度 `r+34` → 标签 `r+52` 起 |
| 跨原点弧 | 不需要特判：`startAngle = angleOfBase(start)`、`endAngle = startAngle + 360·(end−start)/len`，角度超出 360 时 `arcPath` 自动规范化 |
| 特征弧颜色 | 与序列页同源（`feature.color`），**同一 token 常量**，禁止两处各写一份 |
| 方向箭头 | `strand === 1` 箭头在 `endAngle` 端；`strand === -1` 在 `startAngle` 端；`strand === 0` 无箭头 |
| 缩放 | `zoom ∈ [0.5, 4]`，作用于整体 `<g transform="translate(cx,cy) scale(z) translate(-cx,-cy)">`；**不改半径计算**，避免弧线描边变形（`vector-effect="non-scaling-stroke"`） |
| 平移/旋转 | 环形：单指拖动改 `rotationDeg`（`Δangle` 直接来自 `atan2`），不做 pan；线形：改 `panX` |
| 复位 | 双击空白 → `rotationDeg=0, zoom=1, panX=0` |
| 点击命中 | 不用 SVG 元素事件（触控精度差），统一在容器上做 `screenToAngle → angleToBase`，再在 `features` 里二分查找 |
| 禁止滚动条 | 容器 `overflow: hidden; touch-action: none`；SVG 尺寸 = 容器尺寸（`ResizeObserver` 驱动） |

**标签避让具体算法（对应 M-05）**
```
1. 按 priority 降序排序（引物 30 > 用户特征 20 > 文件特征 10），同 priority 按角度升序
2. 逐条尝试放入 lane 0..maxLanes-1：
   for lane in 0..maxLanes-1:
     need = (labelWidth + 8) * 360 / (2π * (radius + lane*laneGap))   // 该层所需角间隙
     if 该 lane 内已放置的最近标签与当前角差 >= need → 放置成功
3. 全部 lane 失败 → 进入 overflow。扫描 overflow 列表，把角度相邻（差 < 12°）的合并为一个
   `{count, midAngle}`，在弧上渲染 `+N` 圆形徽标（点击展开 BottomSheet 列表）
4. 标签矩形裁剪：x/y 超出画布 padding 8 px 时，把文字 `text-anchor` 与基线内推，仍超则折叠
```
预算：**≤ 40 个标签被放置**；特征 > 60 时默认关闭标签图层（`uiStore` 自动决策，用户可强开）。

### 5.7 编辑联动（`core/edits.ts`）

```ts
export interface DocPatch {
  seqStart: number;        // 序列 splice 起点
  seqDeleteCount: number;  // 删除个数（插入为 0）
  seqInsert: string;       // 插入内容
  features: Feature[];     // 变更后的**完整**特征数组
  primers: Primer[];       // 变更后的**完整**引物数组
  label: string;           // i18n key，用于撤销提示与调试
}

export function applyInsert(doc: SequenceDoc, at: number, text: string): DocPatch;
export function applyReplace(doc: SequenceDoc, range: Range, text: string): DocPatch;
export function applyDelete(doc: SequenceDoc, range: Range): DocPatch;
export function applyFeatureAdd(doc: SequenceDoc, f: Feature): DocPatch;
export function applyFeatureUpdate(doc: SequenceDoc, before: Feature, after: Feature): DocPatch;
export function applyFeatureDelete(doc: SequenceDoc, id: string): DocPatch;
export function applyPrimersAdd(doc: SequenceDoc, primers: Primer[]): DocPatch;
export function invertPatch(patch: DocPatch, docBefore: SequenceDoc): DocPatch;   // 生成反向 patch
export function applyPatch(doc: SequenceDoc, patch: DocPatch): SequenceDoc;       // 纯函数，返回新对象
```

**规则（E-01 / E-02 的判定表）**

| 情形 | 特征处理 |
|---|---|
| 特征完全在编辑点左侧 | 不变 |
| 特征完全在编辑点右侧 | `start`、`end` 同加 `Δ = insLen − delCount` |
| 编辑点落在特征内部 | `end += Δ`（`start` 不变），特征被拉长/缩短 |
| 删除区间覆盖整个特征 | 从 `features` 移除，并在 Toast 提示「已移除 N 条注释 · 撤销」 |
| 结果 `end <= start` | 视为完全删除 |
| 环状跨原点特征 | 同一公式成立（因为 end 可 > len，不需要取模） |

引物同理（`bindStart/bindEnd`）；引物被部分删除时**直接移除**（半条引物无意义）。

---
## 6. 序列视图渲染策略

### 6.1 布局计算（一次算好，滚动时不重算）

```ts
// ui/seq/SeqVirtualList.tsx 内的纯函数，放 core/geometry.ts 便于单测
export function computeSeqLayout(input: {
  containerWidth: number; viewportHeight: number; fontSizePx: number; seqLength: number; mode: SeqViewMode;
}): SeqLayout;
```

```
MONO_RATIO  = 0.6                                   // ui-monospace / Roboto Mono 实测
charWidth   = round(fontSizePx * MONO_RATIO * 2) / 2 // 半像素对齐，避免累积错位
groupSize   = 10
groupGap    = charWidth * 0.5
gutterWidth = charWidth * 6 + 8                      // 行首坐标 "4,732" 宽度余量
availW      = containerWidth - gutterWidth - 16      // 左右 padding 各 8
perGroupW   = 10 * charWidth + groupGap
basesPerLine= 10 * clamp(floor(availW / perGroupW), 3, 12)     // 结果 ∈ [30, 120]
lineHeight  = round(fontSizePx * 1.55)
totalLines  = ceil(seqLength / basesPerLine)
```

**为什么是「10 的倍数」**：三联体（阅读框）与 10 分组必须同时对齐，否则翻译行会漂移。`basesPerLine` 取 10 的倍数，且 `groupSize = 10`，则 30/60/90/120 都能被 3 整除。

**缩放档位（V-09 要求 ≥6 档）**：`fontSizePx ∈ [8,10,12,14,16,18,20,24,28,32]` 共 10 档；捏合手势映射到连续值后 `snap` 到最近档，保证与 +/- 按钮一致。

### 6.2 行虚拟化

```
scrollTop          → firstVisibleLine = floor(scrollTop / lineHeight)
                   → renderFrom = max(0, firstVisibleLine - 2)          // overscan 2 行
                   → renderTo   = min(totalLines, firstVisibleLine + visibleLines + 2)
每行绝对定位 top = lineIndex * lineHeight（用 transform: translateY 提升合成层）
容器总高 = totalLines * lineHeight（用一个空 div 撑开）
```

**每屏元素上限（硬性）**

| 项 | 上限 | 超出时 |
|---|---|---|
| 渲染行数 | `visibleLines + 4`（≈ 26 行） | 不可能超出（公式保证） |
| 渲染碱基字符节点 | **3 500** | 若 `basesPerLine × renderedLines > 3500`，把 `basesPerLine` 降一档（最低 30） |
| 翻译行字符 | 1/3 碱基数 | `seqLength > 50 000` 时默认关翻译并 Toast 提示 |
| 特征条元素 | 40 | 超出时把小特征合并为灰色底带 + `+N` |
| 酶切标记 | 60 | 超出时按 x 坐标就近合并，显示 `•••` 可点开列表 |
| 图表 SVG 节点（环） | 弧 ≤ 120 + 标签 ≤ 40 + 刻度 ≤ 200 | 特征 > 200 时禁用标签、弧合并为连续带 |

**性能预算**：20 kb 序列（`basesPerLine=60` → 334 行）滚动时每帧只更新 `translateY` 与重算 26 行内容，**实测 60 fps**；`>5 kb` 单行模式默认关闭（V-01）。快速滑动时用 `isScrolling` 标志降级：滑行中只画行首坐标 + 灰条占位（`requestAnimationFrame` 停止 80 ms 后补碱基），避免掉帧。

### 6.3 单行模式降级

- 单行模式 = 一个横向滚动的超长行，直接渲染 `seq.length` 个 `<span>` 在 2 Mb 下必崩。
- **策略**：横向虚拟化——只渲染 `[floor(scrollLeft/charWidth) − 30, +200]` 区间的碱基（≈ 230 个节点），左右各留屏外 30 字符便于连续滑动。
- `seqLength > 20 000` 时禁用单行模式：Menu 项置灰 + 提示 `hint.seq.singleLineTooLong`。`>5 000` 时首次切换弹一次确认（`settings.seenLongSeqWarning` 记忆，只弹一次）。

### 6.4 选区命中测试与拖选

```ts
// ui/hooks/usePointerSelect.ts 暴露
export interface PointerSelectApi {
  hitTest(clientX: number, clientY: number): number | null;   // → 0-based 碱基下标
  onPointerDown(e: React.PointerEvent): void;
  onPointerMove(e: React.PointerEvent): void;
  onPointerUp(e: React.PointerEvent): void;
}
```

**命中测试（point → base）**
```
1. 缓存容器 getBoundingClientRect()（ResizeObserver + scroll 时失效）
2. x 相对内容左边界；若 x < gutterWidth → 落在行首坐标列 → 取该行第一个碱基
3. col = floor((x - 16) / (charWidth + groupGap / 10))     // 均摊到每个碱基
   ※ 更精确：groupIndex = floor((x-16) / perGroupW); inGroup = floor(余数 / charWidth); col = groupIndex*10+inGroup
4. row = floor((y + scrollTop) / lineHeight)               // 用容器内相对 y
5. base = row * basesPerLine + min(col, basesPerLine - 1)
6. 若 base >= seqLength → null（尾部空白区）
```

**拖选（V-07 要求两端手柄可独立拖）**
```
- 左右各 24 dp 死区：pointerStartX < 24 或 > width-24 → 忽略 down 事件（让给系统返回手势）
- `touch-action: pan-y`：垂直滑动交给浏览器滚动，水平拖动被我们接管
- 长按 150 ms（+ haptic）或直接在碱基上 pointerdown 后移动 > 8 px → 进入选区模式；
  进入时锁滚动（记录 scrollTop 并阻止默认）、显示「选区模式」提示条
- pointermove 只记录最新坐标到 ref，实际命中测试在 rAF 里做（每帧最多 1 次）
- 自动滚动：指针在距容器顶/底 48 px 内时，每帧滚动 12 px（距离越近越快，最多 24 px）
- 手柄拖动：手柄元素自身捕获 pointer（pointerdown stopPropagation），把焦点端设为 activeHandle
- pointerup：解除锁滚动、隐藏提示、触发 200 ms 内的 Tm/GC 计算（V-07 / PR-05）
- 选区最小 1 bp：规范化后 start < end；反向拖过头自动交换 anchor/focus
```

### 6.5 轨道区（Ruler / FeatureTrack / EnzymeTrack）

**关键决策：轨道与「当前序列可视窗口」对齐，而非全序列缩略图。**
依据 V-05「缩放后刻度与碱基不错位（对齐误差 ≤ 1 字符宽）」——只有窗口对齐才可能满足。

```
windowStartBase = renderFrom * basesPerLine
windowEndBase   = min(seqLength, (firstVisibleLine + visibleLines) * basesPerLine)
xOf(base) = 16 + floor((base - windowStartBase) / basesPerLine) * perGroupW
          + ((base - windowStartBase) % basesPerLine) * (charWidth + groupGap/10)
```

- **Ruler**：候选步长 `[1,2,5,10,20,50,100,200,500,1000,2000,5000,10000,20000,50000]`，取首个满足 `step * charWidth >= 64 px` 的步长；刻度文字用 `k` 单位当 `step >= 1000`（`1.5k`）。
- **FeatureTrack**：高度 3 道 × 14 dp（总高 42 dp）。每个特征算 `x1/x2`（用 `xOf` 对 `start`/`end` 夹取到窗口），与已有道做区间冲突检测，放不下就换道；3 道都满 → 归入合并灰带。整个轨道是一个 44 dp 触控区，点击时按 x 反查碱基，再二分找最近特征（容差 ±4 px）。
- **EnzymeTrack**：高度 24 dp。位点画 1 dp 竖线 + 下方 `▼` + 酶名（宽度够才画，不够只画 `▼`）。密集时按 x 排序后 `x` 差值 < 10 px 的合并，显示 `•••n`。
- **跨原点特征**：`splitRange` 拆成两段分别画，视觉上首尾各一截，正确表达「绕到另一头」。

---

## 7. 状态管理

### 7.1 `docStore`（`src/store/docStore.ts`）

```ts
interface DocState {
  current: SequenceDoc | null;             // 当前打开的文档（完整对象）
  recent: RecentEntry[];                   // 最近 20，已按 lastOpenedAt 降序
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;                    // i18n key
  undoStack: HistoryEntry[];               // 上限 30
  redoStack: HistoryEntry[];
  originalBlobKey: string | null;          // 「恢复原始文件」用的原始字节 key
  largeFileMode: boolean;                  // > 200 kb 时降级（关翻译、关实时酶切）
}
interface DocActions {
  boot(): Promise<void>;
  importBytes(bytes: Uint8Array, fileName: string, mime?: string, presetFormat?: FileFormat): Promise<ImportOutcome>;
  importFastaRecord(pending: PendingFasta, index: number): Promise<ImportOutcome>;
  open(docId: DocId): Promise<void>;
  close(): void;
  commit(patch: DocPatch): void;           // 应用 patch + 入栈 + dirty=true + 清 redo
  undo(): void;
  redo(): void;
  addFeature(f: Omit<Feature, 'id'>): void;
  updateFeature(id: string, next: Partial<Feature>): void;
  deleteFeature(id: string): void;
  addPrimers(primers: Omit<Primer, 'id' | 'createdAt'>[]): void;
  rename(docId: DocId, name: string): Promise<void>;
  remove(docId: DocId): Promise<void>;
  flush(): Promise<void>;                  // 落盘（编辑防抖 800 ms 后自动调用）
  restoreOriginal(): Promise<void>;        // D5：从 gp-files 重新解析原始字节
}
```

### 7.2 `uiStore`（`src/store/uiStore.ts`）

```ts
interface UiState {
  tab: 'files' | 'seq' | 'map' | 'analyze' | 'more';
  subPage: null | 'enzyme' | 'primer' | 'align' | 'settings';
  themeMode: ThemeMode;
  resolvedMode: 'light' | 'dark';          // system → 实际值
  language: Language;
  seqView: SeqViewPrefs;
  selection: Selection;
  focusBase: number | null;                // 需要「高亮 1 s」的目标碱基
  highlightRange: Range | null;            // 由酶切/比对/搜索驱动的临时高亮
  highlightSource: 'none' | 'enzyme' | 'align' | 'search' | 'goto';
  search: { open: boolean; query: string; hits: number[]; activeIndex: number };
  enzymeSheet: { open: boolean; enzyme: string | null; siteIndex: number };
  dialog: null | 'goto' | 'edit' | 'feature' | 'more' | 'viewerSettings' | 'language' | 'fastaPicker';
  editingFeatureId: string | null;
  confirm: { open: boolean; titleKey: string; bodyKey: string; onConfirm: (() => void) | null };
  toast: { open: boolean; textKey: string; params?: Record<string, string | number>; actionKey?: string; onAction?: () => void };
  longSeqWarningAcknowledged: boolean;
}
interface UiActions { /* setTab, goSubPage, back, setTheme, setLanguage, setSelection, clearSelection,
                         openDialog, closeDialog, showToast, dismissToast, setHighlight, setSearch, ... */ }
```

**导航与 Android 返回键（不用 router 的收益）**
```
back():  confirm.open ? 关 confirm
       : dialog !== null ? 关 dialog
       : subPage !== null ? subPage = null
       : tab !== 'seq' && hasDoc ? tab = 'seq'
       : tab === 'seq' && selection.range ? 清除选区
       : null   // 交给系统：@capacitor/app backButton → 二次按退出
```

### 7.3 `analysisStore`（`src/store/analysisStore.ts`）

```ts
interface AnalysisState {
  // 酶库
  enzymes: Enzyme[];                       // 启动后一次性加载（197 条）
  enzymeSet: 'common' | 'all';
  myEnzymes: string[];
  enzymeQuery: string;
  hideZeroSites: boolean;
  uniqueOnly: boolean;
  selectedEnzymes: string[];               // 显示在序列/图谱轨道的酶（默认 []
  // 位点缓存（docId + seqLength 作为 key，文档变更即失效）
  sitesDocId: DocId | null;
  sitesByEnzyme: Record<string, EnzymeSite[]>;
  sitesComputing: boolean;
  // 引物
  primerParams: PrimerParams;
  primerRegion: Range | null;              // 从选区带入
  primerResult: PrimerDesignResult | null;
  primerComputing: boolean;
  // 比对
  alignQuery: { fileName: string; sequence: string; len: number } | null;
  alignResult: AlignResult | null;
  alignStatus: 'idle' | 'running' | 'ok' | 'nomatch' | 'error';
  alignError: string | null;
  alignDiffIndex: number;                  // 当前查看的差异序号
}
```

### 7.4 撤销/重做：**结论 = 混合方案（序列 splice 增量 + 结构数组快照），上限 30 步**

| 方案 | 内存代价（2 Mb 序列，30 步） | 实现代价 | 结论 |
|---|---|---|---|
| 全量快照（每步深拷贝 doc） | 2 MB × 30 = **60 MB** → Android WebView 必被系统回收 | 极低 | ❌ 否决 |
| 纯命令模式（每操作写 apply/invert） | ~0 | 高（7 类操作 × 2 个方向 = 14 个函数，且要防「逆操作不精确」） | ❌ 过度设计 |
| **混合：序列用 splice delta，特征/引物用数组快照** | 每步 ≈ `seqInsert + seqDeleteCount` 字节 + 特征数组拷贝（≤ 200 个 × ~200 B = 40 kB）→ 30 步 ≲ **1.5 MB** | 中（只需 `applyPatch`/`invertPatch` 两个函数） | ✅ **采用** |

```ts
export interface HistoryEntry {
  forward: DocPatch;
  backward: DocPatch;
  label: string;            // i18n key，如 'history.insert'
  at: number;
}
```

- 入栈规则：`commit(patch)` → `undoStack.push({forward, backward: invertPatch(patch, docBefore)})`；超出 30 丢掉最旧（`shift`）。
- `commit` 后**清空 redoStack**（标准行为）。
- 撤销栈**挂在 docStore 而非页面**：切 Tab / 进二级页不丢（E-03 要求）。
- 打开另一个文档或 `restoreOriginal` → 清空两个栈。
- 特征数组用「不可变更新 + 引用复用」：只改一个特征时，其余元素复用同一对象引用（`map` 时 `x === target ? next : x`），使 40 kB 拷贝退化为 ~1 kB。

### 7.5 派生计算的放置（谁算、在哪算、何时失效）

| 派生数据 | 计算位置 | 失效条件 | 传递方式 |
|---|---|---|---|
| Tm / GC（选区） | 主线程 `useMemo`（< 100 µs） | 选区或 `tmOpts` 变化 | `SelectionBar` 直接算 |
| 酶切位点 | 主线程（≤5 kb） / Worker（> 50 kb） | `docId + seqLength + sequence` 变化 | `analysisStore.sitesByEnzyme` |
| 引物候选 | 主线程（≤ 120 ms，防抖 500 ms） | `primerRegion / primerParams / tmOpts` 变化 | `analysisStore.primerResult` |
| 比对 | **始终 Worker** | 用户点「开始比对」 | `analysisStore.alignResult` |
| 图谱几何/标签 | 主线程 `useMemo`（特征 ≤ 200） | `features / viewport / size` 变化 | 组件内 |
| 搜索命中 | 主线程（`indexOf` 循环，20 kb ≤ 30 ms） | `sequence / query` 变化 | `uiStore.search.hits` |

---

## 8. 持久化与文件

### 8.1 格式解析（`src/io/`）

```ts
export type ParsedFile =
  | { kind: 'doc'; doc: SequenceDoc; warnings: string[] }
  | { kind: 'fasta-multi'; records: Array<{ name: string; sequence: string; len: number }>; fileName: string; warnings: string[] }
  | { kind: 'error'; code: 'unsupported' | 'corrupt' | 'empty' | 'toolarge'; detail?: string };

export function detectFormat(fileName: string, head: Uint8Array): FileFormat | null;
export function parseGenBank(text: string, fileName: string): ParsedFile;
export function parseFasta(text: string, fileName: string): ParsedFile;
export function parseSnapgeneDna(bytes: Uint8Array, fileName: string): ParsedFile;
```

**`detect.ts` 嗅探顺序**
1. 首字节 `0x09` 且第 2–9 字节为 `SnapGene` → `snapgene-dna`（魔数优先，扩展名可能被微信改成 `.dat`）
2. 首字符 `>` → `fasta`
3. 首行以 `LOCUS` / `ID   ` 开头 → `genbank`
4. 扩展名兜底：`.gb .gbk .genbank` → genbank；`.fa .fasta .fna .fas` → fasta；`.dna` → snapgene-dna
5. 都不匹配 → `unsupported`（UI 列支持格式）

**`genbank.ts` 要点**
- 按行扫描 `LOCUS`（取长度与 `circular`/`linear`）、`FEATURES`（特征块）、`ORIGIN`（序列）、`//` 结束。
- 特征块解析：第 1 行 `     <key>   <location>`，后续行 `                     /qualifier="value"`。用「缩进 5 空格 + `/` 开头」判定 qualifier。
- `/color`、`/ApEinfo_fwdcolor`、`/ApEinfo_revcolor` 三种颜色写法都识别；`/label` 优先于 `/gene` 优先于 `/product` 优先于 key 作为 `name`。
- 引物类：`primer_bind` + `/label` 含 `F`/`R` 或 `/note` 含 primer → 同时写入 `features` 与 `primers`（PRD F-01「引物类注释」），`primers` 用 `reverseComplement` 还原 5'→3'。
- **LOCUS 长度与 ORIGIN 实际长度不一致时**：以 ORIGIN 为准，`warnings.push('warn.lenMismatch')`，UI 顶部提示但不阻断（避免真实文件打不开）。
- 序列清洗：只保留 `[A-Za-z]` 与 `-`，转大写。

**`fasta.ts` 要点**
- 忽略空行、行内数字、空格、`\r`；`sanitizeSequence` 统一清洗。
- 单记录 → `{kind:'doc'}`；多记录 → `{kind:'fasta-multi'}`（D7）。**阈值 50：> 50 条记录时 UI 的 `FastaRecordPicker` 显示搜索框。**
- 记录名取 `>` 后第一个空白前的内容；长度用清洗后序列长度。

**`snapgene.ts` 要点（严格按 `_ref/tech-dna-conversion.html` packet 模型）**

```
循环：type = u8; len = u32_be; payload = bytes[len]
  type === 0x09 Cookie   : 校验 payload[0..8) === 'SnapGene'；不匹配 → error('corrupt')
  type === 0x00 DNA      : flags = payload[0]
                           isCircular   = flags & 0x01
                           isDoubleStranded = flags & 0x04  （只记录，不参与计算）
                           isDam/isDcm  = flags & 0x08 / 0x10 （只记录）
                           sequence = ASCII(payload.slice(1))
  type === 0x0a Features : DOMParser('text/xml') 解析 <Features><Feature ...>
                           @type → FeatureType 映射（cds→cds, promoter→promoter, ...未知→'misc'）
                           @name → name；@directionality 1→1, 2→-1, 其余→0
                           <Segment range="0-9" color="#aabbcc"/> → start=0, end=10
                             ★ SnapGene 是 0-based 半开，**不做 ±1 转换**（与 GenePad 的 1-based 模型不同，别抄错）
                             range 分隔符接受 '-' 与 ".."；多 Segment 合并为 min..max 外壳
                           <Q name="label|note|..."> → qualifiers
                           color 归一化为 #RRGGBB，非法值丢弃
  type === 0x05 Primers  : <Primer name binding_site ...><BindingSite location="0-19" strand="TopStrand"/>
                           location 同上 0-based 半开；TopStrand→strand 1，BottomStrand→-1
                           primer 序列 = strand===1 ? seq.slice(s,e) : revcomp(seq.slice(s,e))
  type === 0x06 Notes    : <Notes><AccessionNumber>/<Comments>/<Organism>/<LastModified>
  type === 0x14 StrandColors : 解析正/反链碱基颜色区间 → 存入 doc.notes 下的 baseColorRanges（P0 只保留不渲染，P1 可用于序列着色）
  type === 0x0b ZTR read : 尝试提取；失败**静默跳过**（P0 不需要）
  其它类型               : 跳过（D 只读，不写出 .dna）
```

**健壮性硬性要求（对应 F-03 / F-06）**
1. 每次读 `len` 后校验 `offset + len <= bytes.length`，否则 `error('corrupt')`。
2. 每个 packet 的解析包在 `try/catch` 中：**单 packet 失败 → 记 `warnings` 并继续**，只有「连 DNA packet 都没拿到」才判定整体失败。
3. 任意失败都必须返回 `ParsedFile`，**绝不 throw 到 UI**。
4. 失败提示文案 `err.parse.dnaCorrupt`（「文件损坏或格式不支持」），并提供「尝试按纯序列读取」的兜底（把 payload 中连续 ACGT 长度最长的段当序列，仅在用户主动点击时执行）。

### 8.2 IndexedDB schema（`src/store/persist.ts`）

```ts
// idb-keyval createStore 使用 out-of-line key，因此 value 结构自由
const files     = createStore('genepocket', 'files');      // key: `${docId}:${format}`  value: { blob: Blob; name: string; mime: string }
const documents = createStore('genepocket', 'documents');  // key: docId                 value: SequenceDoc（含 sequence 字符串）
const settings  = createStore('genepocket', 'settings');   // key: 'app'                 value: AppSettings
const recent    = createStore('genepocket', 'recent');     // key: docId                 value: RecentEntry
```

**为什么 `recent` 单独存**：`documents` 里的记录含 2 Mb 序列字符串。如果每次启动都 `entries(documents)` 来排序，就要把 40 MB 反序列化到内存。`recent` 只有 20 条元数据（< 4 kB），启动时先读它渲染列表，点开某条才读 `documents`。—— 这是 F-05「重启仍能打开」的性能前提。

**导入事务（保证「断在中间也不留坏记录」）**
```
1. 读字节 → detectFormat → parse            （纯内存，失败即返回，不写库）
2. set(files, key, {blob})                  （先落原始字节，可重放）
3. set(documents, docId, {...doc, dirty:false})
4. set(recent, docId, meta)                 ← ★ 提交点：只有前两步都成功才写 recent
5. 若 2/3 抛 QuotaExceededError → 清理最旧 3 条 recent + 对应 documents/files 后重试一次；
   仍失败 → toast `err.storage.full`，不写 recent
```

**启动自愈（`boot()`）**
```
1. 读 settings（缺失 → 用默认值并写回）
2. 读 recent（缺失 → []）
3. for each entry in recent（最多 20）：
     if 无对应 documents 记录 or 记录字段非法（sequence 非 string / seqLength !== sequence.length / features 非数组）
        → 删除 recent 项 + 尝试从 files 记录重解析（能救回来就救回）
        → 救不回来则 `console.warn` + 静默移除（不弹窗轰炸）
4. 清理孤儿：documents 里存在但 recent 里没有且 updatedAt 早于 7 天的 → 删除（防泄漏）
5. 若 recent.length > 20 → 按 lastOpenedAt 淘汰最旧（同时删 documents + files）
```

**去重命名（D6 / F-04）**
```ts
// io/naming.ts
export function dedupeName(desired: string, existing: string[]): string;
// 'pEGFP-N1.gb' 冲突 → 'pEGFP-N1(2).gb' → 'pEGFP-N1(3).gb'
// 同名不同扩展名视为不同文件，不冲突
```
- 导入时按 `recent` 里已有名字去重（不是覆盖）。
- **导出永远生成新名字**（D6）：`<base>_edited.gb`；再冲突按上面规则加序号。**任何导出/分享路径都不得写回 `gp-documents` 里那条记录**（代码审查必查项）。

**最近 20 条**：`recent` 数量恒定 ≤ 20；每次 `open()` 更新 `lastOpenedAt` 并重写该条。

### 8.3 导出（`src/io/` + `src/native/share.ts`）

```ts
export function serializeGenBank(doc: SequenceDoc): string;
export function serializeFasta(doc: SequenceDoc, opts: { lineWidth: 60 | 70 }): string;
// native/share.ts
export async function exportAndShare(doc: SequenceDoc, format: 'genbank' | 'fasta'): Promise<void>;
export async function copySequenceToClipboard(doc: SequenceDoc, opts: { withLineBreaks: boolean; range?: Range }): Promise<void>;
```

- GenBank 写出：`LOCUS`（长度 + `circular`/`linear` + 日期）→ `DEFINITION` → `FEATURES`（特征 + 引物，引物写成 `primer_bind` 并带 `/label`、`/sequence`、`/ApEinfo_*color`）→ `ORIGIN`（60 列小写）→ `//`。
- 写出前必须 `assert`：`features` 里所有 `start/end` 在合法范围（环状允许 end > len），否则夹取并 warn，**绝不因脏数据抛错**。
- 分享路径：`Filesystem.writeFile({ path, data: base64, directory: Directory.Cache })` → `Share.share({ url: uri })`。Cache 目录由系统自动清理，无需自管。

---

## 9. Capacitor 集成

### 9.1 `capacitor.config.ts`（关键项）

```ts
const config: CapacitorConfig = {
  appId: 'cn.genepocket.app',
  appName: 'GenePocket',
  webDir: 'dist',
  android: { allowMixedContent: false, captureInput: false, webContentsDebuggingEnabled: false },
  plugins: {
    SplashScreen: { launchAutoHide: true, backgroundColor: '#FFFFFF', showSpinner: false },
    Keyboard: { resize: 'native', resizeOnFullScreen: true },
    // CapacitorHttp 不开启全局 patch（会污染 window.fetch，影响我们自己的逻辑）
    // P1 的 NCBI BLAST 通过 CapacitorHttp.post(...) 直接调用，见 §9.4
  },
};
```

### 9.2 `AndroidManifest.xml` 关键项

```xml
<uses-permission android:name="android.permission.INTERNET" />   <!-- 仅 P1 BLAST 需要 -->
<!-- 不申请任何存储权限：导入走 SAF，导出走 Cache + FileProvider -->

<application
    android:allowBackup="true"
    android:icon="@mipmap/ic_launcher"
    android:label="@string/app_name"
    android:supportsRtl="false"
    android:usesCleartextTraffic="false">

  <activity
      android:name=".MainActivity"
      android:exported="true"
      android:launchMode="singleTask"                 <!-- ★ 关键：分享进来时复用实例，走 onNewIntent -->
      android:screenOrientation="portrait"
      android:windowSoftInputMode="adjustResize"
      android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode">

    <intent-filter>                                   <!-- 启动器 -->
      <action android:name="android.intent.action.MAIN" />
      <category android:name="android.intent.category.LAUNCHER" />
    </intent-filter>

    <!-- ① 系统/文件管理器「用其他应用打开」：按扩展名分组，避免一个 filter 覆盖一切 -->
    <intent-filter android:label="@string/app_name">
      <action android:name="android.intent.action.VIEW" />
      <category android:name="android.intent.category.DEFAULT" />
      <category android:name="android.intent.category.BROWSABLE" />
      <data android:scheme="content" android:host="*" android:mimeType="*/*" android:pathPattern=".*\\.gb" />
      <data android:scheme="file"    android:mimeType="*/*" android:pathPattern=".*\\.gb" />
    </intent-filter>
    <!-- 同上，分别复制 5 个 filter：.gbk / .genbank / .fa|.fasta|.fna / .dna / .txt -->
    <!-- ★ 已知限制：content:// 不参与 pathPattern 匹配，只能靠 mimeType。
         因此必须接受「本应用可能出现在任何文件的打开方式里」，靠导入时的扩展名/魔数校验
         给出中文提示（err.import.unsupported）来兜底。这是 Android 平台限制，不可绕过。 -->

    <!-- ② 微信/QQ「分享到」 -->
    <intent-filter>
      <action android:name="android.intent.action.SEND" />
      <category android:name="android.intent.category.DEFAULT" />
      <data android:mimeType="*/*" />
    </intent-filter>
    <intent-filter>
      <action android:name="android.intent.action.SEND_MULTIPLE" />
      <category android:name="android.intent.category.DEFAULT" />
      <data android:mimeType="*/*" />
    </intent-filter>
  </activity>

  <provider                                            <!-- Capacitor Share / Filesystem 依赖 -->
      android:name="androidx.core.content.FileProvider"
      android:authorities="${applicationId}.fileprovider"
      android:exported="false"
      android:grantUriPermissions="true">
    <meta-data android:name="android.support.FILE_PROVIDER_PATHS"
               android:resource="@xml/file_paths" />
  </provider>
</application>
```

`app/src/main/res/xml/file_paths.xml` 需含：
```xml
<paths>
  <cache-path name="cache" path="." />
  <files-path name="files" path="." />
  <external-cache-path name="ext_cache" path="." />
</paths>
```

`variables.gradle`：`minSdkVersion = 26`、`compileSdkVersion = 35`、`targetSdkVersion = 35`、`androidxActivityVersion` 等保持 Capacitor 8 默认。

### 9.3 唯一自定义原生代码：`IntentFilePlugin.kt`（约 80 行）

**为什么必须有它**：`ACTION_VIEW`/`ACTION_SEND` 传进来的是 `content://` URI，WebView 的 `fetch`/`XHR`/`Filesystem` 都读不了 `content://`（`@capacitor/filesystem` 的 `readFile` 不支持任意 content URI）。用户的第一痛点正是 content:// 授权过期，因此必须一次性把字节复制进私有存储。

```
IntentFilePlugin
  @PluginMethod getPendingFile() → { present, name, mimeType, size, base64 } | { present:false }
      · 从 MainActivity.pendingIntent 解 EXTRA_STREAM 或 intent.data
      · contentResolver.query(DISPLAY_NAME / SIZE) 取文件名
      · openInputStream().readBytes() → Base64.encodeToString → JSON
      · ★ 读取后立刻 clearPending()，避免重复导入
  @PluginMethod clearPending() → 清空 pendingIntent 并 setIntent(null)

MainActivity : BridgeActivity()
  onCreate:  registerPlugin(IntentFilePlugin::class.java) 在 super.onCreate 之前；保留 intent
  onNewIntent: super.onNewIntent(intent); setIntent(intent); pendingIntent = intent
```

JS 侧 `src/native/intentFile.ts`：
```ts
export interface IntentFilePlugin {
  getPendingFile(): Promise<{ present: boolean; name?: string; mimeType?: string; size?: number; base64?: string }>;
  clearPending(): Promise<void>;
}
export const IntentFile = registerPlugin<IntentFilePlugin>('IntentFile');
export async function consumePendingImport(): Promise<{ name: string; bytes: Uint8Array } | null>;
```

**降级路径（必须有）**：该插件失败/未注册时，`consumePendingImport()` 返回 `null` 并 `console.warn`；导入仍可通过「文件页 → 导入 → `<input type="file">`」完成（系统 SAF 选择器，WebView 原生支持，100% 可用）。**这三个入口的验收必须分开测。**

### 9.4 CapacitorHttp 与 NCBI BLAST（P1）

- **不开全局 patch**（`plugins.CapacitorHttp.enabled` 保持 false），避免劫持我们自己的 `fetch` 语义。
- P1 实现时在 `ui/pages/AlignPage.tsx` 的「在线 BLAST」区块直接 `CapacitorHttp.post({ url, data: { CMD: 'Put', PROGRAM: 'blastn', DATABASE: 'nt', QUERY: seq }, headers: {...} })`，拿到 RID 后轮询 `CMD=Get`。原生层发请求天然无 CORS。
- 无网判定：`navigator.onLine === false` 或请求超时 8 s → 提示 `err.net.offline`，**不得阻塞其它功能**（PRD 6.4）。

### 9.5 其它原生关注点

| 项 | 处理 |
|---|---|
| 状态栏 | `StatusBar.setStyle({ style: Style.Dark })` 随主题切换；`overlaysWebView: false`；`index.html` 加 `viewport-fit=cover`，CSS 用 `env(safe-area-inset-*)` |
| 键盘 | `android:windowSoftInputMode="adjustResize"` + `Keyboard` 插件；三个唤起键盘的输入（跳转坐标/编辑碱基/参数精确输入）用 `Keyboard.addListener('keyboardWillShow')` 把容器 `paddingBottom` 顶起来 |
| 返回键 | `App.addListener('backButton', ...)` → `uiStore.back()`；返回 `null` 时自行 `App.exitApp()`（并 Toast「再按一次退出」） |
| 外部分享 | `Share.share()` 前先 `Filesystem.writeFile` 到 `Directory.Cache`，再传 `uri`；不需要存储权限 |
| 剪贴板 | `Clipboard.write({ string })`；Web 调试时回退 `navigator.clipboard.writeText` |
| 冷启动 | `main.tsx` 里 `persist.init()` 与首批数据读取并行；首屏只等 `recent`（< 5 ms），不等酶库（197 条 22 kB 解析 < 20 ms） |

---

## 10. 依赖包清单（精确版本，npm 可安装）

```jsonc
{
  "dependencies": {
    "react": "18.3.1",
    "react-dom": "18.3.1",
    "@mui/material": "6.5.0",
    "@mui/icons-material": "6.5.0",
    "@emotion/react": "11.14.0",
    "@emotion/styled": "11.14.1",
    "zustand": "5.1.0",
    "idb-keyval": "6.3.0",
    "@capacitor/core": "8.6.2",
    "@capacitor/android": "8.6.2",
    "@capacitor/app": "8.1.2",
    "@capacitor/filesystem": "8.1.5",
    "@capacitor/share": "8.0.3",
    "@capacitor/clipboard": "8.0.1",
    "@capacitor/status-bar": "8.0.4",
    "@capacitor/keyboard": "8.0.6"
  },
  "devDependencies": {
    "vite": "6.4.6",
    "@vitejs/plugin-react": "4.7.0",
    "typescript": "5.6.3",
    "@types/react": "18.3.31",
    "@types/react-dom": "18.3.7",
    "@types/node": "22.20.5",
    "tailwindcss": "3.4.19",
    "postcss": "8.5.33",
    "autoprefixer": "10.6.2",
    "@capacitor/cli": "8.6.2",
    "vitest": "2.1.9"
  }
}
```

**scripts**
```jsonc
{
  "dev":     "vite",
  "build":   "tsc -b && vite build",
  "test":    "vitest run",
  "test:watch": "vitest",
  "sync":    "npm run build && cap sync android",
  "apk":     "npm run sync && cd android && ./gradlew assembleDebug"
}
```

**版本策略**
- 全部**精确锁定**（不用 `^`），避免 CI/工程师环境版本漂移导致「我这儿能编译」。
- 已实测可解析：`@capacitor/*` 8.x 均存在（core/cli/android 8.6.2，插件 8.0.x/8.1.x）；`@mui/material@6` 最高 6.5.0；`vite@6` 最高 6.4.6；`tailwindcss@3.4` 最高 3.4.19。
- **不引入**：`d3`/`chart.js`（手写 SVG）、`i18next`（自写字典）、`lodash`（按需自写）、`react-router`（两层导航足够）、`immer`（patch 已足够简单）、`biopython` 类库（无 JS 等价物，算法自写）。
- MUI 的 `@mui/lab`、`@mui/x-*` **不用**（避免大体积与版本地狱）；日期/表格都自己写。

---

## 11. 任务列表（18 个任务 / 3 个批次）

> 规则：任务按「可实现 + 可验收」切分；每个任务 ≥ 3 个文件；`T01` 必须先做；批次内尽量可并行。
> **关键路径（CP）**：`T01 → T03 → T07 → T09 → T11 → T12 → T13 → T18`（任何一环延期即整体延期）。

### 批次 1｜骨架 + core + io（T01–T08）

| ID | 任务 | 产出文件 | 依赖 | 优先级 | 验收点 |
|---|---|---|---|---|---|
| **T01** | **工程骨架与构建配置**（含测试脚手架） | `package.json` `vite.config.ts` `tsconfig.json` `tsconfig.node.json` `tailwind.config.ts` `postcss.config.js` `index.html` `capacitor.config.ts` `src/main.tsx` `src/App.tsx` `src/vite-env.d.ts` `src/styles/index.css` `.gitignore` `README.md` `public/icon-192.png` `public/icon-512.png` `public/splash.png`（占位图即可）+ `src/__tests__/smoke.spec.ts`（+ 自动生成的 `package-lock.json`） | — | P0 | `npm i` 无 peer 冲突；`npm run dev` 出空壳页（MUI `<Typography>` + Tailwind 原子类同时生效，无样式互相覆盖）；`npm run build` 通过且 `dist/index.html` 里资源路径为相对路径；`npm test` 通过；Tailwind `preflight:false` 已生效（`h1` 无默认 margin 重置冲突） |
| **T02** | **设计令牌 + 主题 + i18n + 通用组件** | `src/theme/tokens.ts` `src/theme/muiTheme.ts` `src/theme/ThemeProvider.tsx` `src/i18n/index.ts` `src/i18n/zh.ts` `src/i18n/en.ts` `src/ui/components/BottomSheet.tsx` `ConfirmDialog.tsx` `EmptyState.tsx` `Toast.tsx` `src/ui/hooks/useDebouncedValue.ts` `src/__tests__/i18n.spec.ts` | T01 | P0 | 切换 light/dark/system 三态立即生效且 `localStorage` 无关（走 settings store 占位）；`t('nav.seq')` 在 zh/en 下返回不同文案；zh/en 的 key 集合完全一致（用一个 `__tests__/i18n.spec.ts` 断言，缺 key 即失败）；BottomSheet 在 4 个不同高度内容下均 ≤85vh 且内部可滚 |
| **T03** | **类型 + 坐标系统 + 序列基础 + 编辑联动**（CP） | `src/types/index.ts` `src/core/coords.ts` `src/core/seq.ts` `src/core/geneticCode.ts` `src/core/format.ts` `src/core/edits.ts` `src/__tests__/coords.spec.ts` | T01 | P0 | §4.5 的 7 条自检全绿；`translate` 对 3 个已知 CDS 的氨基酸序列 100% 一致；`reverseComplement('ATGC') === 'GCAT'`；`format` 输出 `4,732 bp` / `601–626` / `62.3 ℃` 三种格式且单测覆盖；`shiftFeatureAfterEdit` 覆盖 6 种情形（左侧/右侧/内部/完全删除/环状跨原点/引物半删）全部符合 §5.7 判定表 |
| **T04** | **Tm/GC + 酶库与位点扫描**（CP） | `src/core/tm.ts` `src/core/enzymes.ts` `src/data/enzymes.json` `src/data/enzymes.ts` `src/__tests__/tm.spec.ts` `src/__tests__/enzymes.spec.ts` | T03 | P0 | Tm 前缀和实现与「逐条 NN 计算」结果差 < 0.01 ℃（同文件双实现互测）；10 条参考引物与 SnapGene 差 ≤ 0.5 ℃；pUC19 抽检 20 酶位点数与 NEBcutter 一致；环状跨原点插入用例通过；BsaI 类型 IIS 切口坐标正确；197 酶 × 20 kb 扫描 ≤ 300 ms（测试里 `performance.now()` 断言） |
| **T05** | **引物设计 + 评分 + 警示** | `src/core/primers.ts` `src/__tests__/primers.spec.ts` | T03, T04 | P0 | pEGFP-N1 `[600,900)` 默认参数返回 ≥4 对且按 score 降序；`Primer.sequence` 不变量成立（正/反各 10 条断言）；无解时 `relaxedHints` 非空且 `regionTooShort` 判定正确；同聚物/发夹/二聚体用例各 3 条（有/无/边界）；20 kb 全序列设计 ≤ 500 ms |
| **T06** | **比对算法 + 分析 Worker** | `src/core/align.ts` `src/workers/analysis.worker.ts` `src/workers/analysisClient.ts` `src/__tests__/align.spec.ts` | T03 | P0 | §5.4 的 6 条必测用例全绿；20 kb + 3 kb 的 `elapsedMs ≤ 350`；无匹配返回 `null`；Worker 消息 Promise 化有超时（5 s）+ 主线程降级路径；main thread 在比对期间不卡（用 `requestAnimationFrame` 计时断言 ≤ 32 ms） |
| **T07** | **解析器：GenBank / FASTA / .dna**（CP） | `src/io/detect.ts` `src/io/genbank.ts` `src/io/fasta.ts` `src/io/snapgene.ts` `src/io/colorMap.ts` `src/__tests__/io.spec.ts` + `src/__tests__/fixtures/`（10 gb + 5 fa + 5 dna） | T03 | P0 | ≥10 个真实 GenBank（含 ≥3 环状、≥1 ≥40 kb）长度误差 0、拓扑正确、特征数一致；FASTA 含空行/小写/行内数字清洗后逐字符一致，多记录返回 `fasta-multi`；≥5 个真实 .dna 的长度/环状/特征数/引物数与 SnapGene 一致；截断的 .dna 返回 `error('corrupt')` 不抛异常 |
| **T08** | **导出 + 命名 + 颜色** | `src/io/naming.ts` `src/io/colorMap.ts`（补全）`src/core/format.ts`（补） | T07 | P0 | gb 往返：parse→serialize→parse 后 features 名称/起止/链/颜色完全一致；fa 60 与 70 列均可被自己解析回来；`dedupeName` 对 3 层冲突正确；导出永不覆盖（单测断言 `fileName !== 原 name`）；环状拓扑在 LOCUS 写出正确 |

### 批次 2｜store + 序列视图 + 图谱（T09–T13）

| ID | 任务 | 产出文件 | 依赖 | 优先级 | 验收点 |
|---|---|---|---|---|---|
| **T09** | **持久化 + 三个 store**（CP） | `src/store/persist.ts` `src/store/docStore.ts` `src/store/uiStore.ts` `src/store/analysisStore.ts` | T03, T07 | P0 | 导入 → 刷新页面 → 文件仍在且可打开（源文件删除后依然可开）；断点测试：在 `set(recent)` 前 `throw`，重启后无坏记录；连续 20 次编辑 → 20 次撤销回到初始（序列逐字符相等）→ 20 次重做回到终态；撤销栈 > 30 时丢最旧；切 Tab/进二级页不丢栈；`dirty` 变化正确；2 Mb 文档写入 IndexedDB ≤ 3 s |
| **T10** | **应用外壳 + 文件页 + 导入三通道** | `src/ui/AppShell.tsx` `src/ui/components/TopBar.tsx` `TabBar.tsx` `VirtualList.tsx` `src/ui/pages/FilesPage.tsx` `src/ui/dialogs/FastaRecordPicker.tsx` `src/ui/hooks/useDeviceInsets.ts` `src/native/intentFile.ts` | T02, T09 | P0 | 5 个 Tab 可切；二级页进出正确；返回键按 §7.2 顺序工作；`<input type=file>` 导入 .gb/.fa/.dna 成功；多记录 FASTA 弹选择（60 条时出现搜索框）；同名重复导入变 `(2)`；最近列表按时间倒序、可重命名/删除、超 20 淘汰；空态引导正确；**不申请任何存储权限** |
| **T11** | **序列视图：虚拟化 + 选区 + 手势**（CP） | `src/ui/seq/SeqVirtualList.tsx` `SeqLine.tsx` `SeqBase.tsx` `SelectionOverlay.tsx` `src/ui/hooks/useVirtualWindow.ts` `usePointerSelect.ts` `src/ui/components/SegmentedControl.tsx` | T02, T03, T04 | P0 | 20 kb 序列滚动 ≥ 55 fps（DevTools Performance 实测）；DOM 节点数 < 4 000；拖选两端手柄均可独立拖（含反向拖过头）；选区最小 1 bp；左右 24 dp 死区不响应；拖到边缘自动滚动；缩放 10 档后碱基与行首坐标不错位（对齐误差 ≤ 1 字符宽）；多行↔单行切换保持当前碱基可见；切主题不丢选区与滚动位置 |
| **T12** | **序列页集成：轨道 + 工具栏 + 搜索 + 编辑**（CP） | `src/ui/pages/SequencePage.tsx` `src/ui/seq/Ruler.tsx` `FeatureTrack.tsx` `EnzymeTrack.tsx` `SelectionBar.tsx` `src/ui/dialogs/SearchBar.tsx` `GotoDialog.tsx` `EditDialog.tsx` `FeatureEditor.tsx` `MoreMenu.tsx` `ViewerSettingsSheet.tsx` `src/data/featurePresets.ts` | T10, T11 | P0 | 轨道与碱基对齐（抽 10 行核对行首坐标）；特征条起止误差 ≤ 1 bp、方向箭头正确；酶切轨道坐标与酶切页同一位点完全一致；搜索 20 kb ≤ 300 ms、全部命中高亮 + `3/17` 计数 + 循环跳转；跳转坐标越界夹取并提示；插入/替换/删除后长度与特征同步位移（6 个用例）；>100 bp 删除二次确认；`*` 修改标记出现；顶部 ⋮ 全部项可用 |
| **T13** | **图谱页：环/线 + 标签避让 + 手势**（CP） | `src/ui/pages/MapPage.tsx` `src/ui/map/CircularMap.tsx` `LinearMap.tsx` `FeatureArc.tsx` `PrimerArrow.tsx` `EnzymeTicks.tsx` `MapLabels.tsx` `MapCenter.tsx` `CoverageArc.tsx` `src/core/geometry.ts` | T02, T12 | P0 | 环状默认环、线状默认线，切换 ≤ 300 ms 且保持选中；0/1k/2k/3k… 关键角度人工核对一致；跨原点特征两端各画一截且方向正确；≥30 特征质粒上标签零重叠、出界被折叠为 `+N`；`+N` 可点开列表；缩放 0.5×–4×、旋转/平移手感连续、无双层滚动条；双击复位；点特征 → 跳序列页并选中该区间；图谱↔序列往返 3 次选中不丢 |

### 批次 3｜分析页 + 设置 + 打包（T14–T18）

| ID | 任务 | 产出文件 | 依赖 | 优先级 | 验收点 |
|---|---|---|---|---|---|
| **T14** | **分析页入口 + 酶切分析页** | `src/ui/pages/AnalyzePage.tsx` `src/ui/pages/EnzymePage.tsx` `src/ui/dialogs/EnzymeSiteSheet.tsx` | T10, T12, T04 | P0 | 单酶列表：位点数与坐标正确、按位点数排序、0 位点可隐藏、行高 48 dp；搜索 `eco` 出 EcoRI/EcoRV（不区分大小写前缀）；常用/我的/全部三档切换；双酶列表组合位点数正确，>500 组合虚拟化滚动 ≥ 55 fps，提供「只看可切开」筛选；点位点坐标跳出 → 序列页定位高亮 + 图谱同步标记（EN-04）；切口 Top/Bottom/overhang/链方向展示与库一致 |
| **T15** | **引物设计页 + 写入注释** | `src/ui/pages/PrimerPage.tsx` `src/ui/components/NumberSliderField.tsx` `src/ui/dialogs/FeatureEditor.tsx`（复用扩展） | T12, T05 | P0 | 4 组参数滑块 + 可点数字双通道；改参数 500 ms 内刷新且不打断滚动位置；候选对显示序列/两 Tm/GC/产物长度/评分 5 项；点候选跳序列页高亮结合位点；**「写入注释」一次点击即产生 2 条 primer 注释**并同时出现在序列页与图谱，无需表单；命名 `F-primer-601` / `R-primer-923`；无结果时给「一键放宽」且首次点击即出结果；选区 <60 bp 提示最小产物长度而非报错 |
| **T16** | **测序比对页** | `src/ui/pages/AlignPage.tsx` `src/ui/dialogs/`（差异列表复用 VirtualList） | T12, T06 | P0 | 选 fasta → 800 bp vs 20 kb 比对 ≤ 1 s（含 UI）；自动判向并显示「方向正/反向」；一致度/三类计数/覆盖区间 `1–880 / 4,732` 正确；差异列表分类可点、点完跳序列页高亮 + 图谱打标记；对齐视图只渲染差异 ±30 bp 窗口并用 `‖ ∴ -` 符号区分（不靠颜色）；无匹配显示指定文案 + 「查看原始序列」；「在图谱中定位」高亮弧含方向箭头且可点回 |
| **T17** | **设置 + 关于 + 导出分享 UI** | `src/ui/pages/SettingsPage.tsx` `src/ui/dialogs/LanguageSheet.tsx`（补全）`src/native/share.ts` `src/native/clipboard.ts` + Settings 相关 Dialog | T08, T10, T14, T15, T16 | P0 | 主题/语言/引物浓度/盐浓度/酶库/换行宽度/复制格式全部生效且持久化，重启保持；「恢复默认」回到 0.25 µM / 50 mM；语言切换即时生效且全页面无中英混排（人工 + key 覆盖测试兜底）；关于页版本号与 `package.json` 一致、第三方数据署名（NEB/REBASE、SantaLucia 1998、Owczarzy 2004）、反馈入口可用；导出 gb/fa 可被自己与 SnapGene 打开；分享到微信后能被 GenePocket 重新打开（往返）；复制序列内容与屏幕完全一致 |
| **T18** | **Android 打包 + intent 插件 + 冒烟测试**（CP 收口） | `android/app/src/main/AndroidManifest.xml` `android/app/src/main/java/cn/genepocket/app/MainActivity.kt` `IntentFilePlugin.kt` `android/app/src/main/res/xml/file_paths.xml` `android/variables.gradle` `src/native/intentFile.ts`（对接）`docs/manual-test.md` | T11, T12, T13, T17 | P0 | `npx cap add android` + `cap sync` 成功；`./gradlew assembleDebug` 出 APK 且 `minSdk 26`；安装后冷启动到序列可见 ≤ 3 s（20 kb 文件）；三条导入路径各自验证（文件管理器 / 微信「用其他应用打开」/ 分享到）；导入后删除源文件仍可打开；分享导出文件回微信再导入成功；`docs/manual-test.md` 覆盖全部 57 条 P0 并可勾选 |

### 任务依赖图

```mermaid
graph TD
    T01["T01 骨架与构建配置"]
    T02["T02 令牌 主题 i18n 通用组件"]
    T03["T03 类型 坐标 序列基础 ★CP"]
    T04["T04 Tm GC 酶库 位点扫描 ★CP"]
    T05["T05 引物设计与评分"]
    T06["T06 比对算法 与 Worker"]
    T07["T07 解析器 gb fa dna ★CP"]
    T08["T08 导出 命名 颜色"]

    T09["T09 持久化 与 三 store ★CP"]
    T10["T10 外壳 文件页 导入三通道"]
    T11["T11 序列视图 虚拟化 选区 ★CP"]
    T12["T12 序列页集成 轨道 搜索 编辑 ★CP"]
    T13["T13 图谱页 环线 标签避让 ★CP"]

    T14["T14 酶切分析页"]
    T15["T15 引物设计页 写入注释"]
    T16["T16 测序比对页"]
    T17["T17 设置 关于 导出分享"]
    T18["T18 Android 打包 冒烟 ★CP"]

    T01 --> T02
    T01 --> T03
    T03 --> T04
    T03 --> T05
    T03 --> T06
    T03 --> T07
    T04 --> T05
    T07 --> T08
    T03 --> T09
    T07 --> T09
    T02 --> T10
    T09 --> T10
    T02 --> T11
    T03 --> T11
    T04 --> T11
    T10 --> T12
    T11 --> T12
    T02 --> T13
    T12 --> T13
    T10 --> T14
    T12 --> T14
    T04 --> T14
    T12 --> T15
    T05 --> T15
    T12 --> T16
    T06 --> T16
    T08 --> T17
    T10 --> T17
    T14 --> T17
    T15 --> T17
    T16 --> T17
    T11 --> T18
    T12 --> T18
    T13 --> T18
    T17 --> T18
```

**并行建议**：`T02` 与 `T03` 可两人并行；`T04/T06/T07` 三人并行；`T14/T15/T16` 三人并行。`T12` 是全局瓶颈（依赖最多、UI 最重），建议由最熟悉序列渲染的人独做。

---

## 12. 共享知识（跨文件约定，**工程师必须逐条遵守**）

### 12.1 命名规范

| 类别 | 规范 | 示例 |
|---|---|---|
| 文件（组件） | PascalCase | `SequencePage.tsx` `FeatureArc.tsx` |
| 文件（模块） | camelCase | `coords.ts` `docStore.ts` `analysisClient.ts` |
| 类型/接口 | PascalCase，**不加 `I` 前缀** | `SequenceDoc` `EnzymeSite` |
| 函数/变量 | camelCase，动词开头表行为 | `normalizeRange` `findEnzymeSites` `isCircular` |
| 常量 | SCREAMING_SNAKE_CASE | `MONO_RATIO` `MAX_UNDO_STEPS` `ENZYMES_JSON` |
| zustand action | 动词短语，不放 `set` 前缀 | `commit` `open` `restoreOriginal`（不是 `setCurrent`） |
| 坐标变量 | **必须带语义后缀**：`...0` = 0-based，`...1` = 1-based，`...Px` = 像素 | `start0` `cutTop1` `charWidthPx` |
| i18n key | 点分小写，见 §12.3 | `seq.selection.tm` |
| CSS 变量 | `--gp-<category>-<name>` | `--gp-bg-surface` `--gp-safe-bottom` |
| 测试文件 | `<module>.spec.ts` | `enzymes.spec.ts` |

**绝对禁止**
- 在 UI 里写 `+1` / `-1` 做坐标转换（只能调 `coords.ts`）。
- 在组件里写算法（Tm、酶切、比对）。
- 硬编码中文或英文字符串（必须 `t('...')`）。
- 硬编码颜色（必须用 `tokens.ts` 或 feature.color）。

### 12.2 颜色 token（浅/深两套，`src/theme/tokens.ts`）

**碱基色（D11：同色相不同明度）**

| 碱基 | 浅色（vs `#FFFFFF` 对比度） | 深色（vs `#121212` 对比度） | 色相 |
|---|---|---|---|
| A | `#1B7F3B`（5.1:1） | `#6FCF97`（10.9:1） | 绿 |
| T | `#C62828`（6.0:1） | `#FF8A80`（10.4:1） | 红 |
| G | `#8A6100`（6.6:1） | `#FFD166`（13.0:1） | 琥珀 |
| C | `#1565C0`（5.7:1） | `#82B1FF`（9.7:1） | 蓝 |
| N/其他 | `#5F6368`（6.9:1） | `#B0BEC5`（10.2:1） | 灰 |

> G 在浅色下**不用纯黄**（黄在白底对比度不足 2:1），用深琥珀 `#8A6100`。色盲自查：红/绿在 deuteranopia 下会趋同，因此**链方向用箭头、差异类型用符号**，颜色永不是唯一信息通道（PRD 6.3）。

**界面色**

| Token | 浅色 | 深色 |
|---|---|---|
| `bg.canvas` | `#FFFFFF` | `#121212` |
| `bg.surface` | `#F5F7FA` | `#1E1E1E` |
| `bg.surfaceAlt` | `#ECEEF1` | `#262626` |
| `text.primary` | `#1A1C1E` | `#E6E8EA` |
| `text.secondary` | `#5A6066` | `#A8B0B6` |
| `border` | `#D8DCE0` | `#33383D` |
| `primary` | `#1D6FE0` | `#7FB3FF` |
| `selection.fill` | `rgba(29,111,224,0.18)` | `rgba(127,179,255,0.24)` |
| `selection.handle` | `#1D6FE0` | `#7FB3FF` |
| `enzyme.mark` | `#7A3FA8` | `#C9A6F0` |
| `primer.mark` | `#B25E00` | `#FFB870` |
| `diff.mismatch` | `#B3261E` | `#FF9A90` |
| `diff.insertion` | `#0F766E` | `#57D6C9` |
| `diff.deletion` | `#7C3AED` | `#BFA3FF` |
| `warning` | `#B3261E` | `#FF9A90` |
| `overlay.scrim` | `rgba(0,0,0,0.40)` | `rgba(0,0,0,0.64)` |

**特征类型默认色（`io/colorMap.ts`，12 色，D8 的「无颜色按类型默认」）**

| 类型 | 浅色 | 深色 | 类型 | 浅色 | 深色 |
|---|---|---|---|---|---|
| ori | `#4B5563` | `#9CA3AF` | primer_bind | `#C2410C` | `#FFA06B` |
| promoter | `#7C3AED` | `#BFA3FF` | rbs | `#047857` | `#5FE0A8` |
| cds | `#0E7C86` | `#5ED3DE` | polyA | `#7E22CE` | `#C9A6F0` |
| terminator | `#B45309` | `#FFB870` | ltr | `#0F766E` | `#57D6C9` |
| resistance | `#B91C1C` | `#FF9A90` | misc | `#6B7280` | `#B7BDC6` |
| tag | `#1D4ED8` | `#93B4FF` | other | `#52525B` | `#A1A1AA` |

**字号/间距 token**
```
font.mono      = "'Roboto Mono', ui-monospace, SFMono-Regular, Menlo, monospace"
font.ui        = "system-ui, -apple-system, 'Roboto', sans-serif"
size.seq.base  = 14        size.seq.min = 8      size.seq.max = 32
size.ui.body   = 14        size.ui.title = 18    size.ui.caption = 12
line.seq       = fontSize * 1.55
space.xs = 4  space.sm = 8  space.md = 12  space.lg = 16  space.xl = 24
touch.min = 44  touch.primary = 48  touch.gap = 8
safe.bottomExtra = 32     // 序列内容区底部额外留白（PRD 6.2 硬性）
```

### 12.3 i18n key 命名规则与使用约定

```ts
// src/i18n/index.ts
export function t(key: string, params?: Record<string, string | number>): string;
export function setLanguage(lang: Language): void;
export function getLanguage(): Language;
export const interpolate = (s: string, p?: Record<string, string | number>): string;  // '{{n}}' 替换
```

- **key 结构**：`<域>.<子域>.<元素>[.<变体>]`，全小写 + 点分，最多 4 段。
  - 域 = `nav | common | files | seq | map | enzyme | primer | align | settings | about | err | warn | hint | history | unit`
  - 例：`nav.map`、`seq.selection.tm`、`enzyme.list.uniqueOnly`、`err.parse.dnaCorrupt`、`hint.primer.relaxTm`、`unit.bp`
- **插值**：`{{name}}`，例 `seq.lengthFmt: '{{n}} bp'`；数字格式化统一走 `core/format.ts` 后再传入（不在字典里做计算）。
- **复数**：不做 ICU 复数（中英都不需要复杂复数），必要时写两个 key（`...one` / `...other`）。
- **缺失 key 行为**：`t()` 返回 key 本身并在 `console.warn`；**开发期 `i18n.spec.ts` 会断言 zh 与 en 的 key 集合完全相同**，因此缺失不可能进生产。
- **禁止**：在组件里拼字符串（`t('a') + ' ' + n + ' bp'`）→ 必须 `t('a', { n })`。禁止模板里出现中文字符。

### 12.4 错误提示规范

| 级别 | 表现 | 适用 | key 前缀 |
|---|---|---|---|
| **Toast**（Snackbar，2 s，可撤销时 4 s） | 底部浮起、不阻塞 | 可恢复失败、操作成功确认 | `toast.*` / `warn.*` |
| **Inline**（就地红字） | 表单字段下方 | 表单校验 | `err.form.*` |
| **Dialog**（阻断式） | 需点确定 | 数据丢失风险、不可恢复失败 | `err.fatal.*` |
| **降级提示**（页面顶部条） | 黄底细条 + × | 部分功能降级（如「部分注释未能识别」） | `warn.degraded.*` |
| **Toast + 撤销** | 4 s 带「撤销」动作 | 删除特征/删碱基/写入注释 | `history.*` |

- 所有错误必须**说明「发生了什么 + 该怎么办」**，禁止裸 `Error: xxx`。例：`err.parse.unsupported` = 「无法识别该文件格式。支持 .gb / .gbk / .genbank / .fa / .fasta / .dna」。
- `catch` 里必须 `console.error('[gp:<module>]', err)` 后转成 i18n key，**禁止把 `err.message` 直接显示给用户**。
- 任何失败路径都必须**可返回**（有关闭/返回按钮），不允许死页面。

### 12.5 性能红线（Code Review 必查）

| 红线 | 数值 | 检测方式 |
|---|---|---|
| 主线程单次同步任务 | ≤ 16 ms（超 100 ms 必须 Worker 或分块） | DevTools Performance |
| 序列滚动帧率（20 kb） | ≥ 55 fps | Performance 录制 |
| 序列 DOM 节点 | < 4 000 | `document.querySelectorAll('span').length` |
| Tm/GC（选区） | ≤ 5 ms | `performance.now()` |
| 酶切扫描 20 kb / 197 酶 | ≤ 300 ms | 单测断言 |
| 引物设计（20 kb，默认参数） | ≤ 500 ms | 单测断言 |
| 比对 20 kb × 3 kb | ≤ 350 ms | 单测断言 |
| 冷启动到可交互 | ≤ 2 s（不含解析） | `performance.mark` |
| 20 kb 文件 → 序列可见 | ≤ 3 s | 真机手测 |
| IndexedDB 写 2 Mb | ≤ 3 s | 手测 |
| 列表滚动（>500 项） | ≥ 55 fps | 手测 |
| 弹层/页面转场 | ≤ 300 ms | 手测 |

**分块与让出主线程的统一工具**（`core/format.ts` 内）：
```ts
export async function chunked<T>(items: T[], size: number, fn: (chunk: T[]) => void): Promise<void>;
// 每 size 项后 await new Promise(r => setTimeout(r, 0))，用于 >200 kb 文本解析、>50 kb 特征清洗
```

---

## 13. 风险与对策

| # | 风险 | 触发概率 | 影响 | 对策（已落到设计/任务里） |
|---|---|---|---|---|
| **R1** | **`.dna` 解析不确定性**：真实文件里存在规范未覆盖的 packet（`0x08`/`0x11` 等）、Features XML 结构差异（自闭合 / 命名空间 / `range="0-9"` 与 `range="0..9"` 混用）、颜色写法非 `#RRGGBB`、文件被微信转发时改扩展名 | 高 | 导入失败 → 用户直接放弃（US-3 是核心场景） | ① 严格 packet 长度校验 + 每 packet try/catch + 未知类型静默跳过（§8.1）；② 只有「拿不到 DNA packet」才整体失败；③ 颜色/qualifier 全部容错回退默认；④ **≥5 个真实 `.dna` 做 fixture 回归**（T07 验收点）；⑤ 失败时给出「尝试按纯序列读取」兜底；⑥ 提示文案固定 `err.parse.dnaCorrupt`，绝不白屏/不抛异常 |
| **R2** | **SVG 图谱标签重叠**（M-05 是硬验收：≥30 特征零重叠） | 高 | 视觉崩坏、验收不过 | ① 角区间贪心 + 径向 6 层（§5.6）；② 优先级排序（引物 > 用户特征 > 文件特征）；③ 失败折叠为 `+N` 且可点开；④ 特征 > 60 时自动关标签图层；⑤ **用真实 40+ 特征质粒做视觉回归**（截图人工核对）；⑥ `labelWidth` 用 canvas 预算并缓存，禁止逐帧测量 |
| **R3** | **大序列渲染卡顿**（2 Mb，F-06 要求不崩且首屏 ≤ 8 s） | 高 | ANR / 白屏 | ① 行虚拟化 + DOM 节点 < 4000（§6.2）；② >20 kb 禁用单行模式；③ >50 kb 默认关翻译、关实时酶切（`largeFileMode`）；④ >200 kb 文本解析分块 `chunked()` + 让出主线程；⑤ 酶切/比对一律 Worker；⑥ 图谱 >200 特征只画弧不画标签；⑦ 首屏先渲染前 200 行再补 |
| **R4** | **Android 打包环境**：Gradle/JDK 版本不匹配、`cap sync` 后 Java 包名不同步、自定义 Kotlin 插件编译失败、缺 Android SDK、无签名 keystore | 中高 | 交不出 APK（最致命） | ① 固定 `compileSdk 35 / minSdk 26`，JDK 21，Gradle 用 `npx cap add android` 生成的 wrapper（不手改版本）；② `IntentFilePlugin.kt` **独立成文件、不依赖任何第三方库**（只用 `android.content` + `Base64`），把编译失败面降到最小；③ 先在 T01 完成后立即 `cap add android` 跑一次空壳 `assembleDebug`（**前移验证，不留到最后**）；④ README 写清 `sdk.dir` / keystore / `apksigner` 三步；⑤ 若 Kotlin 插件编译受阻，可退化为纯 Java 实现（API 相同），不阻塞其它验收 |
| **R5** | **Tm 与 SnapGene 偏差 > 0.5 ℃**（NN 参数版本、init 项次数、CT/4 口径、盐校正顺序都有实现分歧） | 中 | TM-01 验收不过，用户体感不一致 | ① 公式写死在 §5.1；② 10 条参考引物 fixture 对拍；③ **允许调整的只有 3 个口子**（CT 口径 / init 次数 / 校正顺序），禁止改 NN 参数与逐条 hack；④ 记录每次调整依据在 `tm.spec.ts` 注释里；⑤ 若最终仍差 >0.5 ℃，在关于页标注「Tm 采用 SantaLucia 1998 + Owczarzy 2004 标准模型，与桌面软件可有 ±0.5 ℃ 差异」，把预期管理写进产品 |
| **R6** | **`content://` 原生插件不可用/被系统限制**（部分厂商 ROM 对 `openInputStream` 有额外限制） | 中 | US-1/US-3 的「分享进来」入口失效 | ① 三条导入路径分开验收（T18）；② 应用内 `<input type=file>` 是**兜底主路径**，100% 可用；③ 插件读取失败时提示「请用应用内『导入』按钮选择文件」，而不是报错；④ 读取成功后**立刻**写入 IndexedDB 并 `clearPending()`，把 URI 生命周期压缩到毫秒级 |
| **R7** | **IndexedDB 配额耗尽**（用户导入 20 个 2 Mb 文件 ≈ 40 MB 双份） | 中 | 导入失败/数据丢失 | ① 每条文档只存一份 Blob + 一份 doc，不重复存文本；② `QuotaExceededError` 触发时清理最旧 3 条并重试一次，仍失败给 `err.storage.full`；③ 淘汰策略固定 20 条；④ 启动清理 7 天前的孤儿记录 |
| **R8** | **56 条 P0 一次性交付的进度风险** | 高 | 赶工导致质量崩 | ① 18 个任务按批次交付，**每批次结束跑一次真机冒烟**（不只是单测）；② 批次 1 结束时 core/io 已 100% 可单测，风险前移；③ 明确 P1（4 条）与 P2（3 条）不做，防止范围蔓延；④ `T12` 单点瓶颈，建议单独排人 |

---

## 14. 附录 A：假设登记（PRD 未写死、本文已选定唯一答案）

| # | 假设 | 本文取值 | 若需变更的影响面 |
|---|---|---|---|
| A1 | 常用酶数量 | 用 `c === 1` 筛出 **74** 个（不是决策表里估的「约 60」）。UI 上「常用酶」分组标题显示实时计数 | 只改 `data/enzymes.ts` 的一行过滤条件；文案用 `{{n}}` 插值，零硬编码 |
| A2 | GenBank `join()` 带真实间隙 | P0 合并为 `min..max` 外壳，间隙被吞（视觉上是一段连续特征） | `parseGenBankLocation` 内部；P1 可加 `segments[]` 字段，模型已预留位置（`Feature` 加可选 `segments` 即可） |
| A3 | 环状跨原点表示 | `end` 允许 > `length`（§4.3），不用 `start > end` | 全局坐标不变量；改动成本极高，**必须在 T03 前定案，后期不允许变更** |
| A4 | 比对算法 | k-mer 种子 + banded affine Gotoh（band=64，半全局，自由端 gap） | 若 Sanger 读段含 >64 bp 的大片段 indel 会失败；P1 可提高 band 或加「大 indel 二次补救」 |
| A5 | 撤销实现 | 混合：序列 splice delta + 特征/引物数组快照，上限 30 | §7.4 已给出取舍依据 |
| A6 | 导航 | 不用 router，`tab` + `subPage` 两层 + Android 返回键映射 | 若要加页面（例如 P1 多标签页），扩展 `subPage` 枚举即可 |
| A7 | 标签页 / 多文件 | P0 同时只开一个文档（P1-FL-01 才做多标签） | `docStore.current` 是单值；P1 改成 `docs: Record<id, doc>` + `activeId` |
| A8 | 引物搜索窗口 | forward/reverse 各自距区间端点 ≤ 120 bp | `scanWindow` 参数化，UI 不暴露 |
| A9 | 单行模式上限 | > 20 000 bp 禁用；> 5 000 bp 首次切换弹一次确认 | `SeqViewPrefs` + `uiStore.longSeqWarningAcknowledged` |
| A10 | `.dna` 碱基颜色（StrandColors） | P0 只解析保留、不渲染；序列着色用 GenePocket 自有配色（V-02 要求自己一套） | `doc.notes.baseColorRanges` 已预留，P1 可接管 |
| A11 | 离线 BLAST | P1，不阻塞发布；实现用 `CapacitorHttp` 直调，不开全局 `fetch` patch | `ui/pages/AlignPage.tsx` 内的独立区块 |
| A12 | 备份/迁移 | `AppSettings.schemaVersion` 与 `SequenceDoc.schemaVersion` 均为 1；跨版本手写迁移在 `persist.init()` | 升级路径已预留，不需要重建数据库 |

---

## 15. 附录 B：类图（数据模型 + 服务关系）

```mermaid
classDiagram
    direction LR

    class Range {
        +number start
        +number end
    }

    class Selection {
        +Range range
        +string activeHandle
        +boolean dragging
    }

    class SequenceDoc {
        +string id
        +string name
        +string sequence
        +number seqLength
        +Topology topology
        +List~Feature~ features
        +List~Primer~ primers
        +DocNotes notes
        +SourceInfo source
        +number updatedAt
        +number lastOpenedAt
        +boolean dirty
        +number schemaVersion
    }

    class Feature {
        +string id
        +string name
        +FeatureType type
        +number start
        +number end
        +Strand strand
        +string color
        +string colorSource
        +Map qualifiers
        +boolean fromFile
    }

    class Primer {
        +string id
        +string name
        +string sequence
        +number bindStart
        +number bindEnd
        +Strand strand
        +number tm
        +string color
        +number createdAt
    }

    class SourceInfo {
        +FileFormat format
        +string fileName
        +string mime
        +string blobKey
        +number byteSize
        +string fnv1a
    }

    class DocNotes {
        +string accession
        +string description
        +string organism
        +string date
    }

    class Enzyme {
        +string name
        +string site
        +number cutTop
        +number cutBottom
        +number cutBottomAbs
        +number overhang
        +string overhangSeq
        +boolean common
        +boolean isPalindromic
        +boolean isExotic
    }

    class EnzymeSite {
        +string enzyme
        +Strand strand
        +number siteStart
        +number siteEnd
        +number cutTop
        +number cutBottom
        +boolean ambiguous
    }

    class CandidatePrimer {
        +number start
        +number end
        +string sequence
        +number tm
        +number gc
        +number len
        +Strand strand
        +List~PrimerWarning~ warnings
    }

    class PrimerPair {
        +string id
        +number score
        +CandidatePrimer forward
        +CandidatePrimer reverse
        +number productStart
        +number productEnd
        +number productSize
        +number tmDelta
    }

    class PrimerDesignResult {
        +List~PrimerPair~ pairs
        +List~RelaxHint~ relaxedHints
        +boolean regionTooShort
        +number elapsedMs
    }

    class AlignResult {
        +Strand strand
        +Range refRange
        +number identity
        +number matchCount
        +number mismatchCount
        +number insertionCount
        +number deletionCount
        +List~AlignOp~ cigar
        +List~AlignDiff~ diffs
        +number diagonal
        +number seedVotes
    }

    class AppSettings {
        +number schemaVersion
        +ThemeMode themeMode
        +Language language
        +TmOptions tm
        +PrimerParams primerParams
        +string enzymeSet
        +List~string~ myEnzymes
        +SeqViewPrefs seqView
    }

    class SeqLayout {
        +number charWidth
        +number lineHeight
        +number basesPerLine
        +number groupSize
        +number gutterWidth
        +number totalLines
    }

    class MapViewport {
        +number rotationDeg
        +number zoom
        +number panX
        +Topology topology
    }

    class DocPatch {
        +number seqStart
        +number seqDeleteCount
        +string seqInsert
        +List~Feature~ features
        +List~Primer~ primers
        +string label
    }

    class CoordsService {
        +normRange() Range
        +splitRange() List~Range~
        +sliceRange() string
        +shiftFeatureAfterEdit() Range
        +parseGenBankLocation() Range
        +formatGenBankLocation() string
        +linearize() LinearWindow
    }

    class TmService {
        +gcContent() number
        +calculateTm() number
        +calculateTmDebug() object
        +buildPrefixSums() TmPrefix
    }

    class EnzymeService {
        +findSitesForEnzyme() List~EnzymeSite~
        +findEnzymeSites() Map
        +cutOffsetAbs() object
    }

    class PrimerService {
        +designPrimers() PrimerDesignResult
        +scorePair() number
        +checkHairpin() List~PrimerWarning~
    }

    class AlignService {
        +alignPair() AlignResult
        +seedIndex() object
        +bandedGotoh() AlignResult
    }

    class GeometryService {
        +angleOfBase() number
        +arcPath() string
        +layoutLabels() object
        +screenToAngle() number
    }

    class EditService {
        +applyInsert() DocPatch
        +applyDelete() DocPatch
        +applyReplace() DocPatch
        +applyFeatureUpdate() DocPatch
        +invertPatch() DocPatch
        +applyPatch() SequenceDoc
    }

    class ParserService {
        +detectFormat() FileFormat
        +parseGenBank() ParsedFile
        +parseFasta() ParsedFile
        +parseSnapgeneDna() ParsedFile
    }

    class SerializerService {
        +serializeGenBank() string
        +serializeFasta() string
        +dedupeName() string
    }

    class PersistService {
        +boot() void
        +importBytes() ImportOutcome
        +flush() void
        +selfHeal() void
        +pruneRecent() void
    }

    class DocStore {
        +SequenceDoc current
        +RecentEntry[] recent
        +List~HistoryEntry~ undoStack
        +List~HistoryEntry~ redoStack
        +commit() void
        +undo() void
        +redo() void
        +restoreOriginal() void
    }

    class UiStore {
        +string tab
        +string subPage
        +ThemeMode themeMode
        +Language language
        +Selection selection
        +SeqViewPrefs seqView
        +back() void
        +setSelection() void
    }

    class AnalysisStore {
        +Enzyme[] enzymes
        +Map sitesByEnzyme
        +PrimerParams primerParams
        +PrimerDesignResult primerResult
        +AlignResult alignResult
        +computeSites() void
        +runDesign() void
        +runAlign() void
    }

    SequenceDoc "1" *-- "many" Feature
    SequenceDoc "1" *-- "many" Primer
    SequenceDoc "1" *-- "1" SourceInfo
    SequenceDoc "1" *-- "1" DocNotes
    Selection "1" o-- "0..1" Range
    Feature "1" o-- "1" Range
    Enzyme "1" ..> "many" EnzymeSite : produces
    CandidatePrimer "2" ..> "1" PrimerPair : composes
    PrimerPair "many" ..> "1" PrimerDesignResult : aggregates
    AlignResult "1" *-- "many" AlignOp
    AlignResult "1" *-- "many" AlignDiff
    AppSettings "1" *-- "1" SeqViewPrefs
    AppSettings "1" *-- "1" PrimerParams

    DocStore --> DocPatch : applies
    DocStore --> PersistService : persists via
    DocStore --> EditService : uses
    UiStore --> Selection : owns
    UiStore --> AppSettings : mirrors
    AnalysisStore --> EnzymeService : uses
    AnalysisStore --> PrimerService : uses
    AnalysisStore --> AlignService : uses
    AnalysisStore --> Enzyme : catalog
    ParserService --> SequenceDoc : produces
    SerializerService --> SequenceDoc : consumes
    DocStore --> CoordsService : uses
    UiStore --> TmService : uses
    GeometryService --> MapViewport : consumes
    GeometryService --> Feature : lays out
```

---

## 16. 附录 C：关键调用流程

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant FS as 系统文件选择器 / 微信
    participant Page as FilesPage
    participant Persist as PersistService
    participant Parser as ParserService
    participant Store as DocStore
    participant Coords as CoordsService
    participant SeqPage as SequencePage
    participant Tm as TmService
    participant Analysis as AnalysisStore
    participant Enz as EnzymeService
    participant Primer as PrimerService

    rect rgb(235, 245, 255)
    Note over U,SeqPage: 流程 A｜导入并打开（US-3，目标 ≤ 5 s）
    U->>FS: 点击文件 / 微信「用其他应用打开」
    FS->>Page: File 对象 或 intent 字节（base64）
    Page->>Persist: importBytes(bytes, fileName)
    Persist->>Parser: detectFormat(fileName, head)
    Parser-->>Persist: 'genbank' | 'fasta' | 'snapgene-dna'
    alt 多记录 FASTA
        Parser-->>Page: {kind:'fasta-multi', records}
        Page->>U: FastaRecordPicker（>50 条带搜索）
        U->>Page: 选中第 k 条
        Page->>Persist: importFastaRecord(k)
    end
    Persist->>Parser: parseXxx()
    Parser->>Coords: normRange / parseGenBankLocation
    Coords-->>Parser: Range[]
    Parser-->>Persist: SequenceDoc
    Persist->>Persist: set(files, blob) → set(documents, doc) → set(recent) ✔提交点
    Persist-->>Store: open(doc)
    Store->>Store: current = doc; undoStack = []
    Store-->>SeqPage: status = ready
    SeqPage->>SeqPage: computeSeqLayout()
    SeqPage->>Coords: splitRange(feature.start/end)
    SeqPage-->>U: 序列可见（≤3 s）
    end

    rect rgb(240, 255, 240)
    Note over U,Enz: 流程 B｜查位点（US-1，目标 ≤ 15 s / ≤ 4 次点击）
    U->>SeqPage: 底部 Tab「分析」→「酶切分析」
    SeqPage->>Analysis: computeSites(doc)
    Analysis->>Enz: findEnzymeSites(seq, 197 enzymes, topology)
    Enz-->>Analysis: Map<enzyme, EnzymeSite[]>（≤300 ms，>50 kb 走 Worker）
    Analysis-->>U: 单酶列表（常用 74 个，按位点数排序）
    U->>Analysis: 点 EcoRI 行
    Analysis->>Analysis: sitesByEnzyme['EcoRI'] 展开
    U->>Analysis: 点位点坐标 821
    Analysis->>Store: uiStore.setHighlight({start:820,end:826}, 'enzyme')
    Analysis->>SeqPage: setSelection + scrollTo(820)
    SeqPage-->>U: 序列页定位并高亮切口 + 图谱打标记
    end

    rect rgb(255, 250, 235)
    Note over U,Primer: 流程 C｜设引物并写入注释（US-2，目标 ≤ 60 s / ≤ 6 次点击）
    U->>SeqPage: 拖选手柄选 601–626（松手）
    SeqPage->>Tm: calculateTm(sel, tmOpts) / gcContent(sel)
    Tm-->>SeqPage: 62.3 ℃ / 57.7%
    SeqPage-->>U: SelectionBar 显示（≤200 ms）
    U->>SeqPage: 点「设计引物」
    SeqPage->>Analysis: setPrimerRegion(doc 坐标 600..900)
    Analysis->>Primer: designPrimers({seq, region, params, tmOpts})
    Primer->>Primer: 前缀和 Tm（O(1)）→ 候选 → 过滤 → 配对 → 评分
    Primer-->>Analysis: PrimerDesignResult（≤120 ms，上限 20 对）
    Analysis-->>U: 候选列表（评分降序，5 项信息）
    U->>Analysis: 点第 1 对「写入注释」
    Analysis->>Primer: 生成 2 条 Primer（F-primer-601 / R-primer-923）
    Analysis->>Store: addPrimers(primers)
    Store->>Store: commit(patch) → undoStack.push（丢弃 redo）
    Store->>Persist: flush()（防抖 800 ms）
    Store-->>SeqPage: features/primers 变更 → 特征条 + 图谱弧立即出现
    Store-->>U: Toast「已添加 2 条引物注释 · 撤销」
    end

    rect rgb(250, 240, 250)
    Note over U,Analysis: 流程 D｜测序比对（US-4，目标 ≤ 1 s）
    U->>Analysis: 分析页 →「测序比对」→ 选 seq1_F.fasta
    Analysis->>Analysis: parseFasta → {fileName, sequence}
    U->>Analysis: 点「开始比对」
    Analysis->>Analysis: Worker postMessage({type:'align', ref, query, topo})
    Note right of Analysis: k-mer 种子投票 → banded Gotoh<br/>20 kb × 800 bp ≤ 120 ms
    Analysis->>Analysis: Worker onMessage → alignResult
    alt 无匹配
        Analysis-->>U: 「未找到匹配区段」+ 查看原始序列
    else 有结果
        Analysis-->>U: 一致度 / 错配 / 插入 / 缺失 / 覆盖区间
        U->>Analysis: 点差异「错配 821 A→G」
        Analysis->>Store: setHighlight({start:820,end:821},'align') → tab='seq'
        Store-->>SeqPage: 跳转并高亮
        U->>Analysis: 点「在图谱中定位」
        Analysis->>Store: tab='map'; CoverageArc(refRange, strand)
    end
    end

    rect rgb(245, 245, 245)
    Note over U,Persist: 流程 E｜编辑与恢复（E-01 / E-03 / D5）
    U->>SeqPage: 进入编辑模式 → 选中区间 → 删除
    SeqPage->>Store: applyDelete(doc, range)
    Store->>Store: shiftFeatureAfterEdit(每个特征) → 可能返回 null（移除）
    Store->>Store: commit(patch) → dirty=true → 顶部出现 *
    Store->>Persist: flush()
    U->>SeqPage: 连按撤销 20 次
    Store->>Store: applyPatch(doc, backward) × 20 → sequence 逐字符回到初始
    U->>SeqPage: ⋮ →「恢复原始文件」
    SeqPage->>U: ConfirmDialog「将丢弃全部修改」
    U->>Store: restoreOriginal()
    Store->>Persist: 读 gp-files[blobKey] → 重新 parse
    Persist-->>Store: 原始 SequenceDoc
    Store->>Store: current = 原始; undoStack = []; dirty = false; * 消失
    end
```

---

**文档结束。** 本文所有设计决策均已被 §11 的 18 个任务覆盖，无遗留待定项。

