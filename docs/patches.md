# ASM patches, UberASM and custom blocks

The editor contains [Asar](https://github.com/RPGHacker/asar) 1.91 (LGPL-3.0) as WebAssembly. With it,
three kinds of ASM code can be put into the ROM directly in the browser:

| Kind | Format | Where |
|---|---|---|
| **Patches** | any Asar patches (`.asm` or `.zip`), e.g. from SMWCentral | menu *ROM → Packages …*, tab *Packages* |
| **UberASM** | code per level, overworld map and game mode in UberASM Tool 2.x format | tab *UberASM* |
| **Custom blocks** | blocks in GPS format | tab *Blocks* (also via *Custom Blocks …* in the Map16 editor) |

Everything lives in one dialog, *ROM → Packages …*: the *Packages* tab (see [Packages](#packages)) and one tab
each for UberASM, Blocks, Sprites (PIXI, see [pixi.md](pixi.md)) and Music. **Uploading a package is the
only way third-party content gets into the ROM:** *Upload package …* at the top of the dialog
(or dropping a file onto the dialog) shows a preview of everything that was recognized, and *Install*
installs it all as **one package** (see [Uploading a package](#uploading-a-package-preview-and-install)).

The UberASM, Blocks, Sprites and Music tabs are **configuration views** of what the packages
brought along: they assign and unassign – an UberASM file to a level, game mode
or overworld map, a block to a Map16 tile, a sprite to a number, a song to a
level –, change settings of files and export the tool folder as `.zip`. Every entry
names the package it comes from. Adding content or deleting individual parts is not possible there: that is
what a package's *Upload package …* and *Remove …* do. Removing an assignment deletes nothing; the file
stays in the project and can be assigned again.

**Every change goes into the ROM immediately** – installing and removing packages as well as every
change in the configuration views (an assignment, a setting). The whole project is rebuilt and applied; if that fails, the ROM stays
unchanged and the tab shows the ROM's state again. Every change is **one step for Ctrl+Z**
(also with the dialog open; Ctrl+Y or Ctrl+Shift+Z redoes), which reverts ROM bytes and editor data
together. There is no *Apply*/*Discard* and no prompt on closing (see
[ADR 0001](adr/0001-immediate-apply-for-packages.md)).

All three are tracked in a **patch registry in the ROM** (RATS block "SMWA"). For each patch it
stores:
- the bytes it changed outside its own free space, **with the original bytes**;
- the RATS blocks it created;
- the chosen settings;
- a reference to the source files.

The **source files** (compressed) are not in the ROM but in the **editor data** next to it: in the
browser, stored with the working ROM, and with *File → Save project* in a project file (`.smwproj` =
ROM + appended editor data), which *Open project …* opens again. *Export ROM* produces the playable ROM without
them. The same goes for the UberASM, custom block, custom sprite and music projects and the files of the
packages.

That is why every patch can later be **removed completely** – even from an exported playable
ROM, since the registry and the original bytes are in the ROM. **Reapplying** with different settings or
editing a project needs the sources, i.e. the project file (or the browser the work was done in).

Since the editor loads levels by emulating the game, the effect of a patch is visible immediately. This applies
to changed level loading routines, level `init`/`load` code from UberASM, palettes, etc. In test mode (▶)
all of the code runs.

## Packages

Every added download then becomes a **package**: the list on the left, on the right the selected one with everything it
brought along –
* its **patch** with the settings and *Reapply*;
* its **UberASM code**: where it runs (✕ removes an assignment), *Settings …*/*Edit …*
  for the files, below that the remaining files (libraries, configuration);
* its **custom blocks** (tile, file, acts like; the tile opens the Map16 editor) and **custom sprites**
  (kind, number, name) with the settings of their files;
* the **ExGFX files** it created;
* **graphics in the package**: `.bin` graphics files and 128-pixel-wide `.png`. *Import as graphics …*
  switches to the graphics section and puts the file into the first free ExGFX number (a `.bin` whose name
  gives a number can optionally go there; PNG colors are mapped to the palette chosen there);
* **package files**: all files of the download – read (instructions) and download them. Adding files to an
  installed package is not possible: one upload, one package.

What a package brings is not reported by the dialogs but observed: the editor compares the
ROM's projects (patches, UberASM, blocks, sprites, ExGFX) before and after installation. Whatever happens later from
within the package (files imported as graphics, reapplied settings) belongs to the
same package. The registry is in the ROM (RATS block "SMWK"), the files of the download
in the editor data (see above).

**Remove …** takes out the whole package: patches (later ones first), UberASM files and
assignments, blocks, sprites, created ExGFX files. Files that another package also brought along
(a shared library) stay; so does whatever is placed in the level. If a step fails,
the ROM stays unchanged; Ctrl+Z brings back a removed package.

The editor's own patches (including the VRAM patch and the ExAnimation engine) are not third-party content and are not listed. Whatever in the
projects belongs to no package (added earlier or by hand) is listed at the bottom of the list with a link to the tab.
A Lunar Magic level file (`.mwl`) without code is a level import and does not become a package; in a package with code it is the package's sample level.

## Uploading a package: preview and install

An **upload** is what you put in for a package: a single file (`.asm`, an AddmusicK song `.txt`)
or a `.zip` – a download from SMWCentral as it is, or a whole folder of UberASM Tool, GPS
or PIXI. After uploading, the editor (`src/core/packages.ts`, one adapter per part kind in `src/core/pkgparts.ts`) detects which **parts** it
contains – each file on its own, by its folder, then its content, then its extension, never by which other files are
in the upload (ADR 0002) – and shows them in a **preview** ("2 sprites, 1 UberASM file, 1 song"), each part with its
kind. Nothing has been written yet: *Cancel* leaves the ROM unchanged. *Install* applies all parts at once
and creates **one** package, which is then selected in the list; Ctrl+Z reverts the whole installation in
one step. If a part fails, the ROM stays as it was.

| Recognized by | Part | What *Install* does |
|---|---|---|
| `.txt` with `#0` and `#amk`/`#samples` (MML), plus `.brr` | Song (AddmusicK) | next free number, plays in the current level; AddmusicK inserts the music (tab *Music*) |
| `print "INIT ",pc` / `print "MAIN ",pc`, `.json`/`.cfg` | Custom sprite (PIXI) | next free numbers; defines in other files naming the sprite (a block's `!bounce_num`) get its number, see [pixi.md](pixi.md) |
| `list.txt` with blocks (also a GPS folder) | Custom blocks | on the tiles of the list, see [Block packages](#block-packages) |
| `list.txt` with `level:`/`gamemode:`/`overworld:` | UberASM Tool folder | files and assignments are added to the ROM's UberASM project |
| `init:`/`main:`/… labels without `org`, or a file in `level/`, `gamemode/`, `overworld/` | UberASM code | runs in the current level (from `gamemode/`: game mode 14, from `overworld/`: map 0) |
| starts with `db $42`/`db $37` | Custom block (GPS) | on the package's Map16 tiles, else the next free Map16 tile from 200; "acts like" from the description, the `.map16` or 130 |
| `.map16`, `.bin` not included by code (ExGFX), `.pal` + `.palmask` | Graphics | Map16 tiles at the author's position if free, ExGFX under its number if free, otherwise the next free ones; the level setup puts the ExGFX into the current level's slots and the colors into its palette |
| a `patch.json`, or the remaining `.asm` | Patch | at most one per package; settings in the preview, see below |

An upload can have parts of several kinds (a boss sprite with UberASM code and a song) or many of one kind
(a sprite pack) – it remains one package that is installed and removed as a whole. Files that another
`.asm` includes, and shared code in `library/`, `routines/` and `other/` are not parts of their own
but go with the part that needs them. The assignments can be changed in the tabs afterwards.

Special cases: an **UberASM Tool folder in a subfolder whose code includes folders next to it**
(Retry System) is assigned by hand, see [Packages with several parts](#packages-with-several-parts).
An **`.mwl`** without code or songs is a level import, not a package, see [Level import](#level-import-lunar-magic);
with code it is the package's sample level. Graphics without code and without an `.mwl` are a package. Files that
no part takes (a readme, unknown formats) are listed in the preview as not installed. If nothing at all is
recognized, the preview says what was found and what is missing.

**Replaced patches:** a known patch whose work an editor patch already does is not installed; the preview notes
it instead (an upload of nothing else installs nothing). It is recognized by its code, not its file name
(`src/core/replaced.ts`):

| Patch | Why it is replaced |
|---|---|
| Level graphics loading optimization (freeplay; checks `read2($00AACD)` for Lunar Magic's 4bpp loader and replaces its upload loop at `$00AA80` with one DMA) | the editor already uploads level graphics straight to VRAM by DMA |
| Sprite Scroll Fix (HammerBrother, SMW Central 13675/40600; `$00F713`, `$00F7F4`, `$00F728`, `$00F80C`) | the editor's [sprite scroll fix](#sprite-scroll-fix) is this patch |
| VRAM Patch optimization (KevinM; moves Lunar Magic's stripe remapping from NMI to `$008072`, undoes its hijack at `$008751`) | the editor's VRAM layout maps single tile changes itself; this patch's remapping is Lunar Magic's and would send them to the wrong tilemap (a collected coin stays on screen) |

**Callisto projects:** an upload with `tools/Callisto/*.toml` – a project of Underrout's build tool
[Callisto](https://github.com/Underrout/callisto), like the Romhack Races baserom – is one package as its
configuration says (`src/core/callisto.ts`):
* its patches are those of `patches.toml`, applied in that order; other `.asm` files outside the tool folders are
  shared code;
* its UberASM Tool, GPS and PIXI folders are those of `tools.toml`; a list missing from such a folder is the
  upload's only list of that tool elsewhere (the baserom keeps them in `setup/lists/`); only the blocks the GPS list
  names are blocks;
* `incsrc "callisto.asm"` gets the header Callisto generates (as Callisto 0.6.2's
  `Builder::generateCallistoAsmFile` writes it): `!CALLISTO_INCLUDED`, `!CALLISTO_ASSEMBLING`,
  `!CALLISTO_VERSION` (the version the project's setup downloads, else 0.6.2) with `_MAJOR/_MINOR/_PATCH`,
  `!CALLISTO_ROOT`, `!CALLISTO_PATH`, `!CALLISTO_MODULES`, the macros `%incsrc_file`, `%incbin_file`,
  `%include_module`, `%call_module`, `%require_callisto_version`, and the project's `callisto_header`
  (`!CALLISTO_HEADER`). Patches get it with the defines Callisto passes them (`CALLISTO_ASSEMBLING=1`,
  `CALLISTO_INSERTION_TYPE=Patch`); the UberASM and block projects keep it as `callisto.asm` with the project's
  shared code in `callisto/`, so they build again later;
* Callisto's initial patch (FastROM/SA-1) and its BPS of the overworld, title screen and credits (Lunar Magic data)
  are not part of the package; the preview says so.

A single file including `callisto.asm` without its project (and without a `callisto.asm` of its own) is refused:
it is part of a Callisto project, upload the whole project.

**Placement:** for blocks and graphics the preview shows where they go in this ROM and how they link up – the
first tile of the `.map16`, which block each of its tiles shows, the tiles of blocks off the `.map16`, each ExGFX
file's number and slot – and lets you change all of it before installing. Two blocks on one tile are refused.
The checkbox below sets up the current level (the ExGFX in its slots – AN2 too –, the sample level's ExAnimation slots
that animate the package's tiles, the colors of a `.pal` with its `.palmask` in its palette); it is a level edit: Ctrl+Z reverts it, removing the package does not.

**Sample level:** a package with code and an `.mwl` offers its sample level (unchecked): it replaces the current
level – layer 1, layer 2, sprites, primary and secondary header, its own colors – with its Map16 tiles where the
package's went (Lunar Magic's Direct Map16 objects 22/23/27/29 become the editor's own) and its custom sprites
with the package's numbers where that is certain (one sprite of that type in the package and one number of it in
the level, or a PIXI `list.txt` naming the number); other custom sprites are left out with a note. The `.map16`
only records the row it was exported from; the column comes from the tiles the sample level places there. The
current level keeps its screen exits (those on screens the sample level has) and secondary entrances. Its
ExAnimation list replaces the level's (slots taking frames from the alternative files ExGFX 60–63 are left out). Like the level setup it is a level edit (not saved
yet after installing).

The preview has *Manual …* if the package contains a readme or an HTML manual. It
is shown inside the editor, with images and links between the pages; the pages' scripts do not run.
Manuals of packages in UberASM, Blocks and Sprites stay stored in the browser and are listed in the
respective tab under *Manuals*.

## Packages with several parts

Some downloads cannot be sorted in one step, e.g. Retry System: UberASM code in
`src/library` and `src/gamemode`, plus a configuration folder `src/retry_config` which, according to the readme, belongs in the
top-level folder of UberASM Tool, as well as examples, AddmusicK files and a manual. For
such packages the preview shows the **manual assignment** instead of the recognized parts, filled in
with the suggestion; *Install* installs the package as it is assigned there. There is no separate button for
assigning: the assignment only appears when detection is ambiguous.

* The package tree with a choice per folder and file: a folder of the UberASM project (`level/`,
  `gamemode/`, `library/` …, the top-level folder or a folder of its own with that name) or *leave
  out*. A folder passes its assignment on to everything in it; on the right it says where each file ends up.
* **Suggestion:** folders named like those of UberASM Tool that contain `.asm` go into their folder;
  folders next to them that their code includes (`incsrc "../retry_config/…"`) go into the top-level folder. The rest
  stays out.
* **list.txt:** for files in `level/`, `gamemode/` and `overworld/`, one line each with a number or `*`.
  If the manual contains a matching line (`* retry_gm.asm`), it is used; existing entries
  with the same number stay (as in `* a.asm,retry_gm.asm`).
* **What stays out** (examples, files for AddmusicK or Lunar Magic) is then available in the package's
  files for reading and downloading. An example you want is uploaded as a package of its own –
  one upload, one package.

After that, everything is in the UberASM tab: change assignments, a file's *Settings …* (defines grouped by the
file's sections, with the comments above them as help and a search field) or
*Edit …* as text for everything that is not a define line (macro lists, tables).

Whatever is only possible in Lunar Magic or in the game (setting objects with Extension, creating a new save file)
is described in the manual.

**"Save at least one level in Lunar Magic":** some patches (e.g. Retry System) check `$0FF0A0 != $FF`.
That is where Lunar Magic writes its version text on the first save, together with its level hacks. What
Retry needs from that is the current level number in `$7E010B`; the editor patch provides it. So it marks
the ROM the same way (`Solar Magic`, `$0FF0B4` = 0, i.e. no LM version: code meant only for LM 3 is not
chosen). The editor also recognizes its own ROMs by this mark.

## Applying patches

1. *ROM → Packages …* → *Upload package …* and choose an `.asm` or `.zip` file. From an archive, a
   common top-level folder is removed; includes and binary files (`incsrc`/`incbin`) keep their
   relative paths.
2. If the archive contains several `.asm` files, the main file is selected in the preview (see the patch's
   readme).
3. **Settings** (in the preview, later in the package details):
   - Without `patch.json` the preview shows all define assignments (`!name = value`) at the top level of the
     main file. Changed values are written directly into these lines. This way the
     configuration defines of ordinary patches can be changed too, without editing the file.
   - With `patch.json`, the options described there appear instead.
4. *Install*. Asar errors and warnings are shown.

**Conflicts** are checked before applying; on error the ROM stays unchanged. A patch is rejected
if it
- changes bytes that another patch changed, or writes into its code;
- overwrites an entry point of an installed editor patch (see [Hooks](#editor-hooks));
- overwrites protected data (existing RATS blocks: levels, graphics, palettes …);
- occupies banks `$7E/$7F` (reserved for emulation in 4 MB ROMs; Asar's freespace search is
  automatically kept away from them).

This applies to all kinds equally: external patches, UberASM, custom sprites, custom blocks, VRAM layout and
ExAnimation are all entered in the patch registry and checked against each other, regardless of the
order in which they are applied (`tools/testconflicts.ts`).

**Free RAM.** Every entry in the registry can occupy RAM. The editor's own components enter their ranges
themselves, external patches via `ram` in the `patch.json` (see below):

| Component | RAM |
|---|---|
| UberASM | `freeram` from the `list.txt` (2 bytes, default `$7FAC80`) |
| Custom sprites | sprite tables `$7FAB10-$7FAB6F`, `$7FAB9E-$7FABA9`, `$7FAC00-$7FAC17` (interface, see below), `$7FAC18-$7FAC19` |
| VRAM layout | `$7F0000-$7F3653` |
| ExAnimation | `$7FC003-$7FC004`, `$7FC00A` (Lunar Magic's bytes, which the engine uses as Lunar Magic does), `$7FC05C-$7FC05F`, `$7FC070-$7FC0FF` (between them Lunar Magic's conditional Direct Map16 flags `$7FC060-$7FC06F`, shared: other code may write them). `$7FC000-$7FC002` and `$7FC006-$7FC01C` are left to Lunar Magic (its graphics and ExAnimation code), `$7FC005` and `$7FC01D-$7FC05B` are free |

- If two entries occupy the same RAM, the second is rejected ("RAM conflict with …").
- In addition, the editor searches each patch's code for long writes (`STA $7Fxxxx`,
  `STA $7Fxxxx,x`) and remembers the addresses. If a patch writes like this into RAM that another one occupies (or
  occupies RAM that another one writes to), there is a **warning**. The search does not find everything
  (indirect accesses, `DB = $7F`), so it is not an error.
- Ranges that are an **interface** do not warn: blocks and UberASM code also write to the sprite tables,
  for example when spawning a custom sprite.
- RAM of the original game (e.g. `$7F837B`) belongs to no one and is not checked.
- Addresses in the low RAM mirror (`$0DC4`) are compared as `$7E0DC4`.

The editor's own patches are installed when a ROM is opened (see [Editor hooks](#editor-hooks)), so a
patch that changes one of their entry points is rejected.

**Removing** resets the changed bytes to their original state and frees the patch's free
space. If a patch applied later has modified this patch's code, that one has to be removed
first.

### Limitations

* **LoROM only, no SA-1.** Patches see `!sa1 = 0`. Patches meant exclusively for SA-1
  do not work.
* **Patches that require Lunar Magic do not work.** Such patches read, for example, the
  LM version marker at `$0FF0B4` or build on LM's own hooks for ExGFX, Map16 or level data.
  The editor provides its own interfaces for this (see `smwe.asm`). The level number in `$7E010B`
  exists as in LM.
* The editor sets the checksum on export; patches do not need to take care of it.

## Writing your own patches

Patches are ordinary Asar patches. For the editor, additionally:

* `!smwe` is defined as 1, `!sa1` as 0.
* Code and data go into free space with `freecode`/`freedata`. Hijacks in the original code via `org`.
  The editor detects both automatically; `autoclean` is not needed but does no harm.
* Write configurable values as **`!name ?= value`** (only set if not already defined); then
  they are passed via `patch.json` as Asar defines. `!name = value` at the top level of the
  main file works too: the editor writes the value directly into that line.
* `incsrc "smwe.asm"` includes the editor's interfaces (see below).

### `patch.json`

Optional, in the root directory of the archive:

```json
{
  "name": "Start-Powerup",
  "author": "someone",
  "version": "1.0",
  "description": "Mario starts every level with the chosen powerup.",
  "main": "startpowerup.asm",
  "requires": ["smwe"],
  "smwc": "https://www.smwcentral.net/?p=section&a=details&id=…",
  "options": [
    { "define": "powerup", "label": "Powerup", "type": "enum", "default": "1",
      "values": [ { "value": "0", "label": "small" }, { "value": "1", "label": "big" },
                  { "value": "2", "label": "Cape" }, { "value": "3", "label": "Fire" } ] },
    { "define": "keep_yoshi", "label": "Keep Yoshi", "type": "bool", "default": true },
    { "define": "timer", "label": "Time", "type": "number", "default": 300, "hint": "decimal" },
    { "define": "freeram", "label": "Free RAM", "type": "hex", "default": "$7FB000" }
  ],
  "ram": [ { "define": "freeram", "size": 1 } ]
}
```

| Field | Meaning |
|---|---|
| `name`, `main` | Required. `main` is the main file (path in the archive) |
| `options[]` | Form fields; `define` without `!`. Types: `bool` (1/0), `number`, `hex` (`$…`), `enum` (`values`), `text` |
| `ram[]` | Free RAM the patch uses: `{ "define": "freeram", "size": 4 }` (address = value of the setting or of the assignment in the main file) or `{ "addr": "$7FB000", "size": 4 }`; `"shared": true` for ranges others may write to |
| `requires` | Editor patches installed beforehand: `"smwe"` (editor patch), `"smwx"` (Map16 extension) |
| `author`, `version`, `description`, `smwc` | Shown in the dialog |

### `smwe.asm`

Generated for every patch from the ROM's current state; a file of the same name in the
patch takes precedence. Every ROM the editor opens has all editor patches, so all addresses are set.

| Define | Content |
|---|---|
| `!SMWE_LEVEL` | `$7E010B`: current level number (16 bits), set when a level is loaded |
| `!SMWE_PATCH` | 1 if the editor patch (SMWE) is installed |
| `!SMWE_SPRITE_BANKS` | 512 bytes: bank of each level's sprite data |
| `!SMWE_GFX_LO/HI/BANK`, `!SMWE_GFX_FLAGS` | 256 entries: pointers to GFX/ExGFX files, format (1 = raw 4bpp) |
| `!SMWE_LEVEL_GFX` | 512 × 8 bytes: graphics bypass per level (SP4…SP1, FG3, BG1, FG2, FG1; `$FF` = default) |
| `!SMWE_PALETTES` | 512 × 3 bytes: pointer to a level's 256-color palette (0 = none) |
| `!SMWE_BG_BANKS` | 512 bytes: bank of a level's BG tilemap (0 = original) |
| `!SMWE_LEVEL_MUSIC` | 512 bytes: a level's song instead of its header setting, 0 = header (music per level, SMWU) |
| `!SMWE_EXT_GFX` | 512 × 2 bytes: a level's BG2/BG3 graphics file (tiles 200–27F/280–2FF), `$FF` = none |
| `!SMWE_MAP16X` | 1 if the Map16 extension (SMWX) is installed |
| `!SMWE_BG_MAP16_GFX` | 8 bytes (4 tile words) per BG tile 200–FFF (SMWH) |
| `!SMWE_ACTS_LIKE` | `$1000` × 2 bytes: "acts like" of Map16 tiles 000–FFF; Lunar Magic's pointers `$06F624`/`$06F63A` point here too, so code reading acts-like the Lunar Magic way works |
| `!SMWE_MAP16_GFX` | 8 bytes (4 tile words) per tile 200–FFF |
| `!SMWE_BLOCKS` | custom block per tile: `$1000` × 2 bytes, the low word of the JMP table's address, then `$1000` × 2 bytes, its bank and the flags (both 0 = no block) |
| `%smwe_require(X)` | aborts with a message if `!SMWE_X` is 0, e.g. `%smwe_require(MAP16X)` (kept for older patches; always passes) |

## UberASM

Code per **level** (000–1FF), **overworld map** (0–6) and **game mode** (00–FF) as well as global code.
The format matches UberASM Tool 2.x; existing resources work unchanged:

* Folders `level/`, `overworld/`, `gamemode/`, `library/`, `routines/`, `other/` and a `list.txt`. An
  UberASM Tool folder is uploaded as a `.zip` (one package); the tool's own files (`asm/`, `.exe` …)
  are ignored. *Export* in the tab produces a folder for UberASM Tool again.
* Labels `init`, `main`, `end`, `load`, `nmi`, each with `RTL`. A/X/Y are 8 bits, the DBR is the bank
  of the resource (except with `;>dbr off`).
* Extra bytes: `;>bytes n` or `;>bytes any`; pointer in `$00-$01`. In the `list.txt` they follow `:`,
  e.g. `105 wind.asm : 02`.
* `library/` files: as in UberASM Tool, each one is assembled on its own (own namespaces and labels);
  their labels are then called `<file name>_<label>`. Shared routines from `routines/` are called with
  `%UberRoutine(Name)`.
* `%prot_file()`, `%prot_source()`, `%require_uber_ver()`, `%move_block()` and the sprite table defines
  (`!sprite_num`, `!14C8` …) are available.
* `global:` (`init` with `RTS`), `statusbar:` (`main` with `RTS`), `macrolib:` and `freeram:` (2 bytes) as in
  UberASM Tool.

**Differences from UberASM Tool:**
- Everything is entered as **one** patch: first one Asar run per library, then one for
  resources and dispatchers.
- Skipping `*` resources (`-file.asm`) is not supported.
- No SA-1, so `;>sa1` is ignored.
- Level resources need the level number in `$7E010B`, which the editor patch provides.

The entry points are the same as in UberASM Tool (see [Hooks](#editor-hooks)). Patches that
collide with UberASM Tool therefore collide here too.

## Custom blocks (GPS format)

A block is an `.asm` file in `blocks/`. It starts with `db $42`, followed by one `JMP` per offset;
each offset ends with `RTL`:

```asm
db $42
JMP MarioBelow : JMP MarioAbove : JMP MarioSide
JMP SpriteV : JMP SpriteH : JMP MarioCape : JMP MarioFireball
JMP TopCorner : JMP BodyInside : JMP HeadInside
; with "db $37" additionally: JMP WallFeet : JMP WallBody

MarioAbove:
MarioSide:
    ; ...
    RTL
```

* On entry, **Y:`$1693`** contain the tile's "acts like". The block can change it; the new behavior
  then applies. Example: `LDY #$00 : LDA #$25 : STA $1693` turns the block into air for this contact.
* **X** is the caller's X (sprite index for `SpriteV/H`, fireball index for `MarioFireball`). It
  is restored afterwards.
* The **data bank** is the block's own bank, as in GPS: tables of the block are read by absolute
  addresses (`LDA Table,x`). The caller's data bank is restored afterwards.
* Each block is assembled on its own, as GPS does it (two blocks may define the same macro).
* Shared routines from `routines/` are called as `%name()` and inserted only once: with the first block
  using them (after its code, with its defines); later blocks call them there. The
  standard routines of GPS 1.4.5 are built in (`change_map16`, `get_map16`, `spawn_bounce_sprite`,
  `spawn_sprite`, `shatter_block`, `glitter`, `teleport` …, with the same inputs and outputs, written after the game's
  routines); files of the same name in `routines/` take precedence. Likewise the additional defines
  of GPS (`!sprite_extra_bits`, `!bounce_map16_low` … for the custom bounce block patch).
* `list.txt` as in GPS: `200 block.asm` or `200:130 block.asm` (tile, optionally "acts like"), a range
  `332-335:130 block.asm`; GPS's `@dsc` section (Lunar Magic's tile descriptions) is not read.
  Assigning also works in the Map16 editor: *Custom Blocks …* opens the *Blocks* tab with the selected tile.

The blocks depend on the Map16 extension (SMWX), which every ROM the editor opens has. Custom blocks
work for all tiles 000–FFF.

**Which offset is called** follows from the caller of the block routine `$00F545`:

| Caller | Offset |
|---|---|
| Mario, body center point | `BodyInside` |
| Mario, side points | `MarioSide` |
| Mario, head point | `MarioBelow` when rising, otherwise `HeadInside` |
| Mario, foot points | `MarioAbove` when falling/standing, otherwise `TopCorner` |
| Mario wall-running | `WallFeet` / `WallBody` (only blocks with `db $37`) |
| Sprites (`$019441`) | `SpriteV` for floor/ceiling, `SpriteH` for walls |
| Cape (`$0295AE`) | `MarioCape` |
| Fireballs / extended sprites (`$02A6xx`) | `MarioFireball` |

This mapping is derived from the original code and not taken from Lunar Magic. Blocks that
rely on LM-specific details (e.g. exactly when `TopCorner` comes) may behave slightly
differently.

## Block packages

Many blocks on SMWCentral come as a package, e.g.:
- `list.txt`: GPS list, such as `500:025 LeftWallLedge.asm`;
- the block files;
- `Tiles.map16`: the graphics of the Map16 tiles, as a Lunar Magic export;
- `ExGFX80_BG2.bin`: the 8×8 graphics the Map16 tiles refer to, here for the BG2 slot.

Once uploaded, *Install* sets it all up together:
1. The blocks go onto the tiles from the `list.txt` – if those are taken, the blocks and the `.map16` tiles move
   together to the next free place. Without a `list.txt`, a block goes onto the `.map16` tiles (one block: all of
   them; as many blocks as tiles: one each, in order), otherwise onto the next free tile.
2. The `.map16` tiles go into the Map16 table starting at the list's first tile (without a list: where the
   `.map16` was exported from, if free), with their "acts like" unless the list specifies one.
3. The ExGFX file is stored under the number from its file name (if free, otherwise the next free one) and,
   with the level setup, put into the current level's slot: from the file name (`_BG2`, `_FG1` …), the sample
   level's slots, or the one slot the `.map16` tiles draw from. For other levels: graphics section → *Graphics* →
   slot card → "Swap …".

This also works step by step:
- *Graphics* → *Import/Export → Import (.bin) …* (4 KB = uncompressed 4bpp, 3 KB = 3bpp, otherwise LZ2-compressed);
- *Map16 tiles* → *Import/Export → Import (.map16) …* (starting at the selected tile).

**BG2/BG3:** like Lunar Magic, the editor has two additional graphics slots per level for Map16 tiles
200–27F (BG2) and 280–2FF (BG3), in the graphics section under *Graphics* as the BG2/BG3 slot cards. In the original game, this
spot in VRAM (`$2000–$2FFF`) holds the layer 1 tilemap. The slots therefore need the **VRAM patch**
("SMWV"), which relocates the tilemaps as LM does, see below. Like the other editor patches it is installed when
the ROM is opened.

### VRAM patch (SMWV)

With the patch, the layer 1/2 tilemaps in levels are 64×32 at `$3000`/`$3800` instead of 64×64 at
`$2000`/`$3000`.
- **Horizontal levels:** a 64×32 tilemap holds 32 of the 54 tile rows. All rows of both layers are
  kept in a RAM shadow at `$7F0000–$7F3653`; the tilemap holds a window around the camera, and on
  vertical scrolling rows are reloaded from the shadow.
- **Vertical levels:** they load row by row anyway; there the game prebuilds only 1 block above and 15 blocks
  below the camera instead of 8 and 23.
- **Individual tile changes** (coins, blocks … – the game's stripes) go into the shadow and, if visible, into VRAM.
  In the NMI the patch handles them entry by entry: each entry is cut where its tiles stop lying side by side in
  the moved tilemap (the end of a tile row, of a 32×32 screen's column), and what lies inside the window goes to
  VRAM by one DMA at the moved address; the shadow is written after the screen is turned on (hook `$0082B6`). Word
  by word, as before, the NMI ran past V-blank: black lines at the top of the screen, e.g. on a Yoshi coin
  (#406, `tools/testblanklines.ts`).
- **Overworld, title screen and credits** stay unchanged.

This is verified by playing every level with and without the patch using the same inputs: with the same
game state, the visible content of both tilemaps must match exactly (`tools/testvram.ts`). The
patch costs some CPU time. In frames that are already at the limit in the original, this rarely causes
one extra lag frame – in the test about 0.1 % of frames. If another patch occupies RAM in the `$7F0000` range (via
`ram` in the `patch.json`), the editor rejects it; if it only writes there, there is a warning (see
[Free RAM](#applying-patches)). Patches that use the range anyway or modify the tilemap uploads themselves
are not compatible with it. A ROM the editor made with an older version of the patch gets the current one when it is
opened (the patch is applied anew if its source differs from the registry's hash).

### FastROM

Every ROM the editor makes is FastROM: the game's code runs in the fast ROM banks `$80` and up, as in most
community hacks (ADR 0007, `src/core/fastrom.ts`). The patch
- sets the header's map mode to `$30` (`$00FFD5`);
- points the reset vector to `$00BA52`, which jumps to code in free space that writes `$420D` = 1 and enters the
  game's reset in bank `$80`;
- points the native NMI vector to `$00BA4E` (`JML $80816A`, as Lunar Magic's FastROM) and the native IRQ vector
  to `$00BA56` (`JML $808374`; Lunar Magic leaves the IRQ slow). `$00BA4E–$00BA59` are free bytes of bank 0 in
  the clean game;
- sets bit 7 of the bank byte of the game's long jumps into banks `$00`–`$3F`: 568 `JSL`/`JML` operands and the
  338 entries of 24-bit pointer tables that `JML [abs]` goes through (the game's `ExecutePtrLong`). These are
  not listed by hand or taken from Lunar Magic: `tools/fastromsites.ts` plays the clean game (boot, title
  screen with its demo, a new game on the overworld, every level with the VRAM test's input) and records
  every long jump it executes; its result is `src/core/fastromsites.ts`. A site in code an editor patch
  replaces is left to that patch.

The editor's own patches (and the routines it provides to packages: UberASM, GPS, PIXI) call and return
into the game's code in the fast banks too (`JSL $85BB39`, `JML $80F54B` …), and so does the included
ExAnimation engine (a marked change). What stays slow: long data accesses (`LDA $0xxxxx`), data bank
setups and data pointer tables (correct in either bank and not worth the bytes), the `JML` of each vector
stub (vectors point into bank 0), code the tool never ran, and routines a third-party patch calls with a
`$0x` bank, until they return. The game's `ExecutePtr` takes the bank from its caller, so it follows.
Playing the levels as the VRAM test does, 0.03 % of the game's instructions run in the slow banks, all of
them the vector stubs (`tools/testfastrom.ts` reports the share and where they were entered from;
`tools/fastromsites.ts` checks the site list against a fresh run).

The rewritten bank bytes are **not hooks**: a patch that writes over one is not rejected and gets no
warning (the code there then runs slow until it returns). The clean game's fingerprint (SMWF) compares
its blocks with them reverted, so a BPS made against the clean game (Callisto's global ExAnimation)
still finds the clean bytes there. Free space is addressed in `$80+`: the editor's own blocks and, as
Asar 1.91 always does for LoROM, a patch's `freecode`/`freedata`. AddmusicK puts its code at a fixed
`$0E8000`; the editor has its main loop hook (`$008075`) jump there as `JML $8E…` (AddmusicK's own
`!Bank` on its `JML MainLabel`), so its per-frame code runs fast. Callisto's `fastrom.bps` is not part of
a package. ROMs of older editor versions are opened without FastROM (no migration).

### Layer 2 scroll rates

The level header pairs a horizontal and a vertical layer 2 rate in one of 16 settings. As in Lunar Magic 3.40,
a level can instead have **separate horizontal and vertical rates** (*Level header → Layer 2 scroll →
Separate H/V*): None, Constant, Medium (1/2), Slow (1/32), Medium 2–4 (1/4, 1/8, 1/16), Slow 2 (1/64), Fast (1.2×),
and auto-scrolls up/down or left/right (layer 2 follows layer 1 and moves on by 1/4 to 4 pixels per frame
while the game runs). The data is Lunar Magic's: a byte per level at `$06FA00` (`SHCVVVVV`: S separate,
H the header's 4 bits are a horizontal auto-scroll, C Lunar Magic's "auto-set screens", V the vertical
rate), also read from a `.mwl` (level information byte 17). The format was learned from what a Lunar
Magic-saved ROM does in the editor's emulator, not from Lunar Magic's code. The patch hooks the level load
(`$05D915`) and the layer 2 scroll (`$00F79D`, the place Lunar Magic hooks); levels without separate rates
run the game's own code. The dialog shows what each setting does by letting the level run
(`src/core/l2scroll.ts`, `tools/testl2scroll.ts`).

### Sprite scroll fix

The game sets `$55`/`$56`, the side new tiles and sprites load on, by where Mario is on the screen (`$00F721`,
`$00F805`) – and not at all while the camera doesn't follow him (`$1411`/`$1412` clear). Code that moves the camera
itself (`$1462`/`$1464`: scrolling pipes, auto-scroll UberASM) then has sprites spawn on the side the camera moves
away from, or not at all. The editor patch, after HammerBrother's *Sprite Scroll Fix*, sets them by the way the
camera really moved since the frame before (kept while it stands still): hooks at `$00F713` (horizontal levels)
and `$00F7F4` (the vertical scroll, both kinds of levels), the game's stores at `$00F728`/`$00F80C` skipped; the
camera's last position in `$7F3683–$7F3686` (`src/core/scrollfix.ts`, `tools/testscrollfix.ts`: the camera
moved left by hand while Mario holds right on the screen's right side – the clean game spawns nothing at the left
edge, the editor's ROM the sprites it passes).

The original refuses ROMs without Lunar Magic's VRAM patch: `read1($0FFFE6)` is Lunar Magic's own setting of
it (00 none, 01 normal, 02/03 widescreen; SMW Central's hijack map – 01 in ROMs Lunar Magic 3.31 and 3.40 saved,
FF in one of 2.53), which no other known patch reads – the
baserom's 88 patches and Retry test `$0FF0A0` and `$0FF0B4` for Lunar Magic instead. Its code doesn't need the
VRAM patch (the newer release reads Lunar Magic's previous camera position `$7F831F` instead of its own RAM).
The editor writes nothing at `$0FFFE6` – Lunar Magic and other tools would take it for its VRAM patch – and has the
fix as its own patch; the original is a replaced patch.

### Title screen movement table

The game plays its title screen level with a table of 34 pairs of buttons and frames at `$009C1F` (`$FF` ends it),
read by three instructions with 16-bit addresses in bank 0. A recording made on the title screen page (*Game →
Title screen*) that fits is written there, with no code changed. One of more pairs gets the editor patch "Title
screen movement table", installed then – not when the ROM is opened, since the community's patches of the title
screen use the same place – and applied anew with every recording after: the game's format in free space, read by a
routine there. The game's place in the table (`$1DF4`) counts pairs instead of bytes then, so it holds 254 pairs.
Hooks: `$009C6F` (`JSL` to the routine, which returns the pair's buttons; the game's own load of the next pair is
skipped), `$009C82` (three `NOP`s where the game loaded the buttons) and `$009C93` (the game's second read of
the buttons, which tells whether the Select bit is set, becomes a `BVS` on the routine's flag). The game's own table
stays where it is, unused; removing the patch brings it back.

Beside the community's patches of this place – *No Title Screen Movement* (`$009C82`), *Playable Title Screen*
(`$009C67`), *Multiple Title Screen Demos* (`$009C6C`), Lunar Magic's Title Moves playback (`$009C6F`): they change
the code the patch hooks, so with it installed they are refused as a conflict. *Remove the patch* on the title
screen page takes it out again (the game then plays the table it had in place). Without it they install as on the
clean game, and the title screen page shows what the game does then – played by the player, no buttons, or buttons
from something the editor doesn't read – instead of a movement. The patch is installed only where the reads of the table found by emulation are the clean
game's (`src/core/titlemovement.ts`, `tools/testtitlemovement.ts`).

### Nintendo Presents picture

In the game Nintendo Presents is four OBJ on an empty screen. In a ROM the editor opens it is a picture
(`src/core/presentspicture.ts`) with graphics files, a palette and a tilemap of its own, as a level has a
background: seven slots of uncompressed 4bpp files (128 tiles each), the 8 BG palettes and 32x28 tiles of 8x8 on BG1
in mode 1. The editor patch "Nintendo Presents picture" is installed with the others when the clean game is opened
(ADR 0004). Every picture is written into the patch's data in place.

**The game's logo taken over.** The picture a ROM begins with is the game's logo. When the patch is installed the
clean game is emulated from power-on to the screen (`src/core/presents.ts` `gamePictureOf`), and what its OBJ show
there – each one's place, pixels and palette, as OAM, VRAM and CGRAM have them; nothing is read from the game's
tables – becomes: a graphics file whose first tile is empty and whose next are the logo's 15 tiles as they lie on the
screen (two rows of the file's sheet: the file shows the logo), written as a new ExGFX file under the highest free
number (`DFF`: the low numbers are what a hack's own files and the community's resources take); the tilemap, empty but
for the logo's tiles at columns 12–19 of rows 14–15; and the palette, the 8 sprite palettes as that screen has them
with the back area colour black. The time is the frames the game was seen to count (64), with no fades. All of it is
kept in the ROM a second time (a block of its own, LZ2: the file, the tilemap, the palette, the time; only the
editor reads it), from which "Reset to the game's logo" writes the picture again – into a graphics file that still
has the logo's tiles, else a new one. The graphics files a picture replaced or reset leaves – a logo's file drawn
over, an imported image's – are removed from the ROM in the same edit where nothing else is known to use them and
the page's dialog says so (`src/core/presentsedit.ts` `pictureFilesLeft`: no level's and no submap's graphics slot has
the file and no package brought it; code that loads a file by its number is not looked into, hence the question);
the others stay in the ROM.
With that picture the screen is the game's: emulated from power-on, every frame until the title screen's load is,
pixel for pixel, the frame the same ROM without the patch shows, in the same frame, with the same sound and the same
machine on the title screen (`tools/testpresentspicture.ts`).

Hooks: `$00940F` for the timing (below), and `$0093EA` (7 bytes, `LDA #$01 : STA $0D9B : LDA #$20` in the game's setup of the screen, game mode 00: after the
logo's graphics and the palette are uploaded, before the game's `JSR $93FD` writes the main and sub screen from X and
Y). The routine does what the game did there, uploads the slots' files, the tilemap and the palette, sets BG1's
tilemap and graphics addresses (`$2107`, `$210B`) and layer 1's Y position (`$1C`), and returns X with BG1 added to
the main screen and the OBJ taken out of it: the game still writes its logo's four OBJ to OAM, they are not drawn.
The game runs the code at `$0093EA` a second time, in game mode 10, when a new file's intro level is set up: the
routine acts in game mode 00 only. Nothing else of the game's code changes: the sound's code at `$0093C0` (5 bytes),
which AddmusicK rewrites, is the game's. The community's patches of this screen – *Nintendo Presents Logo Expansion*
(`$00939A`, `$0093B4`), *128x128 Nintendo Presents Logo* (`$00939A`, `$0093C6`, `$0093D4`), *Nintendo Presents Custom
Palette* (`$0093D7`), *Intro Logo* by Roy (`$00940F`), *Mode 3/8bpp Nintendo Presents Screen* (`$009414`) – draw or
time OBJ and palettes the picture does not show or count: the picture is what replaces them. One that changes a hook
of the patch (`$0093EA`–`$0093F0`, `$00940F`–`$009413`) is refused as a conflict, as for any editor hook.

Everything is uploaded by DMA from the ROM as it is stored, nothing unpacked: the tilemap is the screen's 28 rows
(1792 bytes), a slot's file 4096 bytes. The palette and the tilemap lie in the patch's own free space at an address
of a multiple of 256 – 2048 bytes, 8 ROM pages that hold nothing else: the editor keeps what it learned of the
emulated game by the pages read (`src/core/romdeps.ts`), and a stroke or a colour changes none that another byte
is in. A picture is written into them in place. The game's setup gets to the hook at scanline 44 of
its last frame and has until the NMI at 225; a slot's file takes 24 scanlines, the tilemap and the palette 12. So the
screen comes in the frame the game's comes in – with each of the seven slots loaded it comes a frame later (the
screen is black a frame longer; the page says so).

A slot without a file has no tiles of its own: BG1's graphics there are what VRAM holds – nothing defined at
power-on on a console, a level's graphics after a reset. So where the tilemap names a tile of such a slot, the slot's
word in the data is `$FFFF` instead of the "none" `$00FF` (`writePicture` decides it from the tilemap) and the patch
clears the slot's 128 tiles, a DMA of a zero byte with a fixed address, in a file's 24 scanlines: the tile is an
empty one, on the page and in the game (#571). A slot the tilemap does not name is left out and costs nothing – the
game's logo as taken over loads one file.

Where it goes, learned by emulation (`tools/testpresentspicture.ts`):

| | |
|---|---|
| BG1's graphics | VRAM `$6000`. Tiles `000`–`07F` are the game's: its sprite graphics file GFX00 as loaded for the logo's OBJ, of which its NMI writes a few tiles anew every frame – not the picture's, not offered to paint with; the slots are tiles `080`–`3FF`: slots 1–3 at `$6800`–`$7FFF`, slots 4–7 past VRAM's end at `$0000`–`$1FFF` |
| Tilemap | VRAM `$5C00`: the fourth screen of layer 3's tilemap, of which the game's sub screen shows the first |
| Palette | CGRAM `$00`–`$7F`; colour `$00` is the back area colour. `$0701`, from where the game's NMI writes the fixed colour every frame, is set to black: the screen's colour math (`$2131` = `$20`) adds the fixed colour to the back area, and with the colour there too it showed twice as bright. Colour `$64` is the game's: its NMI writes its flashing yellow there every frame, on this screen too |
| Scroll | the game's NMI writes it from layer 1's position every frame; Y is -1, so that the console's first line is the tilemap's first |

All of this the title screen's load writes anew: the title screen is the same machine as without the patch –
VRAM, CGRAM, the PPU's registers and RAM, byte for byte. (Layer 3's graphics at `$4000`–`$4FFF` are loaded once at
power-on and `$2000`–`$2FFF` is never written by the load; the picture touches neither.)

**Timing.** The picture has a fade in, a time and a fade out, each in frames (0–255, 1–3600, 0–255), in the patch's
data. The game shows the screen at once at full brightness, counts one byte of frames down (`$1DF5`, set from
`$0093C6`) in its routine of game mode 01 (`$00940F`: `DEC $1DF5 : BNE + : JSR $B888 : INC $0100 : + RTS`), then
unpacks GFX32 and GFX33 (`$00B888`: 38 frames in which the picture stands) and goes on to game mode 02, which fades
the screen out, a step of brightness every two frames. A second hook, `$00940F` (5 bytes, `DEC $1DF5 : BNE +` →
`JSL Tick : NOP`), puts the patch's count in the game's place:

| | |
|---|---|
| Fade in | *n* frames: brightness (`$0DAE`) `⌊15·k/n⌋` in frame *k*; the first hook sets it to 0. 0: none, as the game |
| Time | the frames at full brightness (16 bit in the data; the game's own byte is not read any more) |
| the game's load | `Tick` returns behind the hook: `JSR $B888`, and with no fade out `INC $0100` – the game's own fade follows |
| Fade out | *n* frames after the load: brightness `15 − ⌊14·k/n⌋`, down to 1; then `Tick` returns to the game's `INC $0100`, and game mode 02 takes the step to black and goes on as it does. 0: the game's own fade |

`Tick` returns into the game's routine by changing its return address (to the `NOP`: the game goes on; to the `INC`;
to the `RTS`) – in the bank the game runs the routine in, which is `$80` in the editor's image; the load alone is
called with the `RTS`'s address pushed under the routine's. The brightness is computed with the console's multiplier
and divider (`$4202`–`$4206`). The count is in `$1DF4`–`$1DF5` (the frames) and `$1DF6` (0 fading in, 1 the time, 2
fading out): the game does not use them before the title screen's load, which writes them anew, and the patch leaves
them at 0. With no fades and the game's time, every frame's brightness, the time the game mode lasts, the sound and
the title screen after it are as without the patch – a ROM begins so –; with fades the game mode lasts fade in + time + 38 + fade out − 1
frames (the fade out's first frame is the load's last) and the title screen is the same machine still.

**Sound.** The game asks its sound driver for a sound in its setup of the screen (`$0093C0`:
`LDA #$01 : STA $1DFC`, its coin, a sound effect): a number in one of the driver's four ports in RAM (`$1DF9`,
`$1DFA`, `$1DFC`: sound effects; `$1DFB`: the song), which the NMI sends the driver when the screen comes. AddmusicK
rewrites that code to `LDA #$1E : STA $1DFB`: there the coin is a song, and sound effects are played with the samples
a song has loaded – without a song on this screen they are silent. The patch leaves the code alone. Its data has the
picture's sound in four bytes, the song and the sound effect apart:

| | |
|---|---|
| Sound effect | a port (0: the game's; else 1, 2 or 4 for `$1DF9`, `$1DFA`, `$1DFC`) and a number (0: none). With a port, the three sound effect ports are cleared and the number written to the picture's |
| Song | whether it is the picture's (0: the game's) and a number (0: none), written to `$1DFB` |

The first hook does this – after the game's code, before that NMI. With "the game's" of both the patch does nothing
there and the ROM plays what its code asks for, whatever a sound driver made of it. What that is the editor learns
by emulation (`gameSound`: the numbers the game's code – not the patch's – writes to the ports before the screen
shows). Emulated (`tools/testpresentspicture.ts`): the driver is sent the picture's numbers and nothing else, the
screen, its time and the title screen after it are the same; with a song inserted by AddmusicK, listened to with the
sound unit emulated, no song is silence, a song of the music project sounds, and a sound effect sounds with a song
only. The sound's bytes are, as the timing's, not among the picture's own. On the page the screen is played with the
sound unit emulated (`src/core/apu.ts`): what sounds is what the ROM's driver makes of the numbers.

The time ends at a minute because the
editor's emulator boots through the screen for every look at the game: its boot, the overworld's reset and a save's
load give the game the picture's frames on top of their 2000 (`bootFrames`). The timing's bytes are not among the
picture's own (`pictureDataMask`): after a change of them the page runs the game to the screen again.

The patch scrolls layer 1 to Y -1: the console does not show its scanline 0, and at scanline V a BG shows its line
V + scroll – so the tilemap's first line is the screen's first, and an OBJ at Y (shown from scanline Y + 1) is at the
picture's line Y. The editor's emulator draws it so too (`src/core/ppu.ts`, `tools/testppulines.ts`).

### Level heights

A horizontal level without layer 2 objects can be taller or shorter than the game's 27 rows, as in Lunar
Magic 3.00 (Vitor Vilela's level height hack): *Level header → Level height* offers Lunar Magic's sizes 00–1C
(28 to 896 rows; 1D–1F are left out: they have more than 32 screens). The level data's 0x3800 bytes are shared by the
screens, a screen taking as many bytes as the level is high in pixels: the taller the level, the fewer screens
(size 0D: 56 rows, 16 screens; 1A: 298 rows, 3 screens). Heights the level's screens, objects or sprites don't
fit in can't be chosen.

The data is Lunar Magic's: a byte per level (`TB0MMMMM`, M the size; Lunar Magic's T and B are kept), here at
`$06CA00` (Lunar Magic keeps its table next to its own code), also read from a `.mwl` (level information byte 16).
Below row 31 objects are placed by screen jumps with a subscreen of 32 rows (`000HHHHH 0000VVVV 00000001`; the
new screen flag keeps the subscreen); subscreens 16–27 (size 1C: one screen of 896 rows) by Lunar Magic's swapped
screen jump, extended object `$03` (`000VVVVV 0000HHHH 00000011`, the patch's handler sets the screen; read from
Lunar Magic's code at `$0DE1E0` in a Lunar Magic-saved ROM, #117), sprites in Lunar Magic's new format (header bit 5; `$FF V` sets the
subscreen, `$FF $FE` ends the data, `$FF $FF` is a sprite starting with `$FF`). Only levels taller than 32
rows use subscreens. The sprite memory is the header's bits 0–4. All of this was learned from a Lunar
Magic-saved ROM in the editor's emulator (what Lunar Magic's code sets as the level's height per size, where
it puts objects after a screen jump) and from level files Lunar Magic 3.71 exported, not from Lunar Magic's code.

The patch makes the game's own level load build such a level, which is what the editor shows: the level's
setup (`$05D928`) takes the screen size for the level's size, each object (`$0586BB`) its address from the
screen, the subscreen and the high Y bit, and where objects go on to the next screen (`$0DA963`, `$0DA9D6`,
`$0DA9EF`, the places Lunar Magic changes) they step by the level's screen size; Direct Map16 and
prefabs too. Those three places are Lunar Magic's: a patch written for a Lunar Magic ROM that changes them is
not compatible. After the load (`$058091`) the size is cleared, so loads without the setup (the credits) are
the game's. Levels of the game's size run the game's code (`src/core/levelheight.ts`,
`tools/testlevelheight.ts`).

**Playing** a taller level works as in Lunar Magic: the same RAM (`$13D7` the height in pixels, `$0BF6–$0CF5`
the screens' Map16 addresses, which the game's mode tables of horizontal screen pointers now point to) and
mostly the places Lunar Magic changes, learned from what a Lunar Magic-saved ROM does in the emulator; the
code is the editor's.

- Finding a block below row 26 – Mario, sprites, line guides, bounce blocks, the cape, extended sprites,
  wall-following sprites and sprites checking the block ahead: the limits the game has (`CMP #$01B0`, a Y
  high byte below 2) follow the height, the screens' addresses come from RAM. Changing a tile (`$00BEB0`, also
  PIXI's `ChangeMap16`/`GetMap16`) works on every row; a sprite is erased below the level's height.
- The camera goes down to the height less `$F0` (the game's `$C0`). Like Lunar Magic, the game's lower bound
  of `$C0` while Mario hasn't scrolled the camera up stays, so the camera follows a jump where the game's
  would stay at the bottom.
- The tilemap (SMWV): a window of 16 block rows follows the camera; the rows entering it are built from the
  level data each frame (at most two, 32 block columns around the camera, each block's tiles from the game's
  renderer at `$058A66` or the code a patch put there, e.g. the Map16 extension's), columns are built from the
  window's first row on.
- Sprites load from Lunar Magic's new format (`$FF V` marks subscreen V) with the subscreen in their Y high
  byte – normal sprites, shooters, generators and the groups the game spawns; the editor's PIXI runtime takes
  the markers through the same code.
- Entrances: the game's table positions don't reach a taller level's rows. Lunar Magic 3.00's entrances
  can put Mario at a tile of the entrance screen (main entrance: `$05DE00` bit 5, X bits 4–3 there and bits
  2–0 in `$05F200`, Y bits 9–4 in `$06FC00` and 3–0 in `$05F000`; secondary entrances: `$05FE00` bit 6,
  X bits 4–3 there and 2–0 in `$05FC00`, Y bits 9–4 in a table of the editor's at `$06CC00` (Lunar Magic
  keeps it with its code, at no fixed place; nothing reads it but the entrance code – no .mwl carries
  secondary entrances, community code reads only the RAM – so the editor's own place costs nothing) and 3–0 in
  `$05FA00`). The camera can start relative to Mario (`$06FE00` / the
  editor's `$06CE00` bit 7): 16 × the 5-bit signed offset made of `$06FC00` bit 6 (secondary: `$06CC00` bit 6)
  and the FG/BG start Y bits, inside the level; the BG then shows its bottom when the camera is at the
  level's (its height in rows − 1 in `$06FE00` bits 4–0) or, with `$06FC00` bit 7, starts at the FG + 16 ×
  that offset (`$10`: at 0). For the bottom the patch lets the code that moves layer 2 each frame (the game's at
  `$00F79D`, or the separate rates') place layer 2 once with the camera at the level's bottom, at the first
  camera update after the load, and sets layer 2's offset (`$1417`) from that – at every rate the BG shows its
  bottom there, without a copy of the rates. The format is Lunar Magic's (the bit layout as the SMW speedrunning wiki's
  *Level Data Format* gives it; what each value does as observed in a Lunar Magic-saved ROM). In a level with
  a size the editor places entrances at tiles with the camera 10 rows above Mario. The level header dialog sets
  the camera start (the FG/BG start Y, or rows above Mario – horizontal levels only, the patch ignores it in
  vertical ones) and, for every horizontal level, the BG start of its relative entrances (bottom-aligned by the
  BG's height, relative to the FG by −15 to +15 rows, or at 0, as Lunar Magic's *Change Layer 1/2 Settings*).
  Moving an entrance, creating one and test play from a spot keep these settings (as Lunar Magic 3.50 can
  drag entrances); only a tile entrance with the game's camera gets the relative one. Test play from a
  secondary entrance starts with its own camera start. `tools/testfgbginit.ts` checks by emulation that test
  play starts FG and BG where each setting puts them. The entrance's slippery bit of Lunar Magic (I of the main
  entrance's `IWPXXtTT` and the secondary entrance's `IPXXDAAA`) makes the level slippery: where the patch sets
  face left and water (`$009708`, after the game's entrance action) it sets `$86` to `$80`, as the game's action 5
  does (`$00A6DE`); without it `$86` stays as the action left it.
- The midway entrance (Lunar Magic 3.00's): four bytes per level in Lunar Magic's layout – `SWOHXAAA` (slippery,
  water, own settings, the midway screen's bit 4, X bit 4, action), `YYYYXXXX` (tile Y and X bits 3–0),
  `RL--ffbb` (camera relative to Mario, face left, the FG/BG start Y or offset bits 3–0; bit 5: Lunar Magic's
  redirect to another level, kept but not played) and `-FYYYYYY` (offset bit 4, Y bits 9–4). Lunar Magic keeps
  them with its code; the editor at `$07E800`, `$07EA00`, `$07EC00`, `$07EE00` (free in the game; nothing but
  the entrance code reads them). Where the game takes the midway screen (`$05D9BD`, into `$13CD`, which its
  tape needs nonzero to set the checkpoint) and puts Mario on it (`$05D9DE`) the patch adds bit 4 of the screen; with O set Mario goes to the screen as to the main entrance (`$05D9EC`, vertical levels too),
  then to the tile, with the midway's action, camera start, face left, water and slippery instead of the main entrance's
  (`$13CF` tells the entrance code the midway point was taken). Levels without them load as in the game;
  `tools/testmidway.ts` checks by emulation that every main level entered at its midway point does, and where
  own settings put Mario, the camera and his options.
- A standard screen exit with w (`0000wush` without s, Lunar Magic's "go to midway entrance") leads to the
  target's midway entrance when it has its own settings, else to its main entrance – as Lunar Magic plays it
  (read from its code in a Lunar Magic-saved ROM: where the game takes the main entrance's action it checks
  the exit's w for a sublevel and puts Mario at the midway entrance's tile, leaving `$13CF` clear). The patch
  keeps the flags of every exit Mario leaves by (`$05D7C5`, into `$7F3679`), and where the game sends a
  sublevel to its main entrance's screen (`$05D9B8`) such an exit goes to the midway screen instead, with the
  midway's action and FG/BG start; bit 7 of `$7F3679` then tells the entrance code to use the midway's tile,
  camera and options. `tools/testmidway.ts` checks it by going through a pipe.
- A screen exit with u (`0000wush`, Lunar Magic's new-style exit) leads into either bank: where the game takes
  the target's high byte from the overworld submap (`$05D7CE`) the patch takes the exit's own h, and its own s
  decides whether it is secondary (into `$1B93`; the game's is the s of the level's last exit, set when the
  exits are loaded). A secondary entrance's level has its own high bit, D of `IPXXDAAA` (`$05D836`, where the
  game takes the entrance action; the game's is the entrance number's), set for the game's entrances 100–1FF
  when the clean game is patched, so they lead where they did. Both places are Lunar Magic's (read from its
  code in a Lunar Magic-saved ROM: its old-style exits take the high bit from the translevel instead). Exits
  without u behave as in the game. The editor writes every exit with u, with the target's full number, and
  the game's exits get u, their h and s when the clean game is patched (`newStyleExits` in `exitgraph.ts`):
  h from the submap the game plays the level from – its overworld tile's (the main map is submap 0), on
  through exits – and s of the level's last exit, so no exit depends on the overworld any more (moving a
  level tile to another submap would change where an old-style exit leads). In the game every level is
  played from a submap of its own bank, so they lead where they did. Community code that writes `$19B8`/
  `$19D8` itself goes the same way: GPS's teleport routine writes u and h. `tools/testexitbank.ts` checks it
  by emulation: every exit of the game taken from a game in progress (Mario on the level's overworld tile)
  arrives where it does in the clean game, an old-style exit of a level played from the other bank's submap
  is made new-style leading where the game leads it, old-style exits of a 0xx level on the main map
  (standard, and secondary through an entrance 0xx), and a GPS block teleporting from 105 into 015.
- A secondary entrance can lead back to the **overworld** (Lunar Magic 3.00's "Exit to overworld"; *Entrances/
  Exits → Leads to → Overworld*, or the secondary entrances dialog). The format is Lunar Magic's (the SMW
  speedrunning wiki's *Level Data Format*): E (bit 7 of the editor's `$06CC00`) set, `$05FA00` is the location
  index, `$05FC00` the base event, `$05FE00` `--ETDAAA` (E another base event, T teleport to the location, D the
  level's bit 8, AAA the action), `$05F800` the level it belongs to. Where the game takes the entrance action
  (`$05D836`, the place Lunar Magic changes) the patch loads the overworld instead of the level, as Lunar
  Magic plays it (read from its code in a ROM Lunar Magic 3.71 saved such an entrance in): game mode `$0C` with
  the action's exit in `$0DD5` (0 nothing passed, 1 the normal exit, 2 the secret exit, 7 → `$80`: the turn
  ends, in a 2-player game the other player's turn; a passed level also sets `$13CE` and `$1DE9`), with E the
  base event in `$1DEA` (else the one of the tile Mario entered the level from; the event run is it, + 1 for
  the secret exit), with T the game's star/pipe warp to the location (`$1DF6`, `$1B9C`). Lunar Magic's actions
  3–6 (its secret exits 2 and 3) are kept but not offered: the overworld runs them as the normal exit. The
  base event is chosen by the level exit that runs it (the game's base events per translevel, `$05D608`), the
  teleport destination by clicking the tile on the overworld map: the editor uses the index of a star, pipe or
  location leading there, or gives the tile a location of its own. `tools/testowexit.ts` checks every action,
  base event and teleport by emulation (they did the same in a Lunar Magic-saved ROM).

The emulation check (`tools/testlevelheightplay.ts`): levels of the game moved down into taller levels play
exactly like the game's – Mario and every sprite at the same positions under the same input, the same visible
tiles whenever the cameras are the same; a pipe in the moved part leads where the game's does, a secondary
entrance there puts Mario at its tile. Still the game's: the BG of a level without the relative camera
(it scrolls past its 27 rows), Lunar Magic's T and B bits of the size byte.

### Overworld teleports

The overworld's star/pipe table has 0x100 entries, as in Lunar Magic 3.00 (LM help
`ov_overworld_locationteleport.htm`): the game's four tables of 27 words (`$048431` the tile an entry is taken
from, X with the submap in the high byte, `$048467` its Y, `$04849D` the destination's pixel X with the submap
in bits 9–12, `$0484D3` its pixel Y) move to free space with 256 entries each, the game's copied into the
first ones; an entry without a tile (`$FFFF`) is a location only teleports lead to. Where the game searches
the tile Mario stands on (`$048509`, from the last entry down) and puts him at the destination (`$048543`) the
patch reads its tables; `$1DF6` holds the entry's number instead of its word offset, as in Lunar Magic, whose
secondary entrances to the overworld put their location index there. `tools/testowexit.ts` checks that the
game's star and pipe tiles warp as in the clean game.

The **exit path** table has 0x80 entries, as in Lunar Magic 2.40: walking onto an exit path tile (`$04961C`) the
game looks for the entry of Mario's pixel position and submap (`$049A24`, 14 entries from the last down: 5 bytes
where he is – Y, X, submap –, 5 where he goes, 2 the tile he goes to) and puts him there on the other submap,
walking on. A JSL at `$049A35` (the place SMW Central's hijack map gives for Lunar Magic's) runs the patch's
search instead; its tables' addresses are at the routine's `+$11`, `+$2C`, `+$48`, where Ankouno's
`OverworldTables.asm` finds Lunar Magic's (the entries' layout is the game's). The game's 14 entries are copied.

The **Koopa Kids' places** (`$048E49` X, `$048E4F` Y, 3 entries): Mario meeting a Koopa Kid on tile 49, 4A or
4B and losing to it is put there on his submap afterwards (`$048EBD`); set in place.

**Overworld links** (*Overworld*, *Overworld links*): every star/pipe and exit path entry is drawn as an arrow,
one that the target leads back from as one arrow both ways. Dragging from a tile to another links them – an exit
path tile (`owpaths.ts` tells which tiles are, and one an exit path already starts at, as the game's cave) by an
exit path, with the side its path goes on found from the path tiles around it, a tile Mario stops on by a
star/pipe link, a Koopa Kid's tile by its place (on the submap of its tile); a tile on the other map region is
chosen after the source. The editor takes the entries the tiles had, else unused ones; a star/pipe entry that
exits to the overworld teleport to stays their location where it is (the star gets another entry, and moving the
location leaves the star leading where it did). As all 14 of the game's do, Mario leaves an exit path tile when he is half a tile before
it on its path's side and comes out half a tile outside the target, on the side away from its path. The locations
exits to the overworld teleport to are drawn dashed from the tiles of the levels whose exits lead through them,
and moved by dragging.
`tools/testowlinks.ts` checks that the clean game's links made again change no byte, that the game's exit path
routine puts Mario where the clean game does and at each link's target, that an exit path in the table's last
entry and one made both ways lead to their targets, that walking onto the main map's exit to Yoshi's Island
arrives as in the clean game, that a star link made warps and that losing to a Koopa Kid puts Mario at its
place.

### Translevels per level tile

The game numbers the overworld's level tiles by scanning layer 1 (`$04D7F2`): the n-th level tile enters
translevel n, so a level tile placed or removed shifts every later level's number, and with it its name, base
event and flags. As in Lunar Magic, the patch replaces the scan with a table of the 0x800 layer 1 tiles'
translevels, LC_LZ2 compressed in free space and decompressed to `$7ED000` (its address the operand at
`$04D803`, its bank at `$04D808`, where Ankouno's `OverworldTables.asm` finds Lunar Magic's); the rest of the
game's routine stays (the initial flags `$04D678` of each tile's translevel to `$7ED800`, the passed events).
The clean game's tiles get the translevels its scan gives them; `tools/testleveltiles.ts` enters every level
tile by emulation and compares the translevel with the clean game.

### Overworld layer 1 tiles 100–1FF

Lunar Magic's expansion of the overworld's layer 1 Map16 to 0x200 tiles, as in a ROM it saved (#90): each tile's
high byte (its Map16 page) in a map of its own, LC_LZ2 compressed in free space and decompressed to `$7FC800` right
after the translevel table (its address at `$04D822`, its bank at `$04D827`; the game clears `$7FC800` there and
already draws layer 1 from tile words, `$04DCF2`); the tiles' Map16 (8 bytes each, 0x1000 bytes) moved from
`$05D000` to free space, pointed to by the first of the pointers the load puts at `$0FBE` (`$04DC3B`), the load's
drawing (`$04DCBC`, bank `$04DCC1`) and the bank of the rows drawn as the map scrolls (`$058B22`, which the Map16
extension's renderer takes too). The code from `$04D7F2` to the second decompression is Lunar Magic's byte for byte;
after it the editor's own (the initial flags, by a JSL to free space, and the event tiles' properties again), then
the passed events as in both. New tiles C1–1FF start as tile 00. The game reads the low byte (`$7EC800`) where
Mario walks, enters levels and events reveal or destroy tiles: there a tile 1xx does what xx does (learned, as the
path kinds are). `tools/testowpages.ts` reads a ROM Lunar Magic saved with the expansion as the game shows it and
checks the editor's ROM by emulation.

### Level tile settings

A level's settings on the overworld (*Overworld*, a level tile selected; Lunar Magic's "Modify Level Tile
Settings", LM help `ov_overworld_modify_level.htm`), all per translevel except the reveals:
- the **base event** (`$05D608`): its normal exit runs it, secret exit n the event n after it;
- the **direction each exit enables** (`$04D678`, normal exit bits 7–6, secret exits 1–3 bits 5–4, 3–2, 1–0;
  0 up, 1 down, 2 left, 3 right): passing the level with it enables walking that way from the tile (the
  game's own code, all four exits; a flag of `$1EA2`, the joypad's bits right, left, down, up);
- the **initial flags**, `$1EA2` of a new game: the directions, passed, midway point, and Lunar Magic's
  *no entry if passed* (bit 5) and *save prompt* (bit 4). The game sets 8 translevels' flags from a list
  (`$009EE0`); as in Lunar Magic, the patch copies a table of all 0x60 into the new file instead (`$05DDA0`,
  by a JSL at `$009F19` to `$05DD80`), its contents the flags of the clean game's new file (emulated). Where
  the game enters a level (`$049199`, code at `$03BA50`) a passed level with *no entry* isn't entered; where it
  decides on the save prompt after a level (`$048F8A`, code at `$03BA10`) a level with *save prompt* counts as
  the last tile of the game's list of save tiles (`$048F7F`), whose loop then goes on from the compare
  (`$049001`). Places and bits as SMW Central's hijack map gives them and Lunar Magic's code in a ROM it saved
  uses; the editor's code is its own. As there, the prompt comes when passing the level runs its event (the
  game's save tiles prompt on every pass). Always installed: a level without the two flags plays as in the game.
- **revealed on events** (any layer 1 tile): the table of the tile each event reveals (the game's `$04D85D`, an
  `$7EC800` offset per event, 0 none; moved by the event steps patch, its pointer at `$04DA74`); revealed, the
  tile becomes its counterpart in the game's reveal list (`$04DA1D` → `$04DA33`).

`tools/testleveltilesettings.ts` checks by emulation that a new game starts with the clean game's flags and
those set, that passing Yoshi's Island 1 with each of its four exits enables the direction set, that *no
entry* and *save prompt* work (a castle still prompts without the flag) and that a tile set to be revealed by
an event is.

### Event steps

An event changes layer 2 in **steps**: a 6x6 or 2x2 piece of the event tile storage written at a position of
the layer 2 tilemap (`$7F4000`, the game's `$04E4A9`); its standard steps fade in one after the other on the
submap Mario is on, its silent ones are written at once when it ends. The patch brings the clean game into
Lunar Magic's layout, as Ankouno's `OverworldTables.asm` and SMW Central's hijack map describe it and Lunar
Magic's code in the ROMs it saved does (the editor's code is its own):
- the steps (4 bytes: storage index, tilemap position) in free space, their pointer the operands at `$04E49F`,
  `$04E709`, `$04EE5A` (+ 2 at `$04E4A4`, `$04E710`, `$04EE3F`); an event's steps by the dividers at `$04E359`;
- the storage in free space: tile numbers (`$04E4B0`/`$04E4BB`, `$04EAF5`), their YXPCCCTT in LC_RLE1
  (`$04DD45`/`$04DD4A`, decompressed to `$7F0000`); indexes below `$0900` (`$04E4C0`, `$04E745`, `$04EAD8`,
  `$04EE5E`) are 6x6 pieces;
- the silent steps: a JSL at `$04E9F7` with a divider per event (the code's `+$0D`), 16-bit tiles (`+$22`: a
  storage index on layer 2, a Map16 tile on layer 1), positions (`+$28`) and layers (`+$34`); a JSL at
  `$04DCA5` writes the layer 2 ones of each passed event when a file is loaded, after its standard steps;
- 0x78 events: the loops at `$04D859` (the translevel patch's) and `$04DCAA`, the reveal tables moved and
  extended (`$04DA74`, `$04EC8C`, `$04ECBA`, `$04ECC5`, `$04ED97`, `$04EDBE`; VRAM `$04EDB8`).

The translevel patch decompresses the YXPCCCTT again on every overworld load (`$04DD40`): in a level `$7F0000`
is the VRAM patch's, and an event after a level would fade in with wrong palettes. It calls the routine long and
drops the bank an RTS leaves: Free $7F0000 (the Romhack Races baserom's `free_up_ram.asm`) ends it with an RTL.

The user paints an event as the map after it (*Overworld*, *Paint*: the event by the level exit that runs it).
The editor finds its steps: the tiles that changed to the map before it (the events before it in number order),
as 6x6 pieces where one covers at least a third changed tiles and no tile another event writes, else 2x2; each
where the storage has the same tiles, else in free places. Pieces on the submap of the level running the event
(the camera the game sets there) are steps, ordered along the path from the level tile; the rest are silent.
The timeline under the map shows the steps: dragging one changes the order, *Reverse* turns it round, *Play*
shows the path fade. `tools/testevents.ts` checks that the patched ROM shows every event progress as the clean
game; `tools/testeventpaint.ts` that every clean event painted as it is keeps every progress, and that a change
painted for Yoshi's Island 1 appears in the game step by step in its order when the level is passed (silently
on the main map), also reordered.

### Layer 1 events, reveals, destroyed level tiles

The rest of what an event changes, painted and set without a mode of its own:
- **layer 1 changes**: silent steps on layer 1 (the event steps patch's tables, layer 0: a Map16 tile at a
  `$7EC800` offset), written when the event ends and on every overworld load after it, VRAM not refreshed (Lunar
  Magic's layer 1 event editor: for other submaps and tiles not seen). The user paints layer 1 while the event is
  chosen; its changes are the tiles that differ from layer 1 as after it without them (emulated on a copy of the
  ROM). A level tile painted where no tile entered a level gets a free translevel.
- the **reveal list** (*Overworld*, *Overworld options …*, tab *Reveal list*; Lunar Magic's "Edit Reveal Tile List"): the game's
  0x16 pairs in place (`$04DA1D` → `$04DA33`), also those for tiles 52–54 the game doesn't use.
- **destroyed level tiles** (a tile's properties, *Destroyed on*; Lunar Magic's "Destroy Level Tile Settings"):
  the game has 0x10 entries of an event and a tile (`$04E5D6`, `$04E5B6`; its loop at `$04E677` reads 0x18, the
  rest being the next tables); as in Lunar Magic, the patch moves them to free space with 0x18 (pointers
  `$04E67C`, `$04E69C`; event `$FF` none). One tile per event. Where the game destroys a castle's top, it writes
  the tile below it at offset + `$10`, which on a 16x16 block's bottom row (rows F and 2F) is the block to its
  right; a JSL at `$04E6C5` finds the tile below there too. `$04DA98` turns off the game's unused second tile
  of a revealed tile 54, as Lunar Magic does. What destroying a tile does is learned by running the game's code
  on a map holding it; the setting is shown on such a tile and on the level tile below a castle's top.
  Places as SMW Central's hijack map gives them and Lunar Magic's code in the ROMs it saved uses; the editor's
  code is its own.

`tools/testl1events.ts` checks that the patched ROM shows layer 1 at every event progress as the clean game, that
a layer 1 change, a reveal list entry and a destroyed tile show when level 105 is passed and when a save after it
is loaded, that a castle top on row F destroys the tile below it (the clean game the one to its right), and that
the clean game's layer 1 changes painted as they are change no byte.

### Overworld options

Lunar Magic's "Extra Options" of the overworld that the community uses are switches in the overworld editor's
*Overworld options …* dialog (tab *Options*; the button at the right of the context bar, or the *Overworld* menu), each one ROM edit (`src/core/owoptions.ts`). A
switch writes the bytes Lunar Magic writes in its places, turned back the clean game's – read from Lunar Magic 3.71's
code (its table of ROM places and the routine that writes the options; ROMs Lunar Magic saved with options set show
the same):

| Option | Places | Changed |
|---|---|---|
| Start+Select exits passed levels | `$00A267` | `BPL` → `BRA` (off) |
| Start scrolls the main map | `$048380` | `AND #$10` → `AND #$00` (off) |
| The game's 5 hardcoded paths | `$049307` | `BRA` over the table lookup (off) |
| Event path fade effect | `$04E6FA`, `$04E73E`, `$04E75E`, `$04EAAE`, `$04EACC` | off: a step's tiles written at once, Lunar Magic's step routine at `$04EACC` with the path reveal speed (`$04EAD1`, 6) |
| Translucent sprites in palettes C–F (with the fade off) | `$00A0EB` | `LDA #$30` → `#$20`: turned off with the fade, can be turned on again |
| Save prompt after castles, fortresses, ghost houses, switch palaces | `$04E622`, `$03BA26` | off: the save tiles don't count; a level tile's own save prompt flag still does |
| Save Luigi's map position | `$048F9F` | on: `BRA` over the copy of Mario's position |
| Players can exchange lives / L/R opens the life exchange | `$04828D` / `$04836E` | `BEQ` → `BRA` (off) |

The save prompt routine of the level tile settings (`$03BA10`) is Lunar Magic's byte for byte, with its switch at
`+$16` (a byte of the editor's routine, not of the clean game; the other places are the clean game's). With the fade off a step follows every `$40` / speed + 2 frames (the timeline's *Play* shows it so); the
fade takes 14. Bytes a patch changed show the option as changed by a patch, and it can't be switched.
`tools/testowoptions.ts` checks each option in the game by emulation.

### Submap graphics

The graphics workspace edits a submap's graphics as a level's: its target (the bar's first choice) is the open level
or one of the 7 submaps, the overworld's map settings lead there (*Edit graphics of this submap* in the "⚙" popover
beside the map select). In Lunar Magic's layout ([research](research/lunar-magic-submap-graphics.md)):
- **palettes** (Lunar Magic's custom overworld palettes): all 256 colors per submap, a second set after the special
  world (`$1EEB` bit 7, the game's test). A JSL at `$00AD32` (then RTS) to Lunar Magic's routine, byte for byte,
  which copies 0x200 bytes to the palette buffer `$0703` from a table of 14 palettes (its low 16 bits the operand of
  the routine's ADC, its bank the MVN's source bank); the game loads the overworld's colors there and when Mario
  walks to another submap (`$00A594`). The table starts with the game's colors: its routine (`$00AD25`) run while
  the overworld loads on each submap, before and after the special world (emulated). The Palettes tab marks the
  colors the game rewrites on the overworld (they differ in its load).
- **graphics files** (Lunar Magic's "Submap GFX"): FG1–FG4 (the overworld's tileset, `$04DC02` per submap) and
  SP1–SP4 (its sprite set, `$04DC1D`), FF the default. Kept in the editor patch's bypass (SMWE, entries 200–206
  after the levels'), which the overworld's load reads for the submap Mario is on (`$1F11` of the player). When Mario
  walks to another submap the game loads only its palette; a JSL at `$04DBB9` (Lunar Magic's place) runs the game's
  upload routine (`$00A9DA`, which uploads only the files that changed) with the screen off, the window closed over
  it. Lunar Magic's FG5/FG6 (with its option to merge FG1/FG2 into SP3/SP4) are not offered until community content
  asks for them, AN2 not at all: the editor's animations take their frames from the Anim graphics (ADR 0003; research
  "FG5/FG6 and AN2", #263).
- **layer 3** (Lunar Magic's "Submap Layer 3 GFX/Tilemap Bypass"): LG1–LG4 and LT3 as a level's (SMWL's table,
  entries 200–206 after the levels'); LG1–LG4 are uploaded with the other files, so also when Mario walks to another
  submap; an LT3 file replaces the game's border while the overworld loads (a JSL at `$00A153`, Lunar Magic's place,
  in place of the border's stripe image), not when Mario walks (as in Lunar Magic: use a star or pipe between
  submaps with different borders). The level names are written over it as before.

`tools/testsubmapgfx.ts` checks that the routine is Lunar Magic's, that the patched game shows every submap in the
clean game's colors before and after the special world, and that a color changed for one submap is shown there –
when the overworld loads there and when Mario walks there – and nowhere else; that a file put into a submap's slot
is in VRAM there when the overworld loads and when Mario walks there, the other submaps keeping theirs; that layer 3
is the clean game's on every submap, a submap's LG1 is loaded there, its LT3 replaces the border there only.

### Layer 3 graphics per level

As Lunar Magic's *Layer 3 GFX/Tilemap Bypass*, a level can have its own layer 3 graphics and tilemap
(*Graphics → Graphics*, the cards LG1–LG4 and LT3):
- **LG1–LG4** replace the game's layer 3 files 28–2B (2bpp, 0x800 bytes each, VRAM `$4000–$4FFF`; the
  status bar, message text and tides use them too). The game uploads 28–2B only at boot; the patch uploads a
  level's own at the graphics upload of its load (`$00A9DA`) and puts 28–2B back for the next level without
  its own and for the overworld.
- **LT3** is a file of layer 3 tilemap data, copied into the layer 3 tilemap (VRAM `$5000–$5FFF`, 64×64
  tiles) instead of the image of the level's layer 3 setting (`$00A01F`, the place Lunar Magic changes);
  what the setting does (a tide …) stays. Where it goes and how much of it, as in Lunar Magic: under the
  status bar (`$50A0`, the file's first `$A0` words are skipped), the start of layer 3 (the status bar's
  tile numbers are still written over it every frame), the status bar's last line (`$5080`), the bottom half
  (`$5800`); 0x2000 bytes (512×512), 0x1000 (512×256) or 0x800 (256×256).

The settings are Lunar Magic's: in its ExGFX table and a `.mwl`'s section 7 the LT3 word's high nibble
`DDFF` (destination, size), AN2's bits for "layer 3 GFX" and "layer 3 tilemap" bypassed (the bit layout as the
SMW speedrunning wiki's *Level Data Format* gives it). What each destination and size does was observed in a
Lunar Magic-saved ROM in the editor's emulator, by changing the nibble and reading VRAM after the level load.
The editor keeps them in a table of its own (LT3, LG1–LG4, `DDFF` per level, the patch "SMWL"; Lunar Magic's
table is at no fixed place and holds the other slots too). ExGFX of 0x800 and 0x2000 bytes are stored
uncompressed; a compressed LG file goes through the game's decompression, an LT3 file must be uncompressed and
at least as long as its size (the slots offer only 2bpp files for LG and such files for LT3).
`tools/testlayer3gfx.ts` checks by emulation that levels without them load layer 3 as the clean game, that
every slot, destination and size lands where it should, and that the game's files come back.

**Editing the tilemap** (the level editor's *Layer 3* mode, as Lunar Magic's "Load Layer 3 of Level" in its
overworld editor, LM help `ov_file_load_layer3_level.htm`; `src/core/layer3map.ts`): the level's layer 3
tilemap is painted over the level in 8×8 tiles where the level view draws layer 3 (its position at the end of
the load – in the game it scrolls by its own rates). The edit is the whole tilemap (`$5000–$5FFF`, as the level
loaded it) and a level edit; saving writes the part the level's LT3 file is copied to into that file (in place:
other levels with the same file change too, the panel names them), or, for a level without one, into a new
0x2000-byte file under the status bar. Before saving the emulator loads the level with the file as edited (its
LT3 entry and the file's pointer pointed at the overlay), so the level view and test play show it. The status
bar's rows are not edited (the game writes the status bar over them). Erasing puts in the first tile of layer 3's
graphics without a visible pixel ($FC in the game's). Where the patch copies an LT3 file is one function
(`lt3Copy`); the patch's tables are generated from it. `tools/testlayer3map.ts` checks by emulation that the
edited tilemap shows for every destination and size, before and after saving, and that a level pixel names the
entry drawn there.

### Conditional Direct Map16

A Direct Map16 object (extended object `$05`) or a prefab's tile can depend on a flag of Lunar Magic's
table at `$7FC060–$7FC06F` (flag *n*: byte `$7FC060 + n/8`, bit `n%8`, bits low to high). While the flag is
off it is not drawn; with "always show" it is drawn, with its tiles + 0x100 while the flag is on. Nothing
in the game sets the flags and the editor doesn't clear them: that is up to your own code, e.g. UberASM
before the level loads:

```asm
load:
    LDA $7FC060     ; flag 00 on
    ORA #$01
    STA $7FC060
    RTL
```

In the level data the condition is Lunar Magic's byte `ACCCCCCC` (A: always show, C: the flag 00–7F) after
the tile it belongs to, which says so by its top bit: a Direct Map16 object is `00` object bytes, `$05`,
the tile's low byte, its high byte with bit 7 set, the size byte, then the condition byte (7 bytes
instead of 6); a prefab's tile word has bit 15 set and the condition byte follows it. A `.mwl`'s objects
27/29 in their conditional form keep the condition. The ExAnimation engine's RAM claim leaves the flags out
as shared RAM, so code that writes them is no conflict. In the editor: the object's properties (one or
several Direct Map16 objects at once), View → Conditional Direct Map16 (each flag the level uses, all on,
all off; the level and test play load with them), a flag badge on each conditional object.

### ExAnimation triggers

The engine (Kobo's, in Lunar Magic's layout) keeps Lunar Magic's trigger RAM, which your own code (blocks,
sprites, UberASM) sets: the manual frames at `$7FC070–$7FC07F` (manual *n*: the frame its slots show, 00–FE;
they upload it when it changes), the one-shot bits at `$7FC0F8–$7FC0FB` (one-shot *n*: set it, its slot plays
once and the engine clears it) and the custom bits at `$7FC0FC–$7FC0FD` (custom *n*: on while set, the slot's
second frame set shows). The slots' frame counters are at `$7FC080` (level) and `$7FC0A0` (global). E.g.
custom 9 on and one-shot 01 fired (16-bit A):

```asm
    REP #$20
    LDA $7FC0FC : ORA #$0200 : STA $7FC0FC
    LDA $7FC0F8 : ORA #$0002 : STA $7FC0F8
    SEP #$20
```

A list's Trigger Init sets custom triggers (kept, on or off) and manual frames when the level loads, the global
list's first, then the level's; one-shots are always off then. A slot with the precision timer (trigger `0F`)
shares the frame counter of the first slot of its 8 (slots 0, 8, 10, 18) – Lunar Magic's help describes it so,
Kobo's engine ran it like "always": the editor's copy of the engine is changed for it (marked `[Solar Magic]`).

## Level import (Lunar Magic)

Graphics in SMWCentral's graphics section are Lunar Magic exports, as the submission rules
there require: a sample level (`.mwl`), the `.map16` files of the Map16 tiles used (FG
and/or BG), the slots' ExGFX files, and palettes as `.pal` with a `.palmask` stating which
colors belong to the package. Such a file is a **level import**, not a package: it changes a level instead of
installing content. It is imported in the level editor with *Level → Import LM level file …* (an `.mwl`
or a `.zip` containing one). Whatever is checked in the dialog is applied to the **current level**; layer 1,
sprites and header stay. No package entry is created. If such a file is uploaded in the Packages dialog,
the preview says that it is a level import and leads to the level editor.

Which file is what is stated in the files themselves, not in their names (every author picks those differently):
Lunar Magic writes into the `.map16` header at 0x24 where the tiles come from (first tile / 16,
bit 0x400 = BG Map16; e.g. 0x20 = FG from 200, 0x420 = BG from 200, 0x50 = FG from 500). Each `.pal`
belongs to the `.palmask` of the same name.

1. **Background** (if layer 2 of the `.mwl` is a BG tilemap and the level has a BG
   background, i.e. no layer 2 objects): the BG tilemap is taken over as a level change (not yet
   saved). The BG `.map16` tiles go onto the extended BG Map16 pages 2–F
   (BG Map16 extension, SMWH). The location from the package is suggested. If it is already taken,
   they go onto the next free tiles; the tilemap is shifted accordingly.
2. **Foreground**: the FG `.map16` tiles (with "Acts like") go onto the extended Map16 pages,
   for placing in levels. Here too the location from the package is suggested, otherwise the next
   free pages. "Acts like" that points to tiles of the package is shifted along.
3. **Graphics slots**: the slots that the imported tiles actually use are set (from the
   8×8 tile numbers of the tile words: 000 FG1, 080 FG2, 100 BG1, 180 FG3, 200 BG2, 280 BG3), with the
   number the `.mwl` gives for them. The package's ExGFX files are stored under free numbers
   (Lunar Magic counts up to FFF, the editor up to FE). A file the ROM already has is only set for the
   part's own slots (a background does not change FG slots).
4. **Colors**: per palette, the colors according to the `.palmask` and, if marked, the background color (from the
   `.mwl`) go into the level's custom palette. It is created from the current colors when needed.
   Palettes with only colors 0–31 (the 2bpp palettes of layer 3) are preselected only with layer 3.
5. **Layer 3** (in the `.mwl` the slots LT3 = tilemap file and LG1–LG4 = layer 3 graphics, Lunar Magic's
   layer 3 bypass): the LG files that are not the game's 28–2B and the LT3 file with its destination and size
   go into the level's layer 3 slots (see [Layer 3 graphics per level](#layer-3-graphics-per-level)).

Undo: Ctrl+Z first reverts the tilemap, then the rest (Map16 tiles, ExGFX files, slots,
palette).

### BG Map16 extension (SMWH)

The game draws BG columns in a single routine (`$058D7A`, also for the initial build). The
tile words of a BG tile are located there at `$0D9100 + tile × 8`. The hook at `$058DE6` uses a separate table
(`!SMWE_BG_MAP16_GFX`) for tiles 200–FFF; 000–1FF stay unchanged. The high bytes
of the tilemap (`$7EBD00`) are already fully written by the game's RLE decoder, so no further hook
is needed for them. In the graphics section, *Map16 tiles → Background* shows pages 2–F. The BG brush
has a page selection.

## Editor hooks

Locations in the original code that the editor itself modifies. A patch that changes the same locations is
not compatible with the respective feature.

| Address | Feature |
|---|---|
| `$05D8F5`, `$00BA2C`, `$00AA6B`, `$00AA80`, `$00A9E1`, `$00AA22`, ext. object table `$0DA11E` (entry `$05`, empty in the original and in Lunar Magic) | Editor patch (SMWE); RAM `$7F367A–$7F368E`; reads Lunar Magic's conditional Direct Map16 flags, RAM `$7FC060–$7FC06F` (set by other code) |
| `$00922F` | Level palettes (SMWP) |
| `$058060` | BG tilemaps (SMWB) |
| `$058DE6` | BG Map16 extension, BG tiles 200–FFF (SMWH) |
| `$058551` | Music per level (SMWU) |
| `$00AA50` | BG2/BG3 graphics slots (SMWG) |
| `$00A9DA`, `$00A01F` | Layer 3 graphics per level (SMWL); RAM `$7F3678` |
| `$05D915`, `$00F79D`, table `$06FA00` | Layer 2 scroll rates; RAM `$7F3660–$7F3665` |
| `$00F713`, `$00F728`, `$00F7F4`, `$00F80C` | Sprite scroll fix; RAM `$7F3683–$7F3686` |
| `$009C6F`, `$009C82`, `$009C93` | Title screen movement table (only once a recording needs more than the game's 34 pairs); `$1DF4` counts pairs |
| `$0093EA`, `$00940F` | Nintendo Presents picture: the screen's BG1 addresses, layer 1's Y `$1C`, the back area colour `$0701`; its count in `$1DF4`–`$1DF6` while the screen shows |
| `$05D928`, `$0586BB`, entrance options and screen exit flags `$009708`, `$0DA532`, `$0DA536`, the slanted pipe to the left `$00D2B2`, the midway entrance `$05D9B8`, `$05D9DE` (also by a screen exit, its flags `$05D7C5`), new-style exits `$05D7CE`, `$05D836`, `$0DA963`, `$0DA9D6`, `$0DA9EF`, `$058091`, ext. object table `$0DA118` (entry `$03`, the swapped screen jump), tables `$06CA00`, `$05DE00`, `$06FC00`, `$06FE00`, `$06CC00`, `$06CE00`, `$07E800`, `$07EA00`, `$07EC00`, `$07EE00`; finding a block `$00F478`, `$00F492`, `$00F49A`, `$0194D6`, `$019500`, `$019512`, `$01D97B`, `$01D981`, `$0292D9`, `$0292F9`, `$02930A`, `$0295C0`, `$0295EC`, `$0295FD`, `$02A6BA`, `$02A6CB`, `$02BA50`, `$02BA71`, `$02BA82`, `$02D15A`, `$02D18C`, `$02D19D`, `$03D793`; changing a tile `$00BEEC`, `$00BF41`, `$00C079`, `$00C0C6`, `$00C1B1`, `$00C3D3`; mode tables `$00BDA8`, `$00BDE8`, `$00BE28`, `$00BE68`; sprites `$02A82E`, `$02A968`, `$02AA5F`, `$02AB54`, `$02ABD0`, `$02AF3D`, `$02AFA7`, `$01AC3E`, `$02D038`, `$03B86A`; camera `$00F70D`; entrances `$05D7E0`, `$05DA17`; secondary entrances to the overworld `$05D836` | Level heights (Lunar Magic 3.00's entrances, their options); RAM `$7F3666–$7F3677`, `$7F3679`, Lunar Magic's `$13D7`, `$0BF6–$0CF5` |
| `$008A7F`, `$0087AD`, `$0085E3`, `$0082B6`, `$0580B0`, `$0580B4`, `$0580BF`, `$0580C3`, `$058730`, `$058770`, `$0587D4`, `$0587DB`, `$05880B`, `$058812`, `$0586F7`, `$058A3A` | VRAM patch (SMWV): tilemaps relocated, taller levels' rows; RAM `$7F0000–$7F3654` |
| Header `$00FFD5`, vectors `$00FFEA`, `$00FFEE`, `$00FFFC`, stubs `$00BA4E–$00BA59` (the rewritten bank bytes of long jumps are not hooks) | FastROM (SMWR) |
| `$048509`, `$048543` | Overworld teleports (the star/pipe table with 0x100 entries) |
| `$04D7F2–$04D85C` | Translevels per level tile and the layer 1 tiles' high bytes (Lunar Magic's tables) |
| `$04DC3B`, `$04DCBC`, `$04DCC1`, `$058B22` | Overworld layer 1 Map16 (0x200 tiles, Lunar Magic's) |
| `$009F19`, `$048F8A`, `$049001`, `$049199`; code `$05DD80`, `$03BA10`, `$03BA50`, table `$05DDA0` | Initial level flags, no entry if passed, save prompt (Lunar Magic's places) |
| `$04E9F7`, `$04DCA5`, `$04DCAA`, `$04D859`; pointers `$04E49F`, `$04E4A4`, `$04E709`, `$04E710`, `$04EE3F`, `$04EE5A`, `$04E4B0`, `$04E4BB`, `$04EAF5`, `$04DD45`, `$04DD4A`, `$04DA74`, `$04EC8C`, `$04ECBA`, `$04ECC5`, `$04ED97`, `$04EDBE`, `$04EDB8` | Event steps, silent events, 0x78 events (Lunar Magic's places) |
| `$04E6C5`, `$04DA98`; pointers `$04E67C`, `$04E69C` | Destroyed level tiles, 0x18 entries (Lunar Magic's places) |
| Ext. object table `$0DA11B` (entry `$04`) | Prefabs (SMWS); empty in the original and in Lunar Magic, no code hook |
| `$00AD32`; its routine's ADC operand and MVN bank: the table | Submap palettes, 14 × 256 colors (Lunar Magic's place and routine, [research](research/lunar-magic-submap-graphics.md)) |
| `$00A153` | Submap LT3: copied in place of the overworld's border (Lunar Magic's place; SMWL's table) |
| `$04DBB9` | Submap graphics files: loaded when Mario walks to another submap (Lunar Magic's place; the files in SMWE's bypass) |
| `$048E81`, `$049549`; code `$03BB20–$03BB71`, its table's address `$03BB57` | Level names as free text, 0x60 × 19 tiles (Lunar Magic's places and routine, [research](research/lunar-magic-level-names.md)) |
| `$05B1A3`; code `$03BB90–$03BC8E`, pointers `$03BE80` | Two messages per level (SMWM, Lunar Magic's places; its copy of the switch palace routine with the loop at `$03BC72`, which hijacks of Lunar Magic's ROMs patch, is the editor's too) |
| `$00F545`, `$029328`, `$058A66`, `$058B46`, `$058C34`, `$058D2B`, `$00C096`, `$00C0E7`, `$00C176`; Lunar Magic's acts-like table pointers `$06F624` (pages 00–3F), `$06F63A` (40–7F), both at `!SMWE_ACTS_LIKE` | Map16 extension and custom blocks (SMWX) |
| `$05808C`, `$00A5EE`, `$00A242`, `$00A295`, `$00A2EE` | UberASM: level `load`/`init`/`main`/`end` |
| `$00A18F`, `$00A1C3` | UberASM: overworld |
| `$009322` | UberASM: game modes |
| `$00804E`, `$008176`, `$008E1A` | UberASM: global init, NMI, status bar |
| Banks 01/02/07 (list in [pixi.md](pixi.md#implementation)) | Custom sprites |

The UberASM hooks are only set if there is code for the respective area (`$00804E` always).

## Compatibility of known patches

No patches are bundled, because licenses on SMWCentral vary. Whether a patch
fits can usually be read from its readme:

* Compare **hijack addresses** with the table above. Example: the messages (SMWM) are where Lunar Magic
  has them (`$05B1A3` → `$03BB90`), so a message patch made for Lunar Magic ROMs finds their layout.
* **"Requires Lunar Magic" or "LM x.y+"** usually means the patch builds on LM hooks; that
  does not work here.
* **SA-1-only** does not work.
* **Patches for UberASM Tool/GPS** (resources, blocks) belong in the UberASM or Blocks tab, not
  in a patch upload.

When in doubt, just apply it: the editor rejects conflicts, and *Remove …* undoes any patch
again.

## Technical details

* `src/core/asar.ts`: Asar WASM (`tools/build-asar.sh` builds it with Emscripten into `src/vendor/asar/`).
  Paths of `incsrc`/`incbin` are resolved as on a file system (`a//b`, several `..`
  in a row; `tools/asar-wasm/normalize-paths.patch`), since the files only exist in memory.
* `src/core/packages.ts`, `src/ui/upload.ts`: upload, preview, install.
* `src/core/pkgmap.ts`, `src/ui/pkgmap.ts`: packages with several parts; `src/ui/docview.ts`: manuals.
* `src/core/bgpack.ts`, `src/ui/levelimport.ts`: level import (Lunar Magic).
* `src/core/patchapply.ts`: applying, conflict checking, removing.
* `src/core/patchreg.ts`: patch registry "SMWA" in the ROM.
* `src/core/gfxnames.ts`: names of GFX/ExGFX files "SMWN" (the user's, or from an imported file's descriptive name).
* `src/core/titlemovement.ts`: the title screen movement's run as recorded "SMWT" (Mario's position after every frame and
  how the run ended, for the sync check; the game reads none of it); test `tools/testtitlemovement.ts`.
* `src/core/presentspicture.ts`: Nintendo Presents' picture "SMWI" (before the patch's routine, with the address of
  its data: the slots' files, the fades and the time, the address of the game's logo as it was taken over, and the
  address of the palette with the tilemap after it; the version byte is 4); test `tools/testpresentspicture.ts`.
* `src/core/pkgreg.ts`, `src/ui/pkgtrack.ts`, `src/ui/packages.ts`: package registry "SMWK", observing,
  removing; the *Packages* tab.
* `src/core/patchpkg.ts`: `.zip`, `patch.json`, defines.
* `src/core/uberasm.ts`, `src/core/uberproject.ts`: UberASM generator and project.
* `src/core/blocks.ts`, `src/core/map16ext.ts`: custom blocks.
* `src/core/prefabs.ts`: prefabs (extended object `$04`). Level data: `00` object bytes as for any
  extended object with `$04`, then 1 byte prefab number. `$04` because it is empty in the clean game and in
  Lunar Magic. Lunar Magic's `$03` is its swapped screen jump (level height 1C, the level height patch's too), a 3-byte object, so a
  prefab there would put Lunar Magic's level load out of step. Found by emulation (`tools/extobjprobe.ts`,
  [research note](research/lunar-magic-extended-object-03.md), #117). Levels saved with prefabs at `$03`
  are not converted (no migration).
* `src/core/cdm16.ts`: conditional Direct Map16 (see above); test `tools/testcdm16.ts`. The level data reads `$04` as a
  prefab (4 bytes) always: SMWS is installed when the editor opens the ROM (ADR 0004).
* Tests: `tools/testasar.ts`, `tools/testuberasm.ts`, `tools/testblocks.ts`, `tools/testprefabs.ts`,
  `tools/testpkgreg.ts` (part of `npm test`).
