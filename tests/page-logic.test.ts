import { describe, expect, it, vi } from 'vitest';
import { BOOT_FRAMES, BootCommand } from '../src/ui/boot-command';
import { FrameLoop, type FrameStep } from '../src/ui/frame-loop';
import { SPEED_PERIOD_MS, SpeedMeter } from '../src/ui/speed-meter';
import { viewOfHash, ViewRouter, type View, type ViewHost } from '../src/ui/views';

describe('the screen the URL hash shows', () => {
  it('reads the screen from the hash, anchors inside it included', () => {
    expect(viewOfHash('#editor')).toBe('editor');
    expect(viewOfHash('#help-keyboard')).toBe('help');
    expect(viewOfHash('#disks')).toBe('disks');
  });

  it('shows the emulator for no hash or an unknown one', () => {
    expect(viewOfHash('')).toBe('emulator');
    expect(viewOfHash('#main')).toBe('emulator');
  });
});

interface FakePage extends ViewHost {
  hash: string;
  readonly shown: View[];
  readonly focused: View[];
  readonly scrolled: string[];
}

/** A page whose hash the test sets, recording what the router does. */
function fakePage(hash: string): FakePage {
  const page: FakePage = {
    hash,
    shown: [],
    focused: [],
    scrolled: [],
    replaceHash: (next) => {
      page.hash = next;
    },
    display: (view) => {
      page.shown.push(view);
    },
    focus: (view) => {
      page.focused.push(view);
    },
    scrollTo: (id) => {
      page.scrolled.push(id);
    },
  };
  return page;
}

describe('the view router', () => {
  it('opens on the screen of the hash and writes the emulator when there is none', () => {
    const page = fakePage('');
    const router = new ViewRouter(page);
    router.start();
    expect(page.shown).toEqual(['emulator']);
    expect(page.hash).toBe('#emulator');
    expect(router.current).toBe('emulator');
  });

  it('keeps an anchor inside the screen it shows', () => {
    const page = fakePage('#help-keyboard');
    new ViewRouter(page).start();
    expect(page.shown).toEqual(['help']);
    expect(page.hash).toBe('#help-keyboard');
  });

  it('focuses a screen chosen from the top bar', () => {
    const page = fakePage('#emulator');
    const router = new ViewRouter(page);
    router.start();
    page.hash = '#disks';
    router.hashChanged();
    expect(router.current).toBe('disks');
    expect(page.focused).toEqual(['disks']);
    expect(page.scrolled).toEqual(['disks']);
  });

  it('leaves the focus alone for an anchor, the same screen or the editor', () => {
    const page = fakePage('#help');
    const router = new ViewRouter(page);
    router.start();
    page.hash = '#help-keyboard';
    router.hashChanged();
    page.hash = '#help';
    router.hashChanged();
    page.hash = '#editor';
    router.hashChanged();
    expect(page.focused).toEqual([]);
    expect(page.scrolled).toEqual(['help-keyboard', 'help', 'editor']);
  });

  it('scrolls nowhere when the hash is emptied', () => {
    const page = fakePage('#disks');
    const router = new ViewRouter(page);
    router.start();
    page.hash = '';
    router.hashChanged();
    expect(router.current).toBe('emulator');
    expect(page.scrolled).toEqual([]);
  });

  it('remembers a screen shown by the code, so going back to it from the bar is a change', () => {
    const page = fakePage('#disks');
    const router = new ViewRouter(page);
    router.start();
    // A game started from the Disks screen shows the emulator.
    router.show('emulator');
    expect(page.hash).toBe('#emulator');
    page.hash = '#disks';
    router.hashChanged();
    expect(page.focused).toEqual(['disks']);
  });

  it('gives the keyboard to the CPC screen once the machine has started on the Emulator screen', () => {
    const page = fakePage('#emulator');
    const router = new ViewRouter(page);
    router.start();
    router.machineStarted(false);
    expect(page.focused).toEqual(['emulator']);
  });

  it('leaves the focus alone at start on another screen or when the user has moved it', () => {
    for (const hash of ['#disks', '#editor', '#help']) {
      const page = fakePage(hash);
      const router = new ViewRouter(page);
      router.start();
      router.machineStarted(false);
      expect(page.focused).toEqual([]);
    }
    const page = fakePage('#emulator');
    const router = new ViewRouter(page);
    router.start();
    router.machineStarted(true);
    expect(page.focused).toEqual([]);
  });
});

