// Nintendo Presents' picture from an image file (CONTEXT.md "Picture"): the dialog a file dropped on the page or the
// button "Picture from an image …" leads to. The image is read as the browser reads it, put on the screen
// (core/picturereduce.ts placeImage: one smaller than 256×224 in the middle, a larger one refused), reduced to what
// the picture holds (reducePicture) and shown as it will show, beside the image as dropped, with what the reduction
// changed and what is written: then one ROM edit (core/presentsedit.ts importPicture) writes the graphics files and
// the picture – the first picture installs the patch.
//
// Asked in the dialog: the back area colour (the image's most frequent colour, black or the present picture's – to
// begin with the first, black for an image with transparent pixels), whether the logo's tiles stay, and for a picture
// replaced whether its graphics files are written over (else they stay in the ROM and new ones are made: what else
// uses a file is not known here, so none is removed).
//
// The picture shown is the reduction's result, drawn here (reducedImage), with the logo's tiles over it where they
// stay: the game is not run for it. (Once written the page shows the game's own.)

import type { App } from './app.ts';
import { h, modal, toast, checkbox, select } from './dom.ts';
import type { LevelEmulator } from '../core/levelemu.ts';
import type { SnesState } from '../core/snes.ts';
import { asarReady, loadAsar } from '../core/asar.ts';
import { presentsPicture, PICTURE_PATCH_NAME, PICTURE_SLOTS } from '../core/presentspicture.ts';
import { keptPictureFit, keptGameWrites, importPicture, importFileNumbers, pictureFiles } from '../core/presentsedit.ts';
import { reducePicture, reducedImage, placeImage, REDUCE_W as W, REDUCE_H as H, REDUCE_COLS, REDUCE_ROWS, type Reduced } from '../core/picturereduce.ts';
import { snesColorToRGBA } from '../core/gfx.ts';
import { hasGfx } from '../core/gfxfiles.ts';
import { gfxName } from './gfx/map16tab.ts';
import { htmlOf } from './coloredit.ts';

// the image files asked for (the browser reads others too: what it reads is taken)
export const PICTURE_IMAGE_ACCEPT = '.png,.gif,.bmp,.webp,.jpg,.jpeg,image/png';
// whether a file is an image by its type or name (a dropped one: others are not the page's)
export const isImageFile = (f: File): boolean => f.type.startsWith('image/') || /\.(png|gif|bmp|webp|jpe?g)$/i.test(f.name);

const message = (e: unknown) => String(e instanceof Error ? e.message : e);
const BACK_IMAGE = 0, BACK_BLACK = 1, BACK_PICTURE = 2; // where the back area colour is from
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export interface PictureImportHost {
  app: App;
  emu: LevelEmulator;
  state: SnesState; // the machine showing the screen
  logoOver: (px: Uint32Array) => void; // the logo's tiles drawn over a picture of the screen
}

