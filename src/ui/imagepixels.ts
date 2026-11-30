// An image file's pixels as the file has them (RGBA, 8 bits each): no colour profile applied, alpha not
// multiplied in, turned as the file says (createImageBitmap).
//
// Not read back from a canvas where it can be helped (#590): a browser that guards against fingerprinting
// by the canvas changes what getImageData returns – Brave adds or takes 1 in single channels of a few
// hundred pixels, the same for a canvas never shown –, and a channel of 248 read as 247 is another
// colour of the game's 15 bits. The decoded picture is copied out as a video frame instead (WebCodecs),
// which is the decoder's bytes; a canvas only where the browser has no VideoFrame or gives the frame in a
// format other than 8-bit RGB.
export interface ImagePixels { rgba: Uint8ClampedArray; w: number; h: number }

export async function imagePixels(file: Blob): Promise<ImagePixels> {
  const bmp = await createImageBitmap(file, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  try {
    return (await framePixels(bmp)) ?? canvasPixels(bmp);
  } finally {
    bmp.close();
  }
}

// the bitmap's bytes by a video frame; null: not to be had this way
async function framePixels(bmp: ImageBitmap): Promise<ImagePixels | null> {
  if (typeof VideoFrame === 'undefined') return null;
  let frame: VideoFrame | null = null;
  try {
    frame = new VideoFrame(bmp, { timestamp: 0, alpha: 'keep' });
    const f = frame.format, w = frame.displayWidth, h = frame.displayHeight;
    if ((f !== 'RGBA' && f !== 'RGBX' && f !== 'BGRA' && f !== 'BGRX') || w !== bmp.width || h !== bmp.height || frame.codedWidth !== w || frame.codedHeight !== h) return null;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const [plane] = await frame.copyTo(rgba, { layout: [{ offset: 0, stride: w * 4 }] });
    if (plane.stride !== w * 4 || plane.offset !== 0) return null;
    const swap = f === 'BGRA' || f === 'BGRX', opaque = f === 'RGBX' || f === 'BGRX';
    if (swap || opaque) for (let i = 0; i < rgba.length; i += 4) {
      if (swap) { const b = rgba[i]; rgba[i] = rgba[i + 2]; rgba[i + 2] = b; }
      if (opaque) rgba[i + 3] = 255;
    }
    return { rgba, w, h };
  } catch {
    return null;
  } finally {
    frame?.close();
  }
}

function canvasPixels(bmp: ImageBitmap): ImagePixels {
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  return { rgba: ctx.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
}
