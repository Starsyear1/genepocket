# GenePocket Changelog

[简体中文](../../CHANGELOG.md) | **English**

> Versions are listed in reverse chronological order, newest first; only version numbers are given, without dates.
> Every new feature is also written into the in-app "Usage Guide" (`docs/USAGE.md`).

---

## 2.6.9

### AI Assistant

- Tool use no longer dies halfway: tool steps per turn went from 5 to 8, and when the steps run out without a conclusion — or the model only produced reasoning and an empty answer — one extra "stop calling tools, give the conclusion" request is made.
- Thinking has a budget: when the model keeps thinking without writing, that round is truncated at a threshold and the model is asked to summarise confirmed facts first, then conclude, instead of running into a forced timeout.
- Each step feeds back "step n, what has been read so far"; the same tool with the same arguments runs once and repeats reuse the earlier result.
- Prompts now say "answer once you have enough; say you are unsure instead of guessing".
- Fallback is actionable: if no conclusion arrives, the last reasoning and the list of reads are shown, so replying "continue with the conclusion" picks it up.

### Primer Library

- "Primer table → auto-annotate from primer library" now only accepts sites where the whole primer matches: primers with a 5′ tail or only partial annealing (for example 18 of 34 bp) no longer appear, so assembly overhangs are not mistaken for primer annotations.

### Attachments

- **Any file format can be attached**: a local file is converted to text by an extension-based parser before it reaches the model — `.docx` (unzip, paragraphs and tables), `.xlsx/.xlsm/.xls/.ods` (sheet by sheet), `.pptx` (text per slide), `.pdf` (text layer, page by page), `.zip` (text files inside are expanded), all kinds of plain text; legacy `.doc/.ppt` salvages readable strings, unknown formats are tried as text first, and nothing readable produces an explicit note instead of mojibake. Everything reuses dependencies the package already shipped (fflate / SheetJS / pdfjs, previously used for PDF manuals and Excel import), runs on device and is never uploaded, so the APK size barely changes (about 10.1 MB, roughly 13 KB more than before).
- Context guards: at most 24,000 characters, 30 PDF pages, 300 rows × 30 columns per sheet and 20 expanded text files per archive; the rest is truncated and flagged.

### Plugins

- Import is now "Import file" (`.gpz` / `.zip`), unpacked into the plugin directory according to the manifest inside; the usage guide explains how each file kind is interpreted.
- The sample-plugin button is gone; the OCR extension entry moved to Settings → AI Assistant.

## 2.6.8

### AI Assistant

- The AI now calls the app's own algorithms: 13 tools (file list / search / info / read range, file primers, annotation search, primer-library search, enzyme lookup, restriction sites, digest fragments, six-frame ORFs, exact sequence search, primer Tm/GC/hairpin/dimer).
- A memory outline is injected every turn: current file, library overview, primer and enzyme counts, available tools and their rules.
- The A attach-data / B read-with-permission modes are replaced by a single read-only, on-demand mode with tools always on.
- Attachments keep only "upload file" and "image"; sequences, primer libraries, universal primers and common enzymes are no longer attached wholesale.
- Text-only models can run on-device OCR over an attached image before sending; if OCR finds nothing it suggests a vision model.
- The OCR engine became an optional extension: the main package stays around 10 MB and `GenePocket-Ocr.apk` (about 20 MB) is downloaded from GitHub Releases at Settings → AI Assistant → OCR extension.

### Plugins

- Plugins live in `Download/GenePocket/Plugin/<plugin id>/`, one folder each (`manifest.json` + `index.js`, optional assets); a `.gpz` can also be imported inside the app.
- The directory is scanned at startup with a manual "rescan" action; installed plugins join the AI tool outline and can be called in natural language.
- Typing `/` opens a command palette (built-in tools + plugin commands) that runs locally without spending tokens; appending `?` asks the AI to interpret the result.
- Plugins run in an isolated worker: no network, no `importScripts`, no file writes, host tools only through `api.call` under the manifest's read / compute permissions, with a 20 s timeout.

## 2.6.7

### Primer Library

- Fixed "only one primer found when several share a name": when one of them carried a 5′ tail (common for Golden Gate / Gibson, e.g. 30 bp = 9 bp tail + 21 bp annealing), the old exact-match search missed the partially annealing site. Now a failed full match falls back to 3′-anchored matching (at least 15 bp and no less than 50% of the primer), so both same-name primers are listed.
- Auto-annotation candidates marked "5′ tail N bp unpaired", and the stored binding range covered only the truly paired part.
- Universal-primer annotation supports tailed primers as well.

### AI Assistant

- Fixed `HTTP 400 {"code":"1210","message":"messages.content.type 参数非法"}` when attaching an image to a text-only model (such as Zhipu `glm-4.6`): image support is judged by vendor + model name before sending, and unsupported models degrade to text with a hint to switch to a vision model such as `glm-4.6v`.
- Error messages gained a "model cannot read images" class, so a 1210 response shows an actionable message instead of raw JSON in the bubble.
- The "thinking without answering" watchdog moved from 2 to 3 minutes so long reasoning is not aborted by mistake.

## 2.6.6

### Files and Alignment

- Fixed Android file pickers greying out `.fasta` / `.ab1` as "BIN" so taps did nothing: "Import multi-FASTA" and "Load template from file" in multiple alignment no longer filter by type on the phone, so every file is selectable.
- Sequencing reads, alignment files and multiple-sequence-alignment inputs can now be picked as a `.zip` archive directly: entries such as `.ab1` / `.abi` / `.fasta` / `.fa` / `.fna` / `.txt` / `.gb` inside the archive are read automatically, while directories, `__MACOSX` and `._` resource-fork files are skipped, so nothing has to be unzipped on the phone first.
- After a file is picked, an "Aligning…" state appears at once: the import button shows a spinner while the primary button stays disabled, and results appear only when alignment finishes, so picking a file never looks like it did nothing. The same applies to switching templates, saving a sequencing record, and every multiple-alignment entry (import / template change / Align all).
- Multiple sequence alignment adds "read template from file": the first sequence of a FASTA file or a zip entry can serve as the reference template, alongside the existing paste-a-template option; importing sequences or changing the template now starts alignment automatically.
- Reads that match the reference exactly now take a fast path (a k-mer hit locates the read without running the banded DP): a 10 kb consensus self-alignment drops from about 4.6 s to under 200 ms in desktop measurements, so long sequences no longer look frozen.
- Multiple-alignment results refresh one by one, so the interface stays responsive while long sequences are aligned and each finished row appears immediately.

## 2.6.5

### AI Assistant

- Web search extended to DashScope (`enable_search`) and OpenRouter (`web` plugin, billed per search), alongside the existing Zhipu support; DeepSeek and Moonshot expose no such parameter, while OpenAI and Gemini only offer search in their newer APIs.
- Added an OpenRouter preset, so free open-weight models are usable directly: `meta/muse-ember-1.1:free`, `nvidia/nemotron-3.5-lightning:free`, `google/gemma-4-31b-it:free`, `openrouter/free`, and others.
- Images are compressed before sending: longest side 1568 px, JPEG 0.82, usually halving image tokens and avoiding 413 errors on large photos.
- History is now trimmed by token budget (about 8000 standard, 24000 large) so one long answer cannot crowd out the rest; past 24 messages the older part is condensed into a summary and later turns send "summary + recent messages".
- Token usage adds a cost estimate: built-in official prices convert tokens into CNY / USD for totals and single requests; models without a listed price are marked "no price on file" instead of guessing.
- Cleaner errors: no more full HTML pages or raw JSON in the bubble; 429 / 503 / 401 / 404 / insufficient balance become actionable messages that follow the interface language.

## 2.6.4

### AI Assistant

- Model lists updated to the current line-up: DeepSeek moves to `deepseek-flash` / `deepseek-v4-pro` (`deepseek-chat` and `deepseek-reasoner` are retired); OpenAI adds `gpt-6.3-astra` (1.05M context) plus `gpt-5.6-sol` / `gpt-5.6-luna`; SiliconFlow adds `DeepSeek-V4.1-Flash`, `DeepSeek-V4-Pro`, `GLM-5.3` and `Qwen3.8`; Zhipu adds `glm-5.4` and the free `glm-4.7-flash` / `glm-4.6v-flash`.
- Attachments are no longer truncated: uploaded text files and the current sequence are sent in full; only list-style attachments keep a cap so thousands of entries cannot flood the context.
- The amino-acid table is gone from the attachment list (the model already knows codons and residues), and the enzyme attachment now reads only your starred "common enzymes" instead of all 428.
- Conversations are stored in `Download/GenePocket/AI chat/conversations.json` only, with no app-private copy and no second backup; a reinstall reads it directly.
- OpenAI thinking levels adapted: `reasoning_effort` supports `none` / `low` / `high` / `xhigh`, so models from gpt-5.4 on (including `gpt-6.3-astra`) can really turn thinking off; the forced-thinking check no longer includes the gpt-5 family.
- Added Google Gemini (`generativelanguage.googleapis.com/v1beta/openai`) and xAI Grok (`api.x.ai/v1`) presets, using their OpenAI compatibility layers with `reasoning_effort` for thinking control.

## 2.6.3

### AI Assistant

- Fixed the output cap from 2.6.2 being too small: a reasoning model can spend tens of thousands of tokens thinking, so 4096 / 8192 would truncate during reasoning and never produce an answer.
- Caps are now per provider: Zhipu 16384 (thinking off) / 32768 (thinking on), DeepSeek / Moonshot / DashScope / SiliconFlow and compatible gateways 8192, and nothing for OpenAI (newer models use `max_completion_tokens`).
- The reasoning watchdog stays: it only stops a request that has reasoning but no answer for over 2 minutes, so long normal answers are unaffected.
- Failed requests no longer collapse into a single error line: the reasoning so far, any partial answer and the tokens already consumed stay in the bubble, and are counted in "Token usage".

## 2.6.2

### AI Assistant

- Fixed runaway reasoning: every request now caps output (4096 tokens with standard context, 8192 with larger), covering reasoning and answer together, so a model can no longer think until the 300-second timeout.
- Added a reasoning watchdog: if the model has only produced reasoning and no answer after 2 minutes, the request is stopped with advice to switch models or split the question.
- Explained "thinking stays on after turning it off": GLM-5 and OpenAI o-series are server-side reasoning models where "off" never applies; such models now receive no disable parameter at all (one less 400 retry), and tapping Off explains why.
- Rewrote the thinking-effort hint in the model sheet: reasoning models always think and ignore "off".

## 2.6.1

### AI Assistant

- New "Token usage": Settings → AI Assistant → Token usage aggregates consumption by provider + model, showing the total, request count, input / output / reasoning tokens, today's usage and when that model was last used.
- Every send records one entry: time, provider and API host, model, thinking effort, context size, data mode (A attach / B read), request steps and duration; the latest 500 entries are kept.
- Only numbers and model parameters are stored, never questions or images; the on-device history can be cleared in one tap without touching conversations.

## 2.6.0

### AI Assistant

- Stable release: a native Android SSE channel streams reasoning and answers token by token, and long answers no longer hit the read timeout.
- Multiple providers: add models from several companies (Zhipu, DeepSeek, Moonshot, DashScope, SiliconFlow, OpenAI or any OpenAI-compatible gateway), and switch model version, thinking effort and context size inside the chat.
- Chat history: written to app-private storage in real time, backed up to `Download/GenePocket/AI chat` when the app goes to the background, survives uninstall and is restored automatically; export as Markdown / plain text and share via the system sheet.
- Floating entry: long-press to hide as a rounded handle on the right edge; draggable and auto-hidden after 60 seconds.

### Files Page

- Fixed duplicate imports of the same disk file: on startup, records with the same name and an identical sequence are merged, keeping the newest.
- New imports reuse an existing document instead of creating another copy.

## 2.5.9

### AI Assistant

- Fixed Zhipu returning no reasoning content when "Light" thinking was selected (that parameter made the server emit a single reasoning token); Zhipu / DeepSeek / Moonshot now only receive the `thinking` switch.
- Restored the "Thinking / Context" status chips above the input; the model settings entry is the blue model chip under the title.
- Added provider-specific notes to the model sheet.

## 2.5.8

### AI Assistant

- Share button: export the conversation as Markdown (`.md`) or plain text (`.txt`) to `Download/GenePocket/AI chat`, or share it through the system sheet.
- Exports include the content, reasoning, attachments and tool reads; file names carry the title and time.
- Two-tier storage: a live copy in app-private storage plus a `Download/GenePocket/AI chat` backup written when the app goes to the background; it survives uninstall and restores automatically.
- Only manual deletion inside the app removes the files, and both copies are updated immediately.

## 2.5.7

### AI Assistant

- Provider-aware parameters: Zhipu / DeepSeek / Moonshot use the `thinking` switch, DashScope / SiliconFlow use `enable_thinking`, OpenAI uses `reasoning_effort`, and unknown providers get none, avoiding 400 errors.
- Rejected optional parameters are removed automatically and retried; aborted connections are retried.
- Read timeout extended to 300 seconds with elapsed time, and a timeout message with actionable advice.
- The current file is attached only to the first message of a conversation.
- The web-search button is annotated per provider (currently Zhipu `web_search`).

## 2.5.6

### AI Assistant

- The model & parameters sheet now opens inside the AI panel, fixing taps on model / thinking / context doing nothing; the keyboard is dismissed first.
- Flow: provider → model version (family filter or manual ID) → thinking effort → context size.
- The model chip is now blue and clearly clickable.

## 2.5.5

### AI Assistant

- The hidden state is a rounded square handle on the right edge, draggable vertically and aligned with the floating robot.
- Auto-hide after 60 seconds idle; tap the handle to bring the robot back.
- History expands below the "AI Assistant" title and respects the status bar and bottom navigation.
- Settings supports multiple providers with edit, delete and switch.

## 2.5.4

### AI Assistant

- Works with any OpenAI-compatible API: custom base URL, API key and model, with presets for Zhipu / DeepSeek / Moonshot / DashScope / SiliconFlow / OpenAI.
- Model list and switching, delete confirmation, thinking and web-search toggles, Markdown rendering.
- The "+" button attaches the current sequence, primer library, universal primers, enzymes, amino acids, gel images and text files.
- Multiple conversations persisted locally; native HTTP fixes `Failed to fetch` on Android.

## 2.5.3

### AI Assistant (beta)

- Floating robot entry at the bottom-right; long-press to hide, tap to open.
- Two data modes: A attach data (current file and hand-picked data); B read with permission (read-only tools).
- Requests go directly from the phone to the configured model service; keys stay on this device.

## 2.5.2

### Files Page

- The home view (recently opened) no longer shows the refresh, sort, search and add buttons; they appear after entering "View all files".
- The breadcrumb in the all-files view is now "Home > GenePocket > folder"; tapping "Home" returns to the recent list.
- File rows no longer show file size and real path; both moved into the `⋮` sheet.
- The `⋮` menu of recent files now offers "Open containing folder" to jump straight to that file's directory.

## 2.5.1

### Calculators

- The bottom bar is now "New / Save / Save as": Save overwrites the current history record (or creates one), Save as is only available after loading a history record, and New asks for confirmation first when the setup has never been saved.
- Leaving and returning restores your last inputs and the record being edited; the unsaved-changes prompt is gone.

### Tools

- Enzyme analysis and every other tool keep their last browsing state when you switch pages and come back; they only reset when a new sequence is opened.

### Files Page

- The page now opens with a "View all files" entry plus the 20 most recently opened files; tapping the entry browses folders under `Download/GenePocket`, and the breadcrumb returns to the recent list.

## 2.5.0

### Files Page

- Fixed the endless refresh spinner and slow sync: the disk sync effect was re-triggered on every re-render; it now runs only when entering the files page, returning to the foreground, or tapping Refresh.
- Reading the file list no longer deserializes every stored sequence file; imports, renames and deletes update the in-memory list directly, which is much faster with many files.

## 2.4.9

### Files Page

- Added a Refresh button at top right that immediately re-scans `Download/GenePocket`; entering the files page or returning from the background also triggers a re-scan.
- The list now matches your phone's file manager in real time: files deleted, renamed or moved on disk are synced into the app list, and new sequence files on disk are registered under their exact file names.
- Fixed legacy issues: ghost records of deleted files, duplicate registrations of the same file, and `(2)` suffixes added automatically to names.

## 2.4.8

### Golden Gate

- Added the "Golden Gate" restriction filter preset: it contains 9 common type IIS enzymes by default — BbsI, BfuAI, BsaI, BsmBI, BspQI, BtgZI, Esp3I, PaqCI and SapI.
- In Settings → Enzyme library data management → enzyme details, any type IIS enzyme can be marked / unmarked as Golden Gate; the restriction display settings offer a one-tap restore of the built-in list.
- The Golden Gate list is independent of the IIS filter and never changes existing filtering behaviour.

### Primer Secondary Structure

