/**
 * An autopilot for NEON HEAT, the auto: action of tools/player.ts: it reads
 * the game's state in RAM, finds a route through the city map and plays with
 * the keys only, the way a player would (no teleport, no memory writes).
 */
import { CPU_CLOCK, type Cpc } from '../../../src/cpc/cpc';
import { CpcKey } from '../../../src/cpc/keyboard';
import { ZONES } from '../assets/story';
import { ATTR, MAP_H, MAP_W } from '../assets/world';

const ZONE_LIST = Object.values(ZONES);
/**
 * The game's constants the autopilot reads: entity types and flags, the entity
 * record layout, the screen size and the mission step types. Their values come
 * from the build's symbols, so the equ lines of src/*.asm stay the one source.
 */
const CONSTANTS = [
  'T_CAR',
  'T_ITEM',
  'F_POLICE',
  'F_SPECIAL',
  'SLOTS',
  'E_SIZE',
  'E_TYPE',
  'E_X',
  'E_Y',
  'E_DIR',
  'E_SPEED',
  'E_FLAGS',
  'PLAY_UNITS',
  'PLAY_LINES',
  'ST_BRIEF',
  'ST_STEAL',
  'ST_GOTO',
  'ST_PICKUP',
  'ST_LOSE',
  'ST_DELIVER',
] as const;
type Constants = Record<(typeof CONSTANTS)[number], number>;
const DIR_KEYS = [CpcKey.CursorUp, CpcKey.CursorRight, CpcKey.CursorDown, CpcKey.CursorLeft];
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const TICK = 0.04;

interface Entity {
  slot: number;
  type: number;
  x: number;
  y: number;
  dir: number;
  speed: number;
  flags: number;
}

export type AutoplayLog = (line: string) => void;

export class Autoplay {
  private readonly attrs: Uint8Array;
  private readonly k: Constants;
  private time = 0;
  private lastPos = '';
  private stuckSince = 0;

  constructor(
    private readonly cpc: Cpc,
    private readonly symbols: ReadonlyMap<string, number>,
    world: Uint8Array,
    private readonly log: AutoplayLog,
  ) {
    this.attrs = world.subarray(MAP_W * MAP_H);
    this.k = Object.fromEntries(CONSTANTS.map((name) => [name, this.sym(name)])) as Constants;
  }

  private sym(name: string): number {
    const v = this.symbols.get(name.toUpperCase());
    if (v === undefined) throw new Error(`No symbol ${name}`);
    return v;
  }
  private byte(name: string, offset = 0): number {
    return this.cpc.memory.ram[this.sym(name) + offset];
  }
  private word(addr: number): number {
    const ram = this.cpc.memory.ram;
    const v = ram[addr] | (ram[addr + 1] << 8);
    return v >= 0x8000 ? v - 0x10000 : v;
  }

  entity(slot: number): Entity {
    const k = this.k;
    const e = this.sym('ents') + slot * k.E_SIZE;
    const ram = this.cpc.memory.ram;
    return {
      slot,
      type: ram[e + k.E_TYPE],
      x: this.word(e + k.E_X),
      y: this.word(e + k.E_Y),
      dir: ram[e + k.E_DIR],
      speed: ram[e + k.E_SPEED],
      flags: ram[e + k.E_FLAGS],
    };
  }

  /** The current mission step: type and its three parameters. */
  step(): number[] {
    const p = this.word(this.sym('step_ptr')) & 0xffff;
    const ram = this.cpc.memory.ram;
    return [ram[p], ram[p + 1], ram[p + 2], ram[p + 3]];
  }

  state(): string {
    const p = this.entity(0);
    const [st, p1] = this.step();
    return (
      `t=${this.time.toFixed(1)}s mission=${this.byte('mission')} step=${st}/${p1} screen=${this.byte('scr_x')},${this.byte('scr_y')} ` +
      `player=${p.type === this.k.T_CAR ? 'car' : 'foot'}@${p.x},${p.y} wanted=${this.byte('wanted')} money=${this.word(this.sym('money'))} ` +
      `timer=${this.byte('timer_on') ? this.byte('timer_secs') : '-'}`
    );
  }

  /** World position (units) of an entity of the current screen. */
  private world(e: Entity): [number, number] {
    return [this.byte('scr_x') * this.k.PLAY_UNITS + e.x, this.byte('scr_y') * this.k.PLAY_LINES + e.y];
  }

  private passable(tx: number, ty: number, car: boolean): boolean {
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return false;
    const a = this.attrs[ty * MAP_W + tx];
    return (a & (car ? ATTR.blockCar : ATTR.blockWalk)) === 0;
  }

