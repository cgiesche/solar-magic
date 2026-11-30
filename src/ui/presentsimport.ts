// Nintendo Presents' picture from an image file (CONTEXT.md "Picture"): the dialog a file dropped on the page or the
// button "Picture from an image …" leads to. The image is read as the browser reads it, put on the screen
// (core/picturereduce.ts placeImage), reduced to what the picture holds (reducePicture) and shown as it will show,
// beside the image as it is put on the screen, with what the reduction changed and what is written: then one ROM edit
// (core/presentsedit.ts importPicture) writes the graphics files and the picture. Every image gives a picture: none
// is refused for its size or its colours.
//
// Asked in the dialog, each with the picture shown at once:
// - The size, for an image that is not the screen's 256×224. A larger one: fitted into the screen (to begin with:
//   all of it shows, its proportions kept, the back area colour beside it), filling the screen (its sides cut) or as
//   it is (its middle). A smaller one: as it is (to begin with), ×2, ×3 … while all of it fits, or fitted / filling.
// - How it is scaled, where it is by other than a whole number: smoothly (a pixel the mean of the pixels it covers)
//   or sharply (the nearest pixel: only colours the image has). To begin with sharply for an image of few colours
//   (fewColours: pixel art), smoothly for every other. (Pixel art of whole blocks, 512×448 drawn 2×2, comes out
//   pixel for pixel either way.)
// - Dithering, where there is something to dither: none (every pixel the nearest colour of its tile's palette: flat
//   steps), ordered (two colours mixed in a fixed pattern) or error diffusion. There is something to dither in an
//   image that does not fit the picture's palettes, and in one that fits but has colours between those of the
//   game's 15 bits (a smooth image of few hues: dithered, the steps of the 15 bits go). To begin with error
//   diffusion for an image of more than 256 colours (a photograph) and for one that fits with several of the file's
//   colours for each of 15 bits (core/picturereduce.ts smoothFit: a gradient of few hues); none for every other –
//   pixel art, whose flat areas stay flat. An image that fits with colours of 15 bits only is never dithered: the
//   choice is not offered for it.
// - The back area colour (the image's most frequent colour, black or the present picture's – to begin with the
//   first, black where the screen has transparent pixels: an image with them, or one that does not fill the screen).
// - Whether the present picture's graphics files that nothing else uses are removed from the ROM in the same edit (to
//   begin with: yes – they are named, and so are those that stay because a level, a submap or a package has them:
//   core/presentsedit.ts pictureFilesLeft).
//
// The picture shown is the reduction's result, drawn here (reducedImage): the game is not run for it. (Once written
// the page shows the game's own.) A reduction takes a quarter of a second or more: a choice shows at once in its
// control, with the picture marked as not yet that, and the reduction runs after the browser has drawn that; what was
// reduced once is kept while the dialog is open, so going back to a choice is at once.

import type { App } from './app.ts';
import { h, modal, toast, checkbox, select } from './dom.ts';
import type { LevelEmulator } from '../core/levelemu.ts';
import { presentsPicture, PICTURE_SLOTS } from '../core/presentspicture.ts';
import { keptGameColours, importPicture, importFileNumbers, pictureFilesLeft } from '../core/presentsedit.ts';
import { reducePicture, reducedImage, placeImage, fewColours, smoothFit, REDUCE_W as W, REDUCE_H as H, REDUCE_COLS, REDUCE_ROWS, type Reduced, type Placed, type PlaceSize, type Dither } from '../core/picturereduce.ts';
import { snesColorToRGBA } from '../core/gfx.ts';
import { gfxName } from './gfx/map16tab.ts';
import { htmlOf } from './coloredit.ts';
import { imagePixels } from './imagepixels.ts';

// the image files asked for (the browser reads others too: what it reads is taken)
export const PICTURE_IMAGE_ACCEPT = '.png,.gif,.bmp,.webp,.jpg,.jpeg,image/png';
// whether a file is an image by its type or name (a dropped one: others are not the page's)
export const isImageFile = (f: File): boolean => f.type.startsWith('image/') || /\.(png|gif|bmp|webp|jpe?g)$/i.test(f.name);

