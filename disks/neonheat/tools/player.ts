/**
 * NEON HEAT's own actions for the headless player (npm run play -- neonheat):
 *
 *   auto:SECONDS[:MISSION]  the autopilot plays until that mission starts
 *   seek:SECONDS            on foot, walk to the nearest car and get in
 *   tp:SX:SY:X:Y            teleport to screen SX,SY at X,Y
 */
import { CpcKey } from '../../../src/cpc/keyboard';
import { parseNumber, type CustomAction, type DiscPlayer } from '../../lib/player';
import { buildGame } from '../build';
import { Autoplay } from './autoplay';

/** Seconds of each step of seek:. */
const SEEK_STEP = 0.1;
/** Closer than this (units), fire gets into the car. */
const REACH = 14;
/** The entity slots: 0 is the player, the others cars, people and items. */
const SLOTS = 8;
/** Bytes of an entity record. */
const ENTITY_SIZE = 16;
/** Entity type of a car. */
const CAR = 1;
/** A screen's width in units: tp: enters the next screen from the side. */
const SCREEN_UNITS = 320;
/** Seconds for the game's own screen change after tp:. */
const TP_SETTLE = 0.3;
/** The last mission: auto: plays to the end by default. */
const ALL_MISSIONS = 99;

/** A signed word of main RAM. */
const word = (player: DiscPlayer, addr: number): number => {
  const ram = player.cpc.memory.ram;
  const v = ram[addr] | (ram[addr + 1] << 8);
  return v >= 0x8000 ? v - 0x10000 : v;
};

/** One autopilot for each player: it keeps its own clock from one auto: to the next. */
const autopilots = new WeakMap<DiscPlayer, Autoplay>();

const auto: CustomAction = (player, args) => {
  const seconds = args.at(0);
  const mission = args.at(1);
  let pilot = autopilots.get(player);
  if (!pilot) {
    pilot = new Autoplay(player.cpc, player.symbols, buildGame().world, player.log);
    autopilots.set(player, pilot);
  }
  const until = mission === undefined ? ALL_MISSIONS : parseNumber(mission, 'auto');
  const ok = pilot.play(parseNumber(seconds, 'auto'), until);
  player.log(ok ? `reached mission ${until}` : 'autopilot gave up');
};

const seek: CustomAction = (player, [seconds]) => {
  const ram = player.cpc.memory.ram;
  const ents = player.symbol('ENTS');
  const steps = parseNumber(seconds, 'seek') / SEEK_STEP;
  for (let t = 0; t < steps; t++) {
    const px = word(player, ents + 1);
    const py = word(player, ents + 3);
    let best: [number, number, number] | undefined;
    for (let slot = 1; slot < SLOTS; slot++) {
      const e = ents + slot * ENTITY_SIZE;
      if (ram[e] !== CAR) continue;
      const dx = word(player, e + 1) - px;
      const dy = word(player, e + 3) - py;
      const d = Math.abs(dx) + Math.abs(dy);
      if (!best || d < best[0]) best = [d, dx, dy];
    }
    if (!best) {
      player.run(SEEK_STEP);
      continue;
    }
    const [d, dx, dy] = best;
    let key: CpcKey;
    if (d < REACH) key = CpcKey.Space;
    else if (Math.abs(dx) > Math.abs(dy)) key = dx < 0 ? CpcKey.CursorLeft : CpcKey.CursorRight;
    else key = dy < 0 ? CpcKey.CursorUp : CpcKey.CursorDown;
    player.hold([key], SEEK_STEP);
    if (ram[ents] === CAR) {
      player.log(`in a car after ${(t * SEEK_STEP).toFixed(1)}s`);
      return;
    }
  }
};

/** Teleport: the game's own screen change does the redraw. */
const tp: CustomAction = (player, args) => {
  const [sx, sy, x, y] = [0, 1, 2, 3].map((i) => parseNumber(args[i], 'tp'));
  const ram = player.cpc.memory.ram;
  const ents = player.symbol('ENTS');
  const local = sx > 0 ? x + SCREEN_UNITS : x - SCREEN_UNITS;
  ram[player.symbol('SCR_X')] = sx > 0 ? sx - 1 : 1;
  ram[player.symbol('SCR_Y')] = sy;
  ram[ents + 1] = local & 0xff;
  ram[ents + 2] = (local >> 8) & 0xff;
  ram[ents + 3] = y & 0xff;
  ram[ents + 4] = y >> 8;
  player.run(TP_SETTLE);
};

export const actions = { auto, seek, tp };
