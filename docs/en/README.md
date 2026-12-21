# GenePocket

> A molecular-biology pocket tool for your phone: read sequences, find sites, design primers, verify sequencing results.
> Core features are fully offline, with no account and no ads. Your data stays on your own phone.

[简体中文](../../README.md) | **English**

GenePocket is a lightweight Android plasmid/sequence viewer and primer-design tool. It does not try to replace desktop tools such as SnapGene or Benchling; instead it covers the 30 seconds when you are standing at the bench with a pipette in hand and only want to confirm one thing: how big this plasmid is, whether it has this restriction site, a pair of primers, or whether the sequencing result is correct.

Molecular-biology tools have long been scarce on phones: desktops have mature software such as SnapGene and Benchling, iOS has PlasmidX, and Android has lacked comparable tools for a long time. **GenePocket is one of the few molecular-biology pocket tools on Android**, filling exactly that gap.

## Features

| Module | Capabilities |
|---|---|
| Files | Reads GenBank (`.gb/.gbk/.genbank`), FASTA (`.fa/.fasta/.fna`) and SnapGene (`.dna`, read-only); **sequence files inside a `.zip` open directly, no manual unzip needed**; imported files are copied into app-private storage, **no longer affected by expiring Android `content://` grants**; recent-file list, rename, delete, share |
| Sequence view | Column-aligned sequence page: lowercase black bases, forward strand → ruler → reverse-complement strand aligned column by column, red ▲ restriction sites, arrow-shaped colored feature bars, amino-acid translation rows (residue numbering), green primer boxes and a top linear overview track; orange-yellow selection + nearby floating info bubble (range / bp / GC / Tm / copy) |
| Sequence editing | Insert / replace / delete; **6-item floating menu next to a long-pressed selection** (copy sequence with submenu / add feature / add primer / replace / cut / delete); undo/redo (30 steps); search and highlight all hits; jump by coordinate; `*` edit markers and "Restore original file" |
| Plasmid map | Map page: double ring + 12 tick numbers, central `length bp / Circular`, annotation / primer chips, bottom control panel (enzyme library and cut-count filter dropdowns, real-count badges, switch to linear view, export); circular / linear toggle; feature arcs and primer arrows; pinch to zoom, one-finger rotate, double-tap to reset; tap a feature to jump to the sequence |
| Restriction analysis | 428 built-in restriction enzymes (NEB / Thermo / Takara / Yugong Biotech / REBASE); single and double digests; sort by site count; cut positions and overhangs; tap a coordinate to jump to the sequence |
| Primer design | Design forward/reverse primer pairs for a region or selection; four parameter groups (length / Tm / GC / product size); candidate list with both primer Tm, GC, product length and score; one-tap write to annotations |
| Tm / GC | SantaLucia 1998 nearest-neighbor model + Owczarzy 2004 salt correction; defaults 0.25 µM primer / 50 mM Na⁺ (matching the feel of desktop tools); parameters adjustable |
| Sequencing alignment | Local pairwise alignment of FASTA / AB1 reads against a reference plasmid, with reads taken straight from a `.zip`; both strands are fully computed and the best orientation is chosen; **reads that match the reference exactly take a fast path, so 10 kb sequences no longer hang**; identity, mismatches / insertions / deletions located item by item; results are saved automatically as sequencing records (survive page switches and restarts, can be deleted one by one); aligned region highlighted on the map |
| ORF prediction | Six-frame scan for ATG…stop codons (both strands), sorted by length, jump to position, one-tap write as a CDS annotation |
| Codon usage table | **Counts only coding sequences covered by CDS annotations** (full-length sequence and non-coding annotations excluded); reverse strand uses reverse complement, joined segments are concatenated, circular sequences wrap around the origin; 64-codon table + amino-acid names + count / frequency % / RSCU, sorted by count, exportable as UTF-8 BOM CSV |
| Restriction-site details | Tap a red ▲ enzyme name in the sequence page to open details: double-strand recognition / cut diagram (5′/3′ + red cut lines), supplier enzymology, buffer activities, methylation, sizes and prices, classification relationships, REBASE identifiers, and all sites in the current sequence (jumpable) |
| Manual primers | "Add primer" lets you paste a sequence and evaluates length / Tm / GC in real time, writes a `primer_bind` annotation and syncs it to the map |
| Primer library | **Automatically collects** primers from all imported files: name, 5′-3′ sequence, length, creation date, source file; deduplicates identical names/sequences across files and merges sources; read-only library with "View location" to jump to the source sequence (multi-file / multi-site picker) and Excel / FASTA export |
| Universal primer library | Import multiple universal-primer Excel sets by sequencing vendor; annotations show a "Universal" badge, are not written to GenBank and do not enter the primer library; identical sequences merge sources across libraries, name conflicts are selectable, and the source can be switched in details; universal primers are edited only in the universal library |
| Auto-annotation | Built-in tag and primer-library annotations; nothing selected by default, with select-all / select-none / invert; gene-type tags match by amino acid (synonymous codons, non-ATG starts, any stop codon), everything else matches DNA exactly; annotation table exportable as Excel / FASTA |
| AI assistant | Built-in molecular-biology Q&A entry (floating robot at the bottom right; long-press hides it as a right-edge handle, auto-hidden after 60 seconds): works with Zhipu / DeepSeek / Moonshot / DashScope / SiliconFlow / OpenAI and any OpenAI-compatible gateway, several at once with instant switching; native SSE streams reasoning and answers; two data modes — A attaches the current file and picked data, B reads on demand through read-only tools (file list / sequence range / annotations / primers / restriction sites); attachments include full sequences, text files, primer libraries, universal primers and common enzymes (images and files optional); conversations live in `Download/GenePocket/AI chat/conversations.json`, survive uninstall, are read back directly and export as Markdown / plain text or through the system share sheet |
| AI token usage | Settings → AI Assistant → Token usage: total tokens, request count, input / output / reasoning tokens, today's usage and a **cost estimate from built-in prices (CNY / USD)**; grouped by provider and model; the last 30 requests with time, model, parameters and cost; failed requests that already consumed tokens are counted too |
| Export | GenBank, FASTA, copy sequence, system share (WeChat/email); **never overwrites the imported original file** |
| Settings | Light / dark / follow system; Chinese / English; Tm parameters; enzyme-library scope; export line width; AI assistant settings and token usage; check for updates (automatic at startup + manual, cross-version release notes, direct APK download) |