// the file's pixels as the file has them: no colour profile applied, alpha not multiplied in
async function imagePixels(file: File): Promise<{ rgba: Uint8ClampedArray; w: number; h: number }> {
  const bmp = await createImageBitmap(file, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return { rgba: ctx.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
}

// The dialog for `file`. Says in a toast why there is none: not an image, larger than the screen, no picture can be
// made here, the assembler did not load.
export async function openPictureImport(host: PictureImportHost, file: File): Promise<void> {
  const { app, emu, state } = host, rom = emu.rom;
  const had = presentsPicture(rom), gen = rom.gen;
  if (!had) {
    const fit = keptPictureFit(emu);
    if (!fit.ok) { toast(`No picture can be made here. ${fit.why}.`, 'error'); return; }
  }
  let placed: ReturnType<typeof placeImage>, size: { w: number; h: number };
  try {
    const img = await imagePixels(file).catch(() => { throw new Error(`${file.name} is not an image the browser reads`); });
    size = { w: img.w, h: img.h };
    placed = placeImage(img.rgba, img.w, img.h);
    // (the first picture installs the patch: the assembler is loaded before the dialog, so that the edit is one step)
    if (!had && !asarReady()) await loadAsar().catch((e) => { throw new Error(`The assembler did not load (${message(e)})`); });
  } catch (e) { toast(`${message(e).replace(/\.$/, '')}. Nothing was written.`, 'error'); return; }
  // (the file was read and the assembler loaded meanwhile)
  if (app.rom !== rom || rom.gen !== gen) { toast('The ROM changed meanwhile: the image was not taken.', 'error'); return; }
  const reserved = keptGameWrites(emu).colours, old = pictureFiles(emu);
  // The back area colour to begin with: the image's most frequent colour, which then costs its tiles no palette entry
  // – but black, the game's own, for an image with transparent pixels (a smaller one has them around it): they show
  // the back area colour, and a colour of the image there would swallow the image's own pixels of it.
  let open = false;
  for (let i = 3; i < placed.rgba.length && !open; i += 4) open = placed.rgba[i] < 128;
  let backFrom = open ? BACK_BLACK : BACK_IMAGE, logo = had ? had.logo : true, over = false;
  let r: Reduced | null = null, problem = '';

  const body = h('div', { class: 'presents-import' });
  const canvasOf = (px: Uint32Array, title: string): HTMLCanvasElement => {
    const c = h('canvas', { width: W, height: H, title });
    const ctx = c.getContext('2d')!, img = ctx.createImageData(W, H);
    new Uint32Array(img.data.buffer).set(px);
    ctx.putImageData(img, 0, 0);
    return c;
  };
  const write = (): boolean => {
    if (!r || problem) return false;
    if (app.rom !== rom || rom.gen !== gen) { toast('The ROM changed meanwhile: no picture was written.', 'error'); return true; }
    const res = r;
    try {
      let files: number[] = [];
      app.romEdit(`Nintendo Presents: picture from ${file.name}`, () => { files = importPicture(emu, state, res, { logo, over }).files; });
      toast(`Nintendo Presents shows ${file.name}: ${count(res.counts.tiles, 'tile')} in ${files.map(gfxName).join(', ')}${had ? '' : `; the editor's patch “${PICTURE_PATCH_NAME}” is installed`}. Ctrl+Z undoes it as one step.`);
    } catch (e) { toast(message(e), 'error'); return false; }
    return true;
  };
  const dialog = modal(`Nintendo Presents: picture from ${file.name}`, body, [{ label: 'Cancel' }, { label: had ? 'Replace the picture' : 'Make the picture', primary: true, onClick: write }]);
  const button = dialog.buttons[1];

  const build = (): void => {
    problem = '';
    let nums: number[] = [];
    try {
      r = reducePicture(placed.rgba, { reserved, back: backFrom === BACK_BLACK ? 0 : backFrom === BACK_PICTURE && had ? had.palette[0] : null });
      if (r.counts.files > PICTURE_SLOTS) throw new Error(`The image needs ${r.counts.files} graphics files: the picture has ${PICTURE_SLOTS} slots`);
      nums = importFileNumbers(emu, r.counts.files, over);
    } catch (e) { problem = message(e); }
    button.disabled = !r || !!problem;
    if (!r) { body.replaceChildren(h('div', { class: 'warn-box' }, problem)); return; }
    const c = r.counts, back = r.palette[0];
    // the image as dropped: its own colours, its transparent pixels left open
    const src = new Uint32Array(W * H);
    for (let i = 0; i < W * H; i++) src[i] = (placed.rgba[i * 4] | (placed.rgba[i * 4 + 1] << 8) | (placed.rgba[i * 4 + 2] << 16) | (placed.rgba[i * 4 + 3] << 24)) >>> 0;
    const out = Uint32Array.from(reducedImage(r), snesColorToRGBA);
    if (logo) host.logoOver(out);
    const whole = size.w === W && size.h === H;
    const facts: (string | HTMLElement)[] = [
      whole ? `The image is ${W}×${H} pixels: the screen.`
        : `The image is ${size.w}×${size.h} pixels, smaller than the screen (${W}×${H}): it is put in the middle, on the tiles' grid (its top left at ${placed.x}, ${placed.y}), with the back area colour around it.`,
      c.fileColours === c.colours || (c.transparent && c.fileColours + 1 === c.colours) ? `${count(c.colours, 'colour')}.` : `${count(c.fileColours, 'colour')} in the file, ${c.colours} rounded to the game's 15 bits.`,
      r.exact ? 'It fits: 8 palettes of 15 colours, each tile of 8×8 using one. Every pixel keeps its colour.'
        : `It does not fit 8 palettes of 15 colours with one palette per 8×8 tile: reduced to ${count(c.used, 'colour')}. Changed: ${c.coloursChanged} of ${count(c.colours, 'colour')}, ${c.tilesChanged} of ${REDUCE_COLS * REDUCE_ROWS} tiles (${count(c.pixelsChanged, 'pixel')}). Nothing is dithered.`,
      ...(c.transparent ? [`${count(c.transparent, 'transparent pixel')} ${c.transparent === 1 ? 'shows' : 'show'} the back area colour.`] : []),
      `${count(c.tiles, 'different tile')} (the same and flipped ones stored once) in ${count(c.files, 'graphics file')} of 128 tiles: ${c.files} of the picture's ${PICTURE_SLOTS} slots, ${c.palettes} of its 8 palettes.`,
    ];
    const fileList = nums.map((n) => `${gfxName(n)}${hasGfx(rom, n) ? ' (written over)' : ' (new)'}`).join(', ');
    const left = old.filter((n) => !nums.includes(n));
    const written: string[] = [
      `Written as one ROM edit: ${fileList}; the picture's palette, tilemap and slots${had ? '' : `; the editor's patch “${PICTURE_PATCH_NAME}”, which draws the picture`}.`,
      ...(had ? [`The picture there now is replaced – all of its tilemap, palette and slots; its fades and time stay.${left.length ? ` Its graphics ${left.length === 1 ? 'file' : 'files'} ${left.map(gfxName).join(', ')} ${left.length === 1 ? 'stays' : 'stay'} in the ROM, no longer in a slot: removed in the graphics workspace where nothing else uses ${left.length === 1 ? 'it' : 'them'}.` : ''}`] : []),
      ...(reserved.length ? [`Colour${reserved.length === 1 ? '' : 's'} ${reserved.map((i) => `$${i.toString(16).toUpperCase().padStart(2, '0')}`).join(', ')} ${reserved.length === 1 ? 'is' : 'are'} left out: the game writes ${reserved.length === 1 ? 'it' : 'them'} itself on this screen.`] : []),
    ];
    const backSel = select([[BACK_IMAGE, 'the image\'s most frequent colour'], [BACK_BLACK, 'black'], ...(had ? [[BACK_PICTURE, 'the present picture\'s'] as [number, string]] : [])], backFrom, (v) => { backFrom = v; build(); });
    const options: HTMLElement[] = [
      h('div', { class: 'row', title: 'The colour behind every tile: transparent pixels show it, and so does the screen around an image smaller than it. Pixels of this colour cost their tile no palette entry. To begin with: the image\'s most frequent colour; black for an image with transparent pixels.' },
        h('label', null, 'Back area colour'), backSel, h('span', { class: 'pt-sw presents-import-back', style: `background:${htmlOf(back)}` })),
      checkbox('The logo shows over the picture', 'Off: the picture alone – the logo\'s tiles are not drawn (the game still plays its sound and waits its time)', logo, (on) => { logo = on; build(); }),
      ...(old.length ? [checkbox(`Write over the present picture's graphics files (${old.map(gfxName).join(', ')})`,
        'On: the image\'s tiles are written into the files the picture has now, as many as it needs; anything else that uses these files (a level, the overworld) shows the new tiles. Off: new ExGFX files; the present ones stay in the ROM as they are.', over, (on) => { over = on; build(); })] : []),
    ];
    body.replaceChildren(
      h('div', { class: 'presents-import-views' },
        h('figure', null, canvasOf(src, 'The image as the file has it'), h('figcaption', { class: 'hint' }, 'The image')),
        h('figure', null, canvasOf(out, 'The picture as the game will show it'), h('figcaption', { class: 'hint' }, `As the game will show it${logo ? ', with the logo' : ''}`))),
      ...(problem ? [h('div', { class: 'warn-box' }, problem)] : []),
      h('ul', { class: 'presents-import-facts' }, facts.map((f) => h('li', null, f))),
      h('div', { class: 'presents-import-options' }, options),
      h('ul', { class: 'presents-import-facts hint' }, written.map((f) => h('li', null, f))));
  };
  build();
}
