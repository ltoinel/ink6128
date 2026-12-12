import { describe, expect, it } from 'vitest';
import {
  DiscPlayer,
  FIRMWARE,
  formatProfile,
  GAME_KEYS,
  parseAction,
  parseKeys,
  parseNumber,
  Profiler,
  routineAt,
  routines,
  UNLABELLED,
  type CustomAction,
} from '../disks/lib/player';
import { dataDisc } from '../disks/lib/disc';
import { pngSize } from '../disks/lib/png';
import { CpcKey } from '../src/cpc/keyboard';
import { SCREEN_HEIGHT, SCREEN_WIDTH } from '../src/cpc/video';
import { createBlankDisk, serializeDsk } from '../src/disk/dsk-writer';
import { parseDsk } from '../src/disk/dsk';
import { nodeCpc6128 } from '../scripts/roms';

describe('headless player: scripts', () => {
  it('names keys by the game, by CPC name, by character, or as a run of game keys', () => {
    expect(parseKeys('f')).toEqual([CpcKey.Space]);
    expect(parseKeys('rf')).toEqual([CpcKey.CursorRight, CpcKey.Space]);
    expect(parseKeys('space+B')).toEqual([CpcKey.Space, CpcKey.B]);
    expect(parseKeys('up+return+esc+fire1')).toEqual([
      CpcKey.CursorUp,
      CpcKey.Return,
      CpcKey.Esc,
      CpcKey.JoyFire1,
    ]);
    expect(parseKeys('h')).toEqual([CpcKey.H]);
    expect(parseKeys('7')).toEqual([CpcKey.K7]);
    // a game's own name wins over the letter
    expect(parseKeys('x', { ...GAME_KEYS, x: CpcKey.JoyFire2 })).toEqual([CpcKey.JoyFire2]);
    expect(() => parseKeys('rq')).toThrow('Unknown key rq');
    expect(() => parseKeys('')).toThrow('No key');
  });

  it('reads numbers in decimal or in hexadecimal after &', () => {
    expect(parseNumber('0.5', 'x')).toBe(0.5);
    expect(parseNumber('&C0', 'x')).toBe(0xc0);
    expect(() => parseNumber('soon', 'wait:soon')).toThrow('wait:soon: not a number');
    expect(() => parseNumber('', 'x')).toThrow('not a number');
    expect(() => parseNumber(undefined, 'x')).toThrow('not a number');
  });

  it('reads each action of a script', () => {
    expect(parseAction('wait:20')).toEqual({ kind: 'wait', seconds: 20 });
    expect(parseAction('hold:space:0.2')).toEqual({ kind: 'hold', keys: [CpcKey.Space], seconds: 0.2 });
    expect(parseAction('press:rf')).toEqual({ kind: 'press', keys: [CpcKey.CursorRight, CpcKey.Space] });
    expect(parseAction('release:l')).toEqual({ kind: 'release', keys: [CpcKey.CursorLeft] });
    expect(parseAction('shot:start-1')).toEqual({ kind: 'shot', name: 'start-1' });
    expect(parseAction('peek:lives')).toEqual({ kind: 'peek', target: 'lives', count: 1 });
    expect(parseAction('peek:&4000:4')).toEqual({ kind: 'peek', target: '&4000', count: 4 });
    expect(parseAction('set:shake:262')).toEqual({ kind: 'set', target: 'shake', value: 6 });
    expect(parseAction('profile')).toEqual({ kind: 'profile' });
  });

  it('refuses a mistake before anything runs', () => {
    expect(() => parseAction('jump:2')).toThrow('Unknown action jump:2');
    expect(() => parseAction('hold:f')).toThrow('hold needs 2 argument(s)');
    expect(() => parseAction('wait')).toThrow('wait needs 1');
    expect(() => parseAction('shot:../x')).toThrow("a shot's name");
    expect(() => parseAction('set:lives:many')).toThrow('not a number');
  });

  it("reads a game's own actions and keys", () => {
    const auto: CustomAction = () => undefined;
    const extension = { actions: { auto }, keys: { b: CpcKey.JoyFire2 } };
    expect(parseAction('auto:120:2', extension)).toEqual({
      kind: 'custom',
      name: 'auto',
      args: ['120', '2'],
    });
    expect(parseAction('hold:b:1', extension)).toEqual({ kind: 'hold', keys: [CpcKey.JoyFire2], seconds: 1 });
  });
});