- Primer details now predict secondary structure: Min ΔG Homodimer and Min ΔG Monomer (hairpin), calculated at that primer's Tm temperature, taking the lowest value when several structures exist.
- When exactly two primers are checked in the map primer table, Min ΔG Heterodimer is shown.
- All Structures shows one structure per screen, switched with the left / right arrows or by swiping, with the structure diagram, ΔG, paired bp, 3′ overlap and Tm.
- Diagrams use a gray backbone, light red / light blue bases and light purple hydrogen bonds, in both light and dark themes.

### Language Switching

- Fixed release notes keeping the previous language after switching the in-app language; they now update immediately without a restart.

### File Management

- Removed the 20-file limit: imported files and files in `Download/GenePocket` are all kept; they are only removed when the app is uninstalled or you delete them.

### Primer Library Sorting

- The primer library and universal primer library can now be sorted by name or modified time, ascending or descending; sorting only changes the display order and does not affect selection or batch actions.

## 2.4.7

### User Guide

- Added a search box to the user guide: search by feature name or keyword, results keep their section headings, and clearing the query restores the full text.
- Expanded every feature into step-by-step instructions: Primer Design, Sequencing Alignment, Multiple Sequence Alignment, ORF Prediction, Codon Usage Table and Amino Acid Table now have their own sections; added "Adding, Editing and Deleting Annotations" and "Primers"; the FAQ now covers calculator data persistence and migration.
- Corrected the storage location of calculator data in the guide (`files/` persistent directory).
- Release notes now follow the UI language: English mode shows English text, with English release notes added for all historical versions.
- Fixed a brief flash of the user guide when closing the changelog and returning to Settings.

## 2.4.6

### Security

- Upgraded the SheetJS (`xlsx`) Excel library from 0.18.5 to official 0.20.3, fixing two known vulnerabilities: prototype pollution (CVE-2023-30533) and regular-expression denial of service (CVE-2024-22363).
- Dependency scan: 0 known vulnerabilities in production dependencies; Excel import, primer library and tag library export all pass the full test suite.

### Ligation Calculator

- Removed the "Actual ratio" hint on the component cards to avoid confusion with the entered molar ratio.

### Storage

- Saved calculator reactions, selections and calculation records now live in the app's persistent directory: system cache cleaning, app updates and killing the app from recents no longer remove them; they are only deleted when the app is uninstalled or its data is cleared. Data from the old cache directory is migrated automatically at startup.

## 2.4.5

### Restriction Digest Calculator

- Lowered the star-activity warning threshold from 10% to 5% glycerol: a reaction system above 5% glycerol now warns about possible star activity.

## 2.4.4

### General Calculator

- Fixed the missing "You have unsaved settings" prompt when leaving the calculator: direct jumps between secondary pages now also pass through the leave guard.
- When saving in the Ligation, DpnI, and Restriction Digest calculators, a **new history record is always created instead of overwriting** an existing record.
- The save dialog now uniformly states "existing records will not be overwritten", and the default name increments with the record count.
- Calculator history is now loaded from disk at app startup and stored globally; it no longer changes with the opened sequence.
- In the Ligation calculator, "Loading volume" now shows the actual number of moles (pmol) of each component added (estimated at 1 bp ≈ 660 g/mol, marked with ≈); the stock molar concentration has moved onto the Vector / Fragment cards so it is not misread as a wrong ratio.
- The history entry point is now a single top-bar icon: gray when there are no records, blue when there are; the Ligation, DpnI, and Restriction Digest calculators and the digestion page had their duplicate text entries removed.

### Localization

- English UI completeness: the Usage Guide, changelog, and release notes now all have English versions; English mode no longer shows Chinese text.
- Chinese strings in built-in data (supplier names, buffer notes, amino-acid names, export headers, etc.) now follow the UI language.

## 2.4.3

### Online Deep Annotation (pLannotate)

- When importing a CDS, if a stop codon (TAA / TAG / TGA) lies immediately outside the interval along the gene direction, that codon is automatically included in the annotation interval.
- Imported CDSs have amino-acid translation enabled by default, including genes displayed as types such as "resistance gene"; the translation shows `*` at the stop.
- Non-CDS entries (promoters, ori, etc.) will not have their intervals extended.

## 2.4.2

### Online Deep Annotation (pLannotate)

- The detail rows of the import result are no longer truncated with ellipses: `Match length` is shortened to `Match`, and the match identity and database wrap onto multiple lines to display in full.
- Download link decoding is more robust: quotes/line breaks brought along by copy-paste are ignored automatically, and missing `=` padding as well as URL-safe base64 are tolerated.
- When a link really is incomplete or corrupted, the app now clearly reports "The link is incomplete or corrupted" instead of a generic parse failure.

## 2.4.1

### Online Deep Annotation (pLannotate)

- Import results now center on "Paste download link (data:)" as the primary entry, with choosing a CSV file as a secondary entry.
- The result preview no longer shows percent identity, keeping only percent match length; entries that are not 100% show their actual match percentage directly.
- The page keeps only a single i info icon in the top-right corner; the duplicate icon inside the card and the bottom explanation block have been removed.

## 2.4.0

### Online Deep Annotation (pLannotate)

- Added "Import link": you can paste a pLannotate download link directly, with no need to save a file first.
- Supports `data:` links (CSV embedded as base64): decoded locally and taken straight into the import preview, with no network access and no phone browser download limits.
- Supports direct `http(s)` links: downloaded first, then parsed; for `blob:` links the app suggests using a `data:` link or downloading with Chrome.
- Link import and file import share the same verification and selection flow (coordinate / sequence verification, skipping entries that differ by more than 5%, and full undo).

## 2.3.9

### Auto-Annotation Tag Management

- The tag library can be exported in full to Excel (.xlsx) and FASTA; the columns include name, type, category, search sequence, sequence length, extended ORF, source, enabled status, and notes.
- FASTA export uses the line width from settings (wrapping can optionally be disabled).

### Auto-Annotation

- "⋯ → Auto-annotate whole sequence" on the sequence page and "Auto-annotate" in the map area are unified into the same candidate dialog: after scanning, candidate elements are listed by category, none are selected by default, and all checked items are written at once.

### Tools Page

- The "Online deep annotation (pLannotate)" card has moved to the first position in the "Sequence analysis" group for a more intuitive entry point.

## 2.3.8

### Online Deep Annotation (pLannotate)

- CSV entries that differ from the current sequence by more than 5% are skipped outright, no longer enter the preview, and cannot be checked manually, preventing erroneous imports.
- The preview keeps only usable entries; it still shows Feature, Type, position / strand, percent identity, percent match length, and database.

### Auto-Annotation

- Tag management has removed the "Load more" pagination; search results and the full list are shown directly, and the search box still displays the total number of entries.

## 2.3.7

### Online Deep Annotation (pLannotate)

- The Tools page has a new "Online deep annotation (pLannotate)" entry with a step-by-step i icon guide: export the current file as FASTA, open the pLannotate website, import the result CSV.
- Supports importing the CSV exported by pLannotate: coordinates are calculated as `start + length of found feature`, the sequence is verified automatically, and annotations are written after checking items in the preview.
- Sequence verification: DNA of the same length may differ by ≤5%; amino-acid sequences are compared preferentially via six-frame translation; only entries whose sequence, percent identity, and percent match length are all 100% are checked by default.
- The preview dialog shows Feature, Type, position / strand, percent identity, percent match length, and database, and tags entries as "100% / not 100% / sequence mismatch".
- Annotations with the same name and heavy overlap are skipped automatically; circular sequences may cross the origin; a whole import can be undone in one step.
- Upload does not restrict file type (any FASTA / GenBank works); sequences are uploaded only to the pLannotate third-party server and are not stored locally by the app.

### Auto-Annotation

- The built-in tag library has grown from 106 to 1,383 entries: 1,277 new public features were added, deduplicated by sequence, with older entries taking precedence and never overwritten.
- The DNA sequence of every new entry was verified for consistency one by one (multi-segment features were joined segment by segment); names, types, categories, and descriptions were reorganized according to the general rules.
- Auto-annotation now reuses the six-frame translation of the target sequence and caches gene segments, so scanning became faster rather than slower after the expansion.
- Tag management now has search and paginated loading to avoid rendering thousands of entries at once.

## 2.3.6

### Amino Acid Codon Table

- Added a search box that can match one-letter codes, three-letter codes, Chinese and English names, DNA / RNA codons, category, molecular formula, CAS number, molecular weight, and isoelectric point.
- Tapping anywhere on a result row opens its details directly (chemical structure, codons, molecular formula, CAS, molecular weight, residue molecular weight, pI).
- An empty-state hint is shown when nothing matches; the search box supports one-tap clearing.

## 2.3.5

### Settings

- The export line width is now entered manually as a number, ranging from 30–120, default 60; a new "No wrapping" switch was added, and when enabled the FASTA / GenBank / annotation table / primer library exports are all output on a single line.

### Check for Updates

- A silent check now runs every time the app starts, no longer limited to once every 24 hours.
- When the GitHub API fails, the app automatically switches to the `update.json` backup source on jsDelivr; when both sources fail it stays completely silent with no prompt.
- The per-request timeout has been raised to 15 seconds, and the GitHub primary source is tried up to 2 times.

## 2.3.4

### Primer Library

- The primer library is now read-only: the create, edit, rename, and delete entries have been removed, and names and sequences are collected automatically from imported files.
- Added "View location": tapping the source file or View location jumps to that file's sequence view and selects the primer position; when the same sequence appears in multiple files or at multiple sites, a dialog lists all positions to choose from.

### Auto-Annotation

- Primers that have already been annotated (determined by sequence + binding site, without comparing names) no longer appear among the auto-annotation candidates.
- When universal primers duplicate sequences in the custom primer library, they are treated as already annotated and no longer prompted.
- Auto-annotation (tags and primers) now has nothing selected by default, with new Select all / Deselect all / Invert selection; other operations that offer select-all also gained invert selection.
- Duplicate sequences of universal primers across libraries are merged into a single candidate: source libraries are stacked; when names conflict, the user chooses the annotation name, and the detail page can toggle which source name is shown.

### Universal Primers

- Universal primers can only be edited in Settings → Universal primer library; the edit and delete entries are hidden in the sequence view.
- The import hint no longer includes examples of specific sequencing companies.

### Gene Annotation

- Gene-type tags support amino-acid matching: synonymous codons can hit, the first amino acid is not compared, the type of stop codon is not restricted, and internal amino acids must match exactly.
- Automatic gene detection: the length is a multiple of 3, there is a start codon (ATG/GTG/TTG), there is a stop codon, there is no internal stop, and the length is not too short.
- The annotation table supports export to Excel and FASTA.

### Export

- The line width for FASTA / GenBank / annotation table / primer library exports can be chosen by the user: 50 / 60 / 70 / 80 / 100 / 120.

## 2.3.3

### Primer Library

- Settings → Molecular Biology has a new "Primer library": it automatically reads all primers from the sequences imported on the Files page, deduplicated by "name + sequence"; each entry shows the index, primer name, primer sequence (5'-3'), primer length, creation date (year/month/day hour:minute:second), and source sequence.
- When the same primer comes from multiple files, the sources are stacked; the creation date is taken from the earliest of all sources, and when the earliest source is deleted it switches automatically to the next earliest.
- Supports editing the name / sequence per entry, creating primers, batch renaming, and batch deletion; after manual modification the creation date is updated to the current time.
- Supports exporting to Excel (index, primer name, primer sequence, primer length, creation date, source sequence) and FASTA (primer name + sequence only).
- The primer table has a new "Auto-annotation": it searches the primer library for exact matches on the forward strand and the reverse-complement strand, and writes the primers in one go once checked.
- When a manually added primer hits the primer library, you can choose whether to use the library entry; if you do not, its name must not duplicate a name in the primer library.
- Deleting a primer from a sequence syncs the primer library sources; entries that point only to that file are removed from the primer library automatically.

### Universal Primer Library

- Settings → Molecular Biology has a new "Universal primer library": universal primer Excel files from several sequencing companies can be imported, each library can have a custom name (e.g. Tsingke, Sangon), and entries can be edited manually or renamed / deleted in batch inside the library.
- Excel import automatically identifies the worksheet and columns containing "primer name / primer sequence", and skips tables that only contain primer names, such as "vector primer correspondence tables".
- The primer table has a new "Universal primer" annotation: it shows a "Universal" marker and is only used for viewing inside the app; it is not written to GenBank and does not automatically enter the primer library.
- Universal primer details show the source library and can be saved to the primer library with one tap; after saving, the universal primer capability is retained.
- Renaming / deleting a universal primer syncs all annotations in all files; renaming a universal primer library syncs the source library name shown in all annotations.

### Sequencing Alignment

- Alignment is now completed when the sequencing file is imported, and the bottom button has changed to "Save sequencing record"; a history record is written only after tapping it, and switching templates no longer generates records automatically.

### Tm and Sequence View

- The default Tm parameters are now: primer concentration 0.25 µM, Na⁺/K⁺ 50 mM, Mg²⁺ 0, dNTP 0 (SantaLucia 1998); on upgrade, the old default values migrate automatically while manually changed parameters are kept.
- Fixed wrong hit detection when primers or annotations overlap: only the actual primer bar, primer name, or annotation bar responds to taps, and whatever you tap is what gets selected.

---

## 2.3.2

### Settings

- The "Changelog" and "About" rows no longer show the version number; the slogan "GenePocket · Pocket Genes · Offline-first" has been restored at the bottom of the page (without a version number).

### Sequencing Alignment and Multiple Sequence Alignment

- History records are now "one record per alignment": one sequencing history corresponds to all sequencing files from this alignment; one multiple-sequence history corresponds to all sequences imported this time.
- The history entry point has moved to the top-right corner of the page and opens in a dialog when tapped; a whole record can be recalled to view again, or deleted individually.
- Multiple-sequence alignment history still does not change with the opened file.

### Tools Page

- Feature grouping: sequence analysis (restriction analysis, sequencing alignment, ORF prediction, methylation site prediction, codon usage table) is on top, and general tools (all other features) are below.

---

## 2.3.1

### Settings

- Restored the "About" and "Changelog" entries; the version number is still not shown at the bottom of the settings page.

### Sequencing Alignment

- Sessions are now isolated by the currently opened sequence file: switching to another file uses that file's own records, and reads from the previous sequence are no longer carried over.
- Each alignment result is saved automatically as a history record that can be recalled for viewing or deleted individually at any time; deleting a file also clears that file's sessions and history.
- Removed the hint that "multiple records in FASTA are listed separately".

### Multiple Sequence Alignment

- Added history records: each successfully aligned sequence is saved separately and does not change with the opened file; the alignment details can be recalled for viewing or deleted individually.

---

## 2.3.0

### Sequencing Alignment

- Fixed reverse-complement reads being misjudged as forward: both forward and reverse strands are now fully calculated, and the better match is returned by number of matching bases. Reverse sequencing reads such as T7 terminator no longer show an identity of only just over 50%.
- Alignments are saved automatically as sequencing records when complete; they persist after switching to other pages or restarting the app, and can be deleted with the trash can to the right of the read.
- The template coordinate ruler now labels the index every 10 bp.

### Sequence Search and Multiple Sequence Alignment

- Sequence search already covers both the forward strand and the reverse-complement strand; this release fixes the issue where amino-acid approximate search did not flip indel coordinates back to the forward strand in reverse reading frames, so hit positions and highlights no longer shift.
- Multiple sequence alignment now also calculates both strands and picks the better one, instead of only taking the first forward-strand pseudo-alignment that passes the threshold.
- Multiple sequence alignment now supports protein sequences: nucleic acid / protein is detected automatically (short peptides can be specified manually), and proteins are aligned with BLOSUM62 scoring; nucleic acids and proteins cannot be mixed, and an explicit message is shown when the types differ.

### Settings

- "Help and About" has been slimmed down to "Help and Feedback": the "About" and "Changelog" entries, as well as the version number at the bottom of the page, have been removed; only "Check for updates" keeps the current version number.
- The feedback nickname has changed to Starsyear1, the email to 2549672825@qq.com, and the prompt to feedback comments.

---

## 2.2.9

### Check for Updates

- Added "Check for updates" under Settings → Help and About.
- Automatic check at startup: at most once per day; when a new version is found, only a red dot is shown on the "Settings" icon at the bottom, without interrupting the current operation.
- Manual check: if you are already up to date, the current version is reported; when a new version is found, a dialog shows all updates **after the current version and up to and including the latest version** (e.g. 2.3.0 → 2.4.5 lists 2.3.1 … 2.4.5 in order).
- "Download APK" opens the direct APK link of the latest version first; if that version has no APK asset, it falls back to the Release page.
- A failed check reports a network problem and offers "Open Releases".
- Checking for updates only reads the public GitHub Release API and does not upload any local files or sequences.

---

## 2.2.8

### Resistance Gene Completion

- `NeoR/KanR (Tn5)` has been changed to the complete 795 bp CDS (including the TGA stop codon) and no longer relies on a fragment + ORF extension.
- Source: plasmid 103057 from plasmids.mtc-lab.cn.

---

## 2.2.7

### Auto-Annotation Tag Library Additions

