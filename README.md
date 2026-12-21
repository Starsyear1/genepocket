# GenePocket

**简体中文** | [English](docs/en/README.md)

> 手机上的分子生物学口袋工具：查序列、找位点、设引物、验测序。
> 核心功能全离线、无账号、无广告，数据只存在你自己的手机里。

GenePocket 是一款面向 Android 的轻量级质粒/序列浏览器与引物设计工具。它不试图替代桌面端的 SnapGene / Benchling，而是补上「站在实验台前、手上有移液枪、只想确认一件事」的那 30 秒：这个质粒多大、有没有这个酶切位点、给我一对引物、测序结果对不对。

在此之前，分子生物学工具在手机上一直不多：桌面端有 SnapGene、Benchling 这样的成熟软件，iOS 有 PlasmidX，Android 端则长期缺少同类工具。**GenePocket 是安卓端少有的分子生物学口袋工具**，填的正是这块空白。

## 功能

| 模块 | 能力 |
|---|---|
| 文件 | 读 GenBank（`.gb/.gbk/.genbank`）、FASTA（`.fa/.fasta/.fna`）、SnapGene（`.dna`，只读）；**可直接打开 `.zip` 里的序列文件，无需先解压**；导入即复制进应用私有存储，**不再受 Android `content://` 授权过期影响**；最近文件列表、重命名、删除、分享 |
| 序列查看 | 序列页逐列排版：小写黑色碱基、正向链 → 刻度尺 → 反向互补链逐列对齐、红色 ▲ 酶切位点、箭头形彩色注释条、氨基酸翻译行（残基编号）、绿色引物框、顶部线性概览轨；橙黄选区 + 就近浮动信息泡（范围 / bp / GC / Tm / 复制） |
| 序列编辑 | 插入 / 替换 / 删除；**长按选区就近浮动菜单 6 项**（复制序列含子菜单 / 添加标注 / 添加引物 / 替换 / 剪切 / 删除）；撤销重做（30 步）；搜索并高亮全部命中；按坐标跳转；`*` 修改标记与「恢复原始文件」 |
| 质粒图谱 | 图谱页：双环 + 12 个刻度数字、中央 `长度 bp / Circular`、标注表 / 引物表 chips、底部控制面板（酶库与切点过滤下拉、真实计数角标、切换线性显示、导出）；环形 / 线形双向切换；特征弧、引物箭头；双指缩放、单指旋转、双击复位；点特征跳序列 |
| 酶切分析 | 内置 428 个内切酶（NEB / Thermo / Takara / 愚公生物 / REBASE）；单酶切 / 双酶切；按位点数排序；切口位置与突出端展示；点坐标跳序列定位 |
| 引物设计 | 指定区间或选区设计正/反向引物对；长度 / Tm / GC / 产物大小四组参数；候选列表含两引物 Tm、GC、产物长度、评分；一键写入注释 |
| Tm / GC | SantaLucia 1998 最近邻 + Owczarzy 2004 盐校正，默认 0.25 µM 引物 / 50 mM Na⁺（与 SnapGene 体感一致），参数可调 |
| 测序比对 | FASTA / AB1 测序结果与参考质粒本地双序列比对，测序文件可直接来自 `.zip`；正反两条链完整计算后择优判向；**与参考完全一致的读段走快速通道，10 kb 级序列不再卡住**；一致度、错配 / 插入 / 缺失逐条定位；比对结果自动保存为测序记录（切换页面/重启不丢，可逐条删除）；图谱覆盖区间高亮 |
| ORF 预测 | 六框扫描 ATG…终止密码子（正负链），按长度排序，可跳转、一键写入 CDS 注释 |
| 密码子使用频率表 | **只统计 CDS 注释覆盖的编码序列**（不含全长序列与非编码注释）；负链取反向互补、join 分段拼接、环状跨原点；64 密码子表 + 中文氨基酸名 + 频数 / 频率% / RSCU，按频数降序，可导出 UTF-8 BOM CSV |
| 酶切位点详情 | 序列页点击行内红色 ▲ 酶名弹出详情：识别 / 切割位点双链图示（5′/3′ + 红色切口线）、供应商酶学特性、各 Buffer 活性、甲基化、规格与价格、分类关系、REBASE 标识、本序列全部位点（可跳转） |
| 手动引物 | 「添加引物」手动粘贴序列，实时评估长度 / Tm / GC，写入 primer_bind 注释并同步到图谱 |
| 引物库 | **自动收录**所有已导入文件的引物：名称、5′-3′ 序列、长度、创建日期、来源文件；同名同序列跨文件去重并合并来源；库内只读，支持「查看位置」跳转到来源序列（多文件 / 多位点弹窗选择）与 Excel / FASTA 导出 |
| 通用引物库 | 按测序公司导入多套通用引物 Excel；注释显示「通用」标识，不写入 GenBank、不进入引物库；相同序列跨库合并来源、名称冲突可选，详情可切换来源；通用引物只在通用引物库中编辑 |
| 自动注释 | 内置标签与引物库注释；默认全不选，支持全选 / 全不选 / 反选；基因类标签按氨基酸匹配（同义密码子、非 ATG 起始、任意终止密码子），其余按 DNA 精确匹配；标注表可导出 Excel / FASTA |
| AI 助手 | 内置分子生物学问答入口（右下角悬浮机器人，长按隐藏为右边缘把手，60 秒自动收起）：支持智谱 / DeepSeek / 月之暗面 / 通义 / 硅基流动 / OpenAI 与任意 OpenAI 兼容网关，多家并存、随时切换；原生 SSE 流式输出思考过程与回答；两种数据模式——A 附带当前文件与手选数据，B 通过只读工具按需读取文件列表 / 序列区间 / 注释 / 引物 / 酶切位点；附件支持完整序列、文本文件、引物库、通用引物库与常用酶（可选图片与文件）；对话统一保存在 `Download/GenePocket/AI chat/conversations.json`，卸载不丢、重装直接读取，可导出 Markdown / 纯文本或系统分享 |
| AI 用量统计 | 设置 → AI 助手 → 用量统计：总 token、请求次数、输入 / 输出 / 思考 token、今日用量与**按内置单价估算的费用（¥ / $）**；按服务商与模型分组；最近 30 次请求的时间、模型、参数与消耗；请求失败但已产生消耗的同样计入 |
| 导出 | GenBank、FASTA、复制序列、系统分享（微信/邮件）；**永不覆盖导入的原文件** |
| 设置 | 浅色 / 深色 / 跟随系统；中文 / English；Tm 参数；酶库范围；导出换行宽度；AI 助手设置与用量统计；检查更新（启动自动 + 手动，跨版本更新说明，APK 直链下载） |

