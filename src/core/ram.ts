// The game's RAM as the editor's emulation reads and writes it: the addresses (offsets into
// Snes.wram, i.e. $7E0000 + offset; $10000 and up is bank $7F) of the vanilla layout, by name,
// and accessors for values spread over several bytes. Code that looks into the game's RAM goes
// through here, so another layout replaces this file, not its users: SA-1 Pack (Vitor Vilela)
// moves the direct page and $0100-$1FFF, gives the sprite tables 22 slots elsewhere and puts the
// level data into banks $40/$41.

// game modes ($0100)
export const GM = {
  // the pre-game (CONTEXT.md): everything from reset to the first overworld
  presentsLoad: 0x00, presents: 0x01, // Nintendo Presents: loading, shown
  titleFadeOut: 0x02, titleLoad: 0x03, titlePrepare: 0x04, titleFadeIn: 0x05, titleSpotlight: 0x06, // the title screen loading
  title: 0x07, // title screen (title screen movement runs; waits for a button)
  fileSelect: 0x08, // choosing the save file
  fileErase: 0x09, // choosing the save file to erase
  playerSelect: 0x0a, // choosing the players; the file is loaded by now, its layer 2 events are drawn from here on
  overworldLoad: 0x0b, // fading into the overworld
  overworldReturn: 0x0c, // loading the overworld after a level
  overworld: 0x0e,
  levelFade: 0x0f, // fading out the overworld to enter a level
  levelLoad: 0x11, // loading a level ("Mario Start!")
  level: 0x14,
} as const;

// overworld processes ($13D9, RAM.owProcess) the editor tells apart by value
export const OW_PROCESS = {
  handleExit: 0x01, // the overworld handling the exit a level was left by (revealwalk.ts)
  noRevealWalk: 0x05, // a passed level's exit handled without the reveal walk (revealwalk.ts)
} as const;