## Screenshots

| Files | Sequence | Map |
|---|---|---|
| ![Files](../screenshots/mobile/s01.jpg) | ![Sequence](../screenshots/mobile/s02.jpg) | ![Map](../screenshots/mobile/s03.jpg) |

| Tools | Restriction analysis | Restriction-site details |
|---|---|---|
| ![Tools](../screenshots/mobile/s04.jpg) | ![Restriction analysis](../screenshots/mobile/s07.jpg) | ![Restriction-site details](../screenshots/mobile/s09.jpg) |

| Codon usage table | Amino-acid table | Settings |
|---|---|---|
| ![Codon usage table](../screenshots/mobile/s06.jpg) | ![Amino-acid table](../screenshots/mobile/s08.jpg) | ![Settings](../screenshots/mobile/s05.jpg) |

## Tech stack

- **Frontend**: Vite 6 + React 18 + TypeScript 5.6, MUI 6 + Tailwind CSS 3.4 (preflight disabled to avoid conflicts with MUI)
- **State**: zustand 5; **persistence**: IndexedDB (single database + key-prefix namespaces)
- **Algorithms**: pure TypeScript (`src/core/`), no React/DOM dependency, directly unit-testable under Node
- **Packaging**: Capacitor 8 → Android (minSdk 26 / targetSdk 36)
- **Testing**: Vitest (`src/__tests__/`, 200+ cases)

## Project layout

