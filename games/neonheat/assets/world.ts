/**
 * Palmera Bay, the city of the game: a grid of roads, blocks with motels,
 * towers, a park, docks and a marina, and a beach along the east coast.
 *
 * The city is painted pixel by pixel on tile-aligned shapes, then cut into
 * 8 x 16 pixel tiles; identical tiles are stored once.
 */
import { PEN } from './common';
import { glyph } from './font';

export const MAP_W = 80;
export const MAP_H = 33;
export const TILE_PX = 8;
export const TILE_LINES = 16;
const W = MAP_W * TILE_PX;
const H = MAP_H * TILE_LINES;

/** Tile attributes, as the game reads them. */
export const ATTR = {
  /** Cars cannot go through. */
  blockCar: 1,
  /** People cannot go through. */
  blockWalk: 2,
  /** Lanes the traffic drives on. */
  road: 4,
  water: 8,
  /** Sidewalks, where people stroll. */
  walk: 16,
  /** The paint shop: a new colour, and the police lose you. */
  spray: 32,
} as const;

type Kind = 'road' | 'walk' | 'grass' | 'sand' | 'water' | 'lot' | 'wood' | 'roof' | 'pool' | 'spray';

const P = PEN;

/** The road grid: two-tile roads, vertical every 10 columns, horizontal every 11 rows. */
const LAST_ROAD_COL = 61;
const LAST_ROAD_ROW = 23;
export const isVerticalRoad = (x: number, y: number): boolean =>
  x % 10 <= 1 && x <= LAST_ROAD_COL && y <= LAST_ROAD_ROW;
export const isHorizontalRoad = (x: number, y: number): boolean =>
  y % 11 <= 1 && y <= LAST_ROAD_ROW && x <= LAST_ROAD_COL;

type Style = Pick<Building, 'roof' | 'light' | 'dark' | 'trim' | 'pattern'>;

const ORANGE: Style = {
  roof: PEN.orange,
  light: PEN.yellow,
  dark: PEN.red,
  trim: PEN.neon,
  pattern: 'tiles',
};
const MINT: Style = { roof: PEN.mint, light: PEN.white, dark: PEN.green, trim: PEN.neon, pattern: 'plain' };
const GREY: Style = { roof: PEN.grey, light: PEN.white, dark: PEN.violet, trim: PEN.orange, pattern: 'ribs' };
const PURPLE: Style = {
  roof: PEN.violet,
  light: PEN.neon,
  dark: PEN.black,
  trim: PEN.cyan,
  pattern: 'plain',
};
const WHITE: Style = { roof: PEN.white, light: PEN.white, dark: PEN.grey, pattern: 'grid' };

const ac = (x: number, y: number): { type: 'ac'; x: number; y: number } => ({ type: 'ac', x, y });

interface Building {
  x: number;
  y: number;
  w: number;
  h: number;
  roof: number;
  light: number;
  dark: number;
  trim?: number;
  pattern?: 'plain' | 'ribs' | 'grid' | 'tiles' | 'stripes';
  sign?: { text: string; x: number; y: number; pen: number };
  details?: { type: 'ac' | 'skylight' | 'helipad' | 'pool' | 'vent'; x: number; y: number }[];
}

export class World {
  readonly kind: Kind[][] = [];
  readonly deco: (string | undefined)[][] = [];
  readonly pixels = new Uint8Array(W * H);
  private readonly roofMask = new Uint8Array(W * H);
  private readonly buildings: Building[] = [];

  constructor() {
    for (let y = 0; y < MAP_H; y++) {
      this.kind.push(Array.from({ length: MAP_W }, (): Kind => 'walk'));
      this.deco.push(Array.from({ length: MAP_W }, () => undefined));
    }
    this.layout();
    this.paint();
  }

  // ---- Layout ---------------------------------------------------------------

  private fill(x0: number, y0: number, x1: number, y1: number, kind: Kind): void {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.kind[y][x] = kind;
  }

  private put(x: number, y: number, deco: string): void {
    this.deco[y][x] = deco;
  }

  private building(b: Building): void {
    this.buildings.push(b);
    this.fill(b.x, b.y, b.x + b.w - 1, b.y + b.h - 1, 'roof');
  }

  kindAt(x: number, y: number): Kind | undefined {
    return this.kind[y]?.[x];
  }