export const RAM = {
  scratchEnd: 0x10, // the game's scratch RAM is $00-$0F
  stack: 0x0100, stackEnd: 0x0200, // the stack page
  gameMode: 0x0100,
  frameCounter: 0x14, // advances once per game frame (not in lag frames)
  introLevel: 0x0109, // level the game starts with instead of the overworld (0 = none)
  padHeld: 0x15, // the joypad's B, Y, Select, Start and directions as the game has them held
  titleMoveIndex: 0x1df4, titleMoveTimer: 0x1df5, // title screen movement: the game's place in its table, the frames left of the pair played
  // Nintendo Presents: the game counts its time down in $1DF5 (the title screen movement's timer later). The editor's
  // picture patch counts there instead (presentspicture.ts): the frames of the fade or of
  // the time (16 bit, $1DF4–$1DF5) and which of them ($1DF6: 0 fading in, 1 the time, 2 fading out). The game uses
  // none of the three before its title screen loads, which writes them anew; the patch leaves them at 0 as the game does.
  presentsTimer: 0x1df5, presentsFrames: 0x1df4, presentsPhase: 0x1df6,

  // camera: layer 1 position (16-bit) and its copy for the next frame, layer 3 position
  layer1X: 0x1a, layer1Y: 0x1c,
  layer1XNext: 0x1462, layer1YNext: 0x1464,
  layer2X: 0x1e, layer2Y: 0x20,
  colorMath: 0x40, // the color math settings ($2131 CGADSUB): bit 4 sprites (palettes C–F) translucent
  layer3X: 0x22, layer3Y: 0x24,
  scrollH: 0x1411, scrollV: 0x1412, // the camera follows Mario horizontally / vertically
  scrollUp: 0x1404, // the camera may scroll up (Mario flying, climbing …)
  scrollDir: 0x55, // the side new tiles and sprites load on: 0 left/up, 2 right/down ($56 the same)
  screenMode: 0x5b, // vertical level / layer 2 interaction bits
  screens: 0x5d, // the level's screens (the last one + 1)

  // Mario
  powerup: 0x19,
  marioAnim: 0x71, // animation (MARIO_DYING, MARIO_FROZEN, 6 = a vertical pipe)
  marioAnimTimer: 0x1496, // how long the animation goes on (dying: until the death music)
  pipeTimer: 0x88, pipeAction: 0x89, // a pipe animation's timer; its kind (below 4: going in, else coming out)
  levelDataPtr: 0x65, spriteDataPtr: 0xce, // 24-bit: the level's layer 1 data and sprite data being loaded
  loadObjNum: 0x5a, loadObjSize: 0x59, // the object the level load is at: its number (0: extended), its settings byte
  loadObjPos: 0x57, loadScreen: 0x1ba1, // its position in the screen (YYYYXXXX), the screen
  marioInAir: 0x72,
  marioClimbing: 0x74,
  marioInWater: 0x75,
  marioDir: 0x76, // 0 left, 1 right
  waterLevel: 0x85, // Mario swims everywhere
  slippery: 0x86, // a slippery level (the game's $80)
  marioBlocked: 0x77, // bits: 1 right, 2 left, 4 floor, 8 ceiling
  marioSpeedX: 0x7b, marioSpeedY: 0x7d,
  marioX: 0x94, marioY: 0x96, // 16-bit
  marioXFrame: 0xd1, marioYFrame: 0xd3, // 16-bit, at the start of the frame
  spritesLocked: 0x9d,
  pMeter: 0x13e4,
  hurtTimer: 0x1497, // invulnerable while not 0
  noLayer1Contact: 0x185c, // Mario passes through layer 1 while not 0

  // player status
  lives: 0x0dbe,
  coins: 0x0dbf,
  currentPlayer: 0x0dd6, // 0 Mario, 4 Luigi
  timer: 0x0f31, // 3 digits
  coinsToAdd: 0x13cc,
  livesToAdd: 0x18e4,

  // level
  translevel: 0x13bf,
  tileset: 0x1931, // the FG/BG tileset (its graphics files)
  specialWorld: 0x1eeb, // bit 7: the special world passed (GFX31 replaces half of GFX01)
  onOff: 0x14af,
  blueP: 0x14ad, silverP: 0x14ae, // the P-switches' timers (running while not 0)
  starTimer: 0x1490, // Mario has a star while not 0
  dragonCoins: 0x1420, // Dragon Coins collected in the level
  layer3Tide: 0x1403, // 1 rising and falling, 2 fixed
  layer3Setting: 0x1be3,
  sublevelCount: 0x141a,
  introShown: 0x141d, // the level's no-Yoshi intro has played (the level itself loads next)
  levelFlags: 0x1ea2, // per translevel: bits 0-3 the directions Mario may walk from its tiles (right, left, down, up), 4 save prompt and 5 no entry if passed (Lunar Magic's), 6 the midway point was touched, 7 passed
  levelFlagsEnd: 0x1f02,
  midwayTouched: 0x13ce, // the midway tape was touched in this level (dying then marks the translevel's $1EA2 bit 6)
  midwayUsed: 0x13cf, // the level was loaded at its midway point
  message: 0x1426, // the message box to show: 1 or 2 the level's messages, 3 Yoshi's thank-you
  palaceSwitch: 0x13d2, // the switch palace's switch pressed (1-4), set when its message box opens
  ridingYoshi: 0x187a, // Mario rides Yoshi
  yoshiCarried: 0x0dc1, // Mario brings Yoshi into the next level
  midwayScreen: 0x13cd, // the level's midway screen: its tape sets the checkpoint unless it is 0
  entranceAction: 0x192a, // what Mario does when he enters (pipe, door, …)
  levelMusic: 0x0dda, // song of the level; the game doesn't restart it when the next level has the same
  sfxRequest: 0x1dfc, // a sound effect the game asks the sound driver to play (one of its ports: Nintendo Presents' coin)
  // The sound driver's ports in RAM, sent every frame and cleared: $1DF9, $1DFA and $1DFC take a sound effect's number
  // ($1DFB between them the song's – musicRequest). sfxPorts + 1, + 2 and + 4 are the three (SOUND_PORTS).
  sfxPorts: 0x1df8,
  musicRequest: 0x1dfb, // a song the game asks the sound driver to play (0: none; MUSIC_FADE fades the song out)
  amkSong: 0x1b000, // AddmusicK's current song ($7FB000, its !FreeRAM)
  stripeEnd: 0x1837b, stripes: 0x1837d, // the stripe buffer the game uploads to VRAM ($7F837D), its used length (16 bit)
  screenExitLo: 0x19b8, screenExitHi: 0x19d8, // per screen
  useSecondaryExit: 0x1b93,
  irqNmiCommand: 0x0d9b, // what the game's NMI and IRQ do in a frame (1: no status bar's IRQ; bit 7: a mode 7 boss)
  backdrop: 0x0701, // 16-bit color
  palettes: 0x0701, palettesEnd: 0x0b05, // the back area color, the palette, their copies the game fades
  map16Pointers: 0x0fbe, // 16-bit per FG Map16 tile: bank $0D address of its 8x8 tiles
  bgMapLo: 0xb900, bgMapHi: 0xbd00, // layer 2 background tilemap, low and high bytes

  // OAM buffer ($0200-$049F: 128 entries of 4 bytes, then the high table)
  oam: 0x0200, oamEnd: 0x04a0,
  currentSprite: 0x15e9, // slot the sprite code runs for

  // other sprite kinds
  extSprites: 0x170b, // extended sprites (fireballs, hammers …): 10 slots, number
  extXLo: 0x171f, extXHi: 0x1733, extYLo: 0x1715, extYHi: 0x1729, // per extended slot: its position
  clusterSprites: 0x1892, // cluster sprites (Boo ceiling, bonus game 1-Ups …): 20 slots, number
  generator: 0x18b9, // the level's sprite generator (0: none)
  shooters: 0x1783, // shooters (Bullet Bill shooter, torpedo launcher …): 8 slots, number
  clusterXLo: 0x1e16, clusterXHi: 0x1e3e, clusterYLo: 0x1e02, clusterYHi: 0x1e2a, // per cluster slot: its position
  bounceSprites: 0x1699, // 4 slots: number
  scoreSprites: 0x16e1, // number

  // overworld
  owEvents: 0x1f02, // 15 bytes of event bits
  submap: 0x1f11, // per player (2)
  owPlayerX: 0x1f17, owPlayerY: 0x1f19, // 16-bit pixel position, per player 4 bytes apart
  owPlayerTileX: 0x1f1f, owPlayerTileY: 0x1f21, // 16-bit
  owPlayerStride: 4,
  switchPalaces: 0x1f27, // SWITCH_PALACES: green, yellow, blue, red (1 pressed)
  eventsTriggered: 0x1f2e, // the count of events the overworld ran (the file select shows it)
  owLayer1: 0xc800, owLayer1End: 0xd000, // overworld layer 1 tilemap (with events applied)
  owLayer1High: 0x1c800, // ($7FC800) the high bytes of its tiles (their Map16 page, overworld.ts readL1)
  owTranslevels: 0xd000, owTranslevelsEnd: 0xd800, // translevel per overworld tile
  owTileFlags: 0xd800, owTileFlagsEnd: 0xe000, // per overworld tile: its translevel's initial flags ($04D678)
  levelExit: 0x0dd5, // how the level was left: 1 the normal exit, 2 the secret exit, $80 the player's turn ends (died)
  levelBeaten: 0x1de9, // set with a passed level (the overworld then runs its event)
  owEvent: 0x1dea, // the event the overworld runs for the level passed (the translevel's base event, $05D608; + 1 for the secret exit)
  owWarp: 0x1b9c, // the overworld loads at the star/pipe table's destination $1DF6 (owteleport.ts)
  owWarpIndex: 0x1df6,
  owTile: 0x13c1, // the layer 1 tile Mario stands on
  owSubmap: 0x13c3, // the submap the overworld is drawing (an exit path changes it)
  owSpriteNum: 0x0de5, owSpriteZ: 0x0e55, // per overworld sprite slot (16): the sprite, its height (low byte)
  owSpriteXLo: 0x0e35, owSpriteXHi: 0x0e65, owSpriteYLo: 0x0e45, owSpriteYHi: 0x0e75, // per slot: its pixel position
  // BOWSIE's overworld sprite tables (its vldc9_defines.asm, bowsie.ts): 16 bits a slot (index slot * 2), 24 slots – the
  // sprite, its pixel position and height, its first 4 extra bytes (or a pointer to them)
  bowsieNum: 0x14c8, bowsieX: 0x1588, bowsieY: 0x15b8, bowsieZ: 0x15e8, bowsieExtra1: 0x0de0, bowsieExtra2: 0x0e10,
  bowsieTablesEnd: 0x14c8 + 24 * 2 * 21 + 6, // the end of what its clear_ram zeroes from bowsieNum on (its 21 tables and flags,
  // 24 slots: BOWSIE_SLOTS of bowsie.ts)
  bowsieExtraLen: 24 * 2, // the extra tables' length
  koopaKid: 0x0ef6, // the Koopa Kid of tiles 49–4B Mario met (0–2, owlinks.ts)
  koopaKidSlot: 0x0ef7, // $80 | its overworld sprite slot while it is there, 0 none
  owProcess: 0x13d9, // what the overworld is doing: Mario standing, walking, switching submaps …
  owTarget: 0x0dc7, // per player (4 bytes apart): the pixel position Mario walks to (X, Y words; owpaths.ts path shapes)
  owPose: 0x1f13, // per player (2 bytes apart): Mario's pose on the overworld – bit 3 swimming, bit 4 climbing
  saveFile: 0x010a, // the save file played (0–2): the one a save writes
  savePrompt: 0x13ca, // set when the overworld is to show the save prompt (shown when Mario next arrives at a tile)
  gameOverPrompt: 0x13c9, // set by a game over: the overworld shows the game over prompt ("CONTINUE / END")
  saveCopy: 0x1fa9, // the overworld's state copied to be saved ($1F02–$1F2E: owEvents … owPlayerTileY, switchPalaces …)
  paused: 0x13d4, // in a level: paused; on the main map: looking around with Start
  lifeExchange: 0x1b87, // the life exchange window of a 2-player game (set when L/R opens it, counts while it shows)
  owHardcodedPath: 0x1b78, // set while Mario walks one of the game's 5 hardcoded paths ($049369)
  owEventStep: 0x1deb, // 16-bit: the step of the event the overworld shows
  owLightningTimer: 0x1ffc, // the frames (halved) until the game's next lightning flash on the overworld ($04F719)
  fileLevelFlags: 0x1f49, // the save file's copy of levelFlags, filled with the initial flags when a new file is made
  playerIndex: 0x0db3, // 0 Mario, 1 Luigi
  brightness: 0x0dae, mosaicDir: 0x0daf, mosaic: 0x0db0, // the screen's fade (the next game mode's start)
  twoPlayers: 0x0db2, // a 2-player game
  playerLives: 0x0db4, // per player (-1: out)
} as const;

