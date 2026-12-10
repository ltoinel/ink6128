/**
 * The headless player shared by the discs: it boots a disc in a CPC 6128 the
 * way the Disks screen does (the command the disc suggests, typed after the
 * firmware's start-up), then follows a script of actions: waits, keys,
 * screenshots, reads and writes of the game's variables by label. It can also
 * profile the program: the time spent under each routine of the code.
 *
 * It holds no file access: scripts/play.ts writes the screenshots, and
 * tests/helpers/boot-disc.ts boots a disc for the tests.
 */
import { CPU_CLOCK, SCREEN_HEIGHT, SCREEN_WIDTH, type Cpc } from '../../src/cpc/cpc';
import { charToCpc, CpcKey } from '../../src/cpc/keyboard';
import { autostartCommand, type DiskImage } from '../../src/disk/dsk';
import { KeyboardInput } from '../../src/input';
import { png } from './png';

/** Short key names a script uses for a game's controls, such as hold:rf:0.5. */
export type KeyMap = Readonly<Partial<Record<string, CpcKey>>>;

/**
 * The controls most games share: the cursor keys and the space bar. Both
 * Aurora Rescue and Neon Heat play with them.
 */
export const GAME_KEYS: KeyMap = {
  u: CpcKey.CursorUp,
  d: CpcKey.CursorDown,
  l: CpcKey.CursorLeft,
  r: CpcKey.CursorRight,
  f: CpcKey.Space,
};

/** CPC keys by name, for the keys that are not a character (letters and digits are). */
const NAMED_KEYS: KeyMap = {
  space: CpcKey.Space,
  return: CpcKey.Return,
  enter: CpcKey.Enter,
  esc: CpcKey.Esc,
  tab: CpcKey.Tab,
  shift: CpcKey.Shift,
  control: CpcKey.Control,
  copy: CpcKey.Copy,
  del: CpcKey.Del,
  clr: CpcKey.Clr,
  up: CpcKey.CursorUp,
  down: CpcKey.CursorDown,
  left: CpcKey.CursorLeft,
  right: CpcKey.CursorRight,
  joyup: CpcKey.JoyUp,
  joydown: CpcKey.JoyDown,
  joyleft: CpcKey.JoyLeft,
  joyright: CpcKey.JoyRight,
  fire1: CpcKey.JoyFire1,
  fire2: CpcKey.JoyFire2,
};

/**
 * The keys a script names, joined with +: a name of the game's keys, a CPC key
 * name (space, return, up...), a letter or a digit, or a run of the game's
 * one-letter keys ("rf" is right and fire).
 */
export function parseKeys(spec: string, keys: KeyMap = GAME_KEYS): CpcKey[] {
  if (spec === '') throw new Error('No key named');
  return spec.split('+').flatMap((raw) => {
    const part = raw.toLowerCase();
    const named = keys[part] ?? NAMED_KEYS[part];
    if (named !== undefined) return [named];
    const char = part.length === 1 ? charToCpc(part) : undefined;
    if (char) return [char.key];
    const letters = [...part].map((c) => keys[c]);
    if (letters.every((k) => k !== undefined)) return letters;
    throw new Error(`Unknown key ${raw}: use ${Object.keys(keys).join(' ')}, a CPC key name or a letter`);
  });
}

/** One step of a script. */
export type Action =
  | { kind: 'wait'; seconds: number }
  | { kind: 'hold'; keys: CpcKey[]; seconds: number }
  | { kind: 'press' | 'release'; keys: CpcKey[] }
  | { kind: 'shot'; name: string }
  | { kind: 'peek'; target: string; count: number }
  | { kind: 'set'; target: string; value: number }
  | { kind: 'profile' }
  | { kind: 'custom'; name: string; args: string[] };

/** A game's own action, such as Neon Heat's autopilot: the player and the words after its name. */
export type CustomAction = (player: DiscPlayer, args: readonly string[]) => void;

/** What a disc's tools/player.ts may export for the player. */
export interface PlayerExtension {
  /** Its own short key names, on top of GAME_KEYS. */
  keys?: KeyMap;
  /** Its own actions, by name. */
  actions?: Readonly<Record<string, CustomAction>>;
}