describe('headless player: profiler', () => {
  const symbols = new Map([
    ['MAIN', 0x100],
    ['MAIN.LOOP', 0x105],
    ['FLIP', 0x120],
    ['FLIP_ALIAS', 0x120],
    ['DRAW', 0x140],
    ['SIZE', 0x130], // an EQU constant
  ]);
  const labels = new Set(['MAIN', 'MAIN.LOOP', 'FLIP', 'FLIP_ALIAS', 'DRAW']);

  it('makes routines of the global labels, each up to the next', () => {
    const list = routines(symbols, labels);
    expect(list).toEqual([
      { name: 'MAIN', start: 0x100, end: 0x120 },
      { name: 'FLIP', start: 0x120, end: 0x140 },
      { name: 'DRAW', start: 0x140, end: 0x10000 },
    ]);
    expect(routineAt(list, 0x0ff)).toBeUndefined();
    expect(routineAt(list, 0x105)?.name).toBe('MAIN');
    expect(routineAt(list, 0x13f)?.name).toBe('FLIP');
    expect(routineAt(list, 0x140)?.name).toBe('DRAW');
    // without the labels, constants count too
    expect(routines(symbols).map((r) => r.name)).toEqual(['MAIN', 'FLIP', 'SIZE', 'DRAW']);
  });

  it("gives a routine's share of the time and the routines that take the most", () => {
    const profiler = new Profiler();
    profiler.record(0x121, 30, true); // flip waits
    profiler.record(0x13f, 10, true);
    profiler.record(0x105, 20, true); // main's local loop counts for main
    profiler.record(0x141, 25, true);
    profiler.record(0x0010, 10, false); // the firmware
    profiler.record(0x0050, 5, true); // RAM below the first label
    const list = routines(symbols, labels);
    const report = profiler.report(list, 'flip', 3);
    expect(report.total).toBe(100);
    expect(report.routine).toEqual({ name: 'FLIP', start: 0x120, end: 0x140, share: 0.4 });
    expect(report.top).toEqual([
      { name: 'FLIP', share: 0.4 },
      { name: 'DRAW', share: 0.25 },
      { name: 'MAIN', share: 0.2 },
    ]);
    expect(profiler.report(list, undefined, 10).top.map((t) => t.name)).toEqual([
      'FLIP',
      'DRAW',
      'MAIN',
      FIRMWARE,
      UNLABELLED,
    ]);
    expect(() => profiler.report(list, 'nowhere')).toThrow('No routine nowhere');
    expect(formatProfile(report)).toEqual([
      'Profile of 0.0 s of emulated time',
      'flip (&0120-&013F): 40.0 % of the time',
      'Routines that take the most time:',
      '   40.0 %  flip',
      '   25.0 %  draw',
      '   20.0 %  main',
    ]);
    profiler.reset();
    expect(profiler.report(list).total).toBe(0);
    expect(profiler.report(list, 'flip').routine?.share).toBe(0);
  });
});

describe('headless player: machine', () => {
  /** Whether a key is down in the keyboard matrix (a 0 bit). */
  const isDown = (player: DiscPlayer, key: CpcKey): boolean =>
    (player.cpc.keyboard.read(key >> 3) & (1 << (key & 7))) === 0;
  const symbols = new Map([['LIVES', 0x8000]]);

  it('reads and writes RAM by label, &hex or label+offset, and logs what peek: reads', () => {
    const lines: string[] = [];
    const player = new DiscPlayer(nodeCpc6128(), { symbols, log: (line) => lines.push(line) });
    player.play(['set:lives:3', 'set:lives+1:&FF', 'peek:LIVES:2', 'peek:&8001']);
    expect(lines).toEqual(['LIVES (&8000): 3 255', '&8001 (&8001): 255']);
    expect(player.address('lives+&10')).toBe(0x8010);
    expect(() => player.symbol('ammo')).toThrow('No symbol ammo');
  });

  it('presses and releases keys, takes shots, and refuses a profile it was not asked for', () => {
    const shots: [string, Uint8Array][] = [];
    const player = new DiscPlayer(nodeCpc6128(), { onShot: (name, png) => shots.push([name, png]) });
    player.play(['press:f']);
    expect(isDown(player, CpcKey.Space)).toBe(true);
    player.play(['release:f', 'wait:0.04', 'hold:u:0.02', 'shot:screen']);
    expect(isDown(player, CpcKey.Space)).toBe(false);
    expect(isDown(player, CpcKey.CursorUp)).toBe(false);
    expect(shots.map(([name]) => name)).toEqual(['screen']);
    expect(pngSize(shots[0][1])).toEqual({ width: SCREEN_WIDTH / 2, height: SCREEN_HEIGHT });
    expect(() => player.profile()).toThrow('not asked to profile');
  });

  it('profiles the run: the firmware while it runs from ROM', () => {
    const player = new DiscPlayer(nodeCpc6128(), { symbols, profile: true });
    player.play(['wait:0.05']);
    const report = player.profile();
    expect(report.total).toBeGreaterThanOrEqual(50_000);
    expect(report.top[0]).toEqual({ name: FIRMWARE, share: expect.any(Number) as number });
    player.play(['profile']);
    expect(player.profile().total).toBe(0);
    expect(() => new DiscPlayer(nodeCpc6128(), { profile: true }).profile()).toThrow('needs the symbols');
  });

  it('boots a disc with the command it suggests, and waits until something happens', () => {
    const cpc = nodeCpc6128();
    cpc.video.drawsPicture = false; // the test reads the memory, not the picture
    const player = new DiscPlayer(cpc);
    const disk = parseDsk(dataDisc([{ name: 'HELLO.BAS', basic: '10 POKE &8000,42' }]));
    expect(player.boot(disk)).toBe('RUN"HELLO.BAS');
    expect(player.until(() => player.cpc.memory.ram[0x8000] === 42, 10)).toBe(true);
    expect(player.until(() => false, 0.1)).toBe(false);
    expect(() => new DiscPlayer(nodeCpc6128()).boot(parseDsk(serializeDsk(createBlankDisk('data'))))).toThrow(
      'no program',
    );
  });

  it("runs a game's own action with the player", () => {
    const seen: string[][] = [];
    const player = new DiscPlayer(nodeCpc6128(), {
      actions: { note: (p, args) => seen.push([...args, String(p.symbols.size)]) },
    });
    player.play(['note:a:b']);
    expect(seen).toEqual([['a', 'b', '0']]);
  });
});
