# Everything before the first overworld: terms, data, community content, and how to edit it

Research note, 2026-11-18. The question: everything the game shows before the player first sees the overworld should
become editable – asked as "player select, save file select, demo gameplay, welcome screen". What are these things
called, where do they live, what does Lunar Magic cover, which community content touches them, and how could the
editor make them editable? The editor so far edits the title screen's layer 3 (`src/core/titlescreen.ts`, #92) and
the start position; that commit left "the title screen demo" for its own ticket.

## Sources

- **SMWDisX**, local clone `~/sources/SMWDisX`, commit `3390ee1` (https://github.com/IsoFrieze/SMWDisX): `bank_00.asm`,
  `bank_05.asm`, `rammap.asm`, `constants.asm`, `SMW_U.sym` (US addresses). Cited as file and label.
- **Lunar Magic 3.71 help** (FuSoYa), `~/tools/lunarmagic/Lunar Magic.chm`, cited as `html/x.htm`.
- **SMW Central hijack map**, local export `resources_local/hijack-list.csv`, cited as "hijack map `$addr`". It names
  each resource and its author.
- **UberASM Tool 2.1 readme** (Vitor Vilela, Fernap): https://fernap.github.io/UberASMTool/readme_2_1.html
- **Retry System docs** (Kevin): https://kkevinm.github.io/retry-system/
- **Romhack Races baserom**, branch RHRv5: https://github.com/romhackraces/baserom (`resources/patches/tweaks.asm`,
  `setup/lists/list_uberasm.txt`, `Credits.txt`).
- **VWF Dialogues manual** (RPG Hacker): https://rpghacker.github.io/SMW-Workspace/vwf/manual
- **Emulation**: `node tools/boot.ts 2600` on the clean game (`test/fixtures/smw.smc`) for the mode sequence.
- Repo files as `path:line`.

