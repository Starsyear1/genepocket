# GenePocket User Guide

**Version 2.5.2 | Android 8.0+ | Offline-first | Chinese / English**

GenePocket (Pocket Gene) is a plasmid and sequence tool for your phone: open `.gb` / `.fasta` / `.dna` files, view sequences, view maps, find restriction sites, design primers, and compare sequencing results against a reference plasmid. It is designed for the "standing at the bench with a pipette in hand" scenario: one-handed portrait use, large buttons, usable without a network.

---

## Contents

1. [Installation and Data](#1-installation-and-data)
2. [Five-Minute Quick Start](#2-five-minute-quick-start)
3. [Files Page](#3-files-page)
4. [Sequence Page](#4-sequence-page)
5. [Map Page](#5-map-page)
6. [Tools Page](#6-tools-page)
7. [AI Assistant](#7-ai-assistant)
8. [Settings](#8-settings)
9. [Export and Sharing](#9-export-and-sharing)
10. [Back Key and Exit](#10-back-key-and-exit)
11. [FAQ](#11-faq)
12. [Glossary](#12-glossary)

---

## 1. Installation and Data

### 1.1 System Requirements

| Item | Requirement |
|---|---|
| OS | Android 8.0 (API 26) or later |
| Architecture | arm64-v8a / armeabi-v7a / x86_64 (universal build) |
| Storage | About 20 MB of installed size; each file takes space according to its content size (50 MB per-file limit) |

### 1.2 Installation and Upgrade

1. Download the latest `GenePocket-x.y.z.apk` from the releases page and tap to install;
2. On first install you must allow "Install unknown apps" (the normal prompt for a self-signed APK);
3. Installing over an existing version upgrades it, keeping your files and settings; downgrading requires uninstalling first;
4. After that you can get new versions directly in the app under "Settings → Check for updates" (see 1.4).

### 1.3 Where Data Is Stored

- Imported files are **copied** into the app's private storage, so deleting the original file or having a WeChat file expire later does not affect use.
- You can also put files into `Download/GenePocket` (real files): after import, the real path is visible in the files page `⋮`, and saving overwrites that file.
- Saved calculator reactions, selections and calculation records live in the app's persistent directory `Android/data/cn.genepocket.app/files/`: system cache cleaning, app updates and killing the app from recents do not remove them; they are only deleted when the app is uninstalled or its data is cleared. Data from the old `cache/` directory is migrated automatically on first launch.
- Uninstalling the app deletes all data; export or share important plasmids as a backup first.

### 1.4 Check for Updates

- **Automatic check**: each time you enter the app, one silent query runs in the background. When a new version is found, only a red dot appears on the top-right corner of the bottom "Settings" icon, without interrupting what you are doing; a failed check shows nothing.
- **Manual check**: Settings → Help & About → Check for updates. If you are already up to date, the current version is shown; if the check fails, a network problem message is shown with a one-tap link to GitHub Releases.
- **Release notes**: the dialog lists all release notes in ascending version order, covering "everything after the current version up to and including the latest version". For example, going from 2.3.0 to 2.5.2 lists the release notes of 2.3.1, 2.3.2 ... 2.5.2 all at once.
- **Download**: tapping "Download APK" prefers the direct APK link of the latest version; if that version has no APK asset, it falls back to the Release page.
- **Data and fallback source**: update checks only read the public GitHub Release API; when GitHub is unavailable, it automatically switches to `update.json` on jsDelivr. No local files or sequences are ever sent.

---

## 2. Five-Minute Quick Start

1. **Files page → Import sequence**, choose a `.gb` / `.fasta` / `.dna` file;
2. Tap the file to open it and enter the **Sequence page**: see bases, feature bars, restriction sites and translation;
3. Switch to the **Map page**: the circular map shows the whole picture, pinch with two fingers to zoom (the buttons on the right rotate clockwise / counterclockwise and restore the default view);
4. Switch to the **Tools page**: restriction analysis, primer design, sequencing alignment, multiple sequence alignment, ORF prediction;
5. Top-right `⋮`: save, export GenBank / FASTA / PDF / PPT, edit, add annotations.

---

## 3. Files Page

### 3.1 How to Import

1. **Import in the app (most common)**: Files page → "Import sequence" → system file picker.
2. **Open with another app**: tap an attachment in WeChat / QQ / email → "Open with another app" → GenePocket.
3. **Share to GenePocket**: in another app choose "Share" → GenePocket.
4. **Auto-detect existing files**: after you put sequence files directly into `Download/GenePocket` (or a subfolder), entering the files page reads and registers them as imported automatically, with no manual import needed.

> When importing via "Open with / Share", a copy of the file is placed in `Download/GenePocket`; as long as the original file is not in that directory, you are asked "Keep the source file?" after import (you are asked first even if Download permission has not been granted yet). When you use "Import sequence" and choose "Save only inside the app" in the second step, you are **not** asked, and the file in its original location stays as it is (a copy is kept inside the app). After choosing "Delete source file", the file in its original location is cleaned up in the following order:
> - It first uses the source file's real path to **locate and delete it exactly** within authorized directories (`Download/Weixin`, `Download/WeChat`, etc. can be deleted directly, without relying on file name or size);
> - If only `GenePocket` is authorized, it re-prompts you to choose `Download`: pick the `Download` folder itself, not inside `GenePocket`;
> - If the source file is in an app's private directory (such as `Android/data/...`) or genuinely cannot be located, it clearly says "Please delete manually" instead of pretending success; multiple files with the same name are never deleted indiscriminately.

> The files page stays in real-time sync with `Download/GenePocket`: entering the files page (or switching folders) re-reads the disk, newly added sequences on disk are registered automatically, deleted files and empty folders are removed from the list, and missing folders are recreated to match the disk structure.

> Auto-detection requires read permission for the root of `Download`. After a fresh or over-the-top install, the app checks once on first launch and shows a permission dialog if it has not been granted; choose "Grant permission". If you chose "Later" at that time, importing on the files page and choosing to save to `Download/GenePocket` later also triggers the permission flow once, and auto-detection takes effect as soon as it is granted. Everything is read locally on the device and never uploaded.

> Android cannot filter `content://` URIs by extension, so GenePocket may appear in the "Open with" list for any file; imports are validated by both extension and file header, and unsupported formats are reported explicitly.

### 3.2 Supported Formats

| Format | Read | Notes |
|---|---|---|
| GenBank `.gb` / `.gbk` / `.gbff` / `.genbank` | ✅ | Sequence, topology, all FEATURES (including `complement` / `join`), colors, annotations |
| FASTA `.fa` / `.fasta` / `.fna` / `.fas` | ✅ | Line breaks and digits are ignored automatically; multiple records open a picker (searchable above 50 records) |
| SnapGene `.dna` | ✅ (read-only) | Reads sequence, topology, annotations, primers and notes; **cannot write `.dna`**, export GenBank instead when needed |
| Other | ❌ | Explicitly reported as unsupported |

> In GenBank only the `primer` key is imported as a **primer** (ApE convention); all other keys such as `primer_bind` are treated as **annotation labels** and never create primers. Primer sequences are taken from `/sequence` or `/note="sequence: ..."` when available, and otherwise reconstructed from the genome slice.

### 3.3 File List

- The home view shows a "View all files" entry and the 20 most recently opened files; tap "View all files" to browse the folders under `Download/GenePocket`. The breadcrumb reads "Home > GenePocket > folder", and tapping "Home" returns to the recent list.
- File rows show only the name, length, topology (circular / linear) and last opened time; file size and real path moved into the `⋮` sheet.
- The home view has no top-right buttons; refresh, sort, search and add appear after you enter "View all files".
- The "Sort" button at top right sorts by **name, type (extension), modified time or size**; tapping the same field again flips between ascending and descending (name and type default to A→Z, modified time to newest first and size to largest first); the active field is checked and shows ↑ / ↓, and the choice is remembered for next time. Folders always stay on top, sorted by name.
- There is no file count limit: imported files and files in `Download/GenePocket` are all kept and never auto-evicted; they are only removed when you uninstall the app or delete them yourself.
- The "Refresh" button at top right re-scans `Download/GenePocket` immediately; entering the files page or returning from the background also triggers a re-scan.
- The list matches your phone's file manager in real time: files deleted on disk disappear at once; renaming / moving on disk updates the name and location in the app; new sequence files on disk are registered under their exact disk names without `(2)` suffixes; each file is listed only once.
- `⋮` on the right of a file: Open / Copy / Cut (move) / Rename / Share / Import into GenePocket / Delete; files in the recent list also get "Open containing folder". The top of the sheet shows the real location, the containing folder, and **file size and sequence length**. Deleting first moves the item to the recycle bin, from which it can be restored within 10 days under "Settings → Recycle Bin".
- **Long-press any file** (about 0.5 s) to enter multi-select mode: tap other files to add them to the selection, and the top toolbar offers **batch copy / cut / delete**; share is not part of batch actions, so you still share files one by one from each file's `⋮` menu. After copying or cutting, enter the target folder and tap "Paste" at the bottom to place them all. Tap the × at top left or press the phone's back key to exit multi-select (the back key only exits multi-select and does not exit the app).
- The multi-select toolbar avoids the phone's status bar / notification bar, so the buttons are always tappable.
- Deleted files and folders go to the **Recycle Bin** and are kept for 10 days; they can be restored under "Settings → Recycle Bin". You can open a folder in the recycle bin to inspect its contents, and restoring returns it to its original level and folder.
- When a real file in `Download/GenePocket` is deleted, it is **moved into the app's dedicated directory** `Android/data/cn.genpocket.app/files/trash/<date>/<time>-<number>/<file name>`: the source directory no longer keeps the old file, so updating a file with the same name next time will not conflict; each deletion gets its own subdirectory, so files with the same name in the recycle bin never overwrite each other. On permanent deletion or automatic cleanup after 10 days, the in-app copy and the empty subdirectory are deleted together.

### 3.4 Duplicate Names and Deduplication

Importing a file whose name exists but whose content differs never overwrites it; the app renames it to `filename(2).gb`, `filename(3).gb`, and so on; to overwrite, use `⋮ → Save` on the sequence page.
Importing the same file again (same name and identical sequence) no longer creates a copy: the existing entry is reused. After upgrading to 2.6.0, the first launch merges legacy duplicates with the same name and sequence, keeping only the newest record; the recent list is deduplicated the same way, so the same file no longer appears three times.
If the file is already in `Download/GenePocket` when imported, its real path is registered directly with no extra copy; if the destination already has a file with the same name and identical content, that file is reused as well, with no redundant `(2)` copy.
Entering the files page also scans `Download/GenePocket` automatically: **however many sequence files are on disk, that many rows appear in the files page** (including copies such as `filename (2).gb`); only contents are read and bound to the real path, without copying or rewriting disk files. Entries whose real path is already registered are skipped and never imported twice.
After you delete a file in the system file manager, re-entering the files page (or bringing the app back to the foreground) automatically removes the corresponding record, keeping the list exactly consistent with the disk.
After upgrading the app, **just open the old file directly**: the app automatically recalculates annotations from the original file saved at import time using the new parsing rules (for example circular origin-spanning ranges `90..10`, `10503..2`), with no need to delete and re-import; manually edited files keep your changes and are never overwritten.

---

## 4. Sequence Page

- The **history button** to the left of the search icon in the top bar shows all modification records for this sequence (unlimited entries, including time and operation type). Records are written automatically to a cache file, so they can be recovered after switching files, going to the background, or quitting and reopening the sequence; tapping "Revert" on any entry returns to the state right after that modification, and you can also revert to the starting point of the records in one tap. Reverting itself can still be undone / redone.
- "More → Save" overwrites the original file in GenePocket with the current editing result and clears all modification records for that file, with a second confirmation first; if you only want to keep the result as a new project, use "Export as GenBank / FASTA" instead.

### 4.1 View

- The top has a persistent **linear overview track**: ruler + colored feature arrows + red enzyme names + blue cursor; tap to jump.
- **Multi-line (default)**: a block layout, from top to bottom: in-line restriction site labels, feature bars, forward strand, ruler, reverse complement strand, amino acid translation row, primer boxes.
- **Single-line**: the whole sequence on one line, good for quick scanning.
- Bases are black by default; in display settings you can switch to four colors (A green / T red / G amber / C blue).
- **Base case**: imported `.gb` / `.fasta` files keep the original case from the file and are no longer converted to lowercase automatically. To the left of the history button in the top bar is an "Aa" button, offering **all bases uppercase / all bases lowercase / follow original file**; when the "Aa" panel is collapsed, the button shows the current mode. Copy, export and "Save" overwriting the original file all follow the case actually displayed in the current view (copying / saving in the lowercase view produces lowercase).
- Amino acid translation row: by default it is a direct translation using the genetic code table; after you check "Show amino acids" in "Add / Edit Annotation", an additional option "Always translate the first codon as M" appears. When checked, that annotation's first codon is always displayed as **M** (the same applies to non-ATG starts such as GTG / TTG / ATT / CTG), and it affects only that one annotation.
- A negative-strand CDS is translated in frame after taking the complementary bases (so no reversed amino acids appear); an origin-spanning CDS (such as aadA in pCDFDuet) is translated continuously in frame; the feature bar and label appear both at the end and at the start of the sequence.
- Tap an in-line enzyme name → enzyme detail card (recognition sequence, cut position, overhang, temperature, all sites of this sequence).
- The "Activity per Buffer" section of the enzyme detail card shows only buffer names and activity percentages; salt concentration and 1× recipe appear only for buffers with a published recipe (the recipe is shown line by line, separated by commas), and tapping an unpublished recipe does nothing. If that supplier's buffer is not covered, it shows "—" and NEB buffers are never substituted.
- The manual section of the enzyme detail card is shown by current supplier + product form: "Download manual" before downloading, and "View manual" after downloading. One product form maps to exactly one product page / one PDF link, and the links and manuals of HF, standard, LightNing, ADCF and other forms are never mixed.
- Besides manually shown enzymes, the in-line restriction labels prioritize enzymes in the current viewport by **lowest price per single reaction** (up to 24, with site order as a tiebreaker at the same price): in site-dense regions such as the MCS, cheaper and more common enzymes such as BamHI / EcoRI / HindIII appear first, and more expensive enzymes give way.

### 4.2 Selection and Tm / GC

- Tap once to select 1 base; drag horizontally to select a range; the blue dividers at both ends can be fine-tuned (press anywhere on the blue line to drag, including beside a base).
- While dragging out a selection, you can move your finger up and down freely: when the finger is in the **middle** of the sequence view the list does not scroll, and the selection simply extends to the base under your finger (moving up retracts the start, moving down extends the end).
- When you need to page, move your finger to the **top / bottom edge hot zone of the sequence view (about 1/5 of the screen, 80–144 px high)**: the list scrolls immediately with your finger and keeps scrolling while you stay in the hot zone, faster the closer you are to the edge; returning to the middle stops it immediately, and the selection endpoint snaps back to the base under your finger.
- Once a range is selected (by tapping a label, tapping a primer, or dragging, all count), **press on the selection and drag straight up or down** to extend it: drag down to extend the end, drag up to extend the start, and you can select all the way to primers in rows below without scrolling first and selecting again.
- On release an info bubble pops up near the selection: coordinate range, length, Tm, GC, with options to copy or continue.
- Long-press the selection to open a menu: Copy primer (5′→3′, only when the selection is exactly one primer), Copy sequence (6 formats), BLAST search (NCBI / CNCB), Add annotation, Add primer, Save as selection N (counts the bases automatically for the ligation calculator), Replace bases, Insert bases, Change case (all uppercase / all lowercase, only the selected range, undoable), Color DNA, Delete bases.
- Case of inserted / replaced / pasted bases: uppercase view → uppercase; lowercase view → lowercase; follow original file → follow the case of the existing bases near the insertion point.
- **Long-press a primer box in the primers** (about 0.5 s) → opens the primer table directly at that primer's details: view Tm / GC / sequence and "Delete primer", consistent with the primer table on the map page.
- Default Tm conditions are primer concentration 0.5 µM, Na⁺ 50 mM, Mg²⁺ 2 mM, dNTP 0.2 mM (a common system based on 2× Master Mix used at 1×, such as Vazyme), and can be changed to your actual recipe under "Settings → Tm calculation parameters".

### 4.3 Coloring DNA

1. Select a range on the sequence (you can color both strands, the top strand, or just bases on one strand);
2. Long-press → choose "Color DNA" in the menu to bring up the palette;
3. The palette has three rows: **both strands / top strand / bottom strand**, each with 8 colors; tap a swatch to color the selected range. A top-strand color is drawn only on the forward strand, a bottom-strand color only on the reverse complement strand, and both-strands colors both at once;
4. The palette does not close automatically, so you can keep changing colors or color the other strand; close it with the button at top right;
5. The **clear icon** on the right of each row clears only that row's (that strand's) color in the current range;
6. **Reset to no color**: clears all coloring across the whole sequence in one tap, restoring the original look no matter what was colored before. This action can be undone (`⋮ → Undo`).

Notes:

- Coloring is stored per range and shifts along with insertions / deletions / substitutions; undo, redo and coloring stay consistent.
- Coloring is stored in the in-app document and is still there next time you open it; exported `.gb` / `.fasta` files contain only sequence and annotations, not coloring.
- Colors are shown as text color plus a light background and remain readable in both light and dark themes.

### 4.4 More Menu (⋮)

- **Save**: overwrites the original file using the case actually displayed in the current view; without a real file it saves only to the app library.
- **Export as GenBank (.gb) file** / **Export as FASTA (.fasta) file** / **Export as PDF (Letter portrait)** / **Export as PPT (16:9 widescreen)**.
- Both PDF and PPT use a fixed layout (107 bases per line) and are unaffected by the phone's current view, font size, or orientation; the layer order of each block matches the sequence page (ruler → forward primer → forward strand → reverse strand → reverse primer → red enzyme names → annotation bars → ORF → translation), the color scheme follows the sequence page (brand-blue header, red enzyme names, annotation arrow bars, amino acid class colors), PDF uses US Letter (612×792 pt) and PPT uses 16:9 (13.333×7.5 in), and the body text of both is real, editable and searchable text.
- The file group of the more menu keeps "Save" and GenBank / FASTA / PDF / PPT; `.dna` / `.rna` have no writer and have been removed from the menu.
- When the menu content is long, just scroll up and down inside the menu content area to see groups further down such as "Annotations".
- Edit: reverse the whole sequence (reverse complement), set the selected base as position 0, undo, redo, cut, copy forward strand / reverse strand, paste, delete, select all.
- Annotations: add primer, add annotation, auto-annotate the whole sequence. "Auto-annotate whole sequence" first scans the built-in / custom tag library and lists candidate elements in a dialog; writing annotations happens only after you check the items. The add annotation / add primer sheets both include a 15-color picker and hex input, and a new entry gets a random color by default (editing an existing entry keeps its original color).

### 4.5 Search

- Magnifier in the top bar → supports A/T/G/C and degenerate bases (such as `GCN`), case-insensitive.
- Pasting any form of "Copied sequence" finds a match: DNA / RNA (U is treated as T automatically), forward / reverse (the reverse complement strand is searched automatically as well), and spaces, digits and quotes are cleaned up automatically; pasting an amino acid sequence (including `*`) switches to "Amino acid" mode automatically.
- Fragments hit on the reverse strand are read right to left, matching the query sequence.
- All hits are highlighted, with a `3 / 17` counter on the right and up / down arrows to cycle through them.
- The search box takes a full row: mode (DNA / AA / label), mismatch count, hit count and up / down navigation sit on the line above, leaving the input area wider.
- Enter the allowed number of mismatches directly at "Mismatch" (any non-negative integer, 0 = exact match): a substitution, a deletion (the sequence has extra bases) and an insertion (the query has extra bases) each count as 1; deletions / insertions are located at the best position.
- The direction button to the right of "Mismatch" selects which strand to search: **search both directions** (default) / **forward only** / **reverse only**; this works in both DNA and amino acid modes.
- Select a sequence range before opening search: the input hint becomes the selection coordinates (such as `101~200`), meaning the search is limited to that range; highlighting, counting and navigation still use whole-sequence coordinates.
- Mismatched bases in near hits are marked with a **light-red background + dark-red text**; deletions / insertions are reported at the bottom with positions and counts.

### 4.6 Adding, Editing and Deleting Annotations

- **Add annotation**: long-press a selection → "Add annotation", or `⋮ → Annotations → Add annotation`. The sheet lets you set name, type, category, start / end (1-based, cross-origin supported, e.g. `10503..2`), strand, color (15-color palette or hex), qualifiers and "Show amino acids".
- **Edit**: tap a feature bar to select it, then tap "Edit" in the info bar; or long-press the annotation for about 0.5 s on the sequence page or in the circular / linear map to open the same editor. A normal tap only selects it and never opens the editor by mistake.
- **Delete**: use "Delete" at the bottom of the editor, or check items in the map annotation table to delete in bulk. Both editing and deletion can be undone.
- **Segmented annotations**: "+ Add segment" lets one annotation hold several start / end pairs, useful for split CDSs or intron-spanning genes; length, translation and sequence extraction use the actual bases of each segment.
- **Auto annotation**: `⋮ → Annotations → Auto-annotate whole sequence` or "Auto annotate" on the map annotation table lists candidates by category, all unchecked by default, with select all / none / invert; existing annotations with the same name or same region and type are skipped, and the whole batch can be undone.
- **Undo / Redo**: `⋮ → Undo / Redo` covers adding, editing, deleting, coloring, sequence editing and auto annotation.

### 4.7 Primers

- Add a primer: long-press a selection → "Add primer", or `⋮ → Annotations → Add primer`; enter name, binding position (1-based start / end), strand and color. Length / Tm / GC are calculated automatically.
- Tap a primer box or long-press it for about 0.5 s to open primer details: view Tm / GC / sequence, run a mismatch check, edit or delete.
- Legacy paired `primer_bind` annotations are updated together when a primer is edited or deleted; manually added primers also appear in the map primer table and in Settings → Primer Library.
- Primer details now include "Secondary structure": `Min ΔG Homodimer` and `Min ΔG Monomer` (hairpin), calculated at that primer's Tm temperature, taking the lowest ΔG when several structures exist; tap `All Structures` to page through every structure (gray backbone, light red / light blue bases, light purple hydrogen bonds; switch with the arrow buttons or by swiping).
- When exactly two primers are checked in the map primer table, a `Heterodimer Min ΔG` row with "View structures" appears above the table, paging through all binding modes of that pair.
- When primers overlap, only the actual primer bar, primer name or annotation bar responds to taps — whichever you tap is selected.

---

## 5. Map Page

### 5.1 Circular / Linear

- The bottom item of the bottom control panel: "Switch to linear display / Switch to circular display".
- **Circular**: restriction tick marks on the outer ring, then primer arcs, feature lanes and the double-strand backbone inward; the center shows length and topology.
- **Linear**: a coordinate ruler at the top, with restriction sites, feature lanes, the sequence axis and primer rows below it.

### 5.2 Zoom and Gestures

- Pinch to zoom (0.5×–12×), drag with one finger to pan, double-tap to reset.
- **Tap a position**: a light tap on the DNA double ring (the two black circles) of the circular map pops up a position cursor — a dot on the ring plus a short radial line, with the base number of the tapped position in the center; a light tap on the DNA axis below the labels of the linear map likewise shows the cursor and base number.
- **Long-press to edit an annotation**: long-press (about 0.5 s) an outside annotation label or an inside annotation band of the circular map, or an annotation bar of the linear map, to open the "Edit annotation" sheet directly; it uses the same editor as long-pressing an annotation on the sequence page, where you can change name, position, strand direction, color and more. A normal tap still selects; moving the finger or pinching cancels the long-press, so the editor never opens by accident.
- **Long-press to select a range**: hold on the DNA double ring / linear axis for about 0.5 s to start a selection (a blue arc band appears outside the ring / a blue range bar appears on the axis); drag to choose the sequence range. After releasing in both circular and linear modes you stay on the map with the blue selection kept; when you later switch to the sequence page manually, it scrolls to that segment and highlights it automatically. If you long-press without dragging, only the position cursor is kept; the map page disables native text selection, so annotation names, ticks or button text are never selected by mistake.
- Tapping an empty area of the map (a spot with no feature, primer, or DNA ring / axis) deselects the current annotation and also clears the overlay highlight left by "Locate on map" from sequencing alignment.
- Circular map coordinate ticks match the linear ones, rounded to integer steps of 1 / 2 / 2.5 / 5 × 10ⁿ (such as 500 / 250 / 100), so evenly divided numbers like 394 no longer appear; when zoomed in, the same rule automatically densifies them.
- Three circular buttons on the right of the circular map: **Restore default view**, **Rotate clockwise**, **Rotate counterclockwise**. A tap rotates 5°; holding for 360 ms rotates continuously every 70 ms until you release; while rotating, text always stays upright and the center of rotation is always the center of the plasmid ring.
- Zooming in does more than enlarge the view: the base ticks on the ring densify step by step (12 → 24 → 36 → 48) and their numbers sit close to the tick marks, feature blocks and all lines get proportionally thinner (about 11 px thick, close to the 9 px names inside the bands), labels sit outside the ring, names that fit are written directly inside the blocks, and previously collapsed `+N` labels expand automatically as you zoom in.
- "Restore default view" returns to the default size and angle, and the default size is the same in portrait and landscape; once a primer name's arc is long enough when zoomed in, it is written directly into the primer band instead of being drawn outside the ring.
- The maximum zoom of the linear view depends on sequence length: it zooms in until a single base is about 10 px wide, and the ticks refine step by step down to 1 bp, so long plasmids and short fragments each get a suitable zoom limit.
- After zooming the linear view, a horizontal slider appears above the control panel: drag it to pan quickly across the whole sequence; tap anywhere on the track to jump the view straight there.
- In the linear view, tapping a feature bar or primer label zooms in one step centered on it (2×, or only centers if already at the maximum); subsequent pinch zoom always anchors on the view center, so that label stays in the middle of the view; short labels (such as a His-tag of a dozen bp) can still be tapped at low zoom.
- In the linear view with a short viewport such as landscape, if the feature and primer rows do not fit, drag the map up and down to view the occluded parts.
- In the linear view, the two "rotate" buttons of the bottom panel automatically become **← / →** pan buttons: a tap pans one step, and holding pans continuously.
- Switching orientation resets the view automatically, preventing the plasmid from being cropped after rotating while zoomed in.
- After tapping a feature / primer, the info bar sits at the bottom in portrait and floats at the bottom-left of the map in landscape, so the map is never compressed.
- The circular arrow button at the bottom = reset the view.

### 5.3 Layers and Restriction Display

- Three pills at the top: restriction enzymes / annotation table / primer table.
- A single-row control bar at the bottom: pan left / right (linear) or rotate (circular), reset, switch topology, download. In landscape the control bar becomes a single column on the right: four circular buttons (rotate / pan, reset, download) stacked vertically, with an "icon + switch" button at the bottom; the linear map automatically leaves room on the right with a fade transition, so the end of the sequence is never covered by the panel; in portrait the bottom row layout remains. The previous four layer toggles (labels / features / primers / restriction) have been removed, and everything is shown by default. The enzyme pool and filter preset are set together on the top "Restriction enzymes" page, and the map page no longer offers a separate enzyme selection dropdown.
- Tapping "Export" offers four formats, all of which are the **default view with zoom reset** (unaffected by the current zoom / pan / rotation) and strictly follow the on-screen display state: with "Show on map" turned off there are no restriction tick marks or enzyme names on the ring, and hidden annotations / primers and collapsed labels that do not fit are exported exactly as they appear on screen.
  - **PNG**: bitmap, exported to the outer bounds of the default view content.
  - **PDF**: A4 portrait (595×842 pt), with the map fixed in the upper part of the page and white space below; tapping opens the system print panel (paper already locked to A4, no margins, color), and choosing "Save as PDF" produces the file. All lines and text are vector, output by the system WebView print pipeline using the same layout engine as the screen, so it stays sharp when zoomed.
  - **PPT**: 16:9 widescreen (13.333×7.5 in); the map consists of native vector shapes (circles, arcs, bands, arrows, ticks) and the text is real, editable text (Arial), not an image; the 16:9 layout matches the pET-28a template.
  - **SVG**: packaged into a `.zip` for sending (phones and WeChat can forward it directly, and unzipping yields the `.svg`); curved text has been split into per-character text, and it displays in Office / WPS / system image viewers.
- Landscape / full-screen: the app reads the system navigation bar and punch-hole safe area, so the top bar, top pills, bottom tabs, map control bar and overlays never overlap the system navigation area; in landscape at least 20 px is kept on each side (more if the safe area is wider).
- Golden Gate: 9 common type IIS enzymes are marked by default (BbsI, BfuAI, BsaI, BsmBI, BspQI, BtgZI, Esp3I, PaqCI, SapI). In Settings → Enzyme library data management, open any type IIS enzyme and use the "Golden Gate" button on the title row to mark / unmark it; the button is not shown for non-IIS enzymes. Once the Golden Gate filter is checked, the list follows these marks, and "Restore defaults" returns to the built-in 9.
- The annotation table / primer table title shows "N displayed on map / total": only items actually drawn on the map are counted (rows switched off individually, or features hidden on the sequence page, are not counted); when searching, "N currently filtered" is shown as well.
- "Auto-annotate" on the right of the annotation table: scans the sequence for common elements and lists candidates in a dialog grouped by resistance gene / tag protein / origin of replication / promoter / terminator / operator / gene editing, all unchecked by default, with select all / select none / invert selection, written in one go after you check them; existing annotations with the same name or the same type in the same region are skipped automatically. Gene-type labels are matched by amino acids (synonymous codons, non-ATG starts and any stop codon all match, while the amino acids in between must match exactly), and all others are matched by exact DNA.
- The enzyme pool and filter criteria apply together: only enzymes in "enzyme pool ∩ filter" are drawn on the ring (with "Manual display" enabled, the checked items in the display list take precedence instead).
- "More → Restriction display settings": checking "All" in the current enzyme pool = all endonucleases, checking "Common enzymes" = only the enzymes marked with a star; both are whole-pool modes, and the other pool options are grayed out once one is checked. The "Import CSV / Export CSV" to the right of "Common enzymes (N)" lets you maintain the list directly in Excel: the file has one enzyme name per line, importing replaces the current common enzyme list entirely, and names not in the enzyme library are ignored with a notice. When "All enzymes" is checked in the filter preset the other options are grayed out; neither place offers select all / select none any more. Checking "Golden Gate" shows only marked type IIS enzymes: the default set contains the 9 common enzymes BbsI, BfuAI, BsaI, BsmBI, BspQI, BtgZI, Esp3I, PaqCI and SapI; mark other IIS enzymes in "Settings → Enzyme library data management → enzyme details", and use "Restore defaults" on the filter row to return to the built-in 9; after checking the price preset you can enter a per-reaction price cap below (any number greater than 0, default 20 CNY, decimals supported); price is an additional condition and applies together with presets such as single / double cut sites, and enzymes without price data never pass the price filter. Prices per brand only count the suppliers checked in the current enzyme pool; unchecked brands are neither shown nor counted for the lowest price.
- The enzyme display list lists only enzymes matched by "enzyme pool ∩ filter preset" (non-matching ones simply do not appear; for example, NEB + all enzymes lists only NEB enzymes): in automatic mode the check states follow these two sections and cannot be changed (grayed out); enabling "Manual display" removes the graying and lets you check them one by one.
- "Show on map / Show on sequence" are only two independent switches; there is no longer a show-all / hide-all, and the total number of restriction sites for the currently checked enzymes is shown to the right of the title.
- Labels that do not fit collapse into a `+N` badge; tap it to view the list.

### 5.4 Jumping from Map to Sequence

Tap a feature or primer → an info bar appears at the bottom → "View sequence" jumps to the sequence page and highlights the corresponding range. "View in sequence" in the details of the annotation table and primer table also jumps to the corresponding position, repositioning after the real row width has been measured so the target is always inside the current viewport. A range selected by long-press on the map is also recorded as a highlight, and switching to the sequence page manually locates it automatically.

- When a primer is selected, the info bar also shows "Details" and "Delete": Details opens the primer table (Tm / GC / sequence), and Delete removes the primer (legacy `primer_bind` annotations generated in pairs by older versions are cleaned up too), which can be restored with undo.
- Tapping any primer in the primer table also shows its info, and "Delete primer" is available at the bottom of its details.
- Primer table → primer details now includes "Mismatch check": shows the minimum number of mismatched bases against other sites (its own binding site is excluded, and a deletion / insertion each count as 1); tapping "View mismatch positions" jumps to the most similar site and marks the mismatched bases with a light-red background.
- "Edit primer" at the bottom of primer details lets you change the name, binding position (1-based start and end), strand direction and color; length / Tm / GC are computed automatically from the sequence and are read-only. Saving can be undone, and the `primer_bind` annotations generated in pairs by older versions are updated accordingly.
- Primer colors stay consistent across the primer table, the linear / circular maps and the sequence page, all using the primer's own color; a new primer gets a random color by default, and you can also pick one from the 15-color palette or enter a hex value.
- The primer table supports batch management by checking, just like the annotation table: each row has a checkbox, with select all / deselect all, a count of selected items, and batch delete (submitted once and undoable as a whole); the primer table also has "Copy selected", which copies "name + sequence" one per line (tab-separated) for direct pasting into Excel.
- Origin-spanning features (such as the circular `10503..2`) show their range as `10,503–2`, with length calculated from the actual number of bases.

---

## 6. Tools Page

Tools are grouped by whether they depend on the currently open sequence, with sequence analysis first and general tools below:

- **Sequence analysis** (requires a currently open sequence): online deep annotation (pLannotate), restriction analysis, sequencing alignment, ORF prediction, methylation site prediction, codon usage frequency table.
- **General tools**: primer design, multiple sequence alignment, amino acid code table, ligation calculator, restriction digest calculator, DpnI amount calculator.

Card descriptions:

| Feature | Description |
|---|---|
| Restriction analysis | Single-enzyme fragment table, site details; long-press to view a digest reaction, manage multi-select; reaction records can be saved |
| Primer design | Paste the sequence to amplify (or leave empty to use the current document / selection) → set length / Tm / GC% (GC supports 0–100) → choose "Amplify full length" or "Internal fixed-length fragment" (product length at least 40 bp, at most the full length of the sequence to amplify) → design; candidates strictly satisfy the three parameters, with the 3′ end preferentially ending in C/G (relaxed only when no candidate is available), and a one-tap relax option when there are no results; each candidate shows the minimum number of mismatches against other sites (`F n / R n`, a deletion / insertion each count as 1), and tapping "View mismatch positions" jumps there and marks the mismatched bases with a light-red background; results can be named and saved to history, and "name + sequence" copying can be pasted straight into Excel |
| Sequencing alignment | Local k-mer + banded alignment, with both strands computed and the better one chosen, automatic direction detection, identity, and localization of mismatches / insertions / deletions; supports multiple FASTA / AB1 files, with results shown vertically one-to-one (template → chromatogram → read → quality bar), and the template ruler numbered every 10 bp; the session and history are isolated by the currently open file, and one alignment (which may include several sequencing files) is stored as one history record, which can be opened or deleted from the top right |
| Multiple sequence alignment | Supports nucleic acid or protein FASTA and detects the sequence type automatically (short peptides can be set manually to nucleic acid / protein); nucleic acid templates are also checked on both strands with the better one chosen, and protein templates are aligned with BLOSUM62; all sequences are aligned to the same template, with a side-by-side aligned view and a difference window; one alignment (including all sequences in this run) is stored as one history record that does not change with the opened file, and can be opened or deleted from the top right |
| ORF prediction | Six-frame scanning, thresholds 25 / 50 / 100 aa, jump-to and one-tap annotation; circular sequences are scanned as a doubled sequence so origin-spanning ORFs do not falsely report a "missing stop codon at the end" |
| Codon usage frequency table | Counts only codons in CDS annotations and RSCU; "Export" offers CSV or Excel (.xlsx) |
| Amino acid code table | Single-letter / three-letter / codon / molecular formula / molecular weight / isoelectric point / CAS number; search by name, abbreviation, codon, category, CAS, formula or numerical value, and tapping a result opens details and the chemical structure for the whole row |
| Online deep annotation (pLannotate) | Export the current file as FASTA → upload and run it on the pLannotate website → paste its download link (starting with data:) to import, or choose a CSV file; coordinates and sequence are verified automatically before import, the preview shows only percent match length, and entries below 100% show their actual match percentage |
| Ligation calculator | Gibson / T4 DNA ligase: computes the volume of vector + each fragment by molar ratio |
| Restriction digest calculator | Computes 10× Buffer, each enzyme volume and water top-up from template amount, total volume and enzyme amounts, and warns about glycerol risk |
| DpnI amount calculator | Computes the µL to add from template concentration / volume and enzyme-to-DNA ratio, or directly in µL/µg |
| Methylation site prediction | dam / dcm / EcoBI / EcoKI / CpG multi-select (CpG is mutually exclusive with the first three); lists sites in this series, and can bold them in the sequence and mark them on the linear map |

### 6.1 Restriction Analysis

- **428** endonucleases are currently built in (including homing endonucleases), with data from REBASE and supplier catalogs; a few names (such as old names containing α, or the Type III EcoP15I) lack reliable cut-site data and are not included. If needed, fill in a remote data source under "Settings → Molecular Biology → Enzyme library data management" in `{ version, enzymes[] }` format to add them manually.
- Everything is shown per single enzyme: the list is sorted by site count, and enzymes with 0 sites can be hidden; typing a pure number (such as `2`) in the search box filters by site count, consistent with the "restriction display" search.
- Each enzyme shows two lines of cut sites, always left-aligned: the top strand 5′→3′ uses ↓ and the bottom strand 3′→5′ uses ↑ (such as EcoRI `G↓AATTC` / `CTTAA↑G`); for IIS enzymes the cuts lie outside the recognition sequence and are padded with N, with more than 4 consecutive N written as `N(n)` (such as BsaI `GGTCTCN↓NNNN` / `CCAGAGN(5)↑`).
- To the right of each line is the lowest price per single reaction for each supplier (NEB / Thermo / Takara / Yugong), ordered from low to high; brands without price data are not shown.
- Tap an enzyme to view site details; **long-press** an enzyme in the list (about 0.5 s) to open the digest reaction table directly: start / end / length; a double digest has one more column, "cut site" (left enzyme 5′/3′ → right enzyme 5′/3′), without horizontal overflow on narrow screens.
- "Manage" at the bottom right of the search box enters multi-select; check several enzymes and tap "View digest reaction" to get the fragment table of the combined digest.
- The arrow at the right of each reaction table row jumps to the sequence module and selects that fragment; enzymes taking part in the reaction are force-shown even if hidden by "restriction display", with their names in bold (restored after leaving that selection).
- "Save record" at the bottom of the reaction table stores the current enzyme combination with this sequence; the history icon at the top right of the top bar (blue when records exist) opens it at any time to review or delete, and the records are still there when the sequence is reopened.
- "Electrophoresis" at the top right of the reaction table: draws a schematic 1% agarose gel for the current fragments (marker + current reaction lane); a multi-enzyme digest shows only the combined bands and no longer individual single digests. You can export PNG, or use "Package ZIP" to export PNG + SVG (sending an SVG on its own is awkward on phones, so it is always placed in a ZIP).
- The electrophoresis button to the right of each "Digest record" shows that record's bands; the electrophoresis button at the top merges several saved records into a single gel image, one lane per record.
- Settings → Molecular Biology → "Auto-annotation tag management": 1,383 common tags are built in (resistance genes, tag proteins, origins of replication, promoters, terminators, reporter genes, polyA signals, LTR, yeast elements, CRISPR, etc.), and the DNA sequence of each added entry is validated for consistency; the name / type / sequence of built-in tags can also be edited directly, with per-entry or whole-library restore to defaults; the list supports search and the whole library can be exported to Excel or FASTA, and custom tags take part in auto-annotation scanning as well.
- When several enzymes are in the same tube, "Same-tube compatibility" is shown above the reaction table: a same-tube protocol is offered only if a single supplier provides all enzymes, a buffer exists that is 100% for all of them, and the temperatures match; when several brands can do it, it says "NEB / Thermo universal (either works)". Methylation considers only dam / dcm and names the enzyme involved (such as `Methylation blocked: DpnII: dam`); nothing is shown when there is none.
- When the conditions are not met, only a one-line conclusion is given: "No single supplier provides all selected enzymes", "No common 100% buffer (low salt / high salt)", "Reaction temperatures differ", "Methylation blocked: <enzyme>: dam / dcm", or "<enzyme> has no supplier data".
- When Takara does not publish buffer activities, or the recipe of Yugong CutOne Buffer is not published, it is marked "recipe not disclosed", and you must check "I understand the above risks" before saving the reaction.
- You can customize which enzymes count as "common enzymes": Settings → Enzyme library data management → open an enzyme, and the star to the right of its name is the common-enzyme marker; marked enzymes show a star in the library list, and "Restore defaults" is available above the list. "Import / Export" is available to the right of the common-enzyme hint line: the CSV has one enzyme name per line (the default export is the current list, and importing replaces it entirely); "Export" goes through the system share sheet (file name `common_enzymes.csv`), which file managers, WeChat, cloud drives and other recipients can save; the "current enzyme pool" filter also offers "Common enzymes" to list only the starred names.

- The Golden Gate list only affects the Golden Gate filter preset and never changes the IIS filter; marks are only available for type IIS enzymes, and users who have not customized the list automatically follow built-in updates.
- Leaving enzyme analysis (switching tabs or going back to the tools list) and returning keeps the previous filters, search and scroll position; only opening a new sequence resets it. Other tools on the tools page keep their last state the same way.

### 6.2 Ligation Calculator (Gibson / T4 DNA Ligase)

Enter the mass concentration (ng/µL), number of bases (bp) and molar ratio of each component, plus the total reaction volume, and it outputs how many µL of each component to add.

- The number of bases is approximated by molar mass (1 bp ≈ 660 g/mol), and molar concentration = mass concentration ÷ number of bases; volumes are allocated by "molar ratio ÷ molar concentration", which is equivalent to splitting the volume in the ratio `molar ratio × number of bases ÷ mass concentration`.
- The vector is always the first row (molar ratio defaults to 1); fragments can be added with "+ Add fragment" and removed with the × on the right; a fragment's molar ratio is its **n** relative to the vector (1:n).
- "Total reaction volume" is the volume of the whole tube; "Total DNA volume" is the volume taken up by fragments + vector together, and leaving it empty means all the volume goes to DNA. To reserve Master Mix (Gibson / T4 ligase buffer system), make it part of the total volume, and the result shows the remaining Master Mix / water volume.
- Each row shows in real time at the top right the volume of that component and its **stock molar concentration**; the "Added volume" section gives the actual moles (pmol) of each component and the total DNA pmol (estimated with 1 bp of double-stranded DNA ≈ 660 g/mol on average).
- "Copy" copies the whole pipetting recipe (components + volumes + Master Mix / water) as plain text that can be pasted straight into your lab notes.
- You do not have to copy base counts by hand: select a range on the sequence page → long-press → tap "Save as selection N" in the menu, and the app counts and stores the number of bases automatically. Back in the calculator, these selections are listed below each component; tap one to fill that row's base count; the vector row also offers "Use full plasmid length N bp", and the current selection can be used with "Use current selection N bp".
- Clearing selections: when you no longer need the selection, tap "Clear selection" in the calculator to clear both the highlight on the sequence page and the selection.
- The bottom bar has three buttons, "New / Save / Save as": **Save** overwrites the history record currently being edited, or creates one if there is none; **Save as** is only enabled after loading a history record (grayed out for a brand-new setup) and creates a new record while keeping the original; **New** clears the form and asks for confirmation first when the current setup has never been saved.
- **Long-press for 500 ms** on a history record to enter multi-select: tap to check, select all / deselect all, batch delete and rename a single record; when not in multi-select, tapping an entry still loads it. After loading a record, **Save** overwrites it and **Save as** creates a new one. History is saved globally and does not change with the opened sequence; the data is stored in the app's persistent directory at `Android/data/cn.genepocket.app/files/saved-reactions.json`, which system cache cleaning does not touch.

### 6.3 DpnI Amount Calculator

Enter the template DNA concentration (ng/µL) and volume (µL), then choose an enzyme amount input method, and it outputs the volume of DpnI to add.

- No brand or enzyme concentration is preset. Method one: enter the enzyme concentration (tap the unit to convert between `U/mL` and `U/µL`, e.g. 20000 U/mL = 20 U/µL) plus a manual enzyme-to-DNA ratio in `U/µg`.
- Method two: enter the addition ratio `µL/µg` directly, which suits adding enzyme by an empirical ratio such as "1 µL digests 1 µg".
- Formulas:
  - Method one: `template mass (µg) = concentration (ng/µL) × volume (µL) ÷ 1000`; `enzyme amount needed (U) = template mass × enzyme-to-DNA ratio (U/µg)`; `added volume (µL) = enzyme amount needed ÷ enzyme concentration (U/µL)`.
  - Method two: `added volume (µL) = template mass (µg) × addition ratio (µL/µg)`.
- The bottom "New / Save / Save as" buttons work the same as in the ligation calculator: Save overwrites the current record (or creates one), Save as is only enabled after loading a history record, and New asks for confirmation for a never-saved setup. History records can be loaded for editing, renamed and batch deleted. Data is stored in `Android/data/cn.genepocket.app/files/saved-calculations.json`, and records are saved globally, do not change with the opened sequence, and are not removed by system cache cleaning.
- Leaving and returning restores your last inputs; the old "unsaved settings" confirmation no longer appears.

### 6.4 Restriction Digest Calculator

Enter the template DNA concentration (ng/µL), choose volume or mass (the other is converted automatically), then fill in the total reaction volume; for each enzyme choose one input method:

- enzyme concentration (`U/mL` ⇄ `U/µL`) + enzyme-to-DNA ratio `U/µg`;
- or give the addition ratio `µL/µg` directly.

Results are listed as "template DNA + 10× Buffer + each enzyme + ddH2O to top up": 10× Buffer = total volume ÷ 10; water = total volume − DNA − Buffer − total enzymes.

- Commercial enzyme storage buffers contain 50% glycerol, and the glycerol percentage is shown in the results; above 5% a star-activity risk warning appears, which you can use to reduce enzyme amounts or scale up the system.
- If DNA / Buffer / enzymes together exceed the total volume, an adjustment hint appears, and water is never shown as a negative number.
- Like the DpnI calculator, it uses the "New / Save / Save as" buttons plus history loading, renaming and batch deletion; the save file is also `saved-calculations.json`.

### 6.5 Methylation Site Prediction

- Four options: dam (GATC), dcm (CCWGG), EcoBI / EcoKI (type I), CpG (CG).
- CpG is mutually exclusive with the three E. coli systems: checking CpG grays out the first three, and checking any of the first three grays out CpG.
- "Sites in this series" are named per system: Dam / Dcm / EcoKI / EcoBI / CpG, with the methylated bases in the recognition sequence in bold; tapping a row jumps to the corresponding position in the sequence.
- When "Show in sequence" is checked, the sequence page highlights methylated bases with a light-blue background (annotated separately on the forward and reverse strands).
- The map page draws the methylation track (dam blue / dcm green / type I orange / CpG pink) only in the **linear** view, directly below the ruler; the circular view does not show it.
- This only predicts possible sites at the sequence level; it does not consider the strain and does not imply that the enzyme is necessarily protected. Reference: PMID 24923169 (PMC4231299).

### 6.6 Online Deep Annotation (pLannotate)

pLannotate is a third-party online annotation service; this app neither bundles it nor calls its API; this page simply chains together "upload → download CSV → import back into this app".

1. **Prepare the sequence**: tap "Export current file as FASTA" to save the current sequence to your phone, or upload any FASTA / GenBank file directly on the pLannotate website.
2. **Run it on the website**: tap "Open the pLannotate website" (`plannotate.barricklab.org`). For linear fragments check `Linear plasmid annotation`; for more protein / domain hits check `Detailed plasmid annotation` (slower, with more false positives). The website has sequence size limits (about 50 kb / 1 MB).
3. **Import the CSV**: download the result CSV (usually ending in `_pLann.csv`), return to this page and tap "Import CSV from pLannotate".

Import rules:

- Coordinates are calculated as `start location + length of found feature` (the CSV start is 0-based).
- The `sequence` column of the CSV is used to verify the current sequence: for DNA of the same length a difference of up to 5% is allowed, and for different lengths an 8-mer coverage check is used; if an amino acid sequence is given, comparison is done on the six-frame translation first.
- Entries whose sequence differs by more than 5% are skipped and never reach the preview; among the rest, only entries whose sequence, `percent identity` and `percent match length` are all 100% are checked by default, and entries shown as "not 100%" must be checked manually.
- The preview list shows Feature, Type, position / strand, `percent identity`, `percent match length` and database.
- Out-of-range coordinates on linear sequences, or annotations with the same name and a high degree of overlap that already exist, are skipped.
- Circular sequences may span the origin; `Type` is mapped to types such as promoter / CDS / terminator / origin of replication, and `Description` plus identity / match length are written into the annotation note.
- The whole import is a single undoable operation.

Privacy: sequences are uploaded to pLannotate's third-party servers, so do not upload sensitive or unpublished sequences.

### 6.7 Primer Design

1. Tools Page → "Primer Design". The template defaults to the currently opened sequence; you can also paste any template sequence, or select a region on the sequence page first and enter from there (the selection is carried over).
2. Parameters: primer length (bp), Tm (℃) and GC% (0–100); all three apply at once and every candidate must satisfy them.
3. Product mode: "Amplify full length" uses the template ends; "Internal fixed-length fragment" takes an explicit product length, minimum 40 bp and at most the full template length.
4. Tap "Design" to generate candidates. Each row shows the forward / reverse primer sequence, position, length, Tm, GC and the minimum mismatch count against other sites (`F n / R n`; a missing or extra base each counts as 1).
5. The 3′ end prefers C/G; conditions are relaxed only when no candidate satisfies them. If nothing is found, tap "Relax all" to widen Tm → GC → length → product in that order.
6. "View mismatch positions" jumps to the most similar site and highlights mismatched bases in light red; view them one by one or check several candidates to view in bulk.
7. Check the candidates you need → name them → save to "Primer design history"; records can be loaded, renamed and batch deleted.
8. "Copy" in the results copies name + sequence, one per line separated by tabs, ready to paste into Excel for ordering.

### 6.8 Sequencing Alignment (1-to-1)

1. Tools Page → "Sequencing Alignment". The template defaults to the current file; use "Pick from recent files" or "Choose template file" to switch, and all reads are recalculated automatically.
2. "Choose sequencing files" supports multi-select of `.fasta / .fa / .fna / .fas / .txt / .ab1 / .abi`, and also `.zip`: the app reads ab1 / abi / fasta entries inside the archive, no manual unzip needed. Multiple records in one FASTA become separate reads.
3. After picking files an "Aligning…" state appears immediately: the import button and the bottom primary button both spin, and results show only when alignment finishes; switching templates re-aligns the same way. The read list shows file name, length, AB1 badge and identity. A read identical to the template returns 100% immediately without the full DP, so 10 kb sequences come back at once.
4. Results are stacked vertically: template track (mismatch / insertion / deletion coloring) → variant marker track (`×` mismatch, `+` insertion, `−` deletion) → AB1 chromatogram track (A green / T red / G amber / C blue) → read track → quality / difference bar; the top marks reference coordinates every 50 bp.
5. Drag horizontally to browse; the left track names stay fixed. Use `−` / `+` at the top right to zoom (60%–260%).
6. The summary shows identity, mismatch / insertion / deletion counts, covered range and strand; when the template is the current file you can "Locate in map".
7. The whole alignment is saved as one "sequencing record"; the history icon at the top right reopens, rechecks or deletes it. Records are isolated per opened file.
8. Remove a single read from its right side; "Clear" removes all reads from this run.

### 6.9 Multiple Sequence Alignment

1. Tools Page → "Multiple Sequence Alignment". The template can be the current file, or a "Custom sequence" pasted as FASTA with a title line; with no file open you can also tap "Load template from file" and pick a FASTA or zip.
2. Import multiple FASTA sequences at once (up to 24); `.zip` is accepted directly (FASTA / txt inside are read automatically), and sequences can also be pasted; alignment starts right after import, and "Align all to template" re-runs it with a spinning "Aligning…" button. Each sequence is aligned to the template, never to each other.
3. Nucleic acid / protein is detected automatically, and short peptides can be set manually. Nucleic templates check both strands and keep the better hit; proteins are scored with BLOSUM62. Nucleic and protein sequences cannot be mixed, and a clear message is shown when types differ.
4. The result list shows identity, strand, covered range and mismatch / insertion / deletion counts; open an entry for the side-by-side view, where each difference shows ±30 bp of template / symbols / read.
5. Sequences identical to the template (for example a sequencing consensus against its reference) are scored 100% without running the full DP; with several sequences each result appears as soon as it is ready, so long sequences no longer freeze the page.
6. Switching the template or using "Load template from file" clears old results and re-runs automatically (with the same "Aligning…" state); all sequences in the run are saved as one history record, reopenable or deletable from the top right.

### 6.10 ORF Prediction

1. Tools Page → "ORF Prediction"; a sequence file must be open first.
2. Scans all six frames (three forward, three reverse); the threshold can be 25 / 50 / 100 aa.
3. The list shows start, end, length, strand and start / stop codons; tap an entry to jump to and highlight that region.
4. Check the ORFs you need and use "Annotate selected" to write them as CDS annotations in one batch; the whole batch can be undone.
5. Circular sequences are scanned as a doubled sequence, so an origin-spanning ORF is not wrongly reported as missing a stop codon.

### 6.11 Codon Usage Table

- Only codons in the current document's CDS annotations are counted, not the whole sequence.
- The top lists candidate CDSs, all selected by default, with select all / none / invert; filter by forward / reverse, or count only CDSs that have amino-acid annotations.
- Columns: index, codon, amino acid, count, frequency % and RSCU; sort by frequency descending or codon dictionary order.
- Codons containing N / degenerate bases are skipped, and the skipped count is shown at the bottom without being included in the total.
- "Export" offers CSV or Excel (.xlsx) and exports the current filter and sort order.

### 6.12 Amino Acid Table

- Lists the 20 natural amino acids and stop codons; tap a row for details: one-letter / three-letter code, Chinese / English names, category, codons (DNA / RNA), molecular formula, CAS number, molecular weight, residue weight, isoelectric point and chemical structure.
- The search box matches one-letter / three-letter codes, Chinese / English names, codons, category, formula, CAS number, molecular weight and pI, with a one-tap clear button.
- An empty state is shown when nothing matches; tapping a search result row opens the same details.

---

## 7. AI Assistant

The assistant connects your phone directly to the model service you configure. Requests never pass through a relay server and the API key stays on this device; what gets attached is decided by you each time you send.

### 7.1 Entry and Layout

| Element | Position | Notes |
|---|---|---|
| Floating robot | Bottom right, available on the main pages | Tap to open the panel; long-press to hide |
| Hidden handle | Right screen edge | Rounded handle, draggable vertically, same height as the robot; auto-hides after 60 seconds, tap to bring it back |
| Model chip | Below the "AI Assistant" title, blue outline | Opens the model & parameter sheet: provider → model → thinking effort → context size |
| Chat history | History icon next to the title | Expands inline below the title; switch, rename or delete conversations |
| Share | Share icon at top right | Export Markdown / plain text, or open the system share sheet |
| Attachments | "+" left of the input | Attach the current sequence, primer library, universal primers, common enzymes, an image or a text file |
| Status row | Above the input | "Thinking" and "Context" are read-only status; "Web search" is a toggle (Zhipu only for now) |

### 7.2 Configuring a Provider (Settings → AI Assistant → AI assistant settings)

1. Tap "Add provider" and pick a preset (Zhipu / DeepSeek / Moonshot / DashScope / SiliconFlow / OpenAI); the Base URL is filled in for you. For a self-hosted or relay gateway, type it yourself.
2. Enter the API key.
3. Enter the model name, or tap "Fetch" to read the models available to that key.
4. Tap "Add & activate". A lightweight request is sent first; the provider is saved and enabled only when it passes.

The Base URL only needs the version path (usually `/v1`, `/api/paas/v4` for Zhipu); the app appends `/chat/completions`. Several providers can be stored at once: tap "Use" to switch, "Disable" to remove the floating entry, or delete to remove the provider and its key.

| Provider | Base URL | Common models | Where to get a key | Billing notes |
|---|---|---|---|---|
| Zhipu GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-5.4`, `glm-5.3-flash`, `glm-4.7-flash` (free, 200K), `glm-4.6v-flash` (free vision) | bigmodel.cn → API Keys | New accounts get free resource packs (see "Resource packs"); `glm-4.7-flash` and `glm-4.6v-flash` are free |
| DeepSeek | `https://api.deepseek.com` | `deepseek-flash` (V4.1-Flash), `deepseek-v4-pro` | platform.deepseek.com → API keys | Top up first; `deepseek-chat` / `deepseek-reasoner` are retired |
| Moonshot Kimi | `https://api.moonshot.cn/v1` | `kimi-k2-0905-preview` and others | platform.moonshot.cn → API Key | Billed per token, see their console |
| DashScope (Qwen) | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus`, `qwen3-max` | Bailian console → API-KEY | Free quota, then per token |
| SiliconFlow | `https://api.siliconflow.cn/v1` | `deepseek-ai/DeepSeek-V4.1-Flash`, `deepseek-ai/DeepSeek-V4-Pro`, `zai-org/GLM-5.3`, `Qwen/Qwen3.8-27B` | cloud.siliconflow.cn → API key | Billed per token; 02:00–08:00 is the cheap window |
| OpenAI | `https://api.openai.com/v1` | `gpt-6.3-astra` (flagship, 1.05M context, $8/$40), `gpt-5.6-sol`, `gpt-5.6-luna` | platform.openai.com → API keys | Credit card required |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-3.1-pro-preview`, `gemini-3-flash-preview` | aistudio.google.com → API keys | Free quota, then per token |
| xAI Grok | `https://api.x.ai/v1` | `grok-4.7`, `grok-4.6`, `grok-4.5` | console.x.ai → API keys | Top up first; billed per token |
| OpenRouter | `https://openrouter.ai/api/v1` | Free: `meta/muse-ember-1.1:free`, `nvidia/nemotron-3.5-lightning:free`, `google/gemma-4-31b-it:free`, `openrouter/free`; paid: full slug | openrouter.ai → Keys | Free models have daily caps and upstream rate limits; Gemini / GPT / Claude are restricted on some accounts |
| Self-hosted / relay | Any OpenAI-compatible URL | Defined by the gateway | Defined by the gateway | Depends on the gateway; only counted when it returns `usage` |

> Model IDs change over time and the field accepts free text; use "Fetch" when unsure.

### 7.3 Model, Thinking Effort and Context

- **Thinking effort**: off / light / high / extra high. Parameters are adapted per vendor — `thinking` for Zhipu, DeepSeek and Moonshot; `enable_thinking` for DashScope and SiliconFlow; `reasoning_effort` for OpenAI, Gemini and Grok (for Gemini and Grok, "off" is not sent and the provider default applies); nothing for unknown gateways, which avoids 400 errors.
- **Reasoning models** (Zhipu glm-5 family, OpenAI o-series) always think on the server. Choosing "off" has no effect and the sheet says so; picking "light" does not reduce their reasoning much either. OpenAI models from gpt-5.4 on (including `gpt-6.3-astra`) accept `reasoning_effort: none`, so thinking can really be turned off.
- **Output cap**: reasoning and answer share one budget, used to stop runaway thinking. Zhipu 16384 (thinking off) / 32768 (thinking on); DeepSeek, Moonshot, DashScope, SiliconFlow and compatible gateways 8192; not sent to OpenAI.
- **Context size**: Standard = last 10 messages and the first 12,000 characters of the current file; Larger = 24 messages and 40,000 characters. It only changes what is sent, never the file itself.
- **Web search**: supported for Zhipu (`web_search` tool), DashScope (`enable_search`) and OpenRouter (`web` plugin, billed per search); OpenAI and Gemini only offer it through their Responses / native APIs, which this app does not use; DeepSeek and Moonshot expose no such parameter.

### 7.4 Read-only, On Demand (the Only Mode)

There is no "A attach data / B read with permission" switch any more: the assistant always works this way, with tools always on.

| Behaviour | Detail |
|---|---|
| The model looks things up itself | Read-only tools on demand: file list, sequence range (up to 8000 bp per call), annotations, primers, restriction sites, digest fragments, Tm/GC calculations |
| A tool outline every turn | Current file, library overview, primer and enzyme counts, the available tools and their rules — the model knows what exists and fetches only what it needs |
| You only upload files | Sequences, the primer library and common enzymes are no longer pushed wholesale into the prompt |
| Read-only throughout | It cannot modify, delete or write any file, and never touches your gallery, contacts or other apps; out-of-range reads ask the model to narrow the request |
| Traceable progress | Every read shows up as a "looking at pGM1190…" chip; the same tool with the same arguments runs once, repeats reuse the earlier result |

### 7.5 Attachments and Images

The "+" menu has just two entries; everything else is fetched by tools.

| Attachment | Content | Notes |
|---|---|---|
| Image | Picked through the system picker, compressed and sent inline | Longest side 1568 px, JPEG quality 0.82; keep each image ≤ 5 MB |
| Local file (any format) | Converted to text by an extension-based parser (see 7.5.3), then added to this question | Up to 24,000 characters |

- The current sequence, primer library, universal primers and common enzymes are no longer attached wholesale; when needed the model reads them with tools (see 7.5.1).
- Images travel only with that request and are never written to disk; the conversation keeps just the file-name label.
- Only vision models can read images: judged by vendor + model name, so text-only models (Zhipu `glm-4.6`, the whole DeepSeek line) skip the image and send text only instead of failing the request with a 400.
- When a text-only model receives an image, the app first runs on-device OCR (ML Kit, offline, the image never leaves the phone); if OCR also finds nothing it suggests a vision model. Gel bands themselves cannot be read, only printed labels. The OCR engine is not in the main package: install it at Settings → AI Assistant → OCR extension.

### 7.5.1 The AI Can Call the App's Own Algorithms

When a question involves files, sequences, coordinates, digests, Tm or primers, the model calls tools itself instead of you attaching whole libraries:

| Group | Tools | What they do |
|---|---|---|
| Files | `list_files` / `find_files` / `get_file_info` / `read_sequence` | List and search files, show length / topology / annotations / primers, read a given range |
| Inspection | `list_file_primers` / `find_features` / `search_primer_library` | List one file's primers, search annotations by keyword, search the primer library (same name with different sequences is listed separately) |
| Enzymes | `list_enzymes` / `enzyme_sites` / `digest_fragments` | Look up enzymes, scan sites, compute fragments |
| Calculation | `find_orfs` / `search_sequence` / `primer_stats` | Six-frame ORFs, exact fragment search, Tm/GC/hairpin/dimer |

Every tool is read-only: nothing can be modified. Each read shows up as a chip in the conversation.

### 7.5.2 How the AI "Reads" a File

The model has no filesystem access and cannot see binary; it only receives text or images. So "the AI reads a file" always goes through one of three channels:

| Channel | Who converts | What the model finally sees |
|---|---|---|
| Attachment (uploaded in the chat) | The app reads the bytes, converts them to text and appends that to this question | A block of plain text |
| Tool (the model asks) | The model says "read positions 3300–3400"; the app takes them from the file library and returns text | A block of plain text |
| Image | Compressed and sent inline; a vision model sees pixels, a text-only model gets on-device OCR first | The image itself / the recognised text |

**Which parser runs depends only on the entry point plus the extension — no content sniffing:**

| Entry | Formats with a parser | Result |
|---|---|---|
| Files page | `.gb/.gbk/.gbff/.genbank/.fa/.fasta/.fna/.fas/.dna` | A structured object (name, length, topology, sequence, annotations); every tool read builds on it |
| Primer library | `.xlsx/.xls` | Rows of "name + sequence" |
| Aligner page | `.fasta/.fa/.ab1`, plus `.zip` (unpacked and read one by one) | Sequences / bases with quality values |
| Chat upload | **Yes** (chosen by extension, see 7.5.3) | Plain text extracted from documents, sheets, PDFs and archives; plain-text files as-is; an explicit note when nothing can be read |

**When nothing can be read:** none of these parsers needs a network connection and none of them writes into the file library. Legacy `.doc/.ppt`, encrypted PDFs, scanned PDFs without a text layer and unknown binaries return an explicit note (for example "may be a scan — please screenshot it") instead of silently handing back mojibake for the model to guess at.

So: to give the AI some reference material, upload it in any format; to have annotations, coordinates or digests take part in a calculation, import it on the Files page as a structured sequence; scans and images go through the OCR extension or a vision model.

### 7.5.3 Format by Format: What the AI Receives

"+" → "Local file (any format)" accepts anything; the app picks a parser by extension, converts the file to text and gives that to the model.

| Format | What the app does | What the AI receives |
|---|---|---|
| `.docx` | Unzips, reads `word/document.xml`, extracts paragraphs (`w:p`) and tables (`w:tbl` → rows `w:tr` / cells `w:tc`) in order | Paragraph text + Markdown tables |
| `.xlsx` `.xlsm` `.xls` `.ods` | Parsed sheet by sheet with SheetJS | One block per sheet: "【Sheet: name】" followed by tab-separated rows |
| `.pptx` | Unzips, walks `ppt/slides/slideN.xml` and extracts `<a:t>` | "[Slide n]" followed by that slide's text |
| `.pdf` | Reads the text layer with pdfjs, page by page | "[Page n]" + text; a page without a text layer is flagged as possibly a scan, suggesting a screenshot |
| `.zip` | Lists entries and expands the text / sheet files inside | File listing + the contents of those files |
| `.txt` `.md` `.csv` `.tsv` `.json` `.xml` `.html` `.log` and common source files | Read as UTF-8 text | The original text |
| `.doc` `.ppt` (legacy binary) | No structured parser; readable strings are salvaged | Rough text, formatting / tables / images lost; save as docx instead |
| Any other extension | Tried as text first; too many control characters falls back to the binary path | As much as can be read, with an explicit note when nothing can |
| Images (jpg / png / webp…) | Compressed and sent inline; on-device OCR for text-only models | Pixels / recognised text |
| `.gb` `.fasta` `.ab1` and other sequence files | Read as text in the chat; **import on the Files page for structure** (annotations, coordinates, digests) | Chat: raw text; Files page: a structured sequence object |

Limits, so one attachment cannot flood the context: at most 24,000 characters of text, at most 30 PDF pages, at most 300 rows × 30 columns per sheet, at most 20 text files expanded per archive. Anything beyond is truncated and the attachment is prefixed with "content is long, only the first … kept".

### 7.5.4 General Files vs Molecular-Biology Files

- **General files** (docx / xlsx / pptx / pdf / txt / zip): chat attachments only. They give this one question some reference material; they are not parsed into sequences and are not written into the file library.
- **Molecular-biology files** (`.gb` `.fasta` `.dna` `.ab1`): imported on the Files / Aligner page, parsed into annotated objects that restriction, ORF, primer-library and AI tools all share.
- The same `.csv` means different things in the two places: the plasmid annotation page parses fixed columns into annotations, while in the chat it is just text.
- Sheets (`.xlsx`/`.xlsm`) can serve as AI reference material or be imported through "Primer library → Import Excel", provided the file has "name / sequence" columns.

### 7.6 Conversations, Export and Backup

- All conversations live in `Download/GenePocket/AI chat/conversations.json`, visible to you and easy to copy with a file manager.
- The file survives uninstall: the next install reads it directly, with no moving between private storage and Download.
- Only deleting a conversation inside the app really deletes it, and the file is rewritten immediately.
- History is sent on a token budget: about 8000 for the standard context and 24000 for the larger one, counted backwards from the newest message, so one long answer cannot push everything else out.
- Past 24 messages, the older part is condensed into a summary (one extra model call); later turns send "summary + the most recent messages" instead of the full transcript.
- The share button exports `.md` or `.txt` including the answer, the reasoning, attachment labels and tool reads, with the title and time in the file name.

### 7.7 Token Usage (Settings → AI Assistant → Token usage)

| Section | Content |
|---|---|
| Totals | Total tokens, request count, input / output / reasoning tokens, today |
| By provider / model | One row per model with the total, then count, input / output / reasoning and last use, sorted by consumption |
| Recent requests | Last 30: time, model, tokens plus provider, host, thinking effort, context size, tool steps and elapsed time |

Cost estimate: built-in official prices convert tokens into CNY or USD for both totals and single requests. Models without a listed price (some DashScope, Kimi and Gemini IDs) are marked "no price on file" instead of guessing.

- Failed requests are counted too, as long as the provider reported `usage` — those tokens were already billed.
- Only requests made after installation are recorded; past conversations are not imported. Nothing is recorded when a gateway returns no `usage`.
- "Clear" resets the statistics only, never the conversations.

### 7.8 Billing, Saving Tokens and Troubleshooting

**What the vendor site shows**: the Zhipu console only offers the remaining balance in "Resource packs" and paid lines in "Billing"; it has **no per-request token detail**, and free models produce no billing lines at all. Use the in-app "Token usage" for per-request numbers.

**Saving tokens**: prefer a non-reasoning or free model (`glm-4.7-flash`, `deepseek-flash`) for everyday questions — reasoning tokens are billed as output; skip the enzyme list; start a new conversation when a chat gets long; crop images before sending.

| Symptom | Cause | What to do |
|---|---|---|
| Request times out after tens of thousands of reasoning tokens | A reasoning model thinking for a long time without producing an answer | Switch to a non-reasoning model or split the question |
| Thinking never stops | Same as above with an open-ended question | Requests with reasoning but no answer stop automatically after 2 minutes; switch models if it keeps happening |
| Still thinking with thinking turned off | The model forces reasoning on the server | Use a model that can disable it, e.g. `glm-4.7-flash` or `deepseek-flash` |
| Insufficient balance / 429 | Resource pack exhausted or rate limited | Top up, switch to a free model, retry later |
| Image request fails | Image exceeds the provider limit | Compress it below 5 MB |
| A failed bubble still shows reasoning and tokens | Expected: content and usage before the failure are kept | Read the bubble to see how far it got and what it cost |

---

## 8. Settings

| Group | Item | Description |
|---|---|---|
| Appearance | Theme | Light / Dark / Follow system |
| | Language | Chinese / English, takes effect immediately |
| | Line wrap width | Enter an integer from 30 to 120 manually; default 60; there is also a "No wrap" switch. Applies to FASTA, GenBank, annotation table and primer library exports, and out-of-range values are corrected automatically |
| | Preserve line breaks when copying | On: all copy entry points (copy forward strand / reverse strand, copy as DNA / RNA / amino acids, selection bubble) wrap at 60 columns; Off: one continuous line |
| | Tm calculation parameters | Primer concentration, Na⁺, Mg²⁺, dNTP, restorable to defaults (default 0.25 µM / 50 mM / 0 / 0, SantaLucia 1998) |
| Molecular Biology | Primer library | Automatically collects primers from all sequences on the files page, deduplicated by "name + sequence" and keeping the earliest creation date; shows index, name, sequence, length, creation date and source sequence (stacked across files); the library is read-only, and names and sequences update automatically with the files; tapping "View position" or the source file jumps to the sequence view and selects that primer, with a picker when there are multiple files / multiple sites; can export to Excel or FASTA; "Auto-annotate" in the primer table skips sequences that have already been annotated; supports sorting by name / modified time (ascending or descending) |
| | Universal primer library | Imports a sequencing company's universal primer Excel (multiple libraries and custom library names are supported, and worksheets containing sequences are detected automatically); "Universal primer" annotations in the primer table carry a "Universal" marker and are only viewable inside the app, never written into GenBank; identical sequences across libraries have their sources merged, name conflicts are resolved by the user, and details let you switch which source is shown; universal primers can only be edited in the universal primer library, and renaming / deleting syncs the annotations in all files; sequences already present in the primer library count as annotated; supports sorting by name / modified time (ascending or descending) |
| AI Assistant | AI assistant settings | Add / edit / delete providers (name, Base URL, API key, model), fetch the model list and activate after validation; keep several providers and switch or disable them |
| | Token usage | Totals for tokens, request count, input / output / reasoning tokens and today's usage; grouped by provider and model; the last 30 requests with model, parameters, time and cost; failed requests included; clearing resets statistics only |
| Enzyme Library | Enzyme library data management | Data source, check for updates, restore built-in; in enzyme details you can tap the star to mark a favorite enzyme (the list shows a star, and defaults can be restored); type IIS enzymes also have a "Golden Gate" toggle on the same title row to mark / unmark them; the search box and enzyme pool / preset filter bar stick to the top so they stay available while scrolling the enzyme list (effective only on this page, without changing map or sequence settings); enzymes can be "archived and hidden", after which they no longer appear in the enzyme picker / restriction analysis lists and can be unarchived at any time; manuals are named by "enzyme + supplier + product form" (such as `EcoRI-Yugong Biotech-LightNing-Manual.pdf`); "PDF import" under "Import content" automatically scans `Android/data/cn.genepocket.app/files` (including the manuals directory), and you can pick a file manually when no match is found |
| | Downloaded manuals | Collects all downloaded / imported manuals, searchable by enzyme name, file name, supplier and specification; supports viewing, single deletion and batch deletion (which also cleans up the local files) |
| Files | Default open method | Jumps to system settings so `.gb` / `.fasta` / `.dna` open with GenePocket |
| | Recycle Bin | Deleted files / folders are kept for 10 days; real files are moved to `Android/data/cn.genepocket.app/files/trash/<date>/<time>-<number>/`, and the source directory no longer keeps the old file; folders can be opened to view their contents; supports restoring / permanently deleting a single item or a whole level |
| Enzyme Library Data Management | Filter | The search box and enzyme pool / filter preset bar stick to the top and stay available while scrolling; the price preset cap is entered independently on this page (>0) and does not affect the restriction display settings of the map / sequence |
| Storage | Manage cache | Clean by category: restriction analysis (site cache, display preferences, common enzymes, archive), ligation and digest calculators (saved reaction systems / selections / tool calculation records), sequence edit records (including the `history/<docId>.json` history cache of all files), primer design history, ORF and tool results; all selected by default, with a confirmation before clearing. Does not affect the file library, the recycle bin, or digest reaction records saved inside documents |
| Help & About | Usage guide | Opens this usage document |
| | Changelog | Opens the built-in changelog (searchable by version number or keyword at the top); the entry row does not show a version number |
| | Check for updates | Queries the latest GitHub Release; the current version is shown on the right, and when a new version is found a dialog lists cross-version release notes with a direct APK download |
| | About | Data sources, methylation reference and feedback; the entry row does not show a version number |
| | Feedback | Feedback email (long-press to copy) |

---

## 9. Export and Sharing

Export items in the sequence page `⋮`:

| Output | Content | Use |
|---|---|---|
| Export as GenBank (.gb) file | Sequence + all features + primer annotations, with circular topology written into LOCUS | Continue cloning on the desktop in SnapGene / Benchling |
| Export as FASTA (.fasta) file | Sequence only, with wrap width per settings (30–120 columns entered manually, or choose no wrap) | Submit for sequencing, paste into NCBI, send to colleagues |
| Annotation table export to Excel | Map → Annotation table → Excel: index, name, type, start, end, direction, length, sequence and notes | Organize annotations, do spreadsheet analysis |
| Annotation table export to FASTA | Map → Annotation table → FASTA: name, position, direction and sequence of each annotation, with wrap width per settings | Batch-extract element sequences |
| Export as PDF (Letter portrait) | Fixed layout on US Letter (612×792 pt): 107 bases per line, with the same layer order as the sequence page (ruler, primers, double strand, enzyme names, annotations, ORF, translation, methylation and coloring are all exported); titles and bases are real text | Printing, archiving, sending to colleagues |
| Export as PPT (16:9 widescreen) | Fixed pagination at 16:9 (13.333×7.5 in); the body text is real, editable and searchable | Continue editing in presentations / courseware |
| Copy sequence | Plain sequence text to the clipboard | Paste into a chat window or web form |
| Share file | Export to cache then open the system share sheet | Send to others via WeChat / email |

**Rules**:

- "Save" overwrites the original file inside GenePocket; "Export / Share" creates new files and never overwrites the original.
- Restriction labels and methylation highlighting in sequence PDF / PPT follow the display limits of the sequence page: whatever is not shown on the sequence page (restriction display switched off, filtered out of the list, methylation system not checked, etc.) is not exported either.
- Exported `.gb` / `.fasta` files can be opened again by SnapGene / Benchling / GenePocket.
- SnapGene `.dna` is a proprietary binary container; only a read parser has been implemented so far and no writer exists, so `.dna` / `.rna` export is not offered (the related items have been removed from the menu).

---

## 10. Back Key and Exit

- **Back key priority**: overlays / in-page dialogs (including the usage guide, bottom sheets and menus) / search / secondary pages / selection → closed layer by layer; only when none of these applies is it considered "on the main page".
- For example, pressing back in "Settings → Usage guide" only returns to the Settings page; when a dialog is open, pressing back only closes the dialog.
- Only when you have returned to one of the five main pages (Files / Sequence / Map / Tools / Settings) with no overlay open does the exit flow start.
- **Double-tap to exit**: the first back press shows "Press back again to exit" at the bottom; the app exits only if you press again within 2 seconds, and after 2 seconds you must press twice again.
- The exit logic is the same after returning to the files page / sequence page or any other main page; switching to another page restarts the timer.

### Portrait Mode and the Soft Keyboard

- Orientation is always determined by the physical screen orientation, not by the visible height. The soft keyboard compresses the screen height, but the page does not turn into a "landscape" layout because of it (landscape behaviors such as shrinking 5% on each side and moving the map control panel to the right are never triggered by mistake).
- After the keyboard is dismissed the page returns to the portrait layout immediately; if the layout does not seem to come back, switch pages once or tap an empty spot.

---

## 11. FAQ

**Q1: Installation reports "There was a problem parsing the package" / "App not installed".**
A: This is usually an incomplete download or a system older than Android 8.0. Download again; check the system version; if a build with the same package name but a different signature was installed before, uninstall the old version first.

**Q2: Why does Tm differ by 0.2–0.5 °C from SnapGene / primer synthesis order forms?**
A: Tm depends on salt concentration, primer concentration and the algorithm. This tool uses SantaLucia 1998 with Owczarzy 2004 salt correction and defaults to 0.25 µM / 50 mM Na⁺ / 0 Mg²⁺. Set "Settings → Tm calculation parameters" to the other party's conditions and the difference usually drops to within 0.3 °C.

**Q3: Why can't a `.dna` file be exported as `.dna`?**
A: `.dna` is SnapGene's proprietary binary format (segment table, features, primers, history, etc.), and this tool only implements a read parser; writing GenBank text into a `.dna` file would produce an invalid file that SnapGene cannot open. Export `.gb` when you need to exchange data.

**Q4: After importing, if the original file is deleted or the WeChat file expires, can I still open it?**
A: Yes. The content was copied into the app's private storage at import time and is independent of the original file afterwards.

**Q5: Where exactly are files stored on the phone?**
A: By default in the app's private directory, which file managers cannot see; you can also write into `Download/GenePocket`, where the real path is visible in the files page `⋮`. Saved calculator reactions, selections and calculation records live in `Android/data/cn.genepocket.app/files/` (the persistent directory).

**Q6: Will uninstalling lose data? How do I back up?**
A: Yes. To back up, export each plasmid with "Export as GenBank" to a cloud drive or computer.

**Q7: Very long sequences (> 20 kb) feel a bit laggy.**
A: Use multi-line mode; turn off amino acid translation and the four-color bases in display settings; and do not show all restriction sites unless necessary.

**Q8: Primer design returns no results.**
A: Candidates are filtered strictly by the three settings of length / Tm / GC% (even extreme settings such as 100% GC are supported). First tap "Relax" to automatically relax in the order Tm → GC → length → product; if there are still no results, check whether the product length exceeds the target sequence or the target sequence is too short (it must at least fit two primers).

**Q9: Do I need a network connection? Are sequences uploaded?**
A: Core features work fully offline, need no network, and never upload sequences. Parsing, calculation and alignment are all done locally; only when you actively share does it go through the system share sheet. There are only two network actions: "Check for updates", one automatic query each time you enter the app (or a manual query in Settings), which only reads version information from the public GitHub API (falling back to jsDelivr when it fails) and sends no local data; and the **AI assistant** you configure yourself, which only sends the current message content to the provider you chose, and only when you send it. Without a network, the automatic check is skipped silently and does not affect use.

**Q10: Can it design sgRNA / simulate cloning / show AB1 chromatograms?**
A: Sequencing alignment supports .ab1 / .abi chromatograms; for cloning simulation, CRISPR and NGS please use professional desktop software.

**Q11: Will updating, killing the app from recents or system cache cleaning lose calculator records?**
A: No. Saved calculator reactions, selections and calculation records live in the persistent directory `Android/data/cn.genepocket.app/files/` and are only deleted when the app is uninstalled or its data is cleared; data left in `cache/` by versions before 2.4.6 is migrated automatically on first launch. App updates, swiping the app away from recents and system cache cleaning do not affect them.

**Q12: Where can I see how many tokens the AI used, and why is the vendor site always zero?**
A: In the app: Settings → AI Assistant → Token usage, which lists the time, model, parameters and input / output / reasoning tokens of every request. Vendor consoles only expose the remaining resource-pack balance and paid billing lines, with no per-request detail; free models never produce billing lines, which is why the site shows zero. Only requests made after installation are counted.

**Q13: I turned thinking off, but the model still thinks. Why?**
A: You are probably on a model that forces reasoning on the server (Zhipu glm-5 family, OpenAI o-series). The switch cannot override it and the sheet says so when you pick "off". Use a model that can disable thinking, such as `glm-4.7-flash` (free) or `deepseek-flash`, or an OpenAI model from gpt-5.4 on.

---

## 12. Glossary

| Term | Meaning |
|---|---|
| bp | base pair; the unit of length for double-stranded DNA |
| Tm | melting temperature; the temperature at which 50% of the duplex is melted |
| GC content | the proportion of G+C among all bases in a sequence |
| Topology | circular or linear |
| ORF | open reading frame |
| RSCU | relative synonymous codon usage |
| Overhang | the single-stranded overhang generated after digestion (5′ / 3′ overhang) |
