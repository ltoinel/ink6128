import { describe, expect, it } from 'vitest';
import {
  fullscreenAction,
  fullscreenWay,
  lockLandscape,
  unlockOrientation,
  type OrientationLock,
} from '../src/ui/fullscreen';

describe('the way the monitor goes fullscreen', () => {
  it('uses the standard method where the browser has it', () => {
    expect(fullscreenWay({ requestFullscreen: () => Promise.resolve() })).toBe('standard');
  });

  it('uses the prefixed method of older Safari on iPad', () => {
    expect(fullscreenWay({ webkitRequestFullscreen: () => undefined })).toBe('webkit');
  });

  it('covers the page on iPhone, where an element cannot go fullscreen', () => {
    expect(fullscreenWay({})).toBe('page');
  });
});

describe('a press on the Fullscreen button', () => {
  it('enters the best fullscreen there is', () => {
    const off = { browser: false, page: false };
    expect(fullscreenAction(off, 'standard')).toBe('enter-standard');
    expect(fullscreenAction(off, 'webkit')).toBe('enter-webkit');
    expect(fullscreenAction(off, 'page')).toBe('enter-page');
  });

  it('leaves the page fullscreen when it is on', () => {
    expect(fullscreenAction({ browser: false, page: true }, 'page')).toBe('leave-page');
  });

  it('leaves the browser fullscreen when it is on', () => {
    expect(fullscreenAction({ browser: true, page: false }, 'standard')).toBe('leave-browser');
  });
});

describe('landscape while fullscreen', () => {
  it('turns a phone to landscape', async () => {
    const locked: string[] = [];
    const orientation: OrientationLock = {
      lock: (shape) => {
        locked.push(shape);
        return Promise.resolve();
      },
    };
    expect(await lockLandscape(orientation)).toBe(true);
    expect(locked).toEqual(['landscape']);
  });

  it('ignores a browser that refuses the lock', async () => {
    const orientation: OrientationLock = { lock: () => Promise.reject(new Error('NotSupportedError')) };
    expect(await lockLandscape(orientation)).toBe(false);
  });

  it('ignores a browser without the lock', async () => {
    expect(await lockLandscape(undefined)).toBe(false);
    expect(await lockLandscape({})).toBe(false);
  });

  it('unlocks the rotation, even where unlocking throws or does not exist', () => {
    let unlocked = 0;
    unlockOrientation({
      unlock: () => {
        unlocked++;
      },
    });
    expect(unlocked).toBe(1);
    expect(() => {
      unlockOrientation({
        unlock: () => {
          throw new Error('nothing locked');
        },
      });
    }).not.toThrow();
    expect(() => {
      unlockOrientation(undefined);
    }).not.toThrow();
  });
});