## 截图

| 文件 | 序列 | 图谱 |
|---|---|---|
| ![文件](docs/screenshots/mobile/s01.jpg) | ![序列](docs/screenshots/mobile/s02.jpg) | ![图谱](docs/screenshots/mobile/s03.jpg) |

| 工具 | 酶切分析 | 酶切位点详情 |
|---|---|---|
| ![工具](docs/screenshots/mobile/s04.jpg) | ![酶切分析](docs/screenshots/mobile/s07.jpg) | ![酶切位点详情](docs/screenshots/mobile/s09.jpg) |

| 密码子使用频率表 | 氨基酸编码表 | 设置 |
|---|---|---|
| ![密码子使用频率表](docs/screenshots/mobile/s06.jpg) | ![氨基酸编码表](docs/screenshots/mobile/s08.jpg) | ![设置](docs/screenshots/mobile/s05.jpg) |

## 技术栈

- **前端**：Vite 6 + React 18 + TypeScript 5.6，MUI 6 + Tailwind CSS 3.4（关闭 preflight 避免与 MUI 冲突）
- **状态**：zustand 5；**持久化**：IndexedDB（单库 + key 前缀命名空间）
- **算法**：纯 TypeScript 实现（`src/core/`），无 React/DOM 依赖，可在 Node 下直接单测
- **打包**：Capacitor 8 → Android（minSdk 26 / targetSdk 36）
- **测试**：Vitest（`src/__tests__/`，200+ 用例）

## 目录结构