  /**
   * The first direction to take from tile (sx, sy) towards any goal tile, and
   * how many tiles to go straight before turning (Dijkstra over tile and heading).
   */
  private route(
    sx: number,
    sy: number,
    heading: number,
    goal: (x: number, y: number) => boolean,
    car: boolean,
  ): [number, number] | undefined {
    const n = MAP_W * MAP_H * 4;
    const dist = new Float64Array(n).fill(Infinity);
    const first = new Int8Array(n).fill(-1);
    const queue: [number, number][] = [];
    const push = (state: number, d: number): void => {
      queue.push([d, state]);
    };
    for (let d = 0; d < 4; d++) {
      const s = (sy * MAP_W + sx) * 4 + d;
      dist[s] = d === heading ? 0 : car ? (d === (heading + 2) % 4 ? 6 : 2) : 0;
      push(s, dist[s]);
    }
    while (queue.length) {
      // a small binary heap would be faster; the map is small enough
      let best = 0;
      for (let i = 1; i < queue.length; i++) if (queue[i][0] < queue[best][0]) best = i;
      const [d, s] = queue[best];
      queue[best] = queue[queue.length - 1];
      queue.pop();
      if (d > dist[s]) continue;
      const dir = s & 3;
      const tile = s >> 2;
      const x = tile % MAP_W;
      const y = Math.floor(tile / MAP_W);
      if (goal(x, y) && dist[s] > 0) {
        // straight run from the start along the first direction
        let run = 0;
        const f = first[s] < 0 ? dir : first[s];
        let cx = sx;
        let cy = sy;
        while (this.passable(cx + DX[f], cy + DY[f], car) && run < 8) {
          cx += DX[f];
          cy += DY[f];
          run++;
          if (goal(cx, cy)) break;
        }
        return [f, run];
      }
      if (goal(x, y)) return [heading, 0];
      for (let nd = 0; nd < 4; nd++) {
        if (car && nd === (dir + 2) % 4) continue;
        const nx = x + DX[nd];
        const ny = y + DY[nd];
        if (!this.passable(nx, ny, car)) continue;
        const road = (this.attrs[ny * MAP_W + nx] & ATTR.road) !== 0;
        const cost = 1 + (nd === dir ? 0 : 1.5) + (car && !road ? 2 : 0);
        const ns = (ny * MAP_W + nx) * 4 + nd;
        if (d + cost < dist[ns]) {
          dist[ns] = d + cost;
          first[ns] = first[s] < 0 ? nd : first[s];
          push(ns, dist[ns]);
        }
      }
    }
    return undefined;
  }

  private press(keys: CpcKey[], seconds = TICK): void {
    for (const k of keys) this.cpc.keyboard.press(k);
    this.cpc.run(seconds * CPU_CLOCK);
    for (const k of keys) this.cpc.keyboard.release(k);
    this.time += seconds;
  }

  private fire(): void {
    this.press([CpcKey.Space], 0.1);
    this.press([], 0.1);
  }

  /** One tick towards a goal; true when the player stands on it. */
  private moveTowards(goal: (x: number, y: number) => boolean): boolean {
    const p = this.entity(0);
    const car = p.type === this.k.T_CAR;
    const [wx, wy] = this.world(p);
    const tx = Math.floor(wx / 16);
    const ty = Math.floor(wy / 16);
    if (goal(tx, ty)) {
      this.press(car && p.speed > 1 ? [DIR_KEYS[(p.dir + 2) % 4]] : []);
      return true;
    }
    // stuck (traffic, a wall): back up a little
    const pos = `${wx},${wy}`;
    if (pos !== this.lastPos) {
      this.lastPos = pos;
      this.stuckSince = this.time;
    } else if (this.time - this.stuckSince > 1.5) {
      this.stuckSince = this.time;
      if (car) {
        this.press([DIR_KEYS[(p.dir + 2) % 4]], 0.6);
        this.press([DIR_KEYS[(p.dir + 1) % 4]], 0.3);
      } else this.press([DIR_KEYS[Math.floor(Math.random() * 4)]], 0.3);
      return false;
    }
    const heading = car ? p.dir : p.dir;
    const r = this.route(tx, ty, heading, goal, car);
    if (!r) {
      this.press([]);
      return false;
    }
    const [dir, run] = r;
    if (!car) {
      this.press([DIR_KEYS[dir]]);
      return false;
    }
    if (dir !== p.dir) this.press([DIR_KEYS[dir]]);
    else if (run <= 1 && p.speed > 3) this.press([DIR_KEYS[(dir + 2) % 4]]);
    else if (run <= 2 && p.speed > 4) this.press([]);
    else this.press([DIR_KEYS[dir]]);
    return false;
  }

  /** Goes to a zone, in a car if it is far and one is at hand. */
  private goToZone(z: number): void {
    const p = this.entity(0);
    const zone = ZONE_LIST[z];
    const [wx, wy] = this.world(p);
    const far = Math.abs(zone.x - wx / 16) + Math.abs(zone.y - wy / 16) > 24;
    if (p.type !== this.k.T_CAR && far) {
      const car = this.nearest((e) => e.type === this.k.T_CAR && (e.flags & this.k.F_POLICE) === 0);
      if (car && Math.abs(car.x - p.x) + Math.abs(car.y - p.y) < 160) {
        this.walkToAndTake(car);
        return;
      }
    }
    this.moveTowards(this.zoneGoal(z));
  }

  private zoneGoal(z: number): (x: number, y: number) => boolean {
    const zone = ZONE_LIST[z];
    return (x, y) => x >= zone.x && x < zone.x + zone.w && y >= zone.y && y < zone.y + zone.h;
  }

