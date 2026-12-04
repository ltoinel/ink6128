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
  /** ABGR pixels (little-endian RGBA), ready to back an ImageData. */
  readonly frameBuffer = new Uint32Array(SCREEN_WIDTH * SCREEN_HEIGHT);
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

  reset(): void {
    this.beamX = 0;
    this.beamY = 0;
    this.frameBuffer.fill(OPAQUE_BLACK);
  }

  hsyncStart(): void {
    this.beamX = -HSYNC_TO_LEFT_EDGE;
    this.beamY++;
  }

  vsyncStart(): void {
    this.beamY = -VSYNC_TO_TOP_EDGE;
  }

  /** Draws the character currently output by the CRTC and advances the beam. */
  renderChar(): void {
    const x = this.beamX++;
    const y = this.beamY;
    if (x < 0 || x >= CHARS_VISIBLE || y < 0 || y >= SCREEN_HEIGHT) return;

    const { crtc, frameBuffer } = this;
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