const message = (e: unknown) => String(e instanceof Error ? e.message : e);
const BACK_IMAGE = 0, BACK_BLACK = 1, BACK_PICTURE = 2; // where the back area colour is from
const SIZE_FIT = 0, SIZE_FILL = -1; // the size chosen; a number above 0: that many pixels for one of the image's
const FACTORS = 8; // the largest of those offered
const DITHERS: Dither[] = ['none', 'ordered', 'diffusion'];
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const percent = (scale: number) => `${scale >= 0.1 ? Math.round(scale * 100) : (scale * 100).toFixed(1)} %`;

export interface PictureImportHost {
  app: App;
  emu: LevelEmulator;
}

// The dialog for `file`. Says in a toast why there is none: not an image.
export async function openPictureImport(host: PictureImportHost, file: File): Promise<void> {
  const { app, emu } = host, rom = emu.rom;
  const had = presentsPicture(rom), gen = rom.gen;
  let img: Awaited<ReturnType<typeof imagePixels>>;
  try {
    img = await imagePixels(file).catch(() => { throw new Error(`${file.name} is not an image the browser reads`); });
    if (!(img.w > 0 && img.h > 0)) throw new Error(`${file.name} has no pixels`);
  } catch (e) { toast(`${message(e).replace(/\.$/, '')}. Nothing was written.`, 'error'); return; }
  // (the file was read meanwhile)
  if (app.rom !== rom || rom.gen !== gen) { toast('The ROM changed meanwhile: the image was not taken.', 'error'); return; }
  const reserved = keptGameColours(emu), left = pictureFilesLeft(rom);
  const { w: iw, h: ih } = img, larger = iw > W || ih > H, whole = iw === W && ih === H;

  // ---- what is chosen ----
  const few = fewColours(img.rgba);
  let size = larger ? SIZE_FIT : 1, sharp = few, remove = true;
  // The dithering: until one is chosen error diffusion for an image of many colours and for one of few that fits as
  // a smooth image does (smoothFit, known once it is reduced), none for every other.
  let ditherChosen: Dither | null = null;
  // The back area colour: until one is chosen the image's most frequent colour, which then costs its tiles no palette
  // entry – but black, the game's own, where the screen has transparent pixels (an image with them, one that does not
  // fill the screen): they show the back area colour, and a colour of the image there would swallow the image's own
  // pixels of it.
  let backChosen: number | null = null;

  // ---- what was made of it (kept: a choice gone back to is there at once) ----
  interface Made { placed: Placed; open: boolean; backFrom: number; dither: Dither; r: Reduced; src: Uint32Array; out: Uint32Array }
  const placedOf = new Map<string, { placed: Placed; open: boolean }>(), madeOf = new Map<string, Made>();
  const placeKey = () => `${size}/${sharp}`;
  const place = (): { placed: Placed; open: boolean } => {
    let p = placedOf.get(placeKey());
    if (!p) {
      const placed = placeImage(img.rgba, iw, ih, { size: size === SIZE_FIT ? 'fit' : size === SIZE_FILL ? 'fill' : size as PlaceSize, sharp });
      let open = false;
      for (let i = 3; i < placed.rgba.length && !open; i += 4) open = placed.rgba[i] < 128;
      placedOf.set(placeKey(), p = { placed, open });
    }
    return p;
  };
  // What the choices give, where it is there already; with `make` it is made where it is not. (Without, the image is
  // not placed either: quick beside the reduction, but not for an image of many megapixels scaled.)
  const reduced = (p: { placed: Placed; open: boolean }, backFrom: number, dither: Dither, make: boolean): Made | undefined => {
    const key = `${placeKey()}/${backFrom}/${dither}`;
    let m = madeOf.get(key);
    if (!m && make) {
      const { placed } = p;
      const r = reducePicture(placed.rgba, { reserved, back: backFrom === BACK_BLACK ? 0 : backFrom === BACK_PICTURE ? had.palette[0] : null, dither });
      // the image as it is put on the screen: its own colours, its transparent pixels left open
      const src = new Uint32Array(W * H);
      for (let i = 0; i < W * H; i++) src[i] = (placed.rgba[i * 4] | (placed.rgba[i * 4 + 1] << 8) | (placed.rgba[i * 4 + 2] << 16) | (placed.rgba[i * 4 + 3] << 24)) >>> 0;
      madeOf.set(key, m = { placed, open: p.open, backFrom, dither, r, src, out: Uint32Array.from(reducedImage(r), snesColorToRGBA) });
    }
    return m;
  };
  const made = (make: boolean): Made | undefined => {
    const p = make ? place() : placedOf.get(placeKey());
    if (!p) return undefined;
    const backFrom = backChosen ?? (p.open ? BACK_BLACK : BACK_IMAGE);
    if (ditherChosen !== null || !few) return reduced(p, backFrom, ditherChosen ?? 'diffusion', make);
    // (an image of few colours: as it is – unless that shows it to be a smooth one that fits)
    const plain = reduced(p, backFrom, 'none', make);
    return plain && smoothFit(plain.r) ? reduced(p, backFrom, 'diffusion', make) : plain;
  };

  const body = h('div', { class: 'presents-import' });
  const canvasOf = (px: Uint32Array, title: string): HTMLCanvasElement => {
    const c = h('canvas', { width: W, height: H, title });
    const ctx = c.getContext('2d')!, data = ctx.createImageData(W, H);
    new Uint32Array(data.data.buffer).set(px);
    ctx.putImageData(data, 0, 0);
    return c;
  };
  let shown: Made | null = null, pending = false, problem = '', failed = false;
  const write = (): boolean => {
    if (!shown || pending || problem) return false;
    if (app.rom !== rom || rom.gen !== gen) { toast('The ROM changed meanwhile: no picture was written.', 'error'); return true; }
    const res = shown.r;
    try {
      let files: number[] = [], removed: number[] = [];
      app.romEdit(`Nintendo Presents: picture from ${file.name}`, () => { ({ files, removed } = importPicture(rom, res, { remove })); });
      const gone = removed.filter((n) => !files.includes(n));
      toast(`Nintendo Presents shows ${file.name}: ${count(res.counts.tiles, 'tile')} in ${files.map(gfxName).join(', ')}.${gone.length ? ` Removed: ${gone.map(gfxName).join(', ')}.` : ''} Ctrl+Z undoes it as one step.`);
    } catch (e) { toast(message(e), 'error'); return false; }
    return true;
  };
  let closed = false;
  const dialog = modal(`Nintendo Presents: picture from ${file.name}`, body, [{ label: 'Cancel' }, { label: 'Replace the picture', primary: true, onClick: write }], () => { closed = true; });
  const button = dialog.buttons[1];

  // the sizes offered: what gives another screen than the one before it in the list
  const sizes = (): [number, string][] => {
    if (whole) return [];
    const fit = Math.min(W / iw, H / ih), fill = Math.max(W / iw, H / ih);
    const dims = (s: number) => `${Math.max(1, Math.min(W, Math.round(iw * s)))}×${Math.max(1, Math.min(H, Math.round(ih * s)))}`;
    const out: [number, string][] = [];
    if (larger) out.push([SIZE_FIT, `Fit into the screen – all of it, ${dims(fit)}`]);
    if (larger && fill !== fit) out.push([SIZE_FILL, 'Fill the screen – its sides cut']);
    out.push([1, larger ? 'As it is – its middle, the rest cut' : `As it is – ${iw}×${ih}`]);
    if (!larger) {
      for (let n = 2; n <= Math.min(FACTORS, Math.floor(fit)); n++) out.push([n, `×${n} – ${iw * n}×${ih * n}, every pixel ${n}×${n}`]);
      if (!Number.isInteger(fit) || fit > FACTORS) out.push([SIZE_FIT, `Fit into the screen – scaled up to ${dims(fit)}`]);
      if (fill !== fit) out.push([SIZE_FILL, 'Fill the screen – scaled up, its sides cut']);
    }
    return out;
  };
  // whether the size chosen scales the image by other than a whole number: then how is asked
  const scaled = (): boolean => size <= 0 && !Number.isInteger(size === SIZE_FIT ? Math.min(W / iw, H / ih) : Math.max(W / iw, H / ih));
  // what became of the image's size, in a sentence
  const sizeFact = (p: Placed): string => {
    if (whole) return `The image is ${W}×${H} pixels: the screen.`;
    const is = `The image is ${iw}×${ih} pixels, ${larger ? 'larger' : 'smaller'} than the screen (${W}×${H})`;
    const cut = [...(p.cutW ? [`${count(p.cutW, 'column')}`] : []), ...(p.cutH ? [`${count(p.cutH, 'row')}`] : [])].join(' and ');
    const beside = p.w < W && p.h < H ? 'around' : p.w < W ? 'left and right of' : p.h < H ? 'above and below' : '';
    const how = p.scale === 1 ? (cut ? 'its middle is shown as it is' : 'it is put in the middle as it is')
      : `it is ${size === SIZE_FILL ? 'scaled to fill the screen' : size === SIZE_FIT ? `fitted into it, ${p.w}×${p.h}` : `shown ${p.w}×${p.h}`} (${Number.isInteger(p.scale) ? `×${p.scale}: every pixel ${p.scale}×${p.scale}` : `${percent(p.scale)}, ${sharp ? 'sharply: every pixel the image\'s nearest' : 'smoothly: every pixel the mean of those it covers'}`})`;
    return `${is}: ${how}${cut ? ` – ${cut} of the image ${p.cutW + p.cutH === 1 ? 'is' : 'are'} beyond the screen, cut off` : ''}${beside ? `, with the back area colour ${beside} it` : ''}${!p.resampled && beside ? ` (on the tiles' grid: its top left at ${p.x}, ${p.y})` : ''}.`;
  };

  // the dialog's content for what is chosen: the picture made for it, or – while that is not made – the one shown
  // before, marked, and the choices as they are
  let run = 0;
  const build = (focus?: string): void => {
    const now = made(false);
    // (what could not be made – `failed` – is not tried again and again)
    pending = !now && !failed;
    if (now) shown = now;
    if (now) problem = '';
    let nums: number[] = [];
    if (shown) {
      try {
        if (shown.r.counts.files > PICTURE_SLOTS) throw new Error(`The image needs ${shown.r.counts.files} graphics files: the picture has ${PICTURE_SLOTS} slots`);
        nums = importFileNumbers(rom, shown.r.counts.files, remove ? left.free : []);
      } catch (e) { problem = message(e); }
    }
    button.disabled = !shown || pending || !!problem;
    // (a control built anew takes the focus of the one it stands for)
    const keyed = <T extends HTMLElement>(key: string, el: T): T => { el.dataset.key = key; return el; };
    const again = (key: string) => () => { failed = false; build(key); };
    const sizeList = sizes();
    const backFrom = backChosen ?? shown?.backFrom ?? BACK_IMAGE;
    const options: HTMLElement[] = [
      ...(sizeList.length ? [h('div', { class: 'row', title: 'How large the image is on the screen of 256×224 pixels. Its proportions are always kept. Fitted, all of it shows, with the back area colour where its proportions are not the screen\'s; filling the screen, what is beyond it is cut off, the same on both sides; as it is or by a whole number, every pixel of the image stays a pixel or a square of pixels.' },
        h('label', null, 'Size'), keyed('size', select(sizeList, size, (v) => { size = v; again('size')(); })))] : []),
      ...(scaled() ? [h('div', { class: 'row', title: 'How the pixels of a scaled image are made. Smoothly: a pixel is the mean of the image\'s pixels it covers – for photographs and paintings; it makes colours the image does not have. Sharply: a pixel is the image\'s pixel at its middle (nearest neighbour) – for pixel art: only the image\'s own colours, hard edges; thin lines may go. To begin with: sharply for an image of at most 256 colours.' },
        h('label', null, 'Scaled'), keyed('sharp', select([[0, 'smoothly – the mean of the pixels covered'], [1, 'sharply – the nearest pixel, the image\'s colours only']], sharp ? 1 : 0, (v) => { sharp = v === 1; again('sharp')(); })))] : []),
      // (not for a picture that fits with colours of 15 bits only: there is nothing to dither. While the picture is
      // made the row stays as it was.)
      ...(shown && (!shown.r.fits || shown.r.counts.between > 0) ? [h('div', { class: 'row', title: 'How a pixel takes a colour where the image has colours the picture does not hold – more than fit its palettes, or colours between those of the game\'s 15 bits. None: the nearest colour of its tile\'s palette – smooth gradients become flat steps; flat areas stay flat. Ordered: two near colours of the palette mixed in a fixed pattern of 8×8 (Bayer). Error diffusion: what a pixel loses is passed on to the pixels after it (Floyd–Steinberg) – the smoothest for photographs. Either way within 8 palettes of 15 colours, one per tile; dithered tiles are seldom the same, so more tiles are stored (never more than the 7 files hold). To begin with: error diffusion for an image of more than 256 colours and for a smooth one that fits (several of the file\'s colours for each of the game\'s), none for others.' },
        h('label', null, 'Dithering'), keyed('dither', select([[0, 'none – every pixel the nearest colour'], [1, 'ordered – a fixed pattern'], [2, 'error diffusion – the smoothest']], DITHERS.indexOf(ditherChosen ?? shown.dither), (v) => { ditherChosen = DITHERS[v]; again('dither')(); })))] : []),
      h('div', { class: 'row', title: 'The colour behind every tile: transparent pixels show it, and so does the screen beside an image that does not fill it. Pixels of this colour cost their tile no palette entry. To begin with: the image\'s most frequent colour; black where the screen has transparent pixels.' },
        h('label', null, 'Back area colour'), keyed('back', select([[BACK_IMAGE, 'the image\'s most frequent colour'], [BACK_BLACK, 'black'], [BACK_PICTURE, 'the present picture\'s']], backFrom, (v) => { backChosen = v; again('back')(); })),
        ...(shown ? [h('span', { class: 'pt-sw presents-import-back', style: `background:${htmlOf(shown.r.palette[0])}` })] : [])),
      ...(left.free.length ? [keyed('remove', checkbox(`Remove the present picture's graphics ${left.free.length === 1 ? 'file' : 'files'} ${left.free.map(gfxName).join(', ')}, which nothing else uses`,
        'On: these files are removed from the ROM in the same edit – Ctrl+Z brings them back with the picture –, their numbers free again. Looked through for another use: every level\'s and submap\'s graphics slots and the packages; code of your own that loads a file by its number is not seen. Off: they stay in the ROM, no longer in a slot.', remove, (on) => { remove = on; again('remove')(); }))] : []),
    ];
    if (!shown) { body.replaceChildren(h('div', { class: 'warn-box' }, problem || 'No picture')); return; }
    // (while the picture for a choice is made, the one before it stays, marked: nothing jumps)
    const was = pending ? ' pending' : '';
    const parts: HTMLElement[] = [h('div', { class: `presents-import-views${was}` },
      h('figure', null, canvasOf(shown.src, 'The image as it is put on the screen'), h('figcaption', { class: 'hint' }, whole ? 'The image' : 'The image on the screen')),
      h('figure', null, canvasOf(shown.out, 'The picture as the game will show it'), h('figcaption', { class: 'hint', role: 'status' }, pending ? 'Making the picture for this choice …' : 'As the game will show it')))];
    // (the choices right below the pictures they change)
    parts.push(h('div', { class: 'presents-import-options' }, options));
    if (problem) parts.push(h('div', { class: 'warn-box' }, problem));
    {
      const r = shown.r, c = r.counts;
      const facts: string[] = [
        sizeFact(shown.placed),
        c.fileColours === c.colours || (c.transparent && c.fileColours + 1 === c.colours) ? `${count(c.colours, 'colour')}${whole || !shown.placed.resampled ? '' : ' on the screen'}.` : `${count(c.fileColours, 'colour')} ${whole || !shown.placed.resampled ? 'in the file' : 'on the screen'}, ${c.colours} rounded to the game's 15 bits.`,
        r.exact ? `It fits: 8 palettes of 15 colours, each tile of 8×8 using one. Every pixel keeps its colour${c.between ? ', rounded to the game\'s 15 bits (not dithered)' : ''}.`
          : r.fits ? `It fits: 8 palettes of 15 colours, each tile of 8×8 using one – every colour is kept. Dithered${r.dither === 'ordered' ? ' in a fixed pattern' : ' by error diffusion'}: what the rounding to 15 bits drops is spread, so ${count(c.pixelsChanged, 'pixel')} in ${count(c.tilesChanged, 'tile')} ${c.pixelsChanged === 1 ? 'is' : 'are'} a near colour of ${c.pixelsChanged === 1 ? 'its' : 'their'} tile's palette instead of ${c.pixelsChanged === 1 ? 'its' : 'their'} own.`
          : `It does not fit 8 palettes of 15 colours with one palette per 8×8 tile: reduced to ${count(c.used, 'colour')}. Changed: ${c.coloursChanged} of ${count(c.colours, 'colour')}, ${c.tilesChanged} of ${REDUCE_COLS * REDUCE_ROWS} tiles (${count(c.pixelsChanged, 'pixel')}). ${r.dither === 'none' ? 'Not dithered: every pixel is the nearest colour of its tile\'s palette.' : `Dithered${r.dither === 'ordered' ? ' in a fixed pattern' : ' by error diffusion'}: near colours of a tile\'s palette are mixed for those between them.`}`,
        ...(c.transparent ? [`${count(c.transparent, 'transparent pixel')} ${c.transparent === 1 ? 'shows' : 'show'} the back area colour.`] : []),
        `${count(c.tiles, 'different tile')} (the same and flipped ones stored once${r.dither === 'none' ? '' : '; dithering makes more of them different'}) in ${count(c.files, 'graphics file')} of 128 tiles: ${c.files} of the picture's ${PICTURE_SLOTS} slots, ${c.palettes} of its 8 palettes.`,
      ];
      parts.push(h('ul', { class: `presents-import-facts${was}` }, facts.map((f) => h('li', null, f))));
    }
    {
      const freed = remove ? left.free : [];
      const fileList = nums.map((n) => `${gfxName(n)}${freed.includes(n) ? ' (new, under the number of a file removed)' : ' (new)'}`).join(', ');
      const stay = remove ? [] : left.free;
      const files = (n: number[]) => `${n.length === 1 ? 'file' : 'files'} ${n.map(gfxName).join(', ')}`;
      const written: string[] = [
        `Written as one ROM edit: ${fileList}; the picture's palette, tilemap and slots.`,
        'The picture there now is replaced – all of its tilemap, palette and slots; its fades and time stay.',
        ...(freed.length ? [`Its graphics ${files(freed)} ${freed.length === 1 ? 'is' : 'are'} removed from the ROM: nothing else uses ${freed.length === 1 ? 'it' : 'them'}. Ctrl+Z brings ${freed.length === 1 ? 'it' : 'them'} back with the picture.`] : []),
        ...(stay.length ? [`Its graphics ${files(stay)} ${stay.length === 1 ? 'stays' : 'stay'} in the ROM, in no slot of anything.`] : []),
        ...left.used.map((u) => `Its graphics file ${gfxName(u.file)} stays in the ROM: ${u.users.slice(0, 4).join(', ')}${u.users.length > 4 ? ` and ${u.users.length - 4} more` : ''} ${u.users.length === 1 ? 'uses' : 'use'} it.`),
        ...(reserved.length ? [`Colour${reserved.length === 1 ? '' : 's'} ${reserved.map((i) => `$${i.toString(16).toUpperCase().padStart(2, '0')}`).join(', ')} ${reserved.length === 1 ? 'is' : 'are'} left out: the game writes ${reserved.length === 1 ? 'it' : 'them'} itself on this screen.`] : []),
      ];
      parts.push(h('ul', { class: `presents-import-facts hint${was}` }, written.map((f) => h('li', null, f))));
    }
    body.replaceChildren(...parts);
    if (focus) { const el = body.querySelector<HTMLElement>(`[data-key="${focus}"]`); (el instanceof HTMLLabelElement ? el.querySelector('input') : el)?.focus(); }
    if (!pending) return;
    // made once the browser has drawn the choice (a frame, then a task after it – or, in a window that draws no
    // frames, a moment later); a choice made meanwhile is the one made
    const mine = ++run;
    const go = () => {
      if (closed || mine !== run) return;
      run++;
      try { made(true); } catch (e) { problem = message(e); failed = true; }
      const at = document.activeElement;
      build(at instanceof HTMLElement && body.contains(at) ? at.closest<HTMLElement>('[data-key]')?.dataset.key : undefined);
    };
    requestAnimationFrame(() => setTimeout(go, 0));
    setTimeout(go, 200);
  };
  try { made(true); } catch (e) { problem = message(e); failed = true; }
  build();
}