/** A number of a script: decimal, or hexadecimal after & as in BASIC. */
export function parseNumber(text: string | undefined, what: string): number {
  const value = text?.startsWith('&') ? parseInt(text.slice(1), 16) : Number(text);
  if (text === undefined || text === '' || !Number.isFinite(value)) throw new Error(`${what}: not a number`);
  return value;
}

/** Reads one action of a script, such as hold:rf:0.5 or peek:lives. */
export function parseAction(text: string, extension: PlayerExtension = {}): Action {
  const [kind, ...args] = text.split(':');
  const [a] = args; // need() checks it is there
  const b = args.at(1);
  const keys = { ...GAME_KEYS, ...extension.keys };
  const need = (count: number): void => {
    if (args.length < count) throw new Error(`${text}: ${kind} needs ${count} argument(s)`);
  };
  const custom = extension.actions?.[kind];
  if (custom) return { kind: 'custom', name: kind, args };
  switch (kind) {
    case 'wait':
      need(1);
      return { kind, seconds: parseNumber(a, text) };
    case 'hold':
      need(2);
      return { kind, keys: parseKeys(a, keys), seconds: parseNumber(b, text) };
    case 'press':
    case 'release':
      need(1);
      return { kind, keys: parseKeys(a, keys) };
    case 'shot':
      need(1);
      if (!/^[\w-]+$/.test(a)) throw new Error(`${text}: a shot's name is letters, digits, _ and -`);
      return { kind, name: a };
    case 'peek':
      need(1);
      return { kind, target: a, count: b === undefined ? 1 : parseNumber(b, text) };
    case 'set':
      need(2);
      return { kind, target: a, value: parseNumber(b, text) & 0xff };
    case 'profile':
      return { kind };
    default:
      throw new Error(`Unknown action ${text}`);
  }
}

/** A routine of the program: a global label and the addresses up to the next one. */
export interface Routine {
  name: string;
  start: number;
  /** The first address after it. */
  end: number;
}

/**
 * The program's routines, by address: its global labels (local ones, which
 * hold a '.', belong to the routine above). Without the list of labels, every
 * symbol counts, EQU constants included.
 */
export function routines(symbols: ReadonlyMap<string, number>, labels?: ReadonlySet<string>): Routine[] {
  const starts = [...symbols]
    .filter(
      ([name, value]) => !name.includes('.') && (labels?.has(name) ?? true) && value >= 0 && value < 0x10000,
    )
    .sort((x, y) => x[1] - y[1]);
  const list: Routine[] = [];
  for (const [name, start] of starts) {
    const last = list.at(-1);
    if (last?.start === start) continue; // two names for one address: the first defined
    if (last) last.end = start;
    list.push({ name, start, end: 0x10000 });
  }
  return list;
}