export const SWITCH_PALACES = 4; // $1F27–$1F2A
export const MARIO_DYING = 9; // Mario's animation while he dies
// Mario's animation that freezes him: its routine does nothing ($00C592: RTS) – he doesn't move, nor touch the level's
// tiles or sprites around him (the game's frame counter and its animations go on)
export const MARIO_FROZEN = 0x0d;
export const MUSIC_FADE = 0x80; // $1DFB: fade the playing song out (the overworld asks it on entering a level, $0491E0)
// joypad bits ($4218)
export const PAD = { b: 0x8000, y: 0x4000, select: 0x2000, start: 0x1000, up: 0x0800, down: 0x0400, left: 0x0200, right: 0x0100, a: 0x0080, x: 0x0040, l: 0x0020, r: 0x0010 } as const;

// level data: Map16 tile numbers, low bytes at MAP_BASE, high bytes in bank $7F
export const MAP_BASE = 0xc800;
export const MAP_SIZE = 0x3800;
export const MAP_HI = 0x10000; // from a low byte to its high byte
// the buffer the game decompresses a graphics file to ($00BA28)
export const GFX_BUFFER = 0xad00;
// the level data address (low byte) of layer 1 tile (tx, ty) in a horizontal level of the game's own height (27 rows)
export const mapAddr = (tx: number, ty: number) => MAP_BASE + (tx >> 4) * 0x1b0 + ty * 16 + (tx & 15);
// the level heights patch's RAM (levelheight.ts, SNES address, bytes): a screen's bytes in the level data
// while a level with a size loads (16-bit, 0: the game's $1B0), the subscreen of the objects that follow,
// then what playing the level needs (the Y high bytes inside the level, …)
export const LEVEL_HEIGHT_RAM: [number, number] = [0x7f3666, 18];
// in it, for the editor's other code: a position's limit and row bits when a tile is changed (16-bit
// each; the game's $0200 and $01F0)
export const LEVEL_MAX_Y = LEVEL_HEIGHT_RAM[0] + 4, LEVEL_ROW_MASK = LEVEL_HEIGHT_RAM[0] + 6;
// and the level being loaded or played (16-bit, from the game's setup)
export const LEVEL_LOADED = LEVEL_HEIGHT_RAM[0] + 10;
export const levelLoaded = (w: Uint8Array) => get16(w, LEVEL_LOADED - 0x7e0000);
// the layer 3 graphics patch's RAM (layer3gfx.ts): 1 while the layer 3 graphics in VRAM are a level's own
export const LAYER3_GFX_RAM: [number, number] = [0x7f3678, 1];
// the level heights patch's too: the flags of the screen exit Mario left by (0000wush, Lunar Magic's)
export const EXIT_FLAGS_RAM: [number, number] = [0x7f3679, 1];
// the editor patch's (patches.ts): the high bytes of the ExGFX numbers in the graphics slots being uploaded
// (8), then the one for the next upload of BG2/BG3
export const EXGFX_HI_RAM: [number, number] = [0x7f367a, 9];
// the sprite scroll fix's (scrollfix.ts): the camera's position the frame before, X and Y (16-bit each)
export const SCROLL_FIX_RAM: [number, number] = [0x7f3683, 4];
// the editor patch's too: 1 while a graphics file is uploaded to VRAM, then the address of the raw file the
// upload copies as it is (bank 0: none), how many of its bytes an LZ2 file decompressed over it replaces (as
// 4bpp, 16-bit) and the upload's VRAM address (16-bit; bit 15: not known)
export const GFX_RAW_RAM: [number, number] = [0x7f3687, 8];
// Lunar Magic's RAM block (its ExAnimation's and graphics code's; the flags and the ExAnimation RAM below are in it)
export const LM_RAM_BLOCK: [number, number] = [0x7fc000, 0x100];
// in it, the ExAnimation engine's own bytes (kobo/exanimation.ts: !LastFrame, !OwSubmap, !QueueEnd), where Lunar
// Magic and community code leave it free (docs/research/lunar-magic-submap-graphics.md, "$7FC00B"), and those it
// shares with Lunar Magic, as Lunar Magic uses them ($7FC003-$7FC004 the frame counters, $7FC00A a submap's settings)
export const EXANIM_OWN_RAM: [number, number] = [0x7fc05c, 4];
export const EXANIM_SHARED_RAM = [0x7fc003, 0x7fc004, 0x7fc00a] as const;
// of them, the submap's settings the engine runs with (exanim.ts NO_GAME_TILES …, read from the ROM at a load)
export const EXANIM_OW_SETTINGS = 0x7fc00a;
// Lunar Magic's conditional Direct Map16 flags (cdm16.ts), which community code sets: 128 bits, low to high
export const CDM16_FLAGS: [number, number] = [0x7fc060, 16];
// Lunar Magic's ExAnimation RAM (extrigger.ts), which community code sets and reads: the manual frames (16 bytes),
// the slots' frame counters (level 32, then global 32), the one-shot triggers (32 bits), the custom ones (16 bits)
export const EXTRIGGER_RAM = { manual: 0x7fc070, counters: 0x7fc080, oneShot: 0x7fc0f8, custom: 0x7fc0fc } as const;
// Lunar Magic's RAM for a horizontal level's height, which community code reads too: the height in
// pixels (also a screen's bytes in the level data), and the screens' Map16 addresses in bank 0's RAM
// (the game's mode tables point there): 3-byte pointers to the low and the high bytes, then the
// addresses' low and high bytes
export const LEVEL_HEIGHT = 0x13d7;
export const SCREEN_PTRS: [number, number] = [0x0bf6, 0x100];