  private layout(): void {
    // Sea, beach and boardwalk to the east, the bay to the south.
    this.fill(0, 0, MAP_W - 1, MAP_H - 1, 'walk');
    this.fill(62, 0, 62, 28, 'wood');
    this.fill(63, 0, 69, MAP_H - 1, 'sand');
    this.fill(70, 0, MAP_W - 1, MAP_H - 1, 'water');
    this.fill(0, 29, 62, MAP_H - 1, 'water');
    this.fill(62, 29, 62, MAP_H - 1, 'sand');
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++)
        if (isVerticalRoad(x, y) || isHorizontalRoad(x, y)) this.kind[y][x] = 'road';
    }
    this.motel();
    this.residential();
    this.bank();
    this.jewelry();
    this.club();
    this.hotel();
    this.chopShop();
    this.park();
    this.diner();
    this.paintShop();
    this.mall();
    this.apartments();
    this.docks();
    this.marina();
    this.beach();
  }

  private motel(): void {
    this.building({ ...ORANGE, x: 3, y: 3, w: 6, h: 2, sign: { text: 'MOTEL', x: 3, y: 3, pen: P.cyan } });
    this.building({ ...ORANGE, x: 3, y: 5, w: 2, h: 4, details: [ac(1, 3)] });
    this.fill(5, 5, 8, 7, 'lot');
    this.fill(5, 8, 8, 9, 'grass');
    this.fill(6, 8, 7, 9, 'pool');
    this.fill(3, 9, 4, 9, 'grass');
    this.put(5, 9, 'palm');
    this.put(8, 8, 'palm');
    this.put(3, 9, 'palm');
  }

  private residential(): void {
    this.fill(13, 3, 18, 9, 'grass');
    this.building({ ...ORANGE, x: 13, y: 3, w: 3, h: 3, details: [{ type: 'skylight', x: 1, y: 1 }] });
    this.fill(16, 4, 17, 5, 'pool');
    this.building({ ...MINT, x: 15, y: 7, w: 4, h: 3, details: [ac(2, 1)] });
    this.fill(13, 8, 14, 9, 'pool');
    this.put(18, 3, 'palm');
    this.put(13, 6, 'palm');
    this.put(18, 5, 'bush');
    this.put(14, 7, 'bush');
    this.put(16, 6, 'palm');
  }

  private bank(): void {
    this.building({ ...WHITE, x: 24, y: 3, w: 4, h: 5, details: [{ type: 'helipad', x: 1, y: 2 }] });
    this.fill(23, 8, 28, 9, 'walk');
    for (const [x, y] of [[23, 3], [23, 6], [28, 3], [28, 6]]) this.put(x, y, 'palm');
    this.put(24, 9, 'bush');
    this.put(27, 9, 'bush');
  } // prettier-ignore

  private jewelry(): void {
    this.building({ ...PURPLE, x: 33, y: 3, w: 4, h: 3, sign: { text: 'GEMS', x: 33, y: 4, pen: P.cyan } });
    this.fill(37, 3, 38, 5, 'lot');
    this.building({
      ...WHITE,
      x: 33,
      y: 7,
      w: 6,
      h: 3,
      details: [ac(1, 1), ac(4, 1), { type: 'vent', x: 2, y: 1 }],
    });
  }

  private club(): void {
    this.building({ ...PURPLE, x: 43, y: 3, w: 5, h: 4, sign: { text: 'CLUB', x: 43, y: 4, pen: P.neon },
      details: [{ type: 'vent', x: 4, y: 2 }] }); // prettier-ignore
    this.fill(48, 3, 48, 6, 'grass');
    this.put(48, 3, 'palm');
    this.put(48, 5, 'palm');
    this.fill(43, 7, 48, 9, 'lot');
  } // prettier-ignore

  private hotel(): void {
    this.building({ x: 53, y: 3, w: 6, h: 5, roof: P.pink, light: P.white, dark: P.violet, trim: P.neon,
      sign: { text: 'HOTEL', x: 53, y: 3, pen: P.neon }, details: [{ type: 'pool', x: 2, y: 2 }, ac(5, 4)] });
    this.fill(53, 8, 58, 9, 'lot');
    this.put(53, 9, 'palm');
    this.put(58, 9, 'palm');
  } // prettier-ignore

  private chopShop(): void {
    this.building({ ...GREY, x: 3, y: 14, w: 4, h: 4, sign: { text: 'CHOP', x: 3, y: 14, pen: P.orange } });
    this.fill(7, 14, 8, 17, 'lot');
    this.fill(3, 18, 8, 20, 'lot');
    this.put(8, 14, 'container');
    this.put(8, 15, 'container2');
    this.put(3, 20, 'tyres');
  }

  private park(): void {
    this.fill(13, 14, 18, 20, 'grass');
    this.fill(15, 14, 16, 20, 'walk');
    this.fill(13, 17, 18, 17, 'walk');
    this.put(15, 16, 'fountain00');
    this.put(16, 16, 'fountain10');
    this.put(15, 17, 'fountain01');
    this.put(16, 17, 'fountain11');
    for (const [x, y] of [[13, 14], [18, 14], [13, 20], [18, 20], [14, 15], [17, 19]]) this.put(x, y, 'palm');
    for (const [x, y] of [[14, 19], [17, 15], [13, 16], [18, 18]]) this.put(x, y, 'bush');
  } // prettier-ignore

  private diner(): void {
    this.building({ ...MINT, x: 23, y: 14, w: 5, h: 2, sign: { text: 'DINER', x: 23, y: 14, pen: P.neon } });
    this.fill(23, 16, 28, 20, 'lot');
    this.building({ ...WHITE, x: 24, y: 18, w: 4, h: 2 });
    this.put(28, 14, 'palm');
  }

  private paintShop(): void {
    this.building({
      ...PURPLE,
      x: 33,
      y: 14,
      w: 6,
      h: 2,
      sign: { text: 'PAINT', x: 33, y: 14, pen: P.yellow },
    });
    this.fill(33, 16, 38, 20, 'lot');
    this.fill(35, 16, 36, 17, 'spray');
    this.put(33, 20, 'bush');
    this.put(38, 20, 'palm');
  }

  private mall(): void {
    this.building({ ...PURPLE, x: 43, y: 14, w: 6, h: 4,
      details: [{ type: 'skylight', x: 1, y: 2 }, { type: 'skylight', x: 3, y: 2 }, ac(5, 3)] });
    this.fill(43, 18, 48, 20, 'lot');
  } // prettier-ignore

  private apartments(): void {
    this.fill(53, 14, 58, 20, 'grass');
    this.building({ ...MINT, x: 53, y: 14, w: 3, h: 4, details: [ac(1, 1), { type: 'vent', x: 1, y: 3 }] });
    this.building({
      ...ORANGE,
      x: 56,
      y: 17,
      w: 3,
      h: 4,
      details: [{ type: 'skylight', x: 1, y: 1 }, ac(1, 3)],
    });
    this.fill(53, 19, 54, 20, 'pool');
    this.put(57, 14, 'palm');
    this.put(58, 15, 'palm');
    this.put(55, 19, 'palm');
  }

  private docks(): void {
    this.building({ ...GREY, x: 3, y: 25, w: 4, h: 3 });
    this.fill(7, 25, 18, 27, 'lot');
    const containers = ['container', 'container2', 'container3'];
    for (let x = 12; x <= 18; x++) {
      if (x === 15) continue;
      this.put(x, 25, containers[x % 3]);
      if (x % 2 === 0) this.put(x, 26, containers[(x + 1) % 3]);
    }
    // A cargo pier into the bay.
    this.fill(5, 29, 12, 29, 'wood');
    this.put(7, 31, 'boat');
    this.put(10, 31, 'boat2');
  }

  private marina(): void {
    this.building({ ...WHITE, x: 23, y: 25, w: 4, h: 3, details: [ac(3, 1)] });
    this.fill(27, 25, 28, 27, 'grass');
    this.put(27, 25, 'palm');
    this.put(28, 27, 'palm');
    this.fill(33, 25, 38, 27, 'grass');
    this.fill(43, 25, 48, 27, 'grass');
    this.fill(53, 25, 58, 27, 'grass');
    for (const x of [33, 36, 38, 43, 45, 48, 53, 56, 58]) this.put(x, 25 + (x % 3), 'palm');
    this.building({ ...WHITE, x: 44, y: 25, w: 3, h: 2 });
    // Piers with boats moored on both sides.
    for (const x of [24, 34, 44, 54]) {
      this.fill(x, 29, x, 32, 'wood');
      this.put(x - 1, 30, x % 20 === 4 ? 'boat' : 'boat2');
      this.put(x + 1, 31, 'boat');
    }
    this.put(57, 30, 'yacht');
  }

  private beach(): void {
    for (let y = 1; y < 29; y += 3) this.put(63, y, 'palm');
    for (let y = 2; y < 31; y += 5) this.put(66, y, 'umbrella');
    for (let y = 4; y < 31; y += 6) this.put(68, y, 'umbrella2');
    this.put(65, 9, 'towel');
    this.put(67, 23, 'towel');
    this.put(69, 6, 'lifeguard');
    this.put(69, 26, 'lifeguard');
    // The pier with the beach bar at its end.
    this.fill(63, 15, 77, 16, 'wood');
    this.building({ ...ORANGE, x: 75, y: 13, w: 3, h: 2, sign: { text: 'BAR', x: 75, y: 13, pen: P.cyan } });
    this.fill(75, 17, 77, 17, 'wood');
  }

  // ---- Painting -------------------------------------------------------------

  private set(x: number, y: number, pen: number): void {
    if (x >= 0 && y >= 0 && x < W && y < H) this.pixels[y * W + x] = pen;
  }

  private get(x: number, y: number): number {
    return this.pixels[y * W + x];
  }

  private paint(): void {
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) this.paintGround(tx, ty);
    for (const b of this.buildings) this.paintBuilding(b);
    this.paintShadows();
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const deco = this.deco[ty][tx];
        if (deco) this.paintDeco(tx, ty, deco);
      }
    }
  }

  /** A tile of plain ground: px, py are within the tile. */
  private tile(tx: number, ty: number, pen: (px: number, py: number) => number): void {
    for (let py = 0; py < TILE_LINES; py++) {
      for (let px = 0; px < TILE_PX; px++) this.set(tx * TILE_PX + px, ty * TILE_LINES + py, pen(px, py));
    }
  }

  private paintGround(tx: number, ty: number): void {
    const k = this.kind[ty][tx];
    const near = (dx: number, dy: number): Kind | undefined => this.kindAt(tx + dx, ty + dy);
    switch (k) {
      case 'road':
        this.tile(tx, ty, (px, py) => this.roadPixel(tx, ty, px, py));
        break;
      case 'walk':
      case 'spray':
        this.tile(tx, ty, (px, py) => {
          if (k === 'spray') return this.sprayPixel(px, py);
          const curb = this.edge(px, py, (dx, dy) => near(dx, dy) === 'road');
          if (curb) return P.grey;
          const rail = this.edge(px, py, (dx, dy) => near(dx, dy) === 'water');
          if (rail) return py % 4 === 0 || rail === 'side' ? P.white : P.violet;
          return (px === 2 && py === 5) || (px === 6 && py === 12) ? P.violet : P.pink;
        });
        break;
      case 'grass':
        this.tile(tx, ty, (px, py) => {
          const t = ((tx + ty) % 2) * 3;
          if (
            (px === (t + 1) % 8 && py === 3) ||
            (px === (t + 5) % 8 && py === 10) ||
            (px === t + 2 && py === 13)
          )
            return P.mint;
          if (px === (t + 6) % 8 && py === 6) return P.black;
          return P.green;
        });
        break;
      case 'sand':
        this.tile(tx, ty, (px, py) => {
          const foam = this.edge(px, py, (dx, dy) => near(dx, dy) === 'water');
          if (foam) return P.white;
          const t = (tx + ty) % 2;
          if ((px === t + 1 && py === 4) || (px === t + 5 && py === 12)) return P.orange;
          if (px === (t + 3) % 8 && py === 8) return P.white;
          return P.sand;
        });
        break;
      case 'water':
        this.tile(tx, ty, (px, py) => this.waterPixel(tx, ty, px, py));
        break;
      case 'lot':
        this.tile(tx, ty, (px, py) => {
          const curb = this.edge(px, py, (dx, dy) => near(dx, dy) === 'road');
          if (curb) return P.grey;
          if (px === 0 && py >= 2 && py <= 11) return P.white;
          if (py === 0 && near(0, -1) !== 'lot') return P.white;
          return (px === 5 && py === 13) || (px === 3 && py === 6) ? P.black : P.asphalt;
        });
        break;
      case 'wood':
        this.tile(tx, ty, (px, py) => {
          const water = this.edge(px, py, (dx, dy) => near(dx, dy) === 'water');
          if (water && (py % 8 < 2 || water === 'side')) return P.black;
          const horizontal = near(-1, 0) === 'wood' || near(1, 0) === 'wood';
          const vertical = near(0, -1) === 'wood' || near(0, 1) === 'wood';
          if (horizontal && !vertical) return px % 4 === 3 ? P.red : P.orange;
          return py % 4 === 3 ? P.red : P.orange;
        });
        break;
      case 'pool':
        this.tile(tx, ty, (px, py) => {
          const rim = this.edge(px, py, (dx, dy) => near(dx, dy) !== 'pool');
          if (rim) return P.white;
          if ((px === 2 && py === 5) || (px === 5 && py === 11)) return P.white;
          return py === 8 ? P.sea : P.cyan;
        });
        break;
      case 'roof':
        break;
    }
  }

  /**
   * Whether the pixel lies on the tile's border towards a neighbour that
   * matches: "side" for left/right (1 pixel), "end" for top/bottom (2 lines).
   */
  private edge(
    px: number,
    py: number,
    match: (dx: number, dy: number) => boolean,
  ): 'side' | 'end' | undefined {
    if (px === 0 && match(-1, 0)) return 'side';
    if (px === TILE_PX - 1 && match(1, 0)) return 'side';
    if (py <= 1 && match(0, -1)) return 'end';
    if (py >= TILE_LINES - 2 && match(0, 1)) return 'end';
    return undefined;
  }

  private roadPixel(tx: number, ty: number, px: number, py: number): number {
    const v = isVerticalRoad(tx, ty);
    const h = isHorizontalRoad(tx, ty);
    const speck = (px === 2 && py === 3) || (px === 6 && py === 11) || (px === 4 && py === 15);
    const base = speck ? P.black : P.asphalt;
    if (v && h) return base;
    if (v) {
      const crossing = isHorizontalRoad(tx, ty - 1) || isHorizontalRoad(tx, ty + 1);
      if (crossing)
        return (px === 1 || px === 2 || px === 5 || px === 6) && py >= 2 && py <= 13 ? P.white : base;
      const left = tx % 10 === 0;
      if ((left ? px === 7 : px === 0) && py >= 4 && py <= 11) return P.yellow;
      return base;
    }
    const crossing = isVerticalRoad(tx - 1, ty) || isVerticalRoad(tx + 1, ty);
    if (crossing) return py % 4 >= 2 && px >= 1 && px <= 6 ? P.white : base;
    const top = ty % 11 === 0;
    if ((top ? py >= 14 : py <= 1) && px >= 2 && px <= 5) return P.yellow;
    return base;
  }

  private sprayPixel(px: number, py: number): number {
    // Diagonal magenta and yellow stripes: the paint shop's bay.
    const stripe = (px * 2 + py) % 8;
    if (px === 0 || px === 7 || py <= 1 || py >= 14) return P.yellow;
    return stripe < 4 ? P.neon : P.rose;
  }

  /** Distance from the tile to the nearest land, in tiles (up to 6). */
  private shoreDistance(tx: number, ty: number): number {
    for (let d = 1; d <= 6; d++) {
      for (let dy = -d; dy <= d; dy++) {
        for (let dx = -d; dx <= d; dx++) {
          const k = this.kindAt(tx + dx, ty + dy);
          if (k !== undefined && k !== 'water') return d;
        }
      }
    }
    return 7;
  }

  private waterPixel(tx: number, ty: number, px: number, py: number): number {
    const d = this.shoreDistance(tx, ty);
    const t = ((tx + ty) % 2) * 2;
    const wave = (py === 4 + t && (px === 2 || px === 4)) || (py === 3 + t && px === 3);
    const wave2 = (py === 11 + (t % 3) && (px === 5 || px === 7)) || (py === 10 + (t % 3) && px === 6);
    if (d >= 3) return wave || wave2 ? P.cyan : P.sea;
    return wave || wave2 ? P.white : P.sea;
  }

  private paintBuilding(b: Building): void {
    const x0 = b.x * TILE_PX;
    const y0 = b.y * TILE_LINES;
    const pw = b.w * TILE_PX;
    const ph = b.h * TILE_LINES;
    for (let py = 0; py < ph; py++) {
      for (let px = 0; px < pw; px++) {
        this.set(x0 + px, y0 + py, this.roofPixel(b, px, py, pw, ph));
        this.roofMask[(y0 + py) * W + x0 + px] = 1;
      }
    }
    for (const d of b.details ?? []) this.paintDetail(x0 + d.x * TILE_PX, y0 + d.y * TILE_LINES, d.type);
    if (b.sign) this.paintSign(b.sign.text, b.sign.x, b.sign.y, b.sign.pen, b.roof);
  }

  private roofPixel(b: Building, px: number, py: number, pw: number, ph: number): number {
    if (px === 0 || px === pw - 1 || py <= 1 || py >= ph - 2) return P.black;
    if (px === 1 || py <= 3) return b.light;
    if (px === pw - 2 || py >= ph - 4) return b.dark;
    if (b.trim !== undefined && (px === 2 || px === pw - 3 || py <= 5 || py >= ph - 6)) return b.trim;
    const tx = px % TILE_PX;
    const ty = py % TILE_LINES;
    switch (b.pattern) {
      case 'ribs':
        return ty % 4 === 0 ? b.dark : b.roof;
      case 'grid':
        return tx === 0 && ty % 8 === 0 ? b.dark : b.roof;
      case 'tiles':
        return ty % 4 === 0 || tx === ((ty >> 2) % 2) * 4 ? b.dark : b.roof;
      case 'stripes':
        return tx % 4 < 2 ? b.roof : b.light;
      default:
        return b.roof;
    }
  }

  private paintDetail(x: number, y: number, type: string): void {
    const box = (x0: number, y0: number, w: number, h: number, pen: number): void => {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + x0 + i, y + y0 + j, pen);
    };
    switch (type) {
      case 'ac':
        box(1, 3, 6, 10, P.black);
        box(1, 3, 5, 8, P.grey);
        box(2, 5, 3, 4, P.white);
        box(3, 6, 1, 2, P.black);
        break;
      case 'vent':
        box(2, 4, 4, 8, P.black);
        box(2, 4, 3, 6, P.grey);
        box(3, 6, 1, 2, P.violet);
        break;
      case 'skylight':
        box(1, 2, 6, 12, P.black);
        box(1, 2, 5, 10, P.cyan);
        box(2, 4, 1, 4, P.white);
        box(4, 7, 2, 3, P.sea);
        break;
      case 'helipad':
        for (let j = 0; j < 32; j++) {
          for (let i = 0; i < 16; i++) {
            const dx = (i - 7.5) * 2;
            const dy = j - 15.5;
            const r = Math.sqrt(dx * dx + dy * dy);
            if (r < 15) this.set(x + i, y + j, r > 12.5 ? P.white : P.violet);
          }
        }
        box(5, 9, 1, 14, P.yellow);
        box(10, 9, 1, 14, P.yellow);
        box(5, 15, 6, 2, P.yellow);
        break;
      case 'pool':
        box(0, 0, 16, 32, P.white);
        box(1, 2, 14, 28, P.cyan);
        box(4, 8, 3, 1, P.white);
        box(9, 20, 3, 1, P.white);
        box(1, 2, 14, 2, P.sea);
        break;
    }
  }

  /** Neon letters across the roof, one per tile, doubled in height. */
  private paintSign(text: string, tx: number, ty: number, pen: number, roof: number): void {
    const shadow = roof === P.black ? P.rose : P.black;
    [...text].forEach((ch, i) => {
      const rows = glyph(ch);
      const x0 = (tx + i) * TILE_PX + 1;
      const y0 = ty * TILE_LINES + 1;
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 5; c++) {
          if (!((rows[r] >> (4 - c)) & 1)) continue;
          for (const dy of [0, 1]) {
            this.set(x0 + c + 1, y0 + r * 2 + dy + 1, shadow);
          }
        }
      }
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 5; c++) {
          if (!((rows[r] >> (4 - c)) & 1)) continue;
          for (const dy of [0, 1]) this.set(x0 + c, y0 + r * 2 + dy, pen);
        }
      }
    });
  }

  /** The sun is low in the west: buildings cast their shadow to the east and south. */
  private paintShadows(): void {
    const dark: Record<number, number> = {
      [P.asphalt]: P.black,
      [P.pink]: P.violet,
      [P.violet]: P.black,
      [P.grey]: P.violet,
      [P.white]: P.grey,
      [P.green]: P.black,
      [P.mint]: P.green,
      [P.sand]: P.orange,
      [P.orange]: P.red,
      [P.yellow]: P.orange,
      [P.cyan]: P.sea,
      [P.sea]: P.asphalt,
      [P.neon]: P.rose,
      [P.rose]: P.violet,
    };
    for (let y = H - 1; y >= 4; y--) {
      for (let x = W - 1; x >= 2; x--) {
        if (this.roofMask[y * W + x] || !this.roofMask[(y - 4) * W + x - 2]) continue;
        this.set(x, y, dark[this.get(x, y)] ?? P.black);
      }
    }
  }

  private paintDeco(tx: number, ty: number, deco: string): void {
    const x0 = tx * TILE_PX;
    const y0 = ty * TILE_LINES;
    const sprite = DECO[deco.replace(/\d+$/, '')] as
      ((px: number, py: number, d: string) => number | undefined) | undefined;
    if (!sprite) throw new Error(`Unknown decoration ${deco}`);
    for (let py = 0; py < TILE_LINES; py++) {
      for (let px = 0; px < TILE_PX; px++) {
        const pen = sprite(px, py, deco);
        if (pen === undefined) continue;
        if (pen === SHADOW) {
          const old = this.get(x0 + px, y0 + py);
          this.set(x0 + px, y0 + py, SHADE[old] ?? P.black);
        } else this.set(x0 + px, y0 + py, pen);
      }
    }
  }

  /** Attributes of a tile. */
  attributes(tx: number, ty: number): number {
    const k = this.kind[ty][tx];
    const deco = this.deco[ty][tx];
    let a = 0;
    if (k === 'roof' || k === 'water') a |= ATTR.blockCar | ATTR.blockWalk;
    if (k === 'water') a |= ATTR.water;
    if (k === 'road') a |= ATTR.road;
    if (k === 'walk' || k === 'wood') a |= ATTR.walk;
    if (k === 'spray') a |= ATTR.spray;
    if (deco && /^(palm|container|fountain|lifeguard|bush|tyres)/.test(deco)) a |= ATTR.blockCar;
    if (deco && /^(container|fountain|lifeguard|tyres)/.test(deco)) a |= ATTR.blockWalk;
    if (deco && /^(boat|yacht)/.test(deco)) a |= ATTR.blockCar | ATTR.blockWalk;
    return a;
  }

  pen(x: number, y: number): number {
    return this.get(x, y);
  }
}