- **SMW Central** (https://www.smwcentral.net), read in a browser on 2026-11-18: the patches, UberASM and tools
  sections filtered by name (list view, with download counts), the page of "SRAM and BW-RAM Plus"
  (`?p=section&a=details&id=34813`), the ROM map (`?p=memorymap&game=smw`, cited as "ROM map `$addr`") and the hack
  submission guidelines (`?p=guidelines&page=1633980-all-hacks`). Resources are cited by id
  (`?p=section&a=details&id=N`). Of the other resources only the list entry was read (name, authors, downloads), not
  the page: what they change comes from the hijack map.

## Result

### Terms

| Described as | Term | Aliases, to avoid | Game modes `$0100` |
|---|---|---|---|
| the logo at power-on | **Nintendo Presents** | "intro logo", "presents screen" | 00 load, 01 show |
| welcome screen | **Title screen**: the title screen level (C7 in the clean game), its layer 3 picture and its colours | "welcome screen", "start screen" | 02 fade, 03 load, 04 prepare, 05 fade in, 06 spotlight, 07 |
| demo gameplay | **Title screen movement** (SMWDisX), Lunar Magic: **Title Moves** | "demo", "attract mode" | runs in 07 |
| save file select | **File select** | "save select", "file menu" | 08 |
| – | **File erase** (SMWDisX: file delete; on screen "ERASE DATA") | | 09 |
| player select | **Player select** ("1 PLAYER GAME / 2 PLAYER GAME") | "player count" | 0A |
| "Welcome to Dinosaur Land" | **Intro**: the intro level (C5) showing the intro message (level 0's message 1) | "intro cutscene", "welcome message" | 10–14, on a new file only |
| – | **Save file** (one of three in SRAM), **new file data** (what an empty file starts with) | "savegame" | – |

The whole is proposed as the **pre-game**: everything from reset to the first overworld (game mode 0E). None of
these terms is in `CONTEXT.md` yet, except "Title screen", which there means only the layer 3 picture and asks to
avoid "title screen level" – that needs widening once this is decided.

`src/core/ram.ts:11` names `0x0A` `GM.fileSelect`; it is player select, file select is `08` (`rammap.asm`
`!GameMode_FileSelect = 8`, `!GameMode_PlayerSelect = 10`). Issue filed.

### What is where, who edits it today

| Piece | Data (US) | Lunar Magic | The editor today |
|---|---|---|---|
| Nintendo Presents | 4 OBJ: `NintendoPos` `$009389`, `NintendoTile` `$00938D`; timer 64 frames `$0093C6`; graphics file `$00A9CD`; colours `$00B280`; coin sound | – | – |
| Title screen level | level C7, loaded through `$0109` = `$24+$C7` | level editor | level editor; found by emulation (`titleScreenLevel`, `levelemu.ts:625`) |
| Title screen picture | stripe image 03 `TitleScreenStripe` `$05B375`, 905 bytes | "Load/Save Title Screen" | Game workspace (#92) |
| Title screen colours | `TitleScreenColors` `$00B62C` → palettes 0–1, colours 8–F | palette editor | *not checked* |
| Title screen movement | `TitleScreenInputSeq` `$009C1F`, 69 bytes | recording ASM + savestate, own playback code | – |
| File select / erase / player select text | stripes `$05B7C9` (169) / `$05B6FE` (203) / `$05B872` (85) | – | – |
| Menu cursor | `CursorCoords` `$009E74`, `CursorOptCount` `$009E6A`, tile `$3D2E` | – | – |
| Exit count on a file | drawn into the stripe; star tiles at ≥ 96 | – | – |
| Intro level | `$009CB1` = `$E9` (`$24+$C5`) | level editor (C5) | level editor; play always skips it |
| Intro message | level 0 message 1 | message editor; "Save game after intro message" | message editor |
| New file: start position | `InitPlayerOverworldData` `$009EF0`, 22 bytes | overworld sprite mode | yes (`owsprites.ts`) |
| New file: level flags | `$009EE0` (8 pairs); Lunar Magic `$05DDA0` | yes | yes |
| New file: lives | `LDA #4` in `LoadSaveAndFadeToOW`, operand `$009E25` | – | – |
| Save file layout | 3 × 143 bytes at `$700000` + backup at `$7001AD` | – | written for event progress |

### Recommendation in short

1. **Show every pre-game screen in the Game workspace by emulation** – Nintendo Presents, title screen, file select,
   file erase, player select – as the title screen already is: boot, drive the game into the mode, take the picture.
   A patch that redraws a screen then shows as it is, without the editor knowing the patch.
2. **Edit the three menu texts as layer 3 tilemaps** with what `titlescreen.ts` has (stripe → tilemap → stripe, RATS
   block, repoint). Lunar Magic can't do this.
3. **Record title screen movement in the editor's own play session**, replay it after every change that could move
   it out of sync, and say so. Lunar Magic needs an external emulator, a savestate and an ASM installed and removed
   by hand, and only warns in its help that changes break the recording.
4. **A "Start of game" page**: intro on/off and its level, lives, start position, initial flags in one place.
5. **Play from power-on** as a `PlaySession` start, to see all of it in sequence.
6. **Recognize, don't replace, the community's save and menu patches** (Retry System first).

Details and open points per piece in section 5.

## 1. The sequence from reset to the first overworld

Emulated on the clean game (`tools/boot.ts`): mode 00 at frame 0, 01 at 51, 02 at 158, 03 at 186, 04 at 202, 05 at
257, 06 at 290, 07 at 365. Without input the title screen movement ends at frame 1792 (1427 frames of mode 07), the
game goes to 02 and loads the title screen again; 07 is back at frame 1996.

From `bank_00.asm`:

1. **00/01** `GM00LoadPresents`, `GM01Presents`: draws the logo, waits `!NintendoPresentsTimer` (64) frames.
2. **03** `GM03LoadTitleScreen` puts `!MainMapLvls+!TitleScreenLevel` (`$24+$C7`) into `$0109` (`OverworldOverride`)
   and runs the normal level load (`GM11LoadLevel`). **04** runs the level's preparation and uploads stripe image 03.
3. **07** `GM07TitleScreen` runs the level (`GM14Level`) every frame with input taken from `TitleScreenInputSeq`.
   A/B/X/Y/Start/Select in 06 or 07 leads to `PrepareFileSelect` (`$009C9F`).
4. `EnterFileSelect` (`$009CB0`): `LDA #$E9 : STA $0109` – the intro is armed – then `InitSaveData` fills the save
   buffer with a new file's data and the file select is drawn. Mode **08**.
5. Choosing a file whose checksum holds copies it from SRAM over the buffer and clears `$0109`. An empty file keeps
   the new file data and the armed intro. "ERASE DATA" leads to **09**.
6. **0A** player select, then `LoadSaveAndFadeToOW` (`$009E17`): lives 4, coins, power-up and item box cleared. **0B**.
7. **0C** `GM0CLoadOverworld` (`$00A087`): if `$0109` is not zero, the overworld is skipped – submap 0, mode `$10` –
   and the level `$0109 − $24` loads: C5.
8. Level C5 holds one sprite, `$19`, which shows the level's message 1. When the message closes, the game clears
   `$0109` and sets mode `0B`: the overworld appears for the first time.

So the intro shows exactly when a file is new, and the intro level is whatever `$009CB1` says.

## 2. The data

### 2.1 Nintendo Presents

Four 16×16 OBJ at Y `$70`, X from `NintendoPos` (`$60,$70,$80,$90`), tiles from `NintendoTile`
(`$02,$04,$06,$08`), attribute `%00110000`. The ROM map adds: Y `$0093A5`, properties `$0093B0`, the sound's code `$0093C0` (5 bytes), the timer `$0093C6`,
the brightness `$0093CB`, the graphics file's number `$00A9CD`, and the colours `$00B280` (12 bytes: palette 8's
colours 2–5; the last four bytes, colours 6–7, are there only for the logo).

*Emulated since (#526, `src/core/presents.ts`):* the logo's pixels use colour 1 of sprite palette 0 only (CGRAM `$81`),
and that is not one of these bytes: it is the white `LoadPalette` gives colour 1 of every sprite palette (an operand
in its code). So the clean game's logo has no colour of its own; the 12 bytes at `$00B280` are in CGRAM `$82`–`$87`
while the logo shows, and no pixel of it uses them.

### 2.2 Title screen movement

`TitleScreenInputSeq` `$009C1F`–`$009C63`: 34 pairs of (buttons, frames) and `$FF`. PAL has its own table. The
button byte is the joypad's `byetUDLR` (B, Y, Select, Start, Up, Down, Left, Right); Select is not passed on as held
but marks "Y newly pressed this frame" (the ROM map `$009C1F` says the same). At `$FF`, `FadeOutBackToTitle` (`$009C89`) sets mode 02. Index `$1DF4`.

69 bytes in place; a longer recording needs other code. Lunar Magic replaces the playback (`$009C6F`, 17 bytes,
hijack map) and installs a recording hijack (`$00A1DA`, 10 bytes) that writes WRAM "starting with the overworld
event tiles" (`html/ov_file_install_recording.htm`). Where and how it stores its playback data is said nowhere, and
was not looked into: the editor records by itself (decided 2026-11-18), so it needs neither Lunar Magic's recording
nor its format.

### 2.3 The menus

All are stripe images on layer 3 (BG3 only, no Mode 7), bank 05:

| Stripe | Address | Bytes |
|---|---|---|
| `EraseFileStripe` | `$05B6FE` | 203 |
| `FileSelectStripe` | `$05B7C9` | 169 |
| `PlayerSelectStripe` | `$05B872` | 85 |
| `ContinueSaveStripe` (the save prompt) | `$05B8C7` | 85 |
| `ContinueEndStripe` (after game over) | `$05B91C` | – |

Stripe format: VRAM address (2 bytes, high first), length − 1 (2 bytes, high first; `$40` in the high byte =
run-length), tile words (tile, `YXPCCCTT`), `$FF` at the end. The same format as the title screen's stripe 03.

What the game draws on top, which an editor of these texts has to respect:

- The chosen stripe is copied to the stripe buffer (`$7F837D`) and each file's **exit count** is written into it as
  decimal digits; at `!TotalExitCount` (96) and above, two fixed tiles (`$87/$88`, the star) instead. An empty or
  broken file gets the rest of "EMPTY" blanked with `!EmptyTile` (`$38FC`). The positions written to are constants
  in the code (hijack map `$009D7C`, `$009D96`, `$009D9B`: the "100 Exits" patch moves them).
- The **cursor** is tile `$3D2E` at a VRAM address per menu from `CursorCoords` `$009E74` (continue/end `$51CB`,
  file select `$51E8`, player select `$5208`, save prompt `$51C4`, file erase `$51E5`), rows 64 apart, the number of
  options from `CursorOptCount` (2, 4, 2, 2, 4).

So text and layout can move freely only together with the cursor's place and the exit count's place.

Two differences to the ROM map, settled for SMWDisX: it gives the title screen's stripe at `$05B375` as 488 bytes
– walked in the clean ROM, the stripe has 17 entries and ends with its `$FF` after 905 bytes, right before
`$05B6FE` (the others likewise: 203, 169, 85, 85 and 31 bytes). And it calls the cursor entries `$51CB` and `$51C4`
unused – `HandleSelectionCursor` is called with them from `DispContinueEndMenu` (`!CursorContinueEnd`) and the save
menu (`!CursorSaveNoSave`) in `bank_00.asm`. The ROM map has the background colour of the menus at `$009B1D` and
`$009CD4`, the cursor's tile at `$009EC1` and the blank tile at `$009EBA`.

### 2.4 Save files

`!SaveFileSize` 143 bytes; files at `$700000`, `$70008F`, `$70011E`, a backup of all three from `$7001AD`. Checksum
2 bytes at offset `$8D` (`$5A5A −` sum), exit count at `$8C`. `VerifySaveFile` (`$009DB5`) falls back to the backup.
The buffer in WRAM is `$1F49` (`RAM.fileLevelFlags` on). Lives are not saved.

## 3. Lunar Magic

Edits: the title screen picture ("Load Title Screen" / "Save Title Screen", overworld editor's File menu), the
title screen level and the intro level in the level editor, the intro message ("Level 0 message 1 is used for the
intro"), "Save game after intro message" (Extra Options), the start position, and the Title Moves:

- "Install Title Moves Recording ASM" → play the level in ZSNES or Snes9x, make a savestate where the demo should
  end → "Insert Title Moves Playback ASM & Data" reads the savestate → "Uninstall Title Moves Recording ASM".
  "Export Title Moves Playback Data" writes the data out as a fake ZSNES savestate.
- Its warnings (`html/ov_file_install_recording.htm`): a change to the level or to custom block ASM after recording
  changes the timing; if Mario dies in playback the player is put in control and the level repeats forever; green
  berries, leaving the level, Yoshi's greeting message and a passed Special World break the recording; forgetting
  to uninstall the recording ASM overwrites RAM in play.
- It also fixes the title screen level's background colour under the file select and file erase menus (hijack map
  `$009CD3`, `$009B1C`).

Doesn't edit: Nintendo Presents, the three menus' text, the cursor, the lives, whether there is an intro.

## 4. Community content

From the hijack map unless noted. "Detect" means the editor must notice it and leave its bytes alone; "host" means
it installs as a package and the editor's pre-game pages must still show the truth.

| Resource (SMW Central id) | Authors | Downloads | What it changes | For the editor |
|---|---|---|---|---|
| Retry System | Kevin | – | save `$009BCB`, load and new file `$009CF5`, lives `$009E25` (`!initial_lives`), own SRAM table and size `$00FFD8`; death on the title screen (`!title_death_behavior`) (docs) | detect: lives and what is saved belong to Retry's settings then. In the RHR baserom |
| SRAM and BW-RAM Plus 1.4 (34813) | MarioE, Tattletale, lx5 | 2507 | rewrites saving and loading (DMA), frees `$7E1F49` (141 bytes); save `$009BD2`, new files and load `$009CF5`; tables `sram_table` (`dl addr : dw size`, first line `$7E1EA2`, `$008D`) and `sram_defaults`; excludes Retry's saving (Retry docs) | detect. Its page: apply it after Lunar Magic changed level flags on the overworld; use Lunar Magic's "Save Luigi's map position"; lives and coins can't be saved by it, as the game sets them after loading |
| UberASM Tool game mode code | Vitor Vilela, Fernap | – | hook `$009322`; `init`/`main`/`end`/`nmi` per `$0100`; level NMI also in modes 05–07 since 2.1 (readme) | hosted already (`uberasm.ts`); the pre-game modes need names in the UI |
| No Title Screen Movement (14901) | Arinsu, DiscoTheBat | 2236 | *page not read*; the ROM map has the edit `$009C82` = `EA A9 00` | host; no title screen movement then |
| Overworld Indicators 1.4.1 (19605) | Arinsu, Disk Poppy, wye | 1396 | save, load, erase (`$009BCC`, `$009CFB`, `$009B43`), SRAM size `$00FFD8` | detect |
| Nintendo Presents Logo Expansion, 64x64 (19373) | Roy, ghettoyouth | 1099 | `$00939A`, `$0093B4` | host |
| 128x128 Nintendo Presents Logo (40162) | Kevin | 1013 | `$00939A`, `$0093C6`, `$0093D4` | host |
| Playable Title Screen (40142) | Kevin | 1013 | `$00942B`, `$0096BE`, `$009C67` | host; no title screen movement then |
| No Title, No Intro, No Problems (27938) | Kevin | 980 | 6 places from `$009391` | host; most of the pre-game doesn't exist then |
| One File, One Player (40641) | Kevin | 977 | 9 places from `$009CB8`, rewrites `PlayerSelectStripe` | host; file and player select then don't exist |
| Title Window Cleaner (8975) | Alcaro | 951 | garbage tiles on the title screen from overworld sprites (RHR docs) | in the RHR baserom |
| Nintendo Presents Fadeout (16510) | Arinsu | 878 | *page not read* | host |
| NSMBWii-Style Random Title Screen and Movement (40282) | Arinsu, TheBiob | 772 | *page not read* | host; several title screen levels and recordings |
| Nintendo Presents Custom Palette (14754) | Roy | 758 | `$0093D7` | host |
| Exit Percentage on File Select (24677) | Kevin (hijack map: KevinM) | 686 | `$009D6C`–`$009D9B` | host; same places as 100 Exits |
| Intro Logo (21279) | Roy | 671 | `$009394`, `$00940F` | host |
| 100 Exits (19464) | Alcaro | 630 | `$009D6C`–`$009D9B`: exit count threshold and digit positions | host |
| File Select Sprite Cursor (40138) | MarioFanGamer | 508 | 10 places, replaces `$009E6A` (118 bytes, incl. `CursorCoords`) | host; cursor table gone |
| Title Screen Solution (12386) | wiiqwertyuiop | 486 | "Mario can die on the title screen"; *page not read* | host |
| Return to Title (40706) | MarioFanGamer | 416 | `$048284` | host |
| Random Intro Level (40609) | Arinsu | 386 | `$009CB0` | host; intro level is not one number then |
| Automatic Intro Message Dismiss (40230) | Kevin | 385 | `$05B16E` | host |
| Sprite Title Screen Menus (33904) | Kevin | 318 | `$009AC2`, `$009D22`, `$009D3C`, `$009EDB`: menus as sprites, stripes cleared | host; menu text is not a stripe then |
| No Title SFX (20849) | Alcaro | 242 | `$00818F` | host |
| Mode 3/8bpp Nintendo Presents Screen (41841) | Arinsu | 145 | 6 places from `$0081CE` | host |
| Restore and Customize Overworld Intro March (35758) | Kevin | 133 | `$009F1D` | host |
| Multiple Title Screen Demos (40309) | Arinsu | 95 | 14 places incl. `$009C6C`, `$009CB1` | host; several levels and recordings |
| VWF Dialogues | RPG Hacker | – | can replace message boxes; SRAM to 128 KB without SA-1 (manual) | the intro message is then not the game's |
| Individual Dragon Coin Save | worldpeace, JackTheSpades, lx5 | 1485 | `$0096B4` and others | in the RHR baserom; adds saved data |

UberASM resources for the pre-game (type "Game Mode"; the mode numbers are not in the list): Lives Select Menu on
Title Screen (Arinsu, 38974, 112 downloads), Fade from Credits to Title Screen (Arinsu, 39959, 108), Fade from Title
Screen to File Select Menu (Arinsu, 41705, 41), Nintendo Presents Secret Code (yoshifanatic, 42887, 27). Few and
little used: the pre-game is changed by patches, not by UberASM.

Tools: none for the pre-game. The tools section has no "Terra Stripe" and nothing named for the title screen; under
"stripe" it has STIM2BIN (edit1754, 4598, 12881 downloads: layer 3 stripe images to `.bin`) and Racing Stripe
(edit1754, 4623: tilemaps in ZSNES savestates). No recorder or converter for title screen movement besides Lunar
Magic's.

The hack submission guidelines ask nothing of the title screen, its movement, the intro or the file select. Their
one mention: a hack's length "must be the number of exits as displayed on the title screen after 100% completion" –
so the exit count on the file select is what a hack is measured by.

The Romhack Races baserom leaves the pre-game's flow as the game has it. Its `tweaks.asm` holds three small edits
of it: `$00A09C = $04` (shorter wait before the intro message can be closed), `$009D30` five NOPs (no dark palette on
the file erase screen), `$00913F`/`$009170` (the "S" of "MARIO START"). Its `list_uberasm.txt` uses no pre-game
mode and names 01 "Nintendo Presents", 07 title screen, 08 file select.

Three things follow:

- **By downloads the wishes are, in this order:** more saved data (SRAM and BW-RAM Plus), no title screen movement
  or a playable title screen, another Nintendo Presents logo, no title or intro at all, one file and one player.
  Kevin's and Arinsu's patches are most of the list. Retry, not in these lists, is the one a normal hack has.
- **Almost every byte of `$009389`–`$009F20` is somebody's hijack.** An editor that writes these addresses from
  tables would collide. Reading by emulation and writing only data the game was seen to read is what keeps it safe.
- **Several patches remove a screen altogether.** The pages must come from what the game does, not from a fixed
  list.

*Not read:* the pages of the patches other than 34813 (their options and stated incompatibilities), the documents
section, the guidelines for Kaizo, tool-assisted and puzzle hacks.

## 5. Making it editable

What exists: `LevelEmulator.boot` (`levelemu.ts:152`) runs from reset to mode 07 and keeps that state;
`untilOverworld` (`:518`) presses its way through file and player select and zeroes `$0109`; `titlescreen.ts` reads
the title picture from VRAM after boot, finds stripe 03 through its pointer and writes a new stripe as a RATS block;
`PlaySession` (`playsession.ts`) starts every play after the file select; UberASM game mode code installs.

### 5.1 Pages by emulation

Each pre-game screen is a state the emulated game reaches from boot by a known input: nothing (Nintendo Presents,
title screen), a button (file select), choosing ERASE DATA (file erase), choosing a file (player select). The Game
workspace lists the screens the game actually reached, each with its picture. A ROM with One File, One Player shows
no player select because mode 0A never comes. This costs a few hundred frames once per ROM change, as boot does.

### 5.2 Menu texts

For each menu: watch which ROM bytes the game copies to the stripe buffer on entering the mode. If they are a stripe
in the format above, the page edits it as a tilemap with the title screen's editor. Shown on the tilemap, read from
the emulated screen rather than from tables: the cursor's positions (the cells where the cursor tile appears as the
selection moves) and the cells the game overwrites (compare the stripe with the screen for an empty file, one with
some exits, one with all). Moving those – cursor table, digit positions – is a second step; the first is text and
tiles around them, with a warning when an edit covers a cell the game overwrites. If the bytes are not a stripe
(Sprite Title Screen Menus), the page shows the picture and says what draws it.

A new stripe that is longer than the old one goes to free space; unlike stripe 03, these are found through code
(`DrawFileSelect`'s index), not through the `StripeImages` pointer table. *Open:* whether they can be repointed
without a hijack. In place, with the same length, always works.

### 5.3 Title screen movement

Recording in the editor: a play session of the title screen level from the title screen's own state (mode 07, the
game's own setup of the level, not a play entered from the overworld as Lunar Magic's recording is – so what the
help warns of, a passed Special World or Yoshi's greeting, can't differ between recording and playback), the pad logged per frame, run-length encoded into pairs. Stop ends the recording.

- Up to 34 pairs fit the game's table in place, with no code changed. The clean game's demo is 1427 frames.
- Longer needs playback code of the editor's own: the game's format at another address with the table's address
  repointed, as an editor patch. Lunar Magic's format is not followed (2.2).
  *Done (#525):* three 16-bit reads in bank 0 can't be repointed to free space in place, so the patch hooks the code
  (`$009C6F`, `$009C82`, `$009C93`; `docs/patches.md`), installed when a recording first needs it.
- **Sync check:** the editor replays the recording after a change to the level, its sprites, blocks or code and
  compares it with the run recorded (Mario's position at the end, whether he died, whether the level was left). Out
  of sync shows as a problem on the title screen page instead of being found by players.
- The page shows the recording as a timeline of buttons over the level, with the picture at the playhead.

### 5.4 Nintendo Presents

The picture by emulation; the four tiles' positions and numbers and the time as fields, found by watching what the
mode reads, with the graphics file and the colours the ROM map names (2.1). Anything bigger is what the community's patches are for (section 4); the editor hosts them and shows the
result.

*Since (#565, `src/core/presentspicture.ts`):* the screen has a picture of its own by an editor patch – graphics files in
slots, a palette and a tilemap on BG1, behind the logo. Learned by emulation on the way:

- **The NMI of this game mode** writes the BG mode (`$2105` = `$09`: mode 1, whatever was set) and the scroll registers (from the
  layers' positions) every frame; `$2107`–`$210C` and the main screen `$212C` stay as the setup left them, until the
  title screen's load sets them.
- **The setup runs with the screen off and no NMI** (`$00937D`, called first, does both; the game enables NMI
  again at its end): a hook in it can upload any amount to VRAM. The picture's uploads take two frames.
- **What of VRAM the title screen's load writes anew:** `$0000`–`$1FFF` (the level's graphics), `$5000`–`$5FFF` (layer
  3's tilemap) and `$6000`–`$7FFF` (the sprites' graphics), and `$3000`–`$3FFF` (the tilemaps) but for a row in every
  `$400`. Not `$2000`–`$2FFF` and not layer 3's graphics at `$4000`–`$4FFF`, which the game loads once at power-on.
- **The game's NMI writes two things of its own on this screen:** the flashing yellow into CGRAM `$64`, and the
  player's tiles (empty before a level) into `$6000`–`$601F`, `$6100`–`$611F` and `$67F0`–`$67FF` – tiles of the
  logo's file the logo doesn't show.
- **The sub screen** is layer 3 with colour math on the back area colour (`$212D` = `$04`, `$2131` = `$20`), its
  tilemap blank: nothing of it shows, but a tilemap of BG1 put at `$5000` would.

### 5.5 Start of game

One page: the intro (on or off, its level, its message with a link to the message editor, whether the game saves
after it), lives, start position, initial flags. The intro level is found as the title screen level is: by which
level a new file loads. `$009CB1 = $00` skips the intro (ROM map: "Change to [00] to skip the intro level and warp to the overworld
immediately"; it leaves `$0109` zero) – the edit the community knows, so the editor's "no intro" is this byte. Lives are a field (the byte is the
lives minus 1, ROM map) only while the operand at `$009E25` is what the game reads; with Retry installed the page names Retry's `!initial_lives` instead.

*Done (#527, `src/core/gamestart.ts`), and learned by emulation on the way:*

- **The byte's rule is not one offset.** Tried in the game: `$E9` loads C5 and `$EA` C6, but `$01` loads level 001 and
  `$FF` DB – values below `$25` are the level itself, the others the level + `$24` (the game's translevel rule,
  `CODE_05D8A2`). The editor keeps no rule: for a level asked for it tries the values beside those it saw, in the game.
- **A level without a message box never ends the intro**: the title screen level C7 as the intro leaves a new file
  in that level for good. The page says when a new file does not get to the overworld.
- **The intro moves Mario.** The message sprite sets his submap to 1 (`$01E762`: `STA $1F11`) and the message's end
  his Y position's low byte to `$8E` (`$05B15B`), from where the overworld walks him up to the clean game's start
  tile. With another start position he ends up elsewhere (a start on the main map at 03,12: submap 1, tile 03,18).
  Lunar Magic replaces both (`$01E762` → `JSL $03BCA0`, which loads the submap from `$009EF0` in the intro only, and
  NOPs at `$05B15D`; seen in ROMs it saved); the editor does not yet – the page warns (#535).
- **The game never saves after the intro**; a new file is in SRAM once the player first saves. Lunar Magic's "Save
  game after intro message" is a call of the save routine in that routine at `$03BCA0` (its bytes for "on" are in
  none of the ROMs at hand); the page shows whether the game was seen to save, the switch is #536.
- **Retry System** leaves the lives a byte at `$009E25`, written by its `hex_edits.asm` from `!initial_lives`
  (99 by default): the page finds the define in the UberASM project's sources by the byte's address.

### 5.6 Play from power-on

`PlaySession.start` gets a start at reset, with the SRAM the user chooses: empty (the intro plays) or the save of an
event progress (the file shows its exit count). Level test play keeps skipping the intro.

*Done (#528):* `PlaySession.powerOn(emu, sram)` (`src/core/playsession.ts`), started in the Game workspace ("Play from
power-on", T). The save of an event progress is not written by the editor: `progressSram` (`src/core/savefile.ts`)
puts the progress's RAM (`$1EA2`–`$1F2E`, and the game's copy of it at `$1F49` that its save writes out) into the
game at its save prompt and takes the prompt's first choice – the SRAM is what the game's save routine leaves.
Learned on the way: the game copies the level flags to `$1F49` as the prompt comes (`$049037`), the events and
places only when an event ends on a tile that saves (`$048F87`), so RAM set at the prompt reaches a save only
through that copy.

### 5.7 Save scheme

Before the editor writes a save file for event progress, it should know whose layout it is: the game's 143 bytes, or
a patch's. Today it assumes the game's. Detection by what the save routine does in emulation (which SRAM bytes a
save writes), not by patch names.

*Done (#529, `src/core/savefile.ts`):* the editor lays out no save itself (only a test did, with the game's
layout). `saveScheme(emu)` has the game save each of the three files at its save prompt and load it from power-on,
with the SRAM bytes written and read (`MemHook.onSramWrite`/`onSramRead`) and the code that did (the patch registry's
owner of the instruction, or the game's own); `progressSram` hands a save out only after the game loaded it from
power-on with the level flags, events, places and exit count that were saved. Seen:

- **The clean game:** file k writes `$70:0000 + 143·k` (143 bytes) and its copy from `$70:01AD`; a load reads the
  file only (the copy when the file's checksum fails).
- **Retry System 2.2.0** (`!sram_feature = 1`): beside the game's files 201 bytes per file of its own table at
  `$70:0800`, `$70:0FD5`, `$70:17AA`, written and read by its code (in the UberASM patch); the saves load.
- **A made-up variant** (the table of the files' places at `$009CCB`/`$009CCE` changed to `$70:0000`, `$70:0400`,
  `$70:0800`), standing in for SRAM and BW-RAM Plus, of which no copy is in the repository: the scheme follows, and a
  save in the clean game's layout is a new file to that game – what an assumed layout would have given. The game
  writes a copy only of a file below `$70:01AD` there.
- *Not checked:* SRAM and BW-RAM Plus 1.4 itself, Overworld Indicators. BW-RAM Plus saves the game's RAM
  (`$7E1EA2`, 141 bytes) rather than the game's copy at `$1F49`; `progressSram` sets both for that reason.

## Decided (2026-11-18)

- **Base:** the US original only. The Japanese and PAL versions' differences (own movement table, `DrawFileSelect`)
  are out of scope.
- **Title screen movement** is recorded by the editor; Lunar Magic's recording and format are not followed (2.2).
- **The save prompts** ("CONTINUE AND SAVE", "CONTINUE / END") are not pre-game, but the same kind of thing: a
  stripe with a cursor from the same table. They get pages next to the pre-game menus, as "menus" of the Game
  workspace, and the same editor.
- **The patches' own pages** were not read and need not be: the pages come from what the game does (5.1).

## Left to the tickets

1. Can the menu stripes move to free space without a hijack (5.2)? Until known: edits in place, same length.
2. ~~What death on the title screen does in the clean game, and what hides the status bar there~~ – learned by
   emulation with the recording (#523, `src/core/titlemovement.ts`, `tools/testtitlemovement.ts`):
   - **Death:** the title screen runs with 0 lives, so a death is a game over: game mode 15, the game over screen
     (16, 17), then 0B and 0C – and as `$0109` still holds the title screen level, 0C loads it as a level to play
     (10–14): with the status bar, the player's own joypad, lives `$FF`. Every death there is the next game over, without
     end. (Holding right from the start, Mario dies at frame 92.) This is what Lunar Magic's
     help warns of. The editor does not write a recording in which Mario dies.
   - **Status bar:** nothing hides it; on the title screen it is never drawn. Its tilemap is written by a level's
     load in mode 12 and its counters every frame of modes 13 and 14 (the NMI's routine at `$008DAC`); the title
     screen loads through modes 03 and 04, which upload the title screen picture's stripe image to the same rows of
     layer 3, and mode 07 writes none of them. It also runs without the IRQ that splits layer 3 under the status
     bar: NMITIMEN is `$81` there, `$A1` in a level.
   - **The table's timing:** the 34 pairs last 1426 frames; the 1427th frame of mode 07 reads the `$FF`. A button
     byte goes to `$15` and to `$16` every frame: a button of the table is pressed anew each frame it is held.