- Added the complete CDS of the `Tsr (thiostrepton)` thiostrepton resistance gene.
- `Cat` has been changed to the complete 660 bp CDS (from pACYC184, including the stop codon).
- Added `p15A ori` (546 bp) and `CloDF13 ori` (804 bp), from pACYC184 / pCDFDuet-1.
- Added the complete yeast `URA3` CDS (801 bp, stop codon added automatically) and the `SUMO` tag (291 bp, from pSUMO).
- Verified against the actual sequences of pACYC184, pCDFDuet-1, pYES2, and pSUMO: AmpR, aadA, Cat, KanR, URA3, SUMO, p15A / CloDF13 / ColE1 / F1 ori, and others all hit correctly.
- The total number of built-in tags has reached 106, and all annotation names and notes are in English.

---

## 2.2.6

### Resistance Gene and Tag Completion

- `aac(3)IV` has been corrected to the complete 801 bp CDS of pSET152 ApmR (stop codon added automatically, annotated as 804 bp).
- `AmpR (bla)` has been changed to the complete 861 bp CDS; `aadA` has been changed to the complete CDS (spectinomycin / streptomycin).
- Added a kanamycin resistance gene variant (KanR variant 2, complete CDS).
- `Hph` (hygromycin) has been changed to the complete 1026 bp CDS; `Ble` (Zeocin / bleomycin) has been changed to the complete 375 bp CDS; `Arr-4` (rifamycin) has been changed to the complete 453 bp CDS.
- Added `S-tag` (S15 peptide tag).
- The names and notes written by auto-annotation are now uniformly in English, with no Chinese annotation names.

---

## 2.2.5

### Auto-Annotation Tag Library

- The built-in tags have grown from 33 to **99 entries**: added promoters such as CMV / CMV enhancer, Chicken β-actin, HSV TK, PGK, SV40, T5, trc, and lac UV5; the Gateway attB / attL / attP / attR series and recombination sites such as FRT and LoxP; tags such as CLIP, HaloTag, GST, and MBP; reporter genes such as GFP / mRFP / LacZα; SV40 / hGH polyA; the M13 primer site; and common elements such as yeast 2μ ori, CEN-ARS, the GAL1 / ADH1 / MET15 promoters, the CYC1 / ADH1 terminators, and ADE2 / HIS3 / LEU2 / LYS2 / MET15 / TRP1 / KanMX.
- Corrected the `aac(3)IV` (apramycin) sequence: changed to the complete 801 bp CDS of pSET152 ApmR, with the stop codon added automatically (annotated as a complete 804 bp gene).
- Tetracycline resistance has been changed to the complete TetA sequence; long-gene extension must now find both a start and a stop codon, otherwise the original hit interval is kept, so "complete genes without a stop codon" no longer occur.
- Added the categories "Recombination site", "Reporter gene", "polyA signal", "Primer site", and "Other elements"; the auto-annotation dialog groups entries by the new categories.

### Tag Management

- Built-in tags are no longer read-only: name, type, category, search sequence, and "Extend to ORF" can all be modified directly (local override).
- Each built-in tag has a new "Restore this built-in sequence"; "Restore defaults" re-enables all built-in tags and clears all local modifications, while custom tags are kept.

---

## 2.2.4

### Auto-Annotation

- The "Annotation table" has a new "Auto-annotate" button: it scans the current sequence for common vector elements, first shows a candidate list grouped by category with position, length, and strand direction, and writes annotations at once after the user checks them (with full undo).
- Built-in tag library coverage: common resistance genes (KanR / NeoR, AmpR, Cat, aadA, aac(3)IV, TetA, Arr-4, Hph, Ble, etc.), tag proteins (6×His, FLAG, 3×FLAG, HA, Myc, V5, T7 tag, MBP, GST, thrombin cleavage site), origins of replication (pBR322 / ColE1 / pUC, f1 ori), promoters and terminators (T7, T3, SP6, tac, lacI, T7 terminator), operators (lac operator, lacI), and gene-editing elements (SpCas9, gRNA scaffold).
- Long genes only need to match the starting fragment: after a hit, the app searches upward for a start codon and downward for a stop codon to extend it into a complete ORF; both strands and circular sequences crossing the origin are recognized.
- Annotations with the same name or the same type in the same region are skipped automatically to avoid duplicates.
- Added custom tags: you can enter your own name, type, category, and search sequence, and they also participate in auto-annotation.

### Molecular Biology Settings

- The "Enzyme library" section in settings has been renamed to "Molecular biology".
- Added "Auto-annotation tag management": built-in tags can be enabled / disabled individually, and custom tags can be created, edited, and deleted; "Restore defaults" re-enables all built-in tags.

### Electrophoresis Simulation Image

- Removed the separate "SVG" export button; SVG is exported together with PNG in "Package as ZIP" for easy sending from a phone.

---

## 2.2.3

### Restriction Electrophoresis

- The electrophoresis image of a multi-enzyme digest now shows only the bands of the combined digest, instead of showing each single-enzyme lane separately.
- Each record in "Digest records" has a new electrophoresis button on the right for viewing that record's bands directly.
- "Digest records" has a new electrophoresis button at the top that merges multiple saved records into a single electrophoresis image, with one lane per record.

---

## 2.2.2

### Electrophoresis Marker

- Built-in markers are now **completely read-only**: the name and band input fields are disabled, and the save and delete buttons are unavailable; opening one still fills in the built-in bands, but they cannot be modified.
- New markers are now always created **from a built-in marker as the template**: the name "original name copy" and all bands are prefilled automatically, instead of starting from blank; duplicate-name validation, band deduplication and descending sorting, and creating several in a row are all retained.
- The "Built-in / Current" markers in the list are unchanged, and built-in markers can still be used as the ladder for electrophoresis images.

### Sequencing Alignment (1-to-1)

- Removed the "Single alignment / Multiple sequence alignment" toggle; this page now handles 1-to-1 alignment between a template and a single read, and multiple sequence alignment has moved to its own independent section in the analysis module.
- Template area: the currently opened file is used by default and its name, length, and circular / linear state are shown; a new "Choose from recent files" lets you switch the template from recent files and immediately recalculate all reads; after switching, "Use current file" restores it.
- Import area: the button has changed to "Choose sequencing file" and supports selecting multiple `.fasta / .fa / .fna / .fas / .txt / .ab1 / .abi` files at once on the phone; the MIME restriction is lifted on Android so extensions are not filtered out by the system.
- Multi-record FASTA: multiple records in the same file are split into separate reads and listed individually; after import, each is aligned automatically, and "Start alignment" recalculates everything at once.
- Read list: shows file name, length, AB1 marker, and identity; supports tap-to-switch, single removal, and clearing.
- The result is now a **vertically stacked alignment view**, from top to bottom:
  1. **Template sequence track**: shows the template base by base, with mismatches / insertions / deletions colored and shaded differently;
  2. **Variant marker track**: `×` mismatch, `+` insertion, `−` deletion, for locating at a glance;
  3. **Chromatogram track**: the four-color AB1 fluorescence peaks are aligned to the alignment columns by base peak position (A green / T red / G amber / C blue); FASTA reads omit this track automatically;
  4. **Read base track**: bases are colored, deletions show `−`, and differing columns are shaded;
  5. **Bottom thin strip**: AB1 shows the relative quality height of each base (low-quality warning color), and FASTA shows the variant type at that position;
  6. The top labels reference coordinates every 50 bp.
- Interaction: the whole view scrolls horizontally, with the track names on the left (template / chromatogram / read / quality or difference) fixed; the top-right `− / +` zooms (60%–260%); Canvas rendering redraws by visible columns, so even long reads drag smoothly.
- The summary retains identity, mismatch / insertion / deletion counts, covered interval, and strand; when the template is the current file, "Locate in map" is available.
- The old side-by-side "alignment view" and difference window list are no longer provided.

### Multiple Sequence Alignment (New Section)

- The analysis page has a new independent card and page, "Multiple sequence alignment", alongside "Sequencing alignment".
- FASTA only: multiple-sequence FASTA can be imported at once (up to 24 sequences), and sequences can also be pasted; each sequence is aligned against the template separately, and sequences are not compared with each other.
- The template can be the current file or a custom sequence (a sequence with a FASTA title line can be pasted); switching the template clears old results.
- The side-by-side alignment view is retained: each difference shows a ±30 bp window with "template row / symbol row / read row"; the result list shows identity, direction, covered interval, and mismatches / insertions / deletions.
- The "Start alignment" button at the bottom calculates every entry against the template.

### Documentation

- Added the missing changelogs for 2.2.0–2.2.2 (the in-app changelog had previously stopped at 2.1.6); updated the tool list, sequencing alignment instructions, and AB1 chromatogram instructions in the "Usage Guide".

---

## 2.2.1

### Electrophoresis Marker

- Fixed the issue where the left-side label did not update and edits did not take effect after saving a custom marker.
- Fixed the inability to create several markers in a row.
- Built-in markers can no longer be deleted.
- Creating a marker now uses the bands of a built-in marker as the template: the name copy and all bands are prefilled automatically, and the name / band sizes can still be modified.

### Peptide Analysis

- Improved the Chinese translation: table headers and table titles are fully in Chinese; amino acids keep the one-letter code, and the redundant three-letter codes have been removed.

### Sequencing Alignment

- In addition to "Choose FASTA", a Sanger sequencing file entry has been added so `.ab1 / .abi` can be selected directly (previously only parsing was possible and the entry point was not obvious).
- The tool name remains "Sequencing alignment" and does not use Sanger naming.

---

## 2.2.0

This major release introduces three new capability groups: peptide analysis, electrophoresis simulation images, and electrophoresis markers.

### Peptide Analysis (New)

- Select a stretch of sequence on the sequence page → right-click "Analyze protein sequence" to open it, and it is translated automatically according to the selection.
- Supports forward / reverse translation; the summary shows length, molecular weight, isoelectric point pI, extinction coefficient (Cys reduced / oxidized), absorbance 0.1% (1 g/L), and instability index (stable / unstable).
- Amino-acid frequency table: counts and percentages of the 20 amino acids.
- Net charge table: calculates the net charge of the peptide at different pH values.
- One-tap copy of the peptide sequence.

### Electrophoresis Simulation Image (New)

- The digest result dialog has a new "Electrophoresis" button that generates a 1% agarose gel diagram with one tap.
- Each enzyme gets its own lane, and a "combined digest" lane is appended automatically for multiple enzymes; bands are drawn by fragment size, and the current electrophoresis marker is applied automatically.
- Supports exporting PNG, SVG, or PNG + SVG packaged as ZIP.

### Electrophoresis Marker (New)

- The settings page has a new "Electrophoresis marker" management entry with a built-in 1 kb DNA Ladder preset.
- Supports creating, editing, and deleting custom markers; bands are deduplicated automatically and sorted in descending order of size.
- Any marker can be set as the current one, and electrophoresis simulation images compare bands against the current marker.

### Sequencing Alignment

- Added parsing of AB1 / ABI sequencing files: bases, quality values, and four-color chromatogram peaks can be read and aligned with the current file.
- Detects the strand automatically and outputs identity, mismatch / insertion / deletion counts, and the covered interval.

### Other

- The right-click menu on the sequence page has a new "Analyze protein sequence" entry.
- The settings page and tools page have been updated with the corresponding tool entries.

---

## 2.1.6

### Sequence View

- The selection info card has been changed to a **flat style** and no longer uses a rounded floating window: in **portrait** it fills the white strip above the bottom TabBar; in **landscape** it sits to the left of the "Aa" button in the top bar as inline information (no longer next to the file name).

### Dialogs

- In **landscape**, "Copy sequence" now opens as a centered dialog with ample margins, and it can be closed by tapping the blank area or the × in the top-right corner; in portrait it remains a bottom sheet.

---

## 2.1.5

### Sequence View

- The selection info card has been re-laid out by screen orientation: in **portrait** it is fixed in the white strip above the bottom TabBar and no longer floats beside the selection blocking the sequence; in **landscape** it moves to the right of the file name in the top bar, separated from the sequence content, so the information stays visible while dragging the selection.

---

## 2.1.4

### Sequence View

- Primer labels are now **stacked in layers**: primers that are close together within the same row no longer cover or hide each other, but are automatically placed into different sub-lanes, one layer on top of another; the row height grows with the number of layers, and forward and reverse primers are counted independently.

### Map

- The outer labels of the circular map in landscape now use 2 rings instead of 1: annotations with similar angles that used to be hidden are stacked one more layer outward, showing as many as possible.

### File Import / Export

- In GenBank, only the `primer` key is imported as a **primer** and no longer generates a feature tag as well; other keys such as `primer_bind` remain ordinary annotations.
- Primer sequences are read preferentially from `/sequence` or `/note="sequence: ..."` (preserving the original case), and are restored from the genome slice only when missing; primers are exported with the `primer` key, so import and export round-trip.

### Trash

- When a real file in `Download/GenePocket` is deleted, it is now **moved to the app-specific directory** `Android/data/cn.genpocket.app/files/trash/<date>/<time>-<number>/filename`, so the source directory no longer keeps stale files and updating a file with the same name does not conflict.
- Each deletion gets its own time-named subdirectory, so multiple files with the same name in the trash do not overwrite each other; restoring moves the file back to its original folder with the original bytes preserved.
- On permanent deletion or automatic cleanup after more than 10 days, the copy in the app-specific directory and any emptied subdirectories are removed as well, so nothing accumulates.

---

## 2.1.3

### Sequence Search

- After selecting a stretch of sequence and opening search, the input hint changes to the selection coordinates (e.g. `101~200`), meaning the search is limited to that range; highlights, hit counts, and jumps are still displayed in whole-sequence coordinates.
- A search-direction button has been added to the right of "Mismatch", offering **bidirectional search** (default) / **forward only** / **reverse only**, for both DNA and amino-acid modes.

### Launch Experience

- Fixed the launch flash when "system dark + app light": the launch window is fixed to light (no longer a black frame first), and the first-screen background is decided by the locally mirrored theme before React mounts (no more black → white double jump).
- Added a launch overlay that is only revealed after settings and recent-file restoration are complete, so the "empty list first, then files pop in" flicker no longer occurs; about 0.2 seconds on normal devices, and at most 6 seconds before it is released automatically when storage is abnormal.

### Fixes


- The "Restore defaults" option in "Tm calculation parameters" used to mistakenly trigger a global reset, which changed the theme back to "Follow system" and reset the language and other settings; it now resets only the Tm parameters (buffer / monovalent ion / magnesium ion / dNTP concentration).

---

## 2.1.2

### Common enzymes CSV

- The export file name is now the ASCII `common_enzymes.csv` (consistent with the codon usage frequency table), so the share sheet can correctly identify it as `text/csv`; export still goes through system sharing, and the receiving app (file manager / WeChat / cloud drive, etc.) decides where to save it.
- The 74 built-in common enzymes can be exported directly in the default state; when the list is empty an explicit prompt is shown, and "Restore defaults" brings back the built-in list.
- The "Restriction display settings" overlay no longer shows the import / export / restore-default buttons; they are consolidated under "Settings → Enzyme library data management".
- Fixed: when "Common enzymes" was selected for the enzyme pool, the entire price column on the right side of the restriction analysis list disappeared (the supplier set was mistakenly judged as empty, so all prices were filtered out).

---

## 2.1.1

### Enzyme library

- The enzyme library has been expanded from 361 to **428** enzymes: following the complete endonuclease list provided by the user, every enzyme for which reliable recognition sequence and cleavage site data could be found is now built in (including the homing endonucleases I-CeuI / I-PpoI / I-SceI / PI-PspI / PI-SceI, etc.).
- Data sources: the main library is taken from REBASE (batch-organized via Biopython `Bio.Restriction`, with fields isomorphic to the existing enzyme library); enzymes not included in Biopython were looked up one by one on their REBASE single-enzyme pages; supplier tags were matched against the NEB / Thermo / Takara / Yugong Bio catalogs, and those not covered by any of the four are marked `REBASE`.
- `BssSαI`, `BstαI`, `BtsαI`, `TaqαI` (not in REBASE) and the Type III `EcoP15I` (requires two-site cooperation, which the current model cannot represent correctly) are not built in this time because no reliable data could be found; they can be added manually from a remote data source under "Settings → Enzyme library data".
- The built-in enzyme library data version is bumped to `1.2`.

---

## 2.1.0

### Restriction display

- "Current enzyme pool" gains "Common enzymes": only enzymes marked with a star are shown; when checked, the other enzyme pool options are grayed out just as with "All", and clicking again deselects it.
- The common enzyme list can still be added to / removed from / restored to defaults in "Settings → Enzyme library data management", and the map, sequence and export follow in real time.
- "Common enzymes (N)" now has "Import CSV / Export CSV" on its right; export writes one enzyme name per line, which can be edited in Excel and imported back to replace the whole list; names that do not exist in the enzyme library are automatically ignored with a prompt.

### Enzyme library data management

- The common enzyme prompt row gains "Import / Export", sharing the same list as the restriction display settings.
- The "Current enzyme pool" filter gains "Common enzymes", which can be combined with any supplier under either condition.

---

## 2.0.9

### Sequence