// normal sprites: per-slot tables (address + slot)
export const SPRITE_SLOTS = 12;
export const EXT_SLOTS = 10, CLUSTER_SLOTS = 20, SHOOTER_SLOTS = 8;
export const SPR = {
  num: 0x9e,
  speedY: 0xaa, speedX: 0xb6,
  yLo: 0xd8, xLo: 0xe4, yHi: 0x14d4, xHi: 0x14e0,
  status: 0x14c8,
  blocked: 0x1588, // bits: 1 right, 2 left
  offScreenH: 0x15a0, offScreenV: 0x186c,
  loadIndex: 0x161a, // index in the level's sprite data ($FF = not from there)
  // PIXI's tables (bank $7F): custom sprite number, extra bits, extra bytes
  customNum: 0x1ab9e, extraBits: 0x1ab10, extraBytes: [0x1ab40, 0x1ab4c, 0x1ab58, 0x1ab64],
  // the tables the game counts down every frame (the sprite's timers)
  timers: [0x1540, 0x154c, 0x1558, 0x1564, 0x15ac, 0x163e, 0x1fe2],
} as const;

// all tables of a sprite's state but its position, subpixels and off-screen flags
export const SPR_STATE = [0x9e, 0xaa, 0xb6, 0xc2, 0x14c8, 0x1504, 0x1510, 0x151c, 0x1528, 0x1534, 0x1540, 0x154c, 0x1558, 0x1564,
  0x1570, 0x157c, 0x1594, 0x15ac, 0x15c4, 0x15d0, 0x15dc, 0x15f6, 0x1602, 0x160e, 0x1626, 0x1632, 0x163e, 0x164a, 0x1656,
  0x1662, 0x166e, 0x167a, 0x1686, 0x187b, 0x190f, 0x1fd6, 0x1fe2];

