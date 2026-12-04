import { beforeEach, describe, expect, it } from 'vitest';
import { Crtc } from '../src/cpc/crtc';
import { GateArray } from '../src/cpc/gate-array';
import { SCREEN_HEIGHT, SCREEN_WIDTH, Video, videoAddress } from '../src/cpc/video';

const noop = (): void => undefined;
const listener = { hsyncStart: noop, hsyncEnd: noop, vsyncStart: noop, vsyncEnd: noop };

// ABGR values of a few hardware colours.
const BLACK = 0xff000000;
const WHITE = 0xffffffff; // hardware colour 0x0b
const RED = 0xff0000ff; // hardware colour 0x0c
const GREEN = 0xff00ff00; // hardware colour 0x12
const BLUE = 0xffff0000; // hardware colour 0x15

describe('videoAddress', () => {
  it('maps the CRTC address lines onto the 16K screen page', () => {
    expect(videoAddress(0x3000, 0)).toBe(0xc000);
    expect(videoAddress(0x3001, 0)).toBe(0xc002);
    expect(videoAddress(0x3000, 1)).toBe(0xc800);
    expect(videoAddress(0x3000, 7)).toBe(0xf800);
    expect(videoAddress(0x1000, 0)).toBe(0x4000);
  });

  it('wraps within the page after 1024 characters', () => {
    expect(videoAddress(0x3400, 0)).toBe(0xc000);
    expect(videoAddress(0x33ff, 0)).toBe(0xc7fe);
  });
});

describe('Video', () => {
  let ram: Uint8Array;
  let crtc: Crtc;
  let gateArray: GateArray;
  let video: Video;

  const setInk = (pen: number, colour: number): void => {
    gateArray.write(pen);
    gateArray.write(0x40 | colour);
  };
  const setMode = (mode: number): void => {
    gateArray.write(0x80 | mode);
    gateArray.hsyncStart();
  };
  /** Moves the beam to the top-left corner of the visible area. */
  const beamToOrigin = (): void => {
    video.vsyncStart();
    for (let line = 0; line < 40; line++) video.hsyncStart();
    for (let char = 0; char < 14; char++) video.renderChar();
  };
  const firstPixels = (count: number): number[] => Array.from(video.frameBuffer.subarray(0, count));

  beforeEach(() => {
    ram = new Uint8Array(0x20000);
    crtc = new Crtc(listener);
    gateArray = new GateArray({ setInterrupt: noop, setRomEnabled: noop });
    video = new Video(crtc, gateArray, ram);
    video.reset();
    setInk(0, 0x14);
    setInk(1, 0x0b);
    setInk(2, 0x0c);
    setInk(3, 0x12);
    setInk(15, 0x15);
  });

  it('draws nothing while the beam is outside the visible area', () => {
    video.vsyncStart();
    ram[0xc000] = 0xff;
    video.renderChar();
    expect(video.frameBuffer.every((pixel) => pixel === BLACK)).toBe(true);
  });

  it('decodes mode 2 as one bit per pixel', () => {
    setMode(2);
    ram[0xc000] = 0b10100101;
    beamToOrigin();
    video.renderChar();
    expect(firstPixels(8)).toEqual([WHITE, BLACK, WHITE, BLACK, BLACK, WHITE, BLACK, WHITE]);
  });

  it('decodes mode 1 as four double-width pixels with interleaved bits', () => {
    setMode(1);
    // Pens 1, 2, 3, 0: low bits in the high nibble, high bits in the low nibble.
    ram[0xc000] = 0b1010_0110;
    beamToOrigin();
    video.renderChar();
    expect(firstPixels(8)).toEqual([WHITE, WHITE, RED, RED, GREEN, GREEN, BLACK, BLACK]);
  });

  it('decodes mode 0 as two quadruple-width pixels of 16 pens', () => {
    setMode(0);
    ram[0xc000] = 0b1010_1010; // left pixel = pen 15, right pixel = pen 0
    beamToOrigin();
    video.renderChar();
    expect(firstPixels(8)).toEqual([BLUE, BLUE, BLUE, BLUE, BLACK, BLACK, BLACK, BLACK]);
  });

  it('restricts the undocumented mode 3 to four pens', () => {
    setMode(3);
    ram[0xc000] = 0b1010_1010; // pen 15 in mode 0, masked to pen 3
    beamToOrigin();
    video.renderChar();
    expect(firstPixels(4)).toEqual([GREEN, GREEN, GREEN, GREEN]);
  });

  it('renders both bytes of a character, 16 pixels wide', () => {
    setMode(2);
    ram[0xc000] = 0xff;
    ram[0xc001] = 0x00;
    ram[0xc002] = 0xff;
    beamToOrigin();
    video.renderChar();
    expect(firstPixels(17)).toEqual([
      ...new Array<number>(8).fill(WHITE),
      ...new Array<number>(9).fill(BLACK),
    ]);
  });

  it('paints the border colour where the display is disabled', () => {
    gateArray.write(0x10);
    gateArray.write(0x40 | 0x0c);
    crtc.selectRegister(1);
    crtc.writeRegister(0); // no displayed characters: everything is border
    beamToOrigin();
    video.renderChar();
    expect(firstPixels(16)).toEqual(new Array(16).fill(RED));
  });

  it('paints black during sync pulses', () => {
    setInk(16, 0x0b);
    crtc.hsync = true;
    beamToOrigin();
    video.renderChar();
    expect(firstPixels(16)).toEqual(new Array(16).fill(BLACK));
  });

  it('moves down one scanline at each HSYNC', () => {
    setMode(2);
    ram[0xc000] = 0xff;
    beamToOrigin();
    video.hsyncStart();
    for (let char = 0; char < 14; char++) video.renderChar();
    video.renderChar();
    expect(video.frameBuffer[0]).toBe(BLACK);
    expect(video.frameBuffer[SCREEN_WIDTH]).toBe(WHITE);
  });

  it('clears the frame buffer on reset', () => {
    video.frameBuffer.fill(WHITE);
    video.reset();
    expect(video.frameBuffer.length).toBe(SCREEN_WIDTH * SCREEN_HEIGHT);
    expect(video.frameBuffer.every((pixel) => pixel === BLACK)).toBe(true);
  });
});