- When importing GenBank / FASTA, the **original base case** in the file is preserved; bases are no longer automatically converted to uppercase, nor shown in lowercase by default; files opened but not edited in older versions automatically recover their case from the original bytes.
- A three-way "Aa" selector is added to the left of the history button in the sequence page top bar: **all bases uppercase / all bases lowercase / follow original file**, synchronized with "Display settings → Base case".
- Copy (sense / antisense strand, the 6 copy forms, BLAST), export, and "Save" overwriting the original file all follow the case actually shown in the current view.
- Insert / replace / paste bases: uppercase in the uppercase view, lowercase in the lowercase view; when following the original file, the case of the existing bases near the insertion point is followed.
- Long-press selection gains "Convert case → All uppercase / All lowercase", which changes only the selected bases, leaving annotations, primers, coloring and the origin position unchanged, and can be undone.

### Interface

- Retains the 2.0.8 fixes for no first-frame flicker when switching pages and for title bar alignment between the sequence and map pages.

---

## 2.0.8

### Map export

- Map export adds **PPT (16:9 widescreen)**: the map consists of native vector shapes (custGeom paths, circles, rounded boxes, arrows, ticks), text is real Arial text that can be edited character by character; the layout matches the pET-28a template, with 0 images per page.
- Map **PDF is changed to A4 portrait** (595×842 pt): the map sits in the upper part of the page with whitespace below, entirely vector lines and glyphs; tapping it opens the system print panel (A4 paper, no margins), where choosing "Save as PDF" completes the export, using the same WebView layout engine as the screen.
- PDF / PPT / SVG / PNG are all exported uniformly at the **default view after resetting zoom**: zoom, pan and rotation are temporarily reset at the moment of export, so the export size is fixed and unaffected by the current viewing state; selection highlights, position cursors, long-press marquee and other interaction traces do not enter the exported file.
- Export strictly follows the in-app display state: with "Show in map area" off, restriction tick marks and enzyme names are not exported; hidden annotations / primers and `+N` collapsed labels that do not fit match the screen.
- Export uses Arial uniformly; PDF keeps the white-stroke halo on arc text (consistent with the screen), while SVG / Office still drop the halo to avoid covering the text.

### Interface

- Fixed the one-frame flash when switching to the sequence / map page: the sizes of the sequence viewport, map container and top chips / control panel are now measured in `useLayoutEffect` (before the first frame is painted), so the first frame renders directly at the final width and size, and the "sequence starts narrow then expands, map starts small then enlarges" effect no longer appears.
- The map page top bar now has the same subtitle (sequence length) and title dropdown entry as the sequence page, so the title bar height and content align exactly when switching between the two pages.

---

## 2.0.7

### Map

- Fixed missing text after SVG export: `textPath` on arc labels is split into plain per-character text; the stroke halo and `paint-order` on primers / enzyme names are removed as well (Office does not support that property and would cover small text in white). The file now displays correctly when opened with Office, WPS, or the system image viewer.

---

## 2.0.6

### Map

- Control bar buttons are now borderless circles, dropping the square card outline and re-projection; in landscape they become a single right-side column of 4 round buttons with short "icon + toggle" labels at the bottom, making the panel narrower overall.
- In landscape, the linear map reserves space on the right for the control bar with a fade transition, so the end of the sequence is not obscured by the panel.
- The map page top bar drops the "Map" subtitle and its height is tightened (48dp portrait / 44dp landscape), moving the file name up as a whole.
- Map PDF export drops the full-page background color and outer frame, keeping only the lines and text of the map itself.

---

## 2.0.5

### Copy / export

- Fixed "Preserve line breaks when copying" not taking effect: all copy entry points (copy sense / antisense strand in the more menu, the six DNA / RNA / amino acid forms of long-press "Copy sequence", the selection bubble, and the copy button) now handle it uniformly according to the setting; when enabled, a line break occurs every 60 columns, and when disabled the sequence is copied as a single continuous line.
- "Export line-wrap width" is renamed to "Wrap width when exporting"; this setting now applies to both FASTA and GenBank text export (60 / 70 columns), and both formats can be re-parsed by this app.
- Removed the native splash screen (app icon + GenePocket name card), so the app launches directly; the status bar icon color now follows the light / dark theme.

---

## 2.0.4

### Landscape / full-screen adaptation

- Integrated the Capacitor SystemBars safe area (`--safe-area-inset-*`) and enabled Android edge-to-edge: the top bar, top pills, bottom Tab, map control bar and overlays all avoid the system navigation bar / punch-hole area and are no longer obscured.
- In landscape, the app body insets according to the real navigation bar width (keeping at least 20px when the safe area cannot be read), with a darkened background color filling the side whitespace.
- The map page control bar in landscape becomes a single vertical column on the right: rotate / reset / toggle topology / download from top to bottom, with the "Switch linear / Switch circular" text set vertically; portrait remains a single horizontal row at the bottom.

---

## 2.0.3

### Map

- The PDF option in the download menu drops the "vector editable" hint, keeping only the PDF name.
- Added "PPT (16:9, editable)" export: rings, ticks, feature arcs and primer arrows are all individually selectable shapes, text is in text boxes with editable wording, and the file can be further edited in PowerPoint / WPS; the page is fixed at 16:9 regardless of the phone view.
- Annotation table / primer table titles changed to "Shown on map N / total", counting only items actually drawn on the map (those toggled off row by row or hidden on the sequence page are excluded), with a separate "Currently filtered N" shown during search.
- "Restriction display settings → Show in map area / Show in sequence area" now shows the total number of restriction sites for the currently checked enzymes to the right of the title.
- The bottom control bar removes the 4 layer toggles for labels / features / primers / restriction (all shown by default), and rotation, reset, topology toggle and download are merged into one row.

### Sequence

- Fixed the missing amino acids of codons spanning line breaks when exporting the sequence to PDF / PPT: the truncated amino acid fragment is now shown at both the end of a block and the start of the next block, while complete codons remain centered.

---

## 2.0.2

### Sequence

- The layer order within each block of the export page now fully matches the sequence page: ruler (numbers on top, long/short ticks at 5/10 bp) → forward primer → plus strand → minus strand → reverse primer → red ▲ + enzyme name → annotation bar → ORF → translation; a thin separator line is added at the bottom of each block.
- Primers are now light-colored trapezoids with dark primer names, so the names are clearly readable on paper; enzyme names no longer hover at the top of the block but sit directly below the minus strand.
- The layout remains fixed per page (Letter / 16:9), unaffected by the phone screen width, font size, or orientation; restriction and methylation continue to follow the sequence page display restrictions.

### Interaction

- The "More" menu at the top right of the sequence page is now a single scroll container: you can scroll up and down directly within the menu content area to see all groups below "Add primer"; the previous drag handle is removed.

---

## 2.0.1

### Sequence

- The export page layout now follows GenePocket's own style: brand-blue header bar + left-aligned title, one line of metadata for topology / length / page number, thin separator lines in header and footer; the colors of bases, ticks, enzyme names, methylation and annotation bars are unified with the sequence page.
- Annotation bars are simplified to a 5' flat end / 3' arrow, cut flat where they continue across pages; jagged breaks and internal decorative lines are removed.
- Enzyme names now use the same red text + small red triangle as the sequence page, and the exported content continues to follow the sequence page display restrictions.

### Map

- The "Image" and "Download" buttons in the bottom right corner are merged into a single "Download" button, which opens a unified choice of PNG / vector PDF / SVG ZIP.

### Interaction

- The "More" menu at the top right of the sequence page gains a drag handle at the top, so a long menu can be dragged to a suitable position for viewing.

---

## 2.0.0

### Map

- PDF export is now a true vector PDF: rings, ticks, feature arcs and primer arrows are all vector paths, and text is real text that can be selected and edited, no longer converted to an image for the whole page.
- SVG export is now packed into a `.zip` archive (file name `xxx_map.svg.zip`): phone file managers and WeChat can forward it directly, and unzipping yields the `.svg`.
- Removed EMF export and related code.
- Each row of the annotation table / primer table gains a "Map" checkbox, so you can decide item by item whether it shows on the map; batch buttons "Show all on map / Hide all on map" are also provided. This affects only the map, and the sequence page is unaffected.
- The canvas for PNG / PDF / SVG export is now the content bounding box after the current zoom (including margins), so graphics change with zoom and are complete without cropping.

### Sequence

- PDF export is now a US Letter (612×792 pt) double-stranded layout: 107 bp per line, with plus strand + complementary strand, annotation bar (5' flat end / 3' arrow / dovetail break across lines), annotation labels, restriction sites and enzyme names, ruler, methylation highlight, base coloring and amino acid sequence all exported.
- PPT export is now 16:9 widescreen (13.333×7.5 in), sharing the same layout coordinates as PDF; text, rounded annotation bars and tick lines are all editable vector objects.
- Both exports embed real text (PDF uses Inconsolata / Noto Sans SC) and are unaffected by the phone's current view, font size, or orientation.
- Restriction annotations and methylation highlights in sequence export strictly follow the sequence view display restrictions: display toggles, enzyme pool / filter scheme / manual mode / custom enzymes, the 24-enzyme cap, recognition sequence <4bp filtering, and "at least one methylation system checked and scanned to a site"; content not shown in the sequence view is likewise not shown in the export.


---

## 1.9.9

### Map

- The "Primer table" entry icon is changed to a right-pointing half arrow.
- The "Image" button at the bottom of the map is changed to an export menu: PNG, PDF, EMF (vector, with separable elements).

### Sequence

- Display settings gains "Base case": uppercase / lowercase / original sequence.
- The more menu gains "Export as PDF" and "Export as PPT": fixed A4 portrait layout (60 bases per line, 49 lines per page), independent of the phone's current view and zoom.
- Codon usage frequency table: export is merged into a single "Export" button, which offers CSV or Excel (.xlsx).

---

## 1.9.8

### Search

- The search box takes a full row, with mode switching, mismatch count, hit count and jump button on the row above, no longer crammed together.
- The allowed mismatch count is now entered manually as any non-negative integer (0 = exact match), instead of tapping to cycle.

### Map

- The "Primer table" entry icon is changed to a right-pointing half arrow.

### Codon usage frequency table

- Export is merged into a single "Export" button: tapping it offers CSV or Excel (.xlsx).

---

## 1.9.7

### Search

- All 6 forms of "Copy sequence" can be searched directly: DNA / RNA (U treated as T), forward / reverse (the reverse complement is searched automatically); pasting an amino acid sequence (including `*`) automatically switches to amino acid mode.
- Added allowed mismatches (0–3, toggled via "Mismatch" on the right of the search box): substitutions, fewer selected bases and extra selected bases each count as 1 mismatch.
- After an approximate hit is located, mismatched bases are marked separately with **light red background + dark red text**; for fewer / extra bases, a hint bar explains the site (e.g., "1 extra base in the query starting at position 641; located at the best position").

### Changelog

- Settings → Changelog gains a search box: filters version entries by keyword while retaining the version heading they belong to and the number of hits.

### Primer design

- The 3′ end now prefers to end with C/G (relaxed only when no candidate is available).
- Added mismatch evaluation: the **minimum number of mismatched bases** between each primer and other sites is calculated on the template plus / minus strand (fewer / extra bases each count as 1), and candidate cards show `F n / R n` directly.
- "View mismatch positions" jumps to the corresponding most similar site, with mismatched bases marked with a light red background.
- Primer table → primer details gains "Mismatch check": shows the minimum mismatch count (excluding its own binding site) and allows jumping to view it.

---

## 1.9.6

- Methylated bases are now highlighted with **light blue background + dark blue text**, since gray was still not prominent enough on the plus / minus strands.
- The methylation icon drops the subscript: a short dash + `CH3` side by side, no longer cropped.
- Search: reverse complement sequences can now be found; RNA (U) is treated as DNA after pasting; all 6 forms obtained from the copy menu can be pasted and searched directly, with spaces / digits / quotes automatically cleaned up.

---

## 1.9.5

- Marks on methylated bases changed from bold to **gray**, making them easier to spot at a glance on the plus and minus strands.
- Methylation site prediction now uses a "chemical bond + CH₃" icon.

---

## 1.9.4

### New: methylation site prediction

- The tools page gains "Methylation site prediction": dam (GATC), dcm (CCWGG), EcoBI / EcoKI (type I), CpG.
- CpG is mutually exclusive with the three E. coli systems: checking CpG grays out the other three, and checking any of the others grays out CpG.
- "Sites in this series" lists the sites, with colors and names distinguished by system, and methylated bases in the recognition sequence shown in bold; tapping a row jumps to the sequence.
- With "Show in sequence" checked, methylated bases in the DNA sequence are shown in gray (more noticeable than bold).
- The linear view of the map page adds a methylation track below the ruler (dam blue / dcm green / type I orange / CpG pink); it is not shown in the circular view.

### Other

- "Sites in this document" in endonuclease details is changed to "Sites in this series".
- The restriction analysis entry now uses the same scissors icon as the map page.
- The double-digest reaction table merges the left / right cutting enzymes into a single "Cut site" column, so narrow screens no longer overflow horizontally and the header is not cut off.
- Settings → "About" now includes the Thermo Scientific / Takara / Yugong Bio data sources and adds the methylation reference (PMC4231299).

---

## 1.9.3

### Cleavage sites of Type IIS enzymes (BsaI, FokI, etc.)

- Fixed the bottom-strand cut coordinates: `f3` in the enzyme library is always relative to the end of the recognition sequence, but positive values were previously treated as absolute coordinates, so the BsaI bottom-strand cut was miscomputed as 5 (correct is 11, GGTCTC(1/5)); cut coordinates on the plus and minus strands and for circular wrap-around are corrected as well.
- The restriction analysis list now displays both strands and is uniformly left-aligned: the top strand 5′→3′ marks ↓, the bottom strand 3′→5′ marks ↑; cuts outside the recognition sequence are padded with N, and more than 4 consecutive N are written as N(n) (e.g., `GGATGN(9)↓NNNN`).
- The double-strand schematic in endonuclease details now pads N cells (gray) as well, and the red cut polyline is drawn at the real position instead of being clamped to the edge of the recognition sequence.

### Methylation hints specified per enzyme

- Instead of the generic "DNA methylation blocking present (dam / dcm / CpG)", each enzyme is listed separately: `methylation blocking: DpnII: dam`.
- Only dam / dcm are considered; CpG, EcoKI, EcoBI, etc. are no longer reported, and minor cases such as overlapping methylation do not count.
- When no enzyme is blocked by dam / dcm (e.g., BglII + SphI), no methylation hint is shown at all.
- DpnI requires dam methylation in order to cut and is still not listed as blocked.

---

## 1.9.2

### Streamlined multi-enzyme compatibility

- Removed the stepwise digestion suggestions, the Takara / Yugong Bio "recipe not disclosed" notes, and the methylation-deficient strain recommendations.
- The conclusion keeps only one sentence: no common 100% Buffer / inconsistent reaction temperature / methylation blocking / no supplier data.
- The PDF download button in the restriction reaction table has been removed.

### Manuals

- Stored in folders by enzyme name: `manuals/<enzyme name>/<enzyme>-<supplier>-<form>-manual.pdf`, so multiple manuals for the same enzyme (LightNing, ADCF, etc.) are not mixed together; the downloaded list is displayed recursively.
- "PDF import" now opens the system file picker directly, reading whichever file you choose, instead of automatically scanning directories.

### Fixes

- The scissors icon's two blades are changed to cross in a straight line (blades pointing up).
- The installer grew with each version: `vite` was configured with `emptyOutDir=false`, and Capacitor only copies new files without deleting old ones, so historical `index-*.js` files accumulated in `dist` and `android/app/src/main/assets/public` (about +0.85 MB per version). Now both directories are cleared before building with `npm run build`.

---

## 1.9.1

### Fixes

- Manual download failed: the Yugong Bio website only supports HTTP (HTTPS was verified to be unreachable), and the previous global ban on cleartext traffic caused downloads to fail outright. A network security config is added, allowing cleartext only for the `ybiolab.com` domain while other sites still require HTTPS.
- Manual downloads now validate the HTTP status code and empty files, so a failed download no longer leaves a partial PDF behind.
- The scissors icon in restriction analysis now has blades pointing up with the handle ring at the bottom, and the blades extend continuously from the ring to the tips instead of looking like a ribbon.

---

## 1.9.0

### Tool icons

- Restriction analysis: changed to plain scissors.
- Codon usage frequency table: changed to a plain bar chart.
- Amino acid code table: restored to the original grid icon.
- DpnI enzyme amount calculator: the icon shows only `DpnI`.
- Ligation reaction calculator: the connector is redrawn per the user-provided image (double rings, bent rod, semicircular notches and arrow).
- Restriction reaction calculator: changed to a single EP tube.

### Enzyme library data management

- Removed the duplicate "Manual PDF" section; PDF import for manuals now keeps only a single "PDF import" entry under "Imported content".
- "Manual content" is renamed to "Imported content".
- PDF import now scans only the app-specific directory `Android/data/<package name>/files` (including the `manuals` manual directory) rather than using Download/GenePocket as the scan source; if nothing matches, the file picker opens.

### Endonuclease information