describe('the command typed after a boot', () => {
  it('is typed with RETURN once BASIC is ready', () => {
    const boot = new BootCommand();
    boot.schedule('RUN"GAME');
    expect(boot.waiting).toBe(true);
    for (let frame = 1; frame < BOOT_FRAMES; frame++) expect(boot.frame()).toBeUndefined();
    expect(boot.frame()).toBe('RUN"GAME\n');
    expect(boot.waiting).toBe(false);
    expect(boot.frame()).toBeUndefined();
  });

  it('is typed once, the last one scheduled', () => {
    const boot = new BootCommand();
    boot.schedule('RUN"ONE', 3);
    boot.schedule('RUN"TWO', 2);
    expect(boot.frame()).toBeUndefined();
    expect(boot.frame()).toBe('RUN"TWO\n');
    expect(boot.frame()).toBeUndefined();
  });

  it('is dropped when cancelled', () => {
    const boot = new BootCommand();
    boot.schedule('CAT', 1);
    boot.cancel();
    expect(boot.frame()).toBeUndefined();
    expect(boot.waiting).toBe(false);
  });
});

interface ManualScheduler {
  schedule: (step: FrameStep) => void;
  tick: (now: number) => void;
  pending: () => number;
}

/** A scheduler the test runs tick by tick. */
function manualScheduler(): ManualScheduler {
  let queue: FrameStep[] = [];
  return {
    schedule: (step) => {
      queue.push(step);
    },
    tick: (now) => {
      const due = queue;
      queue = [];
      for (const step of due) step(now);
    },
    pending: () => queue.length,
  };
}

describe('the frame loop', () => {
  it('runs a frame at each tick', () => {
    const scheduler = manualScheduler();
    const step = vi.fn();
    const loop = new FrameLoop(step, scheduler.schedule, vi.fn());
    loop.start();
    scheduler.tick(16);
    scheduler.tick(33);
    expect(step.mock.calls).toEqual([[16], [33]]);
    expect(loop.active).toBe(true);
  });

  it('stops on an error and reports it once', () => {
    const scheduler = manualScheduler();
    const error = new Error('bad opcode table');
    const onError = vi.fn();
    const loop = new FrameLoop(
      () => {
        throw error;
      },
      scheduler.schedule,
      onError,
    );
    loop.start();
    scheduler.tick(16);
    expect(onError).toHaveBeenCalledExactlyOnceWith(error);
    expect(loop.active).toBe(false);
    expect(scheduler.pending()).toBe(0);
  });

  it('starts again after an error, with a single loop', () => {
    const scheduler = manualScheduler();
    let fail = true;
    const step = vi.fn(() => {
      if (fail) throw new Error('once');
    });
    const loop = new FrameLoop(step, scheduler.schedule, vi.fn());
    loop.start();
    scheduler.tick(16);
    fail = false;
    loop.start();
    loop.start();
    expect(scheduler.pending()).toBe(1);
    scheduler.tick(33);
    expect(step).toHaveBeenCalledTimes(2);
  });

  it('runs no frame once stopped, nor two loops when started again before the tick', () => {
    const scheduler = manualScheduler();
    const step = vi.fn();
    const loop = new FrameLoop(step, scheduler.schedule, vi.fn());
    loop.start();
    loop.stop();
    scheduler.tick(16);
    expect(step).not.toHaveBeenCalled();
    loop.start();
    loop.stop();
    loop.start();
    expect(scheduler.pending()).toBe(1);
    scheduler.tick(33);
    expect(step).toHaveBeenCalledTimes(1);
  });
});

describe('the speed meter', () => {
  /** Runs a second of 60 Hz frames, each running emulatedMs of CPC time; returns the readouts. */
  function second(meter: SpeedMeter, realMs: number, emulatedMs: number): (number | undefined)[] {
    const frames = Math.ceil(SPEED_PERIOD_MS / realMs);
    return Array.from({ length: frames }, () => meter.frame(realMs, emulatedMs));
  }

  it('reads 100 % when the CPC keeps up with real time, once a second', () => {
    const readouts = second(new SpeedMeter(), 20, 20);
    expect(readouts.slice(0, -1).every((r) => r === undefined)).toBe(true);
    expect(readouts.at(-1)).toBe(100);
  });

  it('drops when frames take longer than the time the CPC may run in one', () => {
    // 150 ms frames, of which the frame cap lets the CPC run 100 ms.
    expect(second(new SpeedMeter(), 150, 100).at(-1)).toBe(67);
  });

  it('shows the audio steering, a little over or under 100 %', () => {
    expect(second(new SpeedMeter(), 20, 20 * 1.005).at(-1)).toBe(101);
    expect(second(new SpeedMeter(), 20, 20 * 0.994).at(-1)).toBe(99);
  });

  it('starts again after a gap longer than a period (a hidden tab) or a reset (a pause)', () => {
    const meter = new SpeedMeter();
    meter.frame(500, 0);
    expect(meter.frame(5000, 100)).toBeUndefined();
    expect(second(meter, 20, 20).at(-1)).toBe(100);
    meter.frame(500, 0);
    meter.reset();
    expect(second(meter, 20, 20).at(-1)).toBe(100);
  });
});