// 16-bit values: low byte at lo, high byte at hi (default: the next byte)
export const get16 = (w: Uint8Array, lo: number, hi = lo + 1) => w[lo] | (w[hi] << 8);
export const getS16 = (w: Uint8Array, lo: number, hi = lo + 1) => (get16(w, lo, hi) << 16) >> 16;
export function set16(w: Uint8Array, lo: number, v: number, hi = lo + 1): void {
  w[lo] = v & 0xff; w[hi] = (v >> 8) & 0xff;
}

// a WRAM offset as the game's code names the address: low RAM by its mirror, else with the bank
export const wramName = (i: number): string => '$' + (i < 0x2000 ? i.toString(16).toUpperCase().padStart(4, '0') : (0x7e0000 + i).toString(16).toUpperCase());
export const map16Tile = (w: Uint8Array, a: number) => get16(w, a, a + MAP_HI);
export const bgTile = (w: Uint8Array, o: number) => get16(w, RAM.bgMapLo + o, RAM.bgMapHi + o);
export const map16Pointer = (w: Uint8Array, t: number) => get16(w, RAM.map16Pointers + t * 2);
// the special world passed: bit 7 of $1EEB, translevel 49's passed flag (the game's LDA $1EEA in 16 bit, its sign): the
// submaps have their colors after the special world then (submapgfx.ts)
export const SPECIAL_FLAG = RAM.levelFlags + 0x49;