- "Manual PDF" restores the "Download manual" button; when the current form has already been downloaded, it shows "View manual".
- Supplier web pages link according to the current product form: NEB's HF and regular versions and Yugong Bio's LightNing and ADCF each show only the corresponding product page, with no cross-linking.
- Only one manual download link is shown per product form; Yugong Bio product page URLs uniformly drop `/index.php`, e.g. LightNing shows `http://www.ybiolab.com/cms/LightNingxianzhixingneiqiemei/52.html`.

---

## 1.8.9

### Manual management

- Enzyme library data management gains manual download: named by "enzyme + supplier + product form", e.g. `EcoRI-Yugong Bio-LightNing-manual.pdf`, `EcoRI-Yugong Bio-ADCF-manual.pdf`; repeated downloads for the same form overwrite directly, so `(1)(2)` no longer appears.
- Forms already downloaded show a gray "Downloaded" button with "View" next to it.
- "Import from PDF" moves into enzyme library data management: tapping it automatically scans the app manual directory and Download/GenePocket, reads the PDF content of any matched file and normalizes its name; if nothing matches, the phone file picker opens for manual import.
- Settings → enzyme library gains a "Downloaded manuals" summary: searchable by enzyme name / file name / supplier / specification, supporting view, single deletion and batch deletion (cleaning up local files at the same time).
- The manual section of the endonuclease information window keeps only "View manual" (shown when downloaded), removing "Read this page" and the download / import buttons.

### Enzyme library data management

- Supplier web page URLs are now single-select: first tap the dot to select a URL, then tap "Read selected URL".
- The manual content box gains three switchable sources: "Web excerpt / Manual paste / PDF import".

### Interface

- Buffer detail recipes are displayed line by line separated by commas, with the font changed to Arial.
- The tools page and the bottom "Tools" Tab use custom icons: toolbox, scissors cutting DNA, primer arrow + template, amino acid structural formula, codon + bar chart, interlocking double rings, scissors + test tube, test tube + DpnI.

---

## 1.8.8

### Calculators

- The DpnI enzyme amount calculator drops the 1 / 5 / 10 / 20 U/μg quick options; the template DNA amount is no longer prefilled with 40 μL.
- For the three calculators (Gibson, DpnI, restriction reaction), when switching tabs, going back, or pressing the Android back key with unsaved changes, a confirmation prompt appears first, and you leave only after confirming.

### Enzyme details

- "Activity in each Buffer" restores compact cards (Buffer name + activity percentage); tapping a Buffer with a published recipe pops up the salt concentration and 1× recipe, while tapping a Buffer with an undisclosed recipe does nothing.
- When Buffer data for that supplier is not available, "—" is shown instead of falling back to NEB's default Buffer.

### Yugong Bio data (ybiolab.com)

- All 127 endonuclease products were re-scraped and built in: catalog number, specification, price, recommended Buffer, temperature, inactivation conditions, methylation sensitivity, and manual and SDS links.
- Added versions such as EcoRI ADCF and BsaI GMP Grade; added the previously missing LightNing® BssHII.
- U specifications are now converted to reaction counts by product concentration: XmnI 500 U (10 U/μL) = 50 reactions, at ¥4.80 per reaction, instead of treating the whole-tube price of ¥240 as the per-reaction price.

### Manual import

- "Import from PDF" now has the app scan `Android/data/<package name>/files` (a directory the system file picker cannot enter) and Download/GenePocket itself, listing PDFs for selection; you can still fall back to the system file picker.

---

## 1.8.7

### New DpnI enzyme amount calculator

- The "Analysis" module is renamed to "Tools", with a new DpnI enzyme amount calculator card.
- Brand defaults are removed: the enzyme amount input is either (1) enter the enzyme concentration (tap the unit to convert between U/mL and U/μL) + manually enter the enzyme amount ratio in U/μg; or (2) enter μL/μg directly.
- Outputs the template mass and the DpnI volume to add in real time, with the calculation formula; supports "Apply" to save, loading history records for modification, renaming and batch deletion.

### New restriction reaction calculator

- Enter the template DNA concentration, choose either volume or mass (the other is converted automatically), and enter the total reaction volume.
- Multiple endonucleases can be added, each with either enzyme concentration + U/μg, or directly μL/μg.
- Outputs the template DNA, 10× Buffer (total volume ÷ 10), the amount of each enzyme to add, and the ddH2O volume to top up.
- Enzyme stock is calculated as 50% glycerol; when glycerol in the system exceeds 10%, a star activity risk warning is shown; when the total exceeds the volume, a prompt to adjust is shown.
- Like the DpnI calculator, it supports "Apply", loading history records for modification, renaming and batch deletion.

### Multi-enzyme same-tube compatibility analysis

- The restriction table gains "Same-tube compatibility": same-tube use is judged feasible only when the same brand supplies all enzymes, a Buffer exists that is 100% for all enzymes, temperatures match, and the reaction is unaffected by dam / dcm / CpG methylation.
- When multiple suppliers can each complete the reaction, "NEB / Thermo universal (either works)" is shown; when each enzyme is sold by multiple brands, the selectable brands are listed one by one.
- When conditions are not met, stepwise suggestions are given: for incompatible Buffers, low salt first then high salt; for incompatible temperatures, low temperature first then high temperature; for methylation blocking, switching to strains such as JM110 / GM2163 / ET12567 / ER2925 / SCS110 / INV110 is recommended.
- Takara does not disclose Buffer activity: a prompt asks you to download the manual PDF and manually check to confirm before saving; when the Yugong Bio CutOne recipe is undisclosed, a caution about mixing is shown.

### Built-in Buffer recipes

- NEB: NEBuffer r1.1 / r2.1 / r3.1, rCutSmart, plus the dedicated NEBuffer EcoRI / SspI (NEBuffer Set B7006) and NEBuffer DpnII.
- Thermo: Buffer B / G / O / R, Tango and FastDigest Buffer (the latter is a proprietary recipe and is also why Thermo has only single-Buffer activity data).
- Buffers not disclosed by Takara and Yugong Bio are marked as unknown, with the manual entry retained.

### Supplier data

- Yugong Bio enzyme name normalization: notations such as `BsmBI (Esp3I)`, `EcoRI, ADCF`, `BsmBI v2` and `Sgel` are merged into the same-named enzyme in the local enzyme library, so enzyme pools and restriction analysis no longer miss entries.
- The Takara QuickCut series drops its prefix and is merged into the same-named regular enzymes; DpnI adds the product pages and manual PDFs for 1235A / 1235S and QuickCut 1609.

### Optimization

- Enzyme library data management: the search box and the enzyme pool / filter scheme bar are now sticky, so they are no longer scrolled away when browsing the enzyme list downward.
- Each Buffer on the enzyme details page gains a salt concentration level, 1× working solution recipe and a general usability note.

---

## 1.8.6

### Fixed real file rename / move failures in the file module

- The storage provider for the system Download directory does not support `moveDocument`, so renaming and cut-paste of real files always failed; now `renameDocument` is preferred within the same directory, falling back to "copy + delete" when moving across directories is unsupported.
- Confirming without changing the name no longer reports an error; when a file with the same name already exists at the target, it fails explicitly instead of overwriting or silently creating "name (1)".

---

## 1.8.5

### Added the Takara enzyme pool

- The enzyme pool adds Takara (NEB / Thermo / Takara / Yugong Bio / All).
- Hits in the Takara pool are determined by supplier product data, independent of the enzyme library's src field; price statistics and filtering support Takara as well.

---

## 1.8.4

### Removed the REBASE enzyme pool option

- The enzyme pool keeps only NEB / Thermo / Yugong Bio / All; REBASE is only a data source and is no longer an optional enzyme pool.
- If REBASE was individually checked in old settings, it falls back to the default enzyme pool (NEB + Thermo) after upgrading.

---

## 1.8.3

### Price statistics follow the current enzyme pool

- Each supplier's minimum per-reaction price is calculated only for brands checked in the current enzyme pool; unchecked suppliers neither show a price nor participate in the minimum price and price filtering.
- The brand prices on the right side of the restriction analysis list are filtered accordingly, and the price filter in enzyme library data management uses that page's enzyme pool selections.
- When no enzyme pool is checked, or "All" is checked, prices are still calculated across all suppliers.

---

## 1.8.2

### Price filter fix and list alignment

- The price filter now uses each supplier's minimum per-reaction price (the same data source as the prices on the right side of the restriction analysis list), fixing the issue where setting the price cap to 2000 still left only 1 candidate enzyme.
- Enzyme names, site counts, recognition sequences and brand prices in the restriction analysis list are now uniformly center-aligned.

---

## 1.8.1

### Filtering logic and list layout

- "Filter scheme → per-reaction price ≤ ¥X" no longer reads the price cap from "Restriction display"; after checking a price scheme in enzyme library data management, an independent input box appears where you can enter any number greater than 0, affecting only the list on this page.
- The enzyme pool / filter scheme (including price) on this page is completely independent of the restriction display settings for the map and sequence.
- The price filter keeps only enzymes with real price data not above the cap (missing price data no longer passes by default), and takes effect as an additional condition together with single / double cut sites, IIS, supplier and other schemes, avoiding the situation where stacking filters ends up with more candidates instead.

- Enzyme digestion analysis list: the recognition sequence (including the cut site ↓) has been moved between "site count" and the price on the right, reducing the blank space in between.

---

## 1.8.0

### Change history persistence and save semantics

- Change records are no longer limited to 30 steps: all entries are written in order to the cache file `files/history/<docId>.json` and can be traced back indefinitely.
- Content is automatically flushed to disk before switching files, going to the background, or exiting the app; undo / redo and change records are restored when the sequence is reopened.
- "More → Save" now asks for a second confirmation before overwriting the original file, and after a successful save clears all change records and the history cache for that file; the prompt guides users to "Export as ..." when they need to keep a new version.
- Settings → Storage → Manage cache: the sequence edit records item now also clears the history cache of all files.

---

## 1.7.9

### Change records and cache management on the sequence page

- A new "Change records" button has been added to the left of the search icon in the sequence page top bar: it lists the 30 most recent changes since this opening (operation type + time).
- Any record can be reverted with one tap to the state after that change, or to the initial version at the time of opening; undo / redo still works after reverting.
- Settings adds "Storage → Manage cache": you can clear enzyme digestion analysis cache, ligation calculator saved content, sequence edit records, primer design history, and ORF / analysis results by category; all are selected by default, a confirmation dialog appears before clearing, and the file library, recycle bin, and enzyme digestion reaction records inside documents are not affected.

---

## 1.7.8

### Simplified enzyme digestion list rows

- The enzyme digestion analysis list no longer shows site coordinates (tapping / long-pressing still shows them); the cut position is marked directly on the recognition sequence (↓, e.g. `CNNG↓`), leaving the space to the right for the prices of each brand.

---

## 1.7.7

### Enzyme digestion filter presets and enzyme library management improvements

- Removed the "Golden Gate enzymes" filter preset: it is identical to the "IIS enzymes" criterion, and Golden Gate in old settings is automatically merged into IIS.
- The price ceiling of "Single reaction price ≤ ¥20" can now be set to any number greater than 0 (default 20, decimals supported), and the text updates in real time with the value.
- A temporary filter row has been added below the search box in enzyme library data management: it filters the list by the current enzyme pool and filter preset and shows the number of matches; it only affects this page and does not change the display settings of the map / sequence.
- Each row of the enzyme digestion analysis list now shows the lowest single-reaction price of each supplier (NEB / Thermo / Takara / Yugong) on the right, ordered from low to high; brands without price data are not shown.

---

## 1.7.6

### Alignment fix for the enzyme digestion reaction table

- The "Length" column of the enzyme digestion reaction table is now left-aligned like the other columns.

---

## 1.7.5

### Streamlined single-enzyme digestion reaction table

- For single-enzyme digestion, the enzyme digestion reaction table shows only start / end / length; left cut enzyme / left overhang / right cut enzyme / right overhang are shown only for combined digestion (multi-select in Manage).

---

## 1.7.4

### Simplified map / enhanced enzyme digestion analysis

- The "Map" pill has been removed from the top of the map page, keeping only Restriction enzymes / Annotation table / Primer table.
- Enzyme digestion analysis is now uniformly single-enzyme display; the single / double enzyme toggle and "Only single-site" in the top-right corner have been removed; entering a pure number (e.g. 2) in the search box filters by site count, consistent with the enzyme digestion display settings; the bottom hints "Tap coordinates to jump to sequence" and "Show at most 8 enzymes" have been removed.
- Favorite enzymes can be customized: Settings → Enzyme library data management; the star next to the enzyme name in enzyme details adds or removes a favorite, marked enzymes in the library list show a star, and restoring the built-in defaults is supported.
- Long-pressing an enzyme in the enzyme list, or selecting multiple in "Manage" and then viewing, opens the enzyme digestion reaction table (start / end / length / left cut enzyme / left overhang / right cut enzyme / right overhang); the arrow on the right of each row jumps to the sequence and selects that fragment, and enzymes participating in the reaction are forced to display in bold even if hidden.
- Enzyme digestion reactions can be saved to the current sequence, viewed / opened / deleted via "Digestion records" in the top bar, and are retained when the sequence is reopened.

---

## 1.7.3

### Long-press map labels to edit annotations

- Long-pressing for about 0.5 seconds on the outer annotation labels and inner annotation color bands of the circular map, as well as the annotation color bars of the linear map, directly opens the "Edit annotation" sheet.
- It uses the same editor as long-pressing annotations on the sequence page and allows editing the name, position, strand direction, color, and more; a normal tap still selects, and dragging or two-finger zooming cancels the long press so the editor does not open by mistake.

---

## 1.7.2

### Circular selection stays on the map / selection results viewable on the sequence page

- After long-press selection on the circular map, releasing behaves like the linear map: it stays on the map page and keeps the blue arc band, no longer jumping automatically to the sequence module.
- After finishing a circular or linear selection, manually switching to the sequence page automatically scrolls to that segment and shows the same highlight as annotations, with the selection boundaries also retained.

---

## 1.7.1

### Map interaction and sequence positioning fixes

- After long-press selection on the linear map, it stays on the map page and keeps the blue selection, no longer jumping automatically to the sequence module; selection on the circular map still enters the sequence page as before.
- Fixed the issue where taps on the circular map landed on the point symmetric about the center; bases can now be located by the actual displayed angle even after rotation.
- Native text selection and the long-press system text menu are disabled on the map page as a whole, avoiding selecting annotation names, ticks, or button text when selecting a sequence region.
- After tapping "View in sequence" from the annotation table or primer table, positioning is recalculated once the real row width has been measured, so the target annotation or primer reliably appears within the sequence viewport.

---

## 1.7.0

### Denser restriction sites / map tap and selection / rounded ticks

- The number of enzyme digestion annotations in the sequence module has increased from 8 to 24, sorted by the **lowest single-reaction price** across suppliers (for equal prices, the leftmost site comes first); dense regions such as the MCS (multiple cloning site) now preferentially show cheap, commonly used enzymes such as BamHI / EcoRI / HindIII.
- Circular map: tapping the DNA double ring (the two black circles) brings up a position cursor, with a dot on the ring + a short radial line, and the base number shown at the center; on the linear map, tapping the DNA axis line below the labels likewise brings up the cursor and base number.
- Long-pressing the DNA double ring / linear axis for about 0.5 seconds enters selection mode; drag to select a sequence range, and on release it automatically jumps to the sequence module and selects that segment; long-pressing without dragging keeps only the cursor.
- Circular map coordinate ticks now use the same rounded steps as the linear view (1 / 2 / 2.5 / 5 × 10ⁿ, e.g. 500 / 250 / 100), and become denser automatically by level when zooming in, so evenly divided numbers such as 394 no longer appear.
- After tapping an annotation on the map, tapping an empty area of the screen deselects it and also clears the overlay highlight left by "Locate in map" in sequence alignment.

---

## 1.6.9

### Tap a blank area to clear the sequence highlight

- The whole-segment highlight after jumping to the sequence from the annotation table, primer table, map, and other places can now be canceled by tapping a blank area of the sequence; tapping a base or starting a new tap selection or region selection also clears the old highlight.
- A threshold now distinguishes taps on blank areas from scrolling and drag selection: swiping the page does not accidentally clear the highlight.

---

## 1.6.8

### Fix for read file selection in sequence alignment

- Fixed the issue on Android where "Sequence alignment → Select read file" might not show `.fasta` files: the file picker now includes `text/plain`, `application/octet-stream`, and common FASTA MIME types (`chemical/seq-na-fasta`, etc.), preventing the system from filtering FASTA out as unselectable based on MIME.
- The import picker on the Files page also has the complete MIME types, making sequence files in the Download / WeChat directories easier to select.

---

## 1.6.7

### Annotation color fix / primer button label

- Fixed custom annotation colors not taking effect: the annotation table, circular / linear maps, sequence annotation arrows, and sequence overview bar now all prioritize the annotation's own color (random color on creation, manual color selection, and hex all work), falling back to the type color scheme only when there is no custom color.
- The confirm button of the "Add primer" sheet in the sequence module has been changed from "Write annotation" to "Add primer".
- The single-file delete prompt on the Files module has been changed to "Move to recycle bin, recoverable within 10 days", consistent with the actual behavior of the recycle bin.
- Removed batch sharing of files: the multi-select toolbar no longer offers sharing, and sharing is again done one file at a time from the `⋮` menu of a single file.

