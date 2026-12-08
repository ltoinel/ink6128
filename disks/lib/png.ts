/**
 * PNG pictures for the discs: the label shown on the Disks screen, and the
 * previews a disc's tools write. Colours are the CPC's own 27.
 */
import { deflateSync } from 'node:zlib';
import { HARDWARE_PALETTE } from '../../src/cpc/palette';

/**
 * Firmware colour number (0-26, as INK takes it) → Gate Array hardware colour
 * number, from the CPC 6128 manual's colour table (Appendix V).
 */
export const FIRMWARE_TO_HARDWARE = [
  20, 4, 21, 28, 24, 29, 12, 5, 13, 22, 6, 23, 30, 0, 31, 14, 7, 15, 18, 2, 19, 26, 25, 27, 10, 3, 11,
] as const;

/** The RGB of a firmware colour (0-26). */
export const firmwareRgb = (colour: number): readonly [number, number, number] =>
  HARDWARE_PALETTE[FIRMWARE_TO_HARDWARE[colour]];

/**
 * The label picture's size on the Disks screen: a 128 x 104 mode 0 picture,
 * its pixels twice as wide as high, each one drawn as 2 x 2 PNG pixels.
 */
export const LABEL_WIDTH = 512;
export const LABEL_HEIGHT = 208;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** An RGB image as PNG. */
export function png(width: number, height: number, rgb: (x: number, y: number) => readonly number[]): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = rgb(x, y);
      const o = y * (width * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per channel
  header[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from(SIGNATURE),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The width and height of a PNG, or undefined when the bytes are not one. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  if (bytes.length < 24 || SIGNATURE.some((b, i) => bytes[i] !== b)) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/**
 * A mode 0 picture (firmware colours) as PNG: each CPC pixel is twice as wide
 * as high, then the whole is scaled. 128 x 104 at scale 2 makes a label.
 */
export function mode0Png(
  width: number,
  height: number,
  colour: (x: number, y: number) => number,
  scale = 2,
): Buffer {
  return png(width * 2 * scale, height * scale, (x, y) =>
    firmwareRgb(colour(Math.floor(x / (2 * scale)), Math.floor(y / scale))),
  );
}