/** The routine an address is in, or undefined below the first one. */
export function routineAt(list: readonly Routine[], addr: number): Routine | undefined {
  let lo = 0;
  let hi = list.length - 1;
  let found: Routine | undefined;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].start <= addr) {
      found = list[mid];
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** Time out of the program's labels: the firmware in ROM, or RAM below the first label. */
export const FIRMWARE = '(firmware)';
export const UNLABELLED = '(no label)';

export interface ProfileReport {
  /** Microseconds of emulated time profiled. */
  total: number;
  /** The routine asked about, and its share of the time (0 to 1). */
  routine?: Routine & { share: number };
  /** The routines that took the most time, with their share, most first. */
  top: { name: string; share: number }[];
}

/** Counts the time the Z80 spends at each address. */
export class Profiler {
  private readonly time = new Float64Array(0x10000);
  private firmware = 0;
  private total = 0;

  /** One instruction: its address, its length in microseconds, and whether it ran from RAM. */
  record(pc: number, us: number, inRam: boolean): void {
    if (inRam) this.time[pc] += us;
    else this.firmware += us;
    this.total += us;
  }

  reset(): void {
    this.time.fill(0);
    this.firmware = 0;
    this.total = 0;
  }

  /** The share of time of `routine` (a global label) and the `top` routines by time. */
  report(list: readonly Routine[], routine?: string, top = 10): ProfileReport {
    const byName = new Map<string, number>();
    const add = (name: string, us: number): void => {
      byName.set(name, (byName.get(name) ?? 0) + us);
    };
    if (this.firmware > 0) add(FIRMWARE, this.firmware);
    this.time.forEach((us, pc) => {
      if (us > 0) add(routineAt(list, pc)?.name ?? UNLABELLED, us);
    });
    const share = (us: number): number => (this.total > 0 ? us / this.total : 0);
    const report: ProfileReport = {
      total: this.total,
      top: [...byName]
        .sort((x, y) => y[1] - x[1])
        .slice(0, top)
        .map(([name, us]) => ({ name, share: share(us) })),
    };
    if (routine !== undefined) {
      const found = list.find((r) => r.name === routine.toUpperCase());
      if (!found) throw new Error(`No routine ${routine}`);
      report.routine = {
        ...found,
        share: share(this.time.subarray(found.start, found.end).reduce((s, t) => s + t, 0)),
      };
    }
    return report;
  }
}

const percent = (share: number): string => `${(share * 100).toFixed(1).padStart(5)} %`;
const hex = (n: number): string => `&${n.toString(16).toUpperCase().padStart(4, '0')}`;

/** A profile as text, one line each; names in lower case, as the sources mostly write them. */
export function formatProfile(report: ProfileReport): string[] {
  const lines = [`Profile of ${(report.total / 1e6).toFixed(1)} s of emulated time`];
  const { routine } = report;
  if (routine) {
    lines.push(
      `${routine.name.toLowerCase()} (${hex(routine.start)}-${hex(routine.end - 1)}): ${percent(routine.share).trim()} of the time`,
    );
  }
  lines.push('Routines that take the most time:');
  for (const { name, share } of report.top) lines.push(`  ${percent(share)}  ${name.toLowerCase()}`);
  return lines;
}

/** What the player needs from a disc's build. */
export interface PlayerOptions extends PlayerExtension {
  /** The assembler's symbols, for peek: and set: by label. */
  symbols?: ReadonlyMap<string, number>;
  /** Which symbols are labels, for the profiler. */
  labels?: ReadonlySet<string>;
  /** Where messages go (peek:, a custom action's report). */
  log?: (line: string) => void;
  /** Receives each shot: its name and the PNG. */
  onShot?: (name: string, picture: Uint8Array) => void;
  /** Counts the time spent in each routine from the start (or from a profile action). */
  profile?: boolean;
}

/** The firmware's start-up, before the command can be typed (BASIC's Ready). */
const BOOT_SECONDS = 2;
/** After hold: lets the game see the keys go up before the next action. */
const RELEASE_SECONDS = 0.1;
/** The step between two checks of until(). */
const UNTIL_STEP_SECONDS = 0.1;
const MICROSECONDS = 1e6;

/** A CPC playing a disc, driven by a script or by a test. */
export class DiscPlayer {
  readonly input: KeyboardInput;
  readonly symbols: ReadonlyMap<string, number>;
  readonly profiler?: Profiler;
  private readonly keyMap: KeyMap;
  /** Writes a line where the options said (custom actions report through it). */
  readonly log: (line: string) => void;

  constructor(
    readonly cpc: Cpc,
    private readonly options: PlayerOptions = {},
  ) {
    this.symbols = options.symbols ?? new Map();
    this.keyMap = { ...GAME_KEYS, ...options.keys };
    this.log = options.log ?? ((): void => undefined);
    if (options.profile) this.profiler = new Profiler();
    this.input = new KeyboardInput(cpc.keyboard);
    cpc.onFrame = () => {
      this.input.tick();
    };
  }

  /**
   * Inserts the disc, lets the firmware start and types the command the disc
   * suggests, as the Disks screen does; returns that command.
   */
  boot(disk: DiskImage): string {
    const command = autostartCommand(disk);
    if (!command) throw new Error('The disc has no program to run');
    this.cpc.insertDisk(disk);
    this.run(BOOT_SECONDS);
    this.input.typeText(`${command}\n`);
    return command;
  }

  /** Runs the machine for some seconds of emulated time, stepping each instruction when profiling. */
  run(seconds: number): void {
    const { profiler, cpc } = this;
    if (!profiler) {
      cpc.run(seconds * CPU_CLOCK);
      return;
    }
    for (let left = seconds * MICROSECONDS; left > 0;) {
      const pc = cpc.cpu.pc;
      const inRam = cpc.memory.readsRam(pc);
      const us = cpc.stepInstruction();
      profiler.record(pc, us, inRam);
      left -= us;
    }
  }

  /** Runs until `test` holds, checking every tenth of a second; false if it never did. */
  until(test: () => boolean, maxSeconds: number): boolean {
    for (let t = 0; t < maxSeconds; t += UNTIL_STEP_SECONDS) {
      if (test()) return true;
      this.run(UNTIL_STEP_SECONDS);
    }
    return test();
  }

  keys(keys: string | readonly CpcKey[]): readonly CpcKey[] {
    return typeof keys === 'string' ? parseKeys(keys, this.keyMap) : keys;
  }

  press(keys: string | readonly CpcKey[]): void {
    for (const k of this.keys(keys)) this.cpc.keyboard.press(k);
  }

  release(keys: string | readonly CpcKey[]): void {
    for (const k of this.keys(keys)) this.cpc.keyboard.release(k);
  }

  /** Holds keys down for some seconds, then lets them go. */
  hold(keys: string | readonly CpcKey[], seconds: number): void {
    this.press(keys);
    this.run(seconds);
    this.release(keys);
  }

  /** The value of a symbol of the build (any case). */
  symbol(name: string): number {
    const value = this.symbols.get(name.toUpperCase());
    if (value === undefined) throw new Error(`No symbol ${name}`);
    return value;
  }

  /** An address a script names: &hex, a label, or a label+offset. */
  address(target: string): number {
    const parts = target.split('+');
    const name = parts[0];
    const offset = parts.at(1);
    const base = name.startsWith('&') ? parseNumber(name, target) : this.symbol(name);
    return (base + (offset === undefined ? 0 : parseNumber(offset, target))) & 0xffff;
  }

  /** Bytes of the main RAM (banks 0-3), whatever the current configuration. */
  peek(target: string, count = 1): number[] {
    const addr = this.address(target);
    return Array.from({ length: count }, (_, i) => this.cpc.memory.ram[(addr + i) & 0xffff]);
  }

  poke(target: string, value: number): void {
    this.cpc.memory.ram[this.address(target)] = value & 0xff;
  }

  /** The screen as PNG, one pixel for each mode 0 pixel width, as the shots are. */
  screenshot(): Uint8Array {
    const buffer = this.cpc.video.frameBuffer;
    return png(SCREEN_WIDTH / 2, SCREEN_HEIGHT, (x, y) => {
      const abgr = buffer[y * SCREEN_WIDTH + x * 2];
      return [abgr & 0xff, (abgr >> 8) & 0xff, (abgr >> 16) & 0xff];
    });
  }

  /** The profile so far: `routine`'s share and the routines that take the most time. */
  profile(routine?: string, top?: number): ProfileReport {
    if (!this.profiler) throw new Error('The player was not asked to profile');
    if (this.symbols.size === 0) throw new Error('Profiling needs the symbols of an assembled disc');
    return this.profiler.report(routines(this.symbols, this.options.labels), routine, top);
  }

  /** Runs one action. */
  perform(action: Action): void {
    switch (action.kind) {
      case 'wait':
        this.run(action.seconds);
        break;
      case 'hold':
        this.hold(action.keys, action.seconds);
        this.run(RELEASE_SECONDS);
        break;
      case 'press':
        this.press(action.keys);
        break;
      case 'release':
        this.release(action.keys);
        break;
      case 'shot':
        this.options.onShot?.(action.name, this.screenshot());
        break;
      case 'peek':
        this.log(
          `${action.target} (&${this.address(action.target).toString(16)}): ${this.peek(action.target, action.count).join(' ')}`,
        );
        break;
      case 'set':
        this.poke(action.target, action.value);
        break;
      case 'profile':
        this.profiler?.reset();
        break;
      case 'custom': {
        const custom = this.options.actions?.[action.name];
        if (!custom) throw new Error(`Unknown action ${action.name}`);
        custom(this, action.args);
        break;
      }
    }
  }

  /** Reads a whole script first, so that a mistake stops it before it runs, then runs it. */
  play(script: readonly string[]): void {
    const actions = script.map((text) => parseAction(text, this.options));
    for (const action of actions) this.perform(action);
  }
}