---

## 1.6.6

### Editable primers / unified colors / build cleanup

- Primer details add "Edit primer": you can modify the name, binding position (1-based start and end), strand direction, and color; length / Tm / GC are calculated automatically from the sequence and shown read-only. Saving is a single commit and can be undone; `primer_bind` annotations generated in pairs by older versions are updated accordingly.
- Unified primer colors: the primer table, linear / circular maps, and the arrows and names on the sequence page all use the primer's own color; adding a primer picks a random color by default and supports a 15-color palette + hex customization.
- Build process cleanup: `dist` and Android `assets/public` are cleared before each packaging, preventing historical hashed JS bundles from accumulating in the installation package (previously a single APK contained 12 old bundles, taking about 5 MB extra).

---

## 1.6.5

### Batch copy in the primer table / long-press multi-select in history / internal fragment length range

- The "Primer table" on the map now matches the "Annotation table": each primer has a checkbox in front, supporting select all / deselect all, selected count, and batch delete (one commit, undoable as a whole); the primer table additionally offers "Copy selected", copying one row per primer as "name + sequence" (Tab-separated), which can be pasted directly into Excel.
- History records on the primer design page support **long-pressing for 500 ms to enter multi-select**: tap to check, select all / deselect all, selected count, copy selected (name + sequence TSV), batch delete, and exit multi-select; when not in multi-select, the original single-record copy / delete and copy all are retained.
- Ligation reaction (Gibson) history records likewise change to long-press to enter multi-select: checkboxes are not shown before entering, and tapping an item still loads it; after entering multi-select you can select all, batch delete, rename a single record, and exit.
- The product length setting range for internal fragment amplification mode is unified to **minimum 40 bp, maximum the total length of the sequence to be amplified**; the settable range is shown directly to the right of the input box, and an out-of-range value shows the actual range.
- Adding a primer is now consistent with adding an annotation: it provides a 15-color palette + current color + hex input, and assigns a random color by default on creation; the primer table displays primers in their actual colors.
- Adding an annotation (both the new sheet and the old sheet) now assigns a random palette color by default on creation instead of always being misc gray; editing an existing annotation still keeps its original color.

---

## 1.6.4

### Primer design rework / circular map enzyme name fix