  /** The nearest entity of the current screen matching a test. */
  private nearest(test: (e: Entity) => boolean): Entity | undefined {
    const p = this.entity(0);
    let best: Entity | undefined;
    let bestD = Infinity;
    for (let slot = 1; slot < this.k.SLOTS; slot++) {
      const e = this.entity(slot);
      if (!test(e)) continue;
      const d = Math.abs(e.x - p.x) + Math.abs(e.y - p.y);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  /** On foot, walks to entity e and presses fire when close. */
  private walkToAndTake(e: Entity): void {
    const p = this.entity(0);
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    if (Math.abs(dx) + Math.abs(dy) < 14) {
      this.fire();
      return;
    }
    const [ex, ey] = this.world(e);
    const gx = Math.floor(ex / 16);
    const gy = Math.floor(ey / 16);
    if (Math.abs(dx) + Math.abs(dy) < 40) {
      this.press([Math.abs(dx) > Math.abs(dy) ? DIR_KEYS[dx > 0 ? 1 : 3] : DIR_KEYS[dy > 0 ? 2 : 0]], 0.08);
      return;
    }
    this.moveTowards((x, y) => Math.abs(x - gx) + Math.abs(y - gy) <= 1);
  }

  private leaveCar(): void {
    const p = this.entity(0);
    if (p.speed > 1) this.press([DIR_KEYS[(p.dir + 2) % 4]]);
    else this.fire();
  }

  /** Plays one decision tick for the current step. */
  private tick(): void {
    const [type, p1, p2] = this.step();
    const p = this.entity(0);
    const car = p.type === this.k.T_CAR;
    switch (type) {
      case this.k.ST_BRIEF:
        this.fire();
        this.press([], 0.3);
        return;
      case this.k.ST_STEAL:
      case this.k.ST_DELIVER:
        if (type === this.k.ST_DELIVER || p1 === 1) {
          // the special car
          if (car && p.flags & this.k.F_SPECIAL) {
            if (type === this.k.ST_DELIVER) this.moveTowards(this.zoneGoal(p1));
            else this.press([]);
            return;
          }
          const special = this.nearest((e) => e.type === this.k.T_CAR && (e.flags & this.k.F_SPECIAL) !== 0);
          if (special) {
            if (car) this.leaveCar();
            else this.walkToAndTake(special);
            return;
          }
          this.goToZone(this.byte('special_zone'));
          return;
        }
        if (car) {
          this.press([]);
          return;
        }
        this.takeAnyCar();
        return;
      case this.k.ST_GOTO:
        if (p2 === 1 && !car) {
          this.takeAnyCar();
          return;
        }
        this.goToZone(p1);
        return;
      case this.k.ST_PICKUP: {
        const item = this.nearest((e) => e.type === this.k.T_ITEM);
        if (item) {
          const [ix, iy] = this.world(item);
          const gx = Math.floor(ix / 16);
          const gy = Math.floor(iy / 16);
          const near = Math.abs(item.x - p.x) + Math.abs(item.y - p.y) < 160;
          if (car && !near) this.moveTowards((x, y) => x === gx && y === gy);
          else if (car)
            this.leaveCar(); // the last few steps on foot, like a player
          else if (Math.abs(item.x - p.x) + Math.abs(item.y - p.y) < 40)
            this.press(
              [
                Math.abs(item.x - p.x) > Math.abs(item.y - p.y)
                  ? DIR_KEYS[item.x > p.x ? 1 : 3]
                  : DIR_KEYS[item.y > p.y ? 2 : 0],
              ],
              0.08,
            );
          else this.moveTowards((x, y) => x === gx && y === gy);
          return;
        }
        this.goToZone(p1);
        return;
      }
      case this.k.ST_LOSE: {
        if (!car) {
          this.takeAnyCar();
          return;
        }
        const zone = ZONE_LIST[p1];
        this.moveTowards(
          (x, y) =>
            x >= zone.x &&
            x < zone.x + zone.w &&
            y >= zone.y &&
            y < zone.y + zone.h &&
            (this.attrs[y * MAP_W + x] & ATTR.spray) !== 0,
        );
        return;
      }
      default:
        this.press([], 0.1);
    }
  }

  private takeAnyCar(): void {
    const target = this.nearest((e) => e.type === this.k.T_CAR && (e.flags & this.k.F_POLICE) === 0);
    if (target) this.walkToAndTake(target);
    else {
      // walk to the nearest road and wait for traffic
      this.moveTowards((x, y) => (this.attrs[y * MAP_W + x] & ATTR.road) !== 0);
    }
  }

  /** Plays until mission `until` starts or the time runs out; logs every step change. */
  play(seconds: number, until: number): boolean {
    let last = '';
    let lastLog = 0;
    while (this.time < seconds) {
      const key = `${this.byte('mission')}:${this.step().join(',')}:${this.byte('fail_reason')}`;
      if (key !== last || this.time - lastLog > 10) {
        last = key;
        lastLog = this.time;
        this.log(this.state());
      }
      if (this.byte('mission') >= until) return true;
      this.tick();
    }
    this.log(`timeout: ${this.state()}`);
    return false;
  }
}