export const spriteX = (w: Uint8Array, i: number) => get16(w, SPR.xLo + i, SPR.xHi + i);
export const spriteY = (w: Uint8Array, i: number) => get16(w, SPR.yLo + i, SPR.yHi + i);
export function setSpritePos(w: Uint8Array, i: number, x: number, y: number): void {
  set16(w, SPR.xLo + i, x, SPR.xHi + i); set16(w, SPR.yLo + i, y, SPR.yHi + i);
}

export const cameraX = (w: Uint8Array) => get16(w, RAM.layer1X);
export const cameraY = (w: Uint8Array) => get16(w, RAM.layer1Y);
// the camera, for this frame and the next
export function setCameraX(w: Uint8Array, x: number): void { set16(w, RAM.layer1X, x); set16(w, RAM.layer1XNext, x); }
export function setCameraY(w: Uint8Array, y: number): void { set16(w, RAM.layer1Y, y); set16(w, RAM.layer1YNext, y); }

export const marioX = (w: Uint8Array) => get16(w, RAM.marioX);
export const marioY = (w: Uint8Array) => get16(w, RAM.marioY);
// the tile Mario's feet stand in, from his position (pixels)
export const marioTile = (x: number, y: number) => ({ tx: (x + 8) >> 4, ty: (y + 16) >> 4 });
// Mario's position, also as the one at the start of the frame
export function setMarioPos(w: Uint8Array, x: number, y: number): void {
  set16(w, RAM.marioX, x); set16(w, RAM.marioXFrame, x);
  set16(w, RAM.marioY, y); set16(w, RAM.marioYFrame, y);
}
// Mario at (x, y), standing still and not hurt by what he touches (for the next frame)
export function standMario(w: Uint8Array, x: number, y: number): void {
  setMarioPos(w, x, y);
  w[RAM.marioSpeedX] = 0; w[RAM.marioSpeedY] = 0; w[RAM.hurtTimer] = 0x40;
}
// the level running without its actors (the level animation's frames, #444): Mario frozen (MARIO_FROZEN), the normal,
// extended, cluster and shooter slots emptied, no generator (sprites the loader brings in run for the frame they come
// in) – what the level animates by itself (the game's and ExAnimation's tile and
// palette animations, its own code) goes on, what Mario and the sprites would do to the level's tiles (or read of them)
// doesn't. The bytes set before every frame
interface FrozenBytes { at: number; len: number; value: number }
const FROZEN_ACTORS: readonly FrozenBytes[] = [
  { at: RAM.marioAnim, len: 1, value: MARIO_FROZEN },
  { at: SPR.status, len: SPRITE_SLOTS, value: 0 },
  { at: RAM.extSprites, len: EXT_SLOTS, value: 0 },
  { at: RAM.clusterSprites, len: CLUSTER_SLOTS, value: 0 },
  { at: RAM.shooters, len: SHOOTER_SLOTS, value: 0 },
  { at: RAM.generator, len: 1, value: 0 },
];
export function freezeActors(w: Uint8Array): void {
  for (const b of FROZEN_ACTORS) w.fill(b.value, b.at, b.at + b.len);
}
// marks (1) in a WRAM-sized array the bytes freezeActors sets: what was there before isn't read
export function markFrozenActors(written: Uint8Array): void {
  for (const b of FROZEN_ACTORS) written.fill(1, b.at, b.at + b.len);
}