```
genepocket/
├─ src/
│  ├─ core/         纯函数算法层：坐标、序列、Tm、酶切、引物、比对、几何、编辑
│  ├─ io/           解析与序列化：GenBank / FASTA / SnapGene .dna / 命名 / 配色
│  ├─ data/         428 个内切酶数据 + 元件预设
│  ├─ store/        zustand store + IndexedDB 持久化
│  ├─ ui/           AppShell、8 个页面、序列视图、图谱、弹层、hooks
│  ├─ workers/      比对与大规模扫描的 Web Worker
│  ├─ i18n/         zh / en 字典（key 集合由单测保证一致）
│  └─ theme/        设计令牌与 MUI 主题
├─ android/         Capacitor 生成的 Android 工程（含 intent 接收入口）
├─ docs/            PRD、架构设计、使用说明、截图、手工验收清单
├─ sample/          演示质粒 pGP-EGFP.gb 与生成脚本
└─ scripts/         构建 APK 的脚本
```

## 开发

```bash
npm install
npm run dev        # 浏览器开发（http://localhost:5173）
npm test           # 单元测试
npm run build      # 类型检查 + 生产构建到 dist/
```

浏览器里可以完整体验除「系统分享 / 用其他应用打开」之外的所有功能。

## 构建 Android APK

前置：

| 项 | 版本 | 说明 |
|---|---|---|
| Node | ≥ 20 | 本项目用 22 验证 |
| JDK | **21** | Capacitor 8 的 Android 库以 Java 21 编译；JDK 17 会报「无效的源发行版：21」 |
| Android SDK | platform 36 + build-tools 36.0.0 | 用 `sdkmanager` 安装 |

```bash
export JAVA_HOME=/path/to/jdk-21
export ANDROID_HOME=/path/to/android-sdk

bash scripts/build-apk.sh          # 发布包
bash scripts/build-apk.sh debug    # 调试包
```

产物：`release/GenePocket-v<版本>-release.apk`。

签名：在 `android/keystore.properties` 写四项（该文件已被 `.gitignore` 忽略）：

```properties
storeFile=/absolute/path/genepocket-release.jks
storePassword=******
keyAlias=genepocket
keyPassword=******
```

没有该文件时，`assembleRelease` 会退化为未签名/调试签名——可以装，但每次覆盖安装需卸载旧版。

国内网络提示：`services.gradle.org` 常超时，可先自行下载 `gradle-8.14.3-bin.zip`，然后 `GRADLE_LOCAL_DIST=/path/to/gradle-8.14.3-bin.zip bash scripts/build-apk.sh`，脚本会临时改写 wrapper 并在构建后还原。

## 数据与算法出处

- 内切酶：428 个酶，数据取自 REBASE（经 Biopython `Bio.Restriction` 字典批量整理，其余查 REBASE 单酶页），销售信息对照 NEB / Thermo / Takara / 愚公生物目录；字段含识别序列、上下链切口、突出端、最适/失活温度
- Tm：SantaLucia J. (1998) *PNAS* 95:1460 统一最近邻参数；盐校正 Owczarzy R. et al. (2004) *Biochemistry* 43:3537
- 遗传密码：NCBI 标准密码表（表 1）
- 参考对标：SnapGene（交互与 Tm 体感）

## 隐私

- 无账号、无遥测、无第三方统计 SDK
- 导入的文件与编辑内容只写入本机 IndexedDB；卸载应用即全部删除
- 核心功能全离线：解析、Tm、酶切、引物、比对全部在本地完成，不上传任何序列
- 唯一的自动联网动作是「检查更新」：启动时每天最多一次自动查询、或在设置中手动查询，只读取 GitHub 公开的 Release 版本信息，不发送任何本地数据；不联网也可正常使用
- AI 助手只在你主动发送时联网，内容发给你自己配置的模型服务商，API Key 只存本机；应用没有中转服务器，也不含任何遥测

## 许可

源代码 MIT。内切酶数据来自 REBASE/Biopython（BSD 3-Clause），使用时请保留出处声明。

## 相关文档

- [使用说明](docs/USAGE.md)
- [产品需求](docs/PRD.md)
- [架构设计](docs/ARCHITECTURE.md)
- [手工验收清单](docs/manual-test.md)