```
genepocket/
├─ src/
│  ├─ core/         Pure algorithm layer: coordinates, sequences, Tm, digestion, primers, alignment, geometry, editing
│  ├─ io/           Parsing and serialization: GenBank / FASTA / SnapGene .dna / naming / colors
│  ├─ data/         428 restriction enzymes + feature presets
│  ├─ store/        zustand stores + IndexedDB persistence
│  ├─ ui/           AppShell, 8 pages, sequence view, map, overlays, hooks
│  ├─ workers/      Web Workers for alignment and large scans
│  ├─ i18n/         zh / en dictionaries (key sets kept identical by unit tests)
│  └─ theme/        Design tokens and MUI theme
├─ android/         Capacitor-generated Android project (with intent entry points)
├─ docs/            PRD, architecture, usage guide, screenshots, manual acceptance checklist
├─ sample/          Demo plasmid pGP-EGFP.gb and generation script
└─ scripts/         APK build scripts
```

## Development

```bash
npm install
npm run dev        # Browser development (http://localhost:5173)
npm test           # Unit tests
npm run build      # Type check + production build into dist/
```

Everything except "system share / open with another app" can be fully exercised in a browser.

## Building the Android APK

Prerequisites:

| Item | Version | Notes |
|---|---|---|
| Node | ≥ 20 | Verified with 22 here |
| JDK | **21** | Capacitor 8 Android libraries are compiled with Java 21; JDK 17 reports "invalid source release: 21" |
| Android SDK | platform 36 + build-tools 36.0.0 | Install with `sdkmanager` |

```bash
export JAVA_HOME=/path/to/jdk-21
export ANDROID_HOME=/path/to/android-sdk

bash scripts/build-apk.sh          # release build
bash scripts/build-apk.sh debug    # debug build
```

Output: `release/GenePocket-v<version>-release.apk`.

Signing: write four entries in `android/keystore.properties` (this file is ignored by `.gitignore`):

```properties
storeFile=/absolute/path/genepocket-release.jks
storePassword=******
keyAlias=genepocket
keyPassword=******
```

Without that file, `assembleRelease` falls back to an unsigned/debug-signed package: it installs, but each upgrade requires uninstalling the old version first.

China network tip: `services.gradle.org` often times out. You can download `gradle-8.14.3-bin.zip` yourself and run `GRADLE_LOCAL_DIST=/path/to/gradle-8.14.3-bin.zip bash scripts/build-apk.sh`; the script temporarily rewrites the wrapper and restores it afterward.

## Data and algorithm sources

- Restriction enzymes: 428 enzymes, data from REBASE (bulk-organized via the Biopython `Bio.Restriction` dictionary, remaining enzymes checked on REBASE individual pages); sales information cross-checked against NEB / Thermo / Takara / Yugong Biotech catalogs; fields include recognition sequence, top/bottom cuts, overhang, and optimal/inactivation temperatures
- Tm: SantaLucia J. (1998) *PNAS* 95:1460 unified nearest-neighbor parameters; salt correction Owczarzy R. et al. (2004) *Biochemistry* 43:3537
- Genetic code: NCBI standard genetic code (Table 1)
- Reference parity: SnapGene (interaction and Tm feel)

## Privacy

- No account, no telemetry, no third-party analytics SDK
- Imported files and edits are written only to local IndexedDB; uninstalling the app deletes everything
- Core features are fully offline: parsing, Tm, digestion, primers and alignment all run locally; no sequence is uploaded
- The only automatic network activity is "Check for updates": at most one automatic query per day at startup, or a manual check in Settings. It only reads public GitHub Release version information and sends no local data. The app works fully offline.
- The AI assistant only goes online when you send a message, and sends it to the model provider you configured yourself; the API key stays on this device. There is no relay server and no telemetry.

## License

Source code is MIT. Restriction-enzyme data comes from REBASE/Biopython (BSD 3-Clause); keep the attribution when using it.

## Related documents

- [Usage guide](../USAGE.en.md)
- [Chinese README](../../README.md)
- [Product requirements](../PRD.md)
- [Architecture](../ARCHITECTURE.md)
- [Manual acceptance checklist](../manual-test.md)