- Primer design page reworked: you can paste or import the sequence to amplify at the top (leaving it blank uses the current document's full sequence or selection); parameters are streamlined to three groups: length, Tm, and GC%, where **GC% supports 0-100** (extreme primers with 100% GC can also be calculated).
- Two amplification modes: **amplify full length** (design primers from both ends of the sequence) or **internal fragment** (amplify a product of fixed length inside the sequence, with an inputtable length).
- Candidate primers **strictly satisfy** the length / Tm / GC settings; when no feasible primer exists, "No feasible primers" is shown explicitly, along with "Relax in one tap" (following the app's original relaxation order of Tm → GC → length → product).
- Design results can be named as forward / reverse primers and saved as history records (persisted locally); history records fully show name, sequence, length, Tm, GC%, direction, position, product length, score, Tm difference, parameters, and warnings.
- The copy format is "name + sequence" (Tab-separated, one per row), which can be pasted directly into Excel; history records support copying a single record and copying all in one tap (with headers).
- Circular map: enzyme names can now be placed inside the ring after zooming in, an outer label ring is added, text automatically flips sides when near the edge, and the issue where restriction sites such as 9643 had only ticks but no enzyme name in the current view is fixed (still at most 8 enzyme names per view).

---

## 1.6.3

### Real-time file page alignment / at most 8 enzymes per view / no more extra prompts on import

- The Files page is aligned in real time with `Download/GenePocket`: every time you enter the Files page or switch folders, the disk is re-read, sequences newly added on disk are registered automatically, deleted files and folders are removed from the list, and missing folders are recreated according to the disk structure (recycle bin contents are unaffected).
- The sequence page, circular map, and linear map are uniformly changed to **show at most 8 enzyme names in the current view**: wherever the sequence scrolls / the map zooms, the 8 enzymes with the most sites on that screen are shown, while other sites keep only ticks, no longer fixed to the first 8 of the whole sequence.
- Importing with "Keep in app only" no longer asks about deleting the original file: this mode keeps the original file as its name implies, and only importing into `GenePocket` asks whether to delete the source file.
- Adding a primer now writes only the primer itself and no longer generates a `primer_bind` annotation at the same time: the sequence page / map draw directly from primers, and the feature list no longer has duplicate entries; paired annotations already present in older documents are also cleaned up when the primer is deleted.
- Enzyme library data management restores "Archive and hide": after archiving in enzyme details, the enzyme disappears from enzyme selection, the map, and the enzyme digestion analysis list (data is retained), and the list marks it as "Archived" with the option to unarchive at any time.
- Fixed the abnormal screen after using the keyboard in enzyme library data management: when the keyboard is dismissed, the WebView container height is forcibly restored to full screen, avoiding staying in a half-screen state pushed up by the keyboard.
- After scrolling to the middle in enzyme library data management and then entering enzyme details and going back, the list returns to its original scroll position instead of jumping back to the start at A.
- Circular map enzyme names are now chosen based on the current screen view: after zooming / panning, enzyme sites visible on screen are prioritized for showing names (still at most 8), no longer fixed to the first 8 of the whole sequence, which caused enzymes in the current view to have "only ticks but no names".
- The "All files access" fallback permission has been temporarily removed: deleting the source file now only goes through the three paths of URI / real path / authorized SAF directory, and the reason is reported honestly on failure.

---

## 1.6.2

### Source file deletion actually works (fix for "no prompt to delete after import")

- Fixed the issue where the import flow switched to the sequence page before the "Delete original file?" prompt appeared, causing the file page to be unmounted and the dialog never to show: it now stays on the Files page to ask first and enters the sequence page after an answer.
- "Keep in app only" also asks whether to delete the original file (previously only "Import into GenePocket" asked, so choosing keep in app always left the original file behind).
- For imports entered from the system "Open with / Share", deletion now uses the **source file name** and includes the real path (previously the app's deduplicated document name was used by mistake, and no path was passed).
- Delete failure messages are now more specific: no permission / multiple files with the same name / cannot locate, each with corresponding suggestions.

---

## 1.6.1

### Batch sharing / recycle bin folders / source file deletion fixes

- Batch sharing is now done in one go: after multi-selecting on the Files page and tapping "Share", the system share sheet appears only once and all selected files are shared together, no longer one dialog per file.
- The recycle bin supports folders: deleting a folder moves the folder together with the files / subfolders inside it into the recycle bin; in the recycle bin you can tap into a folder to view its contents, and the breadcrumb and back button return to the parent.
- Fixed files being misplaced after restoring from the recycle bin (scattered into the root directory): on restore, folders are recreated level by level according to the folder name path at deletion time, and folders and files return to their original hierarchy; when the disk copy is missing, the content is automatically written back to the original folder.
- "Restore all / Permanently delete all" in the recycle bin applies to the current level; permanently deleting a folder also cleans up all its contents.
- Fixed "Delete source file" still not working after import (e.g. importing pUC19.dna from WeChat `Download/Weixin`):
  - Deletion now uses the source file name and real path (previously the app's deduplicated document name was used by mistake, so searching by name always failed);
  - Native deletion adds "precise location by path within the authorized tree", no longer relying on file name / size, and can directly delete original files in directories such as `Download/Weixin`;
  - If only GenePocket is authorized, it prompts again to select `Download` (select Download itself, do not enter GenePocket);
  - When Android 11+ does not allow authorizing the Download root directory, "All files access" can be used as a fallback to delete directly;
  - Deletion failures explicitly report the reason (no permission / multiple files with the same name / not found), no longer failing silently.

---

## 1.6.0

### Recycle bin batch operations / multi-select toolbar / source file deletion

- The recycle bin adds two buttons, "Restore all" and "Permanently delete all": restore all restores items one by one to the file library and summarizes the results; permanently delete all requires a second confirmation and also cleans up the disk files.
- Fixed the multi-select toolbar on the Files page being covered by the phone status bar / notification bar so buttons could not be tapped: the toolbar now has a safe area and aligns with the top bar.
- Fixed the issue where pressing the phone back button in multi-select mode could not exit multi-select but instead triggered "Press again to exit the app": the back button now exits multi-select first.
- Fixed the issue where "Keep source file?" did not appear after import and the source file could not be deleted:
  - External imports (including WeChat `Download/Weixin`) always show the prompt, no longer depending on whether a real path can be resolved;
  - If "Delete source file" is chosen and the `Download` permission is missing, the system permission window is forcibly shown;
  - When WeChat `content://` is read-only, deletion is instead located within the `Download` tree by "file name + size"; multiple files with the same name are not deleted by mistake; files in private directories are explicitly prompted to be deleted manually.
- Fixed incorrect translation of the negative-strand CDS of plasmids such as pCDFDuet: negative-strand codons are now complemented base by base before translation, and aadA no longer yields reversed amino acids.
- Fixed cross-origin features showing only the end and missing the beginning in the linear view (sequence annotation bar, overview bar): features with `end > sequence length` are automatically split into "end + beginning" segments for drawing, and annotation labels are visible at both ends.
- Fixed circular sequence ORF prediction treating "position 0 / sequence end" as a boundary: circular topology now scans a doubled sequence, and ORFs crossing the origin continue reading from the other end instead of falsely reporting "missing stop codon at the end" (e.g. cross-origin ORFs such as 5-472); when there really is no stop codon in a full circle, it reads only one circle. Cross-origin ORFs are marked "cross-origin" in the list and details, and the sequence track is drawn as two segments, "end + beginning".

---

## 1.5.9

### Primer long-press / file multi-select / deletion and import fixes

- Long-pressing a primer arrow on the sequence page (about 0.5 seconds) opens the primer table and goes directly to that primer's details, where you can view Tm / GC / sequence and "Delete primer", consistent with the primer table on the map.
- Long-pressing any file on the Files page (about 0.5 seconds) enters multi-select mode: you can check multiple files and batch copy, cut, delete, and share; after copy / cut, enter the target folder and tap "Paste" to place them in batch.
- Fixed files being automatically re-registered after deletion (manifesting as unable to delete and the file count continually increasing): disk sync now skips files in the recycle bin that still retain a real path; restoring from the recycle bin prioritizes reusing the original file and no longer deletes by mistake.
- Fixed the system "Open with / Share" import not asking whether to keep the source file: when the original path cannot be obtained (common in system file managers), it is also treated as an external file and a confirmation is shown; if deletion fails, it explicitly reports that the file has been kept.
- Effective immediately after upgrade: opening documents imported by older versions automatically re-parses annotations from the original file using the new parsing rules (no need to delete and re-import); manually edited documents are not overwritten. Cross-origin ranges (e.g. `90..10`) display the correct length immediately after upgrading.

---

## 1.5.8

### Primer management / import / cross-origin range fixes

- Primers can be deleted: primer table details add "Delete primer", and a selected primer on the map can also be deleted directly (deletes the paired primer_bind annotation, undoable); the selection bar adds a "Details" entry to view Tm / GC / sequence.
- Importing a sequence from the system "Open with / Share" now shows "Keep source file?" and can directly delete the original file; on deletion failure the file is kept and a prompt is shown.
- Fixed cross-origin features being expanded into a full circle:
  - GenBank circular `10503..2` is correctly parsed as 20 bp and displays `10,503–2` (previously 2–10503).
  - SnapGene reversed `Segment range="3465-472"` is parsed as 789 bp as a circular cross-origin negative strand, aadA translates to the correct 263 aa, and it displays `3,465–472` (previously 473–3466).
- Corrected SnapGene range semantics to 1-based closed intervals, so feature / primer coordinates align precisely with the file as a whole.

---

## 1.5.7

### Map page UI simplification

- The bottom control panel removes the two dropdowns "REBASE enzyme pool / All filter presets" and their check sheets (including the "Show manually" switch); the enzyme pool and filter presets are now set uniformly on the top "Restriction enzymes" page.
- The "≡" button used to expand / collapse that row is removed as well, reducing the panel from three rows to two and bringing it closer to the map.
- The horizontal slider in the linear view automatically moves down with the panel height, with the horizontal drag bar flush against the top edge of the new panel.

---

## 1.5.6

### Linear map tick precision

- Tick labels adapt to the current zoom: when the major tick interval is ≥ 1000 bp, the k shorthand is retained (3.6k); after zooming in to an interval below 1000 bp, full numbers with thousands separators are used (3,600 / 3,650), no longer producing a row of repeated "3.6k".

---

## 1.5.5

### Linear map zoom-follow fix

- Pinch zoom now anchors at the viewport center, so the selected label is not pushed toward the edge of the view during zooming (previously content zoomed relative to the left end of the sequence, so labels such as ori moved further right as you zoomed in).
- Fixed pinch release being misjudged as a tap: previously ending a pinch triggered a tap selection, switching the selection to another feature at the finger position.
- Focusing by tapping a label now uses the visual center of the bar, so short labels still center precisely after being widened by the minimum width.
- In short viewports such as landscape, map content can be dragged vertically, so feature and primer labels at the bottom are no longer clipped (no vertical slider is shown).

---

## 1.5.4

### Linear map interaction fixes

- The bottom horizontal slider has moved above the control panel and is no longer obscured by the panel.
- Fixed short labels not being tappable: tap hit-testing now uses the visual bar (features such as His-tag that are only a dozen bp long can be tapped and zoomed at low zoom levels).
- After tapping a label, the view zooms centered on that label, and the label stays at the center of the view during consecutive zooms.

---

## 1.5.3

### Linear map view operations + amino acid structural formula tweaks

- A horizontal slider is added at the bottom of the linear map: it appears after zooming, and dragging it quickly pans through the whole sequence; tapping anywhere on the track makes the slider and the view jump directly there.
- After tapping a feature bar or primer label, the view zooms in one step centered on that label (2×; once maximum zoom is reached it only centers), making nearby regions easy to inspect.
- In linear display, the two rotation buttons in the bottom panel automatically become ← / → pan buttons: tap once to pan one segment, hold to pan continuously.
- The N of the amino acid α-amino group now lands at the end of the wedge bond, at the same distance as the side-chain carbonyl O to the bond end, and is no longer a bit lower than O.

---

## 1.5.2

### Structural formula detail fixes

- For all carbonyl C=O groups such as aspartic acid / asparagine, O now lands uniformly at the bond end and double bonds are always indented to the letter edge, making the carbon-oxygen double bond drawn consistently on the backbone and side chains.
- The dashed wedge of the isoleucine β-methyl group is slightly shortened, and its tip no longer rises above the carboxyl C=O bond.

---

## 1.5.1

### Amino acid structural formula rearrangement

- α-amino group: N now lands alone on the axis of the wedge bond, and H₂ is placed to the right of N, no longer offset as a whole.
- Terminal amino groups are uniformly written as H₂N on the left: N aligns with the C–N bond and H₂ follows immediately to the left of N (Gly / Lys / Arg / Asn / Gln).
- Guanidino C=N: N aligns with the double bond axis and H is to the right of N.
- Secondary amine N connected to two C–N bonds (inside the Arg guanidino group, the His imidazole ring, the Trp indole ring, the Pro pyrrolidine ring): N lands at the bond vertex and H is placed directly below N.

---

## 1.5.0

### Enzyme library data management - Remove discontinued archiving

- Removed the "Discontinued archiving" switch, archived markers, and related prompts; archive status no longer affects the enzyme list, and the map / sequence / enzyme digestion settings always use the complete enzyme library.
- "Discontinued" is still detected and prompted, but is saved only as supplier data and no longer automatically hides the enzyme.

### Map - Enzyme display list lists only matched enzymes

- Previously all enzymes with a site in the current sequence were listed (non-matching ones greyed out); now enzymes not matching "enzyme pool ∩ filter preset" are simply not displayed. For example, when "NEB" + "All enzymes" are checked, only NEB-matched enzymes are listed.
- The count on the right of the title is now "N candidate enzymes in total"; in manual display it shows "n / N candidate enzymes selected".
- When the enzyme pool / filter preset has no matches, a corresponding empty-state prompt is given, no longer falsely reporting "No matching enzymes".
- "Show in map area / sequence area" removes the "Show all / Hide all" buttons, keeping only the two independent switches.

---

## 1.4.9

### Amino acid codon table - CAS numbers, codon annotation, and chemical structure

- The chemical structure dialog adds CAS numbers; codons are changed to a "Codons" label + individual chips, making the annotation clearer.
- The α-amino group of the wedge bond has been shifted right as a whole so the nitrogen atom aligns with the bond axis; the lysine terminus has been changed to H₂N (consistent with arginine); the arginine terminal guanidino group has been changed so N is at the bond end and H₂ is below N.

### Portrait orientation - Re-determine orientation when switching back from other apps

- When switching back from the background (e.g. typing in another app), `data-orientation` is recalculated from the physical screen first, then resize is dispatched, and a refresh follows after 320 ms, fixing the portrait layout staying in the old state.

### Map - Enzyme digestion display settings panel simplification

- Checking "All" in "Current enzyme pool" means all endonucleases, with the other options greyed out; select all / deselect all are removed.
- "Filter presets" has moved below the enzyme pool, and the four items NEB enzymes / Thermo enzymes / Yugong enzymes / All commercial enzymes are removed; when "All enzymes" is checked the other options are greyed out; select all / deselect all are removed.
- "Show manually" has moved below the filter presets; in automatic mode the enzyme display list is entirely greyed out and read-only, and after enabling it you can check freely.
- The long explanatory text for "Show manually" and "Enzyme display list" has been changed to an i icon that expands when tapped.

---

## 1.4.8

### Map - Labels positioned by feature length

- External labels now prioritize long features: Express protein, CDD3, stvACP3, etc. take label slots first, and extremely short annotations such as start/stop codon are placed last, folding into `+N` when there is no room, no longer taking label slots from long features.

---

## 1.4.7

### Linear map - Minimum zoom fixed to the whole sequence

- The horizontal (linear) view can no longer zoom out beyond the whole sequence: minimum zoom = the whole sequence exactly filling the visible width (e.g. 7603 bp shows at most 7603), and further pinch-zoom-out is clamped at that ratio.

---

## 1.4.6

### Map - Vertical divider restored in the function bar

- The original vertical line is restored on the bottom second row: the 5 layer buttons on the left and the rotation and reset buttons on the right are displayed as separate groups.

---

## 1.4.5

### Map - Rotation / reset buttons merged into the bottom function bar

- The three floating buttons on the right, counterclockwise / clockwise / restore default view, have been moved into the bottom second row with a unified appearance matching the layer buttons; the second row goes from 5 to 8 buttons with tighter spacing.
- Rotation buttons still support holding for continuous rotation (pressing rotates one step, and holding for 360 ms starts repeating).
- On narrow screens the buttons can shrink proportionally and will not overflow the panel.

---

## 1.4.4

### Map - Single reset button + long-press hints for icons

- Removed the duplicate reset button in the bottom control row, keeping only the floating "Restore default view" on the right.
- "Export image" and "Export map (SVG)" now use the same style as the layer buttons, with a hint bubble shown on long-press.

---

## 1.4.3

### Map - Export fix and color band spacing

- SVG export now uses the same system share sheet as GenBank export (previously tapping download in the Android WebView did nothing, and the file was not actually saved).
- When "Cancel" is tapped in the share sheet, it now shows "Sharing canceled" instead of falsely reporting a successful export.
- Feature color bands are 32 px from the backbone ring, with 6 px spacing between bands (constant on screen), so Express protein and stvACP3, etc. are no longer too close together.

---

## 1.4.2

### Map - Export image + labels move inside the ring after zooming

- A new "Export image" button is added at the bottom of the map: it renders the current view (including zoom / pan / rotation) to a 2× PNG and goes through the same system share sheet as GenBank export.
- After zooming in, labels are preferentially placed inside the ring, close to the color bands: small feature labels near M13 rev no longer disappear, and leader lines no longer cross the backbone.
- The spacing between labels and the ring and between labels has been increased (20 px outside the ring, 26 px between rings), so they do not crowd together after zooming.

---

## 1.4.1

### Map - Color bands hug the ring after zooming, long feature names written into bands

- Fixed feature color bands drifting toward the ring center and leader lines being stretched after zooming: the distance of color bands from the ring is likewise compensated by zoom, staying about 24 px from the backbone on screen.
- After zooming in, feature names that fit within the arc length (such as stvACP3, CDD3) are written directly into the color band, consistent with Express protein, no longer appearing as "external gray box + long leader line".
- Names truncated below 60% of the characters (such as "st…") are no longer written into the color band and instead use external labels, avoiding meaningless text inside color blocks.
- The "+N" fold badge now has a fixed screen size: it no longer becomes a huge circle covering the map when zooming in.

---

## 1.4.0

### Map - Labels hug the ring, clockwise / counterclockwise rotation, restore default view

- Primer names are written directly into the primer color band when the arc length fits after zooming (e.g. StvACP3), no longer led outside the ring.
- External labels hug the ring: feature leader lines are drawn from the ring edge, and the label ring distance and lateral gaps are compensated by zoom, so extremely short features (such as start codon) no longer drag out long arrows.
- The zoom in / zoom out buttons have been removed (duplicating pinch zoom) and replaced with two rotation buttons, clockwise and counterclockwise: tap once to rotate 5°, and after holding for 360 ms, rotate continuously every 70 ms.
- Rotation now only changes the display angle: labels, tick numbers, and in-band text always stay upright; the rotation center is always the center of the plasmid ring.
- A new "Restore default view" button returns to the default size and angle; the default size is the same in portrait and landscape (based on the device's short side).

---

## 1.3.9

### Map - Ticks hugging the line, labels hugging the ring, rotatable viewing

- Base numbers now hug the tick lines: tick lengths and number offsets are compensated by zoom, so they no longer drift to the ring center after zooming in.
- The label ring now hugs the ring: label leader lines and ring spacing are compensated by zoom, so after zooming in the labels sit just outside the ring; feature names that fit in the color block are written directly in it.
- The baseline of names inside color blocks is shifted down by half a character height, centering the text vertically in the block.
- A new "Rotate map" button is added on the right; each tap rotates clockwise by 45°, tap hit-testing follows the rotation, and the angle resets to zero on reset / switching orientation.

### Linear view - Maximum zoom determined by sequence length

- The maximum zoom of the linear view is no longer a fixed 4× but instead zooms until a single base is about 10 px wide: short fragments are not over-magnified, and long plasmids can be zoomed all the way in to see individual bases.
- Tick step candidates have been extended to 1 / 2 / 5 / 10 / 20 / 50 bp, and after zooming in, ticks automatically fall to the single-base level.

---

## 1.3.8

### Map - Narrower color blocks and thinner lines after zooming

- The radial thickness of feature color blocks is compensated by 1/scale, staying constant at about 11 px on screen (close to the 9 px names in the band), and the arrow shape narrows accordingly; the angular span (arc length) remains unchanged.
- The double-strand backbone, major ticks, restriction enzyme tick marks, primer arc strokes, label leader lines, and selection highlights are all compensated by 1/scale, so they no longer become thick black lines after zooming in.

---


## 1.3.7

### Map · Feature names inside blocks no longer balloon into huge text when zooming in

- Names written along the arc inside feature blocks now use a screen-constant 9 px font size (with matching stroke compensation), staying thin after zooming in instead of becoming thick and wide.
- After zooming in, the available arc length grows, so more complete feature names are shown inside blocks rather than everything being truncated to `Expres...`.

---

## 1.3.6

### Map · Labels stay as-is after zooming in, collapsed labels expand automatically

- Feature / primer labels outside the ring return to a screen-constant font size: no longer becoming thicker or larger when zoomed in.
- Label collision detection now uses actual on-screen spacing: spacing grows when zoomed in, so labels previously collapsed into `+N` automatically expand further; labels too small to see no longer count toward `+N`.

---

## 1.3.5

### Map · Zooming in reveals detail, not just the view

- The zoom limit increases from 5× to 12×; tapping the magnifier steps through each level.
- Base ticks on the ring automatically densify with zoom (12 → 24 → 36 → 48), and numbering stays clear without crowding.
- The central bp text is compensated by 1/scale so it does not fill the screen.
- In landscape, tapping a feature / primer now shows the selection info bar as an overlay in the lower-left corner of the map instead of as a separate row taking up height, so the map size stays unchanged.
- Zoom buttons automatically move up to make room when the info bar appears, avoiding occlusion.

---

## 1.3.4

### Back button · Exit layer by layer

- In-page dialogs, bottom sheets, and menus (such as instructions, language selection, import confirmation) are now closed by the back button first, so pressing back twice anywhere no longer exits the app.
- The double-tap-to-exit flow is entered only on the five main pages (Files / Sequence / Map / Analysis / Settings) and only when no overlay is open.

---

## 1.3.3

### Files page · Deletions stay in sync

- After files in `Download/GenePocket` are deleted in the system file manager, the corresponding in-app records are removed automatically, so disk and Files page stay fully consistent.
- Sync timing: when entering the Files page and when the app returns to the foreground; records are removed only after each file is confirmed to be gone, so missing permissions or failed queries never cause accidental deletion.

---

## 1.3.2

### Files page · Auto-detection fully matches disk

- Removed the "skip `(2)` copies" rule: as many sequence files as there are in `Download/GenePocket`, that many entries are registered in the Files page, so counts on disk and in the app match.
- Auto-detection still only reads contents and binds the real path, without copying or rewriting files on disk; entries whose path is already registered are skipped to avoid duplicate imports.

---

## 1.3.1

### Import · Avoid duplicate copies

- When an imported file is already in `Download/GenePocket`, its real path is registered directly; no more `xxx (2).gb` copies are produced, and the "Copy to GenePocket?" prompt no longer appears.
- If a file with the same name and identical content already exists at the target location, it is reused without writing again; files with the same name but different content still get a sequence number as before and are never overwritten.
- Files opened via "Open with / Share" from other apps follow the same rules.

---

## 1.3.0

### Sequence page · Fine-tuning of scroll hot zones

- Top/bottom edge hot zones slightly reduced: about 1/5 of the screen (80–144 px), and the mid-screen zone that only extends the selection is slightly enlarged.

### Startup · Download permission check

- On first install and after an overlay install, the app checks for persistent permission on the Download directory when entering; if not granted (or revoked by the system), a dialog asks whether to grant it now, with a "Later" option.
- Once granted, "Auto-detect GenePocket sequences" on the Files page works; the check runs again when the app returns from the background, but is not shown again if it was already asked during this launch.

---

## 1.2.9

### Sequence page · Marquee scrolling now continuous

- Fixed "it scrolls if you drag once, but stops when you hold still": every selection commit triggered a re-render of the parent component, and rerunning the effect that registers pointer listeners cleared the auto-scroll rAF loop. The loop now stops only on release (`end`) or component unmount.
- `commit` now reads the latest callback and sequence length directly, so selection commits no longer cause the gesture-related effect to be rebuilt repeatedly.
- Top and bottom edge hot zones remain about 1/5 of the screen (88–160 px); holding a finger in a hot zone keeps scrolling, faster the closer to the edge.

---

## 1.2.8

### Sequence page · Wider marquee scroll hot zones

- Top/bottom edge hot zones increased from about 1/6 to about 1/5 of the screen (88–160 px): drag near the top or bottom edge to start scrolling, no need to push against the very edge.
- In-hot-zone finger-following scroll plus continuous acceleration is unchanged, and scrolling stops immediately when the finger returns to the middle.

### Files page · Auto-detect sequences in GenePocket

- Entering the Files page automatically scans `Download/GenePocket` (including subfolders): `.gb/.gbk/.gbff/.genbank/.fa/.fasta/.fna/.fas/.dna` files present on disk but not yet registered in the app are read directly and counted as imported.
- Files whose real path is already registered, and the app's own copies such as `filename (2).gb` (same size as the base file), are skipped, so duplicate imports / steadily growing counts no longer occur.
- If Download is not authorized, the scan is skipped silently without showing a system picker.

---

## 1.2.7

### Sequence page · Marquee scrolling (switched to edge hot zones, works on real devices)

- 1.2.6 required dragging the finger out of the list to scroll, but the list nearly fills the screen and the bottom is taken by the system gesture area, so in practice you cannot drag out and the list does not scroll. This is now changed to **top and bottom edge hot zones inside the list** (about 1/6 of the screen):
  - Finger in the middle of the list: only the selection is extended, the list does not move;
  - Finger entering the bottom/top hot zone: the list immediately scrolls with the finger and keeps accelerating the longer it stays (faster closer to the edge, 3–34 px/frame);
  - Finger returning to the middle: scrolling stops immediately and the selection end returns to the base under the finger.
- Finger-following scroll plus auto-scroll stack inside the hot zone, so when you pull down the view always follows, and "selection changes but the view does not" cannot happen.

---

## 1.2.6

### Sequence page · Marquee scrolling (redone based on real-device feedback)

- Threshold added for marquee dragging: while the finger is still inside the sequence list, **only the selection is extended and the list does not move**; auto-scrolling starts only after the finger is dragged past the top or bottom boundary of the list.
- Auto-scroll has speed tiers: the farther you drag out, the faster it scrolls (minimum 4 px/frame, maximum 34 px/frame), suitable for both precise positioning and large jumps.
- Bringing the finger back into the list stops scrolling immediately and the endpoint returns to the base under the finger, matching the experience of drag-selecting text with a mouse on desktop.
- While scrolling, the endpoint stays on the edge row and advances row by row with the scroll, so you can select all the way to any position in one go.

---

## 1.2.5

### Sequence page · Selection gestures

- During marquee dragging (including starting from a base, pressing a selection, dragging the blue boundary line), the list now **scrolls vertically with the finger**: content follows the finger, the selection endpoint stays under the finger, and a single gesture scrolls and extends the selection to the next screen, instead of scrolling only when dragging to the screen edge.
- Pressing anywhere inside the selection (bases, or the gaps between tick marks, no longer limited to base hot zones) grabs the selection and lets you keep dragging up or down.
- When dragged outside the list boundary, the endpoint is clamped to the nearest visible row, with edge auto-scroll taking over.

---

## 1.2.4

### Sequence page · Selection gestures

- Fixed the problem where, when you "long-press to start a marquee selection and keep dragging without lifting your finger", scrolling was captured by the WebView: after the marquee decision is made, touch movement is intercepted and drives the selection directly, and it is no longer interrupted even if the browser has already started scrolling (`pointercancel`); when dragging outside the top or bottom boundary of the list, the hit point is clamped to the edge row and edge auto-scroll takes over, so you can select all the way to the next screen.
- The edge auto-scroll trigger zone changed from a fixed 60 px to adaptive to viewport height (about 1/5 of the screen), and the maximum scroll speed is higher.
- The drag hot zone inside the selection captures the pointer on press: if you keep dragging after the long-press menu appears, the menu closes and you continue "scrolling while extending the selection" without starting over.

### Sequence page · Long-press menu

- Added "Save as selection N": archives the current selection (with automatic base counting) for use in the calculator.

### Analysis page · Ligation reaction calculator

- Removed automatic input memory and the "Clear memory" entry, and deleted the cache path text from the description; filled-in systems are now saved explicitly.
- Added an "Apply" button under the "Reaction system" card: after naming it in a dialog (defaults to "New reaction N"), it is saved as a reaction system.
- Added "History": batch deletion via checkboxes, renaming, tapping an entry to load it into the form for editing, and "Apply" again to overwrite the original record (the entry is marked "Editing").
- Below the base counts of each component, added one-tap filling from saved selections and "Clear selection" (clears the selection highlight on the Sequence page).

---

## 1.2.3

### Analysis page · Ligation reaction calculator

- Default values adjusted: vector : insert molar ratio now defaults to **1:3**, total reaction volume to **10 μL**, and total DNA volume to **5 μL** (leaving 5 μL for Master Mix). Machines with existing memory still use the last input; after "Clear memory" the new defaults apply.

### Settings · Tm calculation parameters

- Defaults changed to a common PCR system: primers **0.5 µM**, Mg²⁺ **2 mM**, dNTP **0.2 mM**; Na⁺ stays at **50 mM** (the monovalent salt equivalent when 2× Master Mixes such as Vazyme are used at 1×). Explanatory text added at the bottom of the dialog; all four parameters can still be adjusted manually, and "Restore defaults" also returns to these values.

### Sequence page · Selection

- Fixed: during a marquee selection, vertical finger movement was treated as scrolling by the WebView, triggering `pointercancel`, so the selection broke off halfway and could only cover the current screen. Now, once a horizontal drag enters marquee mode, vertical finger movement no longer scrolls the list but keeps extending the selection to the base under the finger; dragging to the top or bottom screen edge still auto-scrolls, so a long stretch of sequence can be selected in one go.

---

## 1.2.2

### Sequence page · Selection

- Fixed: after tapping an enzyme name to pop up the "nearby info card", the blue boundary lines at both ends **could not be dragged** (the card's full-screen scrim swallowed touches). The info card's scrim no longer intercepts touches: you can drag the blue lines or start a new marquee directly, the card closes automatically when pressing outside, and buttons inside the card remain tappable.

### Analysis page · Ligation reaction calculator

- Renamed: "Gibson reaction calculator" → "Ligation reaction calculator". The same molar-ratio algorithm also applies to reactions such as T4 DNA ligase where insert : vector molar ratios are used, as noted in the page description and card subtitle.
- Base counts can be taken from an imported plasmid: after selecting a stretch on the Sequence page, "Use current selection N bp" appears under each component; tapping it fills the selection length into that row; the vector row additionally offers "Use plasmid full length N bp". No more copying lengths by hand.
- Added memory: the mass concentrations, base counts, molar ratios, total reaction volume, and total DNA volume of the vector / inserts are saved automatically as `reaction-config.json` in the app cache directory `Android/data/cn.genepocket.app/cache/`, and the last configuration is reused after restarting the app; the description card gains a "Clear memory" button that deletes the record in one tap and restores defaults (you can also delete the file directly in the system file manager).

---

## 1.2.1

### Sequence page · Selection

- Fixed: after tapping a label / primer, **the blue boundary lines at both ends could not be dragged**. The old version centered the 44 dp hit area on the "blue line height", but when the row height (including all lanes) is much larger than 44 dp, the hit area was shifted to the lower half of the row, so pressing the upper half of the blue line (next to the bases) did nothing; now the hit area starts at the top of the row and covers the whole blue line, so pressing anywhere on the line allows dragging.
- Fixed: pressing the "info bubble" area prevented interacting with the sequence underneath. The bubble itself no longer intercepts pointers (only the "Copy" button and the enzyme name are tappable), and the blue handles and selection hot zones are no longer blocked by the bubble floating above the row.
- Added: **after selecting a stretch, pressing on the selection and dragging up or down = scrolling while extending the selection** (dragging down extends the end, dragging up extends the start, and dragging to the screen edge continues auto-scrolling), so you can marquee all the way to a primer in a row below without "scroll first, then re-select". The hot zone inside the selection is separate from the primer / enzyme-name lanes and does not interfere with tapping primers.

### Analysis page · Gibson reaction calculator

- Added a Gibson assembly volume calculator: input the mass concentration (ng/μL), base count (bp), molar ratio, and total reaction volume for the vector and each insert, and it outputs how many μL of each component to add.
- Algorithm: base count approximates molar mass (1 bp ≈ 660 g/mol) → molar concentration = mass concentration ÷ base count; volume ∝ molar ratio ÷ molar concentration, equivalent to normalizing by `molar ratio × base count ÷ mass concentration`. Supports multiple inserts, shows actual molar ratios and component molar concentrations in real time, allows reserving Master Mix / water volume, and copies the recipe in one tap.

---

## 1.2.0

### Sequence page · Annotation translation

- "Always translate the first codon as M" changed to an **annotation-based** setting: the option appears only after checking "Show amino acids" when adding / editing an annotation; when checked it affects only that annotation (both the translation row on the Sequence page and the translation preview in the editor).
- Removed the global switch that v1.1.9 placed in "Display settings / Sequence page settings", so it no longer affects all annotations.

---

## 1.1.9

### Sequence page · Translation

- Added an "Translate start codon as methionine" checkbox (Settings → Display settings / Sequence page settings panel), off by default.
- When enabled, the first codon of every CDS translation row is always shown as **M**, regardless of whether it is actually ATG, GTG, TTG, ATT, CTG, etc.; when disabled, translation follows the genetic code table literally.

---

## 1.1.8

### Analysis page · Restriction enzyme prices

- Corrected the "per-reaction price" of Thermo FastDigest: FastDigest uses only 1 μL of enzyme per reaction, but it had been calculated at 10 μL/reaction, inflating the per-reaction price of all 176 FastDigest products by 10×.
  - Example: PvuII (FD0634, 400 μL, list price ¥745.00) corrected from `¥18.62/reaction` to `¥1.86/reaction`.
  - Example: BamHI (800 μL, ¥557.00) corrected from `¥6.96/reaction` to `¥0.70/reaction`.
- Other suppliers verified with no changes: NEB / Takara / Thermo all use 10 U/reaction as usual, and YuGong is converted per rxns.

### Sequence page · More menu

- Removed the two greyed-out items "Export as SnapGene (.dna)" and "Export as SnapGene RNA (.rna)": both `.dna` and `.rna` are proprietary binary formats without a writer, so they no longer occupy space in the menu.
- Export items now only keep "Export as GenBank (.gb) file" and "Export as FASTA (.fasta) file".

---

## 1.1.7

### Analysis page · Amino acid chemical structures

- Redrew affected side chains with 120° bond angles:
  - Glutamate: the C=O and C–OH of the carboxyl group were only at 60°, changed to the standard 120°;
  - Phenylalanine / tyrosine: the bond connecting the benzene ring to Cβ corrected from 150° to 120° (the ring is rotated 30° as a whole);
  - Proline: the carboxyl group changed from 96° / 156° to 120° / 120°, extending horizontally to the right;
  - Histidine: the imidazole ring previously almost overlapped the connecting bond, changed to a standard pentagon with a 126° connecting bond;
  - Tryptophan: the indole changed to a fused regular hexagon + regular pentagon, with a 126° connecting bond and 108° / 120° inside the rings.
- Aspartate / glutamate side chains changed to the neutral free form (–OH) instead of being drawn as carboxylate anions.
- Five-membered rings keep 108° interior angles (a geometric limit); all other adjustable bond angles are unified at 120°.

---

## 1.1.6

### Sequence page · Coloring DNA

- Long-press a selection → menu gains "Color DNA": the palette has three rows (both strands / top strand / bottom strand), with 8 colors per row; tapping a swatch colors the selected bases, and the overlay stays open so you can switch colors or color the other strand repeatedly.
- The clear button at the right of each row clears only that row (that strand) within the current range.
- **Reset to uncolored**: clears all coloring of the entire sequence at once, restoring the original appearance immediately regardless of what was colored before; the operation is undoable.
- Coloring shifts along with insertions / deletions / replacements, and undo/redo stay consistent with coloring; coloring is saved with the document inside the app.

### Back button and exit

- The five main pages at the bottom (Files / Sequence / Map / Analysis / Settings) can all be exited directly with the back button, with no jump back to the Sequence page first.
- Exit now requires a double press of the back button: the first press shows "Press back again to exit", and a second press within 2 seconds actually exits.
- Overlays, dialogs, search, secondary pages, and selections are still closed by the back button first; exiting is triggered only after returning to a main page.

### Portrait display

- Fixed landscape misdetection caused by the soft keyboard: when the keyboard appears, the WebView viewport height is squeezed, which used to be detected as landscape (the whole page shrinks 5% on each side, the map control panel moves to the right, and the plasmid displays incorrectly). Orientation is now always determined by the physical screen orientation, and no incorrect layout remains after the keyboard is dismissed.

### Instructions

- Added sections on "Coloring DNA", "Back button and exit", and "Portrait / soft keyboard" to the instructions.

---

## 1.1.5

### Sequence page · More menu (⋮)

- Removed "Open" and "New": both entries exist on the Files page, so the Sequence page no longer duplicates them.
- All export items now consistently carry an "Export as ..." prefix: `Export as GenBank (.gb) file`, `Export as FASTA (.fasta) file`.
- `SnapGene (.dna)` and `SnapGene RNA (.rna)` are greyed out and marked "Not supported yet" (no writer yet).
- "Save" overwrites the original file in the GenePocket directory directly instead of producing a `(1)` copy (since 1.1.4).

### Files page

- Each row in the file list shows the file size (B / KB / MB) on the same row as length, topology, and last opened time.
- The `⋮` details on the right of each file show "File size · Sequence length".
- Files imported by older versions have their size backfilled automatically at app startup, with no need to re-import.

### Settings

- Added "Instructions": built-in full documentation that can be read inside the app (with table-of-contents navigation).
- Added "Changelog": browse historical updates by version, i.e., this document.

### Analysis page · Amino acid codon table

- The chemical structure dialog now includes a **molecular formula** (in the form C₃H₇NO₂, with digits as subscripts), consistent with the neutral free form (NH₂ / COOH) in the structure diagram.

---

## 1.1.4

### Map page

- Default plasmid size in landscape increased by about 15%: top padding is compressed, only one ring of labels is laid out in landscape, and the vertical space is given to the plasmid.
- Re-added zoom in / out buttons (1.25× per step, range 0.5×–5×); in landscape the buttons sit between the plasmid and the control panel.
- Switching between landscape and portrait now resets zoom and pan automatically, fixing "after zooming in landscape and rotating back to portrait, the plasmid is cropped / offset".
- After zooming in landscape, top labels automatically avoid the "Map / Restriction enzymes / Feature table / Primer table" buttons instead of being covered.
- Supports pinch zoom with two fingers, drag panning, and double-tap reset; the view transform and label screen font size behave as before.

### Sequence page · More menu

- Removed "Save as project file" and "Save as GJSON file".
- `SnapGene (.dna)` / `SnapGene RNA (.rna)` are greyed out as "Not supported yet".
- "Save" overwrites the original file in GenePocket instead of adding `(1)`.

---

## 1.1.3

- The 12 bp numbers on the circular map changed from radial (perpendicular to the ring) to tangential (along the ring), flipping upright automatically on the lower half so digits always stand upright.
- The zoom in / out buttons added earlier were removed in this version per acceptance feedback (re-added in 1.1.4).
- The mistakenly changed feature band ends and outside-ring label layout were fully reverted.

---

## 1.1.2

### Sequence page / Linear map

- Primer direction lines now extend naturally along the hypotenuse of the right trapezoid: forward primers to the upper left, reverse primers to the lower right, with the same width and stroke as the hypotenuse and no bump at the junction.
- Wrapped primers, feature bars, and enzyme labels now align their continuation start with the first base of the row (previously they extended into the row's leading whitespace).

### Amino acids

- Corrected the glycine color (aromatic green → aliphatic red) so the seven classification colors are consistent.
- The chemical structures of the 20 natural amino acids are drawn in the ChemDraw ACS Document 1996 style (including chiral wedge bonds).
- Each row of the amino acid codon table gains an "eye" entry that opens a dialog with a large structure image, Chinese and English names, codons, molecular weight, and isoelectric point.

---

## 1.1.1

- Primer table Tm is always shown (designed value preferred; computed from the sequence when missing).
- Primers gain a direction arrow; tapping a primer selects only the single-strand sequence it binds.
- The long-press menu gains "Copy primer (5′→3′)".
- Removed "NEB & Thermo" from the enzyme pool, and removed "Double + single cutter enzymes" from the filter presets (no longer applicable after switching to multi-select).

---

## 1.1.0

- The long-press selection menu offers 6 copy modes and adds a BLAST entry.
- New `⋮` menu items are placed at the top, with a second confirmation for dangerous operations.
- Fixed no response when tapping the `⋮` menu a second time.
- The white selection info card no longer extends beyond the screen edge.

---

## 1.0.9

- Import changed to two-step confirmation to prevent accidental taps.
- In-app recycle bin: deleted files are kept for 10 days, with a red warning when 3 days or fewer remain, and can be restored.
- Added "Reverse entire sequence (reverse complement)", with annotation and primer coordinates reversed in sync.
- Added "Set selected base as position 0" (rotates the origin of circular sequences).
- The cursor now sits in the gaps between bases, making point selection more precise.

---

## 1.0.8

- Live marquee selection: highlights immediately while dragging and shows the result on release.
- A tap only places the cursor and removes the blue ball left after dragging.
- Fixed page padding after switching between landscape and portrait.
- Wrapped amino acids are split to the next row by codon instead of being misaligned as a whole.
- Added `.gbff` import; `*/*` VIEW intents are handled as a fallback so more files can be opened with GenePocket.

---

## 1.0.7

- Restriction site markers on the Sequence page changed to solid polyline cuts.
- Removed the extra line from the feedback email.
- The Settings page name changed to "Pocket Gene".
- Fixed the issue where the first open showed only half a screen.
- Added notes and links for the default open-with settings for `.gb` / `.fasta`.

---

## 1.0.6

- Enzyme library data now prefers official website data, with support for checking updates and restoring built-in data.
- PDF manuals can be viewed in Settings; YuGong Bio manuals can be downloaded and viewed.
- Restriction analysis results can be reviewed a second time.
- ORF prediction gains a confirm button.
- Enzyme name font size and cut marks optimized.
- The file `⋮` shows the real file path.
- The copy menu expanded to 6 modes and gained BLAST.
- Tick alignment with bases, Tm parameter dialog, feedback, and About page.

---

## 1.0.2 – 1.0.5

- Internal fixes and stability polish: import compatibility, file management, landscape/portrait layout, list and dialog details.
- The APK for each version is kept in the delivery directory for rollback installation.

---

## 1.0.1 (polish round)

### Sequence page

- Empty layer compression (enzymes 18 / features 16 / translation 22 / primers 18 / inter-block 6 + thin grey separator lines); the thumbnail no longer shows restriction info; coordinate digits and tick marks are separated into non-overlapping zones.
- Fixed the root cause of zoom cropping (any font size `contentWidth ≤ viewport`); AA chips aligned to half pixels; amino acid letters at 12 px fill the chip.
- Tapping a feature bar selects its range, tapping an AA chip selects its codon, and long-pressing a feature bar opens the editor; single tap on an enzyme name opens the quick card / double tap opens details.

### Map page

- Unified greedy label layout: measured text-to-text intersections 0, leader lines crossing text 0; single ring + thin leader lines with end dots; 12 bp numbers upright outside the ring.
- The enzyme display list supports forcing each enzyme to show / hide individually.

### Editor and search

- Annotation editor redone: amino acids / multi-segment / direction in three sections, a 16-color palette + hex, add/edit/delete qualifiers, and a toggle for showing the sequence on the map.
- Three search modes: DNA IUPAC degenerate codes, amino acids in 6 reading frames, and label search.

### Enzyme library data

- Enzyme library 197 → 361 (NEB + REBASE + Thermo + YuGong Bio).
- Commercial data for enzyme details 25 → 109; values that could not be fetched remain `—` and are not fabricated.
- Settings gains "Enzyme library data": data source URL, manual / weekly / monthly checks, check for updates now, and restore built-in data.

---

## 1.0.0

First public release.

### Added

- **Files**: parsing of GenBank / FASTA / SnapGene `.dna` (read-only); imports are copied into the app's private storage; recent files list (20 entries); rename, delete, share.
- **Sequence page**: multi-line / single-line views, four-color bases, overview bar, coordinates at row start, reading-frame translation.
- **Selection**: tap and horizontal drag selection, handles at both ends, selection info bar (length / Tm / GC), edge auto-scroll.
- **Editing**: insert / replace / delete, 30-step undo and redo, `*` modification marks, restore original file.
- **Search**: highlight all hits, `3 / 17` counter, cyclic navigation, jump-to-coordinate.
- **Map**: circular / linear switching, feature arcs and primer arrows, restriction ticks, label avoidance and `+N` folding, zoom/rotate/pan, tap a feature to jump to the sequence.
- **Restriction analysis**: NEB/REBASE restriction enzymes, single / double digests, common filters, single-site only, site details (cut / overhang / temperature).
- **Primer design**: four parameter groups (length / Tm / GC / product length), candidate scoring, 3′ dimer and hairpin warnings, one-tap write to annotation, one-tap relaxation when no solution exists.
- **Tm / GC**: SantaLucia 1998 + Owczarzy 2004, adjustable parameters.
- **Sequencing alignment**: local k-mer + banded alignment, automatic orientation detection, identity, per-item localization of mismatches / insertions / deletions, map coverage arcs.
- **Export**: GenBank, FASTA (60 / 70 columns), copy sequence, system share.
- **Settings**: three-state theme, Chinese and English, Tm parameters, enzyme library scope, clear data.
- **Platform**: Android 8.0+, Capacitor 8, minSdk 26 / targetSdk 36.

### Visuals and interaction

- Multi-line mode on the Sequence page uses a block layout: in-row restriction site labels, feature bars, forward strand, inter-row ticks, and reverse complement strand aligned column by column.
- Bases are black by default (four-color mode can be toggled).
- Long-pressing a selection pops up an action menu: copy / copy antisense strand / add annotation / add primer / replace / cut / delete.
- Manual primer addition (pasting a sequence evaluates length / Tm / GC live, writes a `primer_bind` annotation, and syncs the map).
- ORF prediction: six-frame scan, thresholds 25/50/100 aa, jump and one-tap annotation.
- Tapping an in-row enzyme name on the Sequence page pops up an enzyme detail card (recognition / cleavage site diagram, overhang, temperature, all sites).
- Primer arrow rendering on the map (`primer_bind` annotations and manual primers).

---

## 1.0.0 revision (sequence / map layout + codon usage table)

Revised per layout review feedback.

### Sequence page

- 9-layer block layout: row number (every 10 bp) / forward strand / ruler / reverse complement strand / red ▲ enzyme names / arrow-shaped colored annotation bars / amino acid translation row (residue numbering) / green primer frames / separator lines.
- Persistent linear overview track at the top: ticks + colored feature arrows + red enzyme names + blue cursor, tap to jump.
- Orange selection highlight covering both strands + blue vertical cursor; nearby floating info bubble: `3418..3451 / 34 bp / GC: 70.6% / Tm: 75.1 °C / Copy`.
- Long-press nearby floating menu (6 items) instead of a bottom drawer.
- Removed the 44 px in-page "multi-line / single-line / edit mode" toolbar.

### Map page

- Circular map rebuilt: double-strand backbone, feature arrows in lanes inside the ring, label ring outside, short restriction tick marks, central `N bp` + topology.
- Supports pinch zoom, drag panning, and double-tap reset.

### Other

- Added a codon usage table (counts CDS annotations only, including RSCU).
- Enzyme library scope changed to "Common / All".
