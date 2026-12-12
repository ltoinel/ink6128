import type { Crtc } from './crtc';
import { BORDER_PEN, type GateArray } from './gate-array';
import { HARDWARE_PALETTE } from './palette';

/** Visible monitor area, in mode 2 pixels and scanlines. */
export const SCREEN_WIDTH = 768;
export const SCREEN_HEIGHT = 272;

/** One CRTC character is two bytes of video RAM, i.e. 16 mode 2 pixels. */
const PIXELS_PER_BYTE = 8;
const PIXELS_PER_CHAR = 2 * PIXELS_PER_BYTE;
const CHARS_VISIBLE = SCREEN_WIDTH / PIXELS_PER_CHAR;

/** Position of the visible area relative to the sync pulses, as on a CTM644 monitor. */
const HSYNC_TO_LEFT_EDGE = 14;
const VSYNC_TO_TOP_EDGE = 40;

const OPAQUE_BLACK = 0xff000000;

/**
 * For each screen mode and byte value, the pen of each of the 8 mode 2
 * pixels that byte covers (wider pixels are simply repeated).
 */
const PEN_TABLES: Uint8Array[] = [0, 1, 2, 3].map((mode) => {
  const table = new Uint8Array(256 * PIXELS_PER_BYTE);
  for (let byte = 0; byte < 256; byte++) {
    for (let px = 0; px < PIXELS_PER_BYTE; px++) {
      table[byte * PIXELS_PER_BYTE + px] = penAt(mode, byte, px);
    }
  }
  return table;
});

function bit(value: number, n: number): number {
  return (value >> n) & 1;
}

/** Decodes the Gate Array's interleaved pixel format. */
function penAt(mode: number, byte: number, px: number): number {
  if (mode === 2) return bit(byte, 7 - px);
  if (mode === 1) {
    const i = px >> 1; // 4 pixels per byte
    return bit(byte, 7 - i) | (bit(byte, 3 - i) << 1);
  }
  const i = px >> 2; // 2 pixels per byte
  const pen = bit(byte, 7 - i) | (bit(byte, 3 - i) << 1) | (bit(byte, 5 - i) << 2) | (bit(byte, 1 - i) << 3);
  // Mode 3 is undocumented: mode 0 resolution restricted to 4 pens.
  return mode === 3 ? pen & 3 : pen;
}

/**
 * Turns the CRTC and Gate Array outputs into pixels, tracking the monitor's
 * electron beam so that borders and overscan land where they would on a CRT.
 */
export class Video {
  /**
   * Two pictures: the beam draws into one while the other holds the last
   * whole frame. The monitor's vertical flyback (the CRTC's VSYNC) swaps them,
   * so whoever looks at the screen between two VSYNCs never sees the top of
   * one frame over the bottom of the previous one.
   */
  private shown = new Uint32Array(SCREEN_WIDTH * SCREEN_HEIGHT);
  private drawing = new Uint32Array(SCREEN_WIDTH * SCREEN_HEIGHT);
  /**
   * Off, the beam still moves with the sync pulses but no pixel is drawn:
   * drawing takes about 40 % of the emulation, which a run without a
   * picture (a test, a script) does not need.
   */
  drawsPicture = true;
  private readonly colours = new Uint32Array(HARDWARE_PALETTE.length);
  private beamX = 0;
  private beamY = 0;

  constructor(
    private readonly crtc: Crtc,
    private readonly gateArray: GateArray,
    /** The base 64K of RAM, which is all the video hardware can see. */
    private readonly ram: Uint8Array,
  ) {
    HARDWARE_PALETTE.forEach(([r, g, b], i) => {
      this.colours[i] = OPAQUE_BLACK | (b << 16) | (g << 8) | r;
    });
  }

  /**
   * The last complete frame, as the monitor showed it between two VSYNCs:
   * ABGR pixels (little-endian RGBA), ready to back an ImageData. The array
   * changes at each VSYNC, so read this property again for each new frame.
   */
  get frameBuffer(): Uint32Array {
    return this.shown;
  }

  reset(): void {
    this.beamX = 0;
    this.beamY = 0;
    this.shown.fill(OPAQUE_BLACK);
    this.drawing.fill(OPAQUE_BLACK);
  }

  hsyncStart(): void {
    // The horizontal flyback: what the beam did not reach on this line stays dark.
    if (this.drawsPicture && this.beamY >= 0 && this.beamY < SCREEN_HEIGHT && this.beamX < CHARS_VISIBLE) {
      const row = this.beamY * SCREEN_WIDTH;
      this.drawing.fill(OPAQUE_BLACK, row + Math.max(this.beamX, 0) * PIXELS_PER_CHAR, row + SCREEN_WIDTH);
    }
    this.beamX = -HSYNC_TO_LEFT_EDGE;
    this.beamY++;
  }

  /**
   * The vertical flyback ends the monitor's frame: the picture just drawn
   * becomes the one shown, and the beam starts the next one in the other
   * buffer (a pointer swap, no copy). A VSYNC that comes again before the
   * beam reached the visible area (a CRTC reprogrammed mid flyback) drew no
   * picture, so the last one stays on screen.
   */
  vsyncStart(): void {
    if (this.beamY >= 0) {
      this.blankRestOfFrame();
      const finished = this.drawing;
      this.drawing = this.shown;
      this.shown = finished;
    }
    this.beamY = -VSYNC_TO_TOP_EDGE;
  }

  /**
   * A frame cut short (an early VSYNC) leaves the lines the beam never
   * reached dark on a real monitor, not showing an older picture.
   */
  private blankRestOfFrame(): void {
    if (!this.drawsPicture || this.beamY >= SCREEN_HEIGHT) return;
    const x = Math.min(Math.max(this.beamX, 0), CHARS_VISIBLE);
    this.drawing.fill(OPAQUE_BLACK, this.beamY * SCREEN_WIDTH + x * PIXELS_PER_CHAR);
  }

  /** Draws the character currently output by the CRTC and advances the beam. */
  renderChar(): void {
    const x = this.beamX++;
    const y = this.beamY;
    if (!this.drawsPicture || x < 0 || x >= CHARS_VISIBLE || y < 0 || y >= SCREEN_HEIGHT) return;

    const { crtc, drawing: frameBuffer } = this;
    const offset = y * SCREEN_WIDTH + x * PIXELS_PER_CHAR;
    const { inks } = this.gateArray;

    if (crtc.hsync || crtc.vsync) {
      frameBuffer.fill(OPAQUE_BLACK, offset, offset + PIXELS_PER_CHAR);
      return;
    }
    if (!crtc.displayEnabled) {
      frameBuffer.fill(this.colours[inks[BORDER_PEN]], offset, offset + PIXELS_PER_CHAR);
      return;
    }

    const pens = PEN_TABLES[this.gateArray.mode];
    const addr = videoAddress(crtc.ma, crtc.ra);
    for (let i = 0; i < PIXELS_PER_CHAR; i++) {
      const byte = this.ram[(addr + (i >> 3)) & 0xffff];
      frameBuffer[offset + i] = this.colours[inks[pens[byte * PIXELS_PER_BYTE + (i & 7)]]];
    }
  }
}

/**
 * Video RAM address of a character: MA13-12 select the 16K page, RA2-0 the
 * scanline within the character row and MA9-0 the character.
 */
export function videoAddress(ma: number, ra: number): number {
  return ((ma & 0x3000) << 2) | ((ra & 7) << 11) | ((ma & 0x3ff) << 1);
}