const SHADOW = -1;
const SHADE: Record<number, number> = {
  [P.pink]: P.violet,
  [P.green]: P.black,
  [P.mint]: P.green,
  [P.sand]: P.orange,
  [P.asphalt]: P.black,
  [P.white]: P.grey,
  [P.orange]: P.red,
  [P.grey]: P.violet,
};

/** Units of a tile: 16 x 16, a pixel being 2 units wide. */
const unit = (px: number, py: number): [number, number] => [px * 2 + 1 - 8, py + 0.5 - 8];

/** Decorations drawn over the ground: they return undefined where it shows through. */
const DECO: Record<string, (px: number, py: number, d: string) => number | undefined> = {
  palm: (px, py) => {
    const frond = (x: number, y: number): number => {
      for (let k = 0; k < 6; k++) {
        const angle = (k * Math.PI) / 3 + 0.35;
        const t = x * Math.cos(angle) + y * Math.sin(angle);
        const p = -x * Math.sin(angle) + y * Math.cos(angle) - (t * t) / 40;
        if (t > 1 && t < 8.2 && Math.abs(p) < 2.6 * (1 - t / 9.5) + 0.4) return Math.abs(p) < 0.8 ? 2 : 1;
      }
      return 0;
    };
    const [x, y] = unit(px, py);
    if (Math.hypot(x, y) < 2) return Math.hypot(x + 0.5, y + 0.5) < 1.2 ? P.yellow : P.orange;
    const f = frond(x, y);
    if (f) return f === 2 ? P.mint : P.green;
    if (frond(x - 3, y - 3)) return SHADOW;
    return undefined;
  },
  bush: (px, py) => {
    const [x, y] = unit(px, py);
    const r = Math.hypot(x, y * 1.2);
    if (r < 6) return x + y < -3 ? P.mint : (px + py) % 5 === 0 ? P.mint : P.green;
    if (Math.hypot(x - 2, y - 3) < 6) return SHADOW;
    return undefined;
  },
  umbrella: (px, py, d) => {
    const [x, y] = unit(px, py);
    const r = Math.hypot(x, y);
    const colour = d === 'umbrella2' ? P.cyan : P.neon;
    if (r < 1.5) return P.white;
    if (r < 7.5) return Math.floor(((Math.atan2(y, x) + Math.PI) / Math.PI) * 4) % 2 ? colour : P.white;
    if (Math.hypot(x - 3, y - 4) < 7.5) return SHADOW;
    return undefined;
  },
  towel: (px, py) =>
    px >= 2 && px <= 5 && py >= 2 && py <= 13 ? (py % 4 < 2 ? P.orange : P.neon) : undefined,
  lifeguard: (px, py) => {
    if (px === 0 || px === 7 || py <= 1 || py >= 14) return py >= 14 ? SHADOW : P.black;
    if (py <= 6) return px % 2 ? P.red : P.white;
    return py % 3 === 0 ? P.red : P.orange;
  },
  container: (px, py, d) => {
    const pen = d === 'container2' ? P.sea : d === 'container3' ? P.mint : P.red;
    const light = d === 'container2' ? P.cyan : d === 'container3' ? P.white : P.orange;
    if (px === 7 || py >= 14) return SHADOW;
    if (px === 0 || py <= 1) return P.black;
    if (py === 2 || px === 1) return light;
    return py % 3 === 0 ? P.black : pen;
  },
  tyres: (px, py) => {
    for (const [cx, cy] of [[-3, -3], [3, 2], [-2, 5]]) {
      const r = Math.hypot(unit(px, py)[0] - cx, unit(px, py)[1] - cy);
      if (r < 3.5) return r < 1.5 ? P.grey : P.black;
    }
    return undefined;
  }, // prettier-ignore
  fountain: (px, py, d) => {
    const ox = d[8] === '1' ? -8 : 8;
    const oy = d[9] === '1' ? -8 : 8;
    const [x, y] = unit(px, py);
    const r = Math.hypot(x + ox, (y + oy) * 1);
    if (r < 2.5) return P.white;
    if (r < 5) return P.cyan;
    if (r < 12) return (Math.round(r) + px) % 5 === 0 ? P.white : P.cyan;
    if (r < 14) return P.white;
    return undefined;
  },
  boat: (px, py, d) => {
    const [x, y] = unit(px, py);
    const hull = Math.abs(x) < 5.5 - Math.max(0, -y - 2) * 0.9 && y < 7;
    const trim = d === 'boat2' ? P.neon : P.sea;
    if (!hull) return Math.abs(x - 2) < 5 - Math.max(0, -y) * 0.9 && y < 8 && y > -4 ? SHADOW : undefined;
    if (Math.abs(x) > 3.5 - Math.max(0, -y - 2) * 0.9) return P.black;
    if (y > -1 && y < 3 && Math.abs(x) < 2.5) return P.cyan;
    if (Math.abs(x) < 1 && y < -1) return trim;
    return P.white;
  },
  yacht: (px, py) => {
    const [x, y] = unit(px, py);
    if (Math.abs(x) > 6.5 - Math.max(0, -y) * 0.4) return undefined;
    if (Math.abs(x) > 5 - Math.max(0, -y) * 0.4) return P.black;
    if (y > -3 && y < 4 && Math.abs(x) < 3) return py % 2 ? P.cyan : P.sea;
    if (Math.abs(x) < 1) return P.neon;
    return P.white;
  },
};

/** The tiles of the city, each stored once, and the map of tile numbers. */
export interface TileSet {
  tiles: number[][];
  attributes: number[];
  map: Uint16Array;
}

export function buildTiles(world: World): TileSet {
  const index = new Map<string, number>();
  const tiles: number[][] = [];
  const attributes: number[] = [];
  const map = new Uint16Array(MAP_W * MAP_H);
  for (let ty = 0; ty < MAP_H; ty++) {
    for (let tx = 0; tx < MAP_W; tx++) {
      const pens: number[] = [];
      for (let py = 0; py < TILE_LINES; py++) {
        for (let px = 0; px < TILE_PX; px++) pens.push(world.pen(tx * TILE_PX + px, ty * TILE_LINES + py));
      }
      const attr = world.attributes(tx, ty);
      const key = `${attr}:${pens.join('')}`;
      let n = index.get(key);
      if (n === undefined) {
        n = tiles.length;
        index.set(key, n);
        tiles.push(pens);
        attributes.push(attr);
      }
      map[ty * MAP_W + tx] = n;
    }
  }
  if (tiles.length > 256 && !process.env.ANY_TILES) throw new Error(`Too many tiles: ${tiles.length}`);
  return { tiles, attributes, map };
}
