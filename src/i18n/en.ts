/**
 * The English texts set by the code (the page's own texts are in index.html,
 * marked with data-i18n). {name} is replaced by a value.
 */
export const en = {
  'page.title': 'Ink6128: Amstrad CPC 6128 emulator in your browser',
  'page.description':
    'Play and program the Amstrad CPC 6128 in your browser: Locomotive BASIC, .dsk discs, .cdt tapes, save states, joystick, CRT filter and free games. Open source, works offline.',
  'page.language': 'Language',
  'status.booting': 'Booting',
  'status.running': 'Running: CPC 6128 · 128K · BASIC 1.1',
  'status.paused': 'Paused',
  'screen.loading': 'Loading ROMs…',
  'screen.focus': 'Click to focus the CPC',
  'screen.noRom': 'ROM not found: run "npm run roms" to download the CPC 6128 firmware.',
  'toolbar.pause': 'Pause',
  'toolbar.resume': 'Resume',
  'toolbar.soundOn': 'Sound on',
  'toolbar.soundOff': 'Sound off',
  'toolbar.noSound': 'No sound',
  'filter.crt': 'CRT',
  'filter.sharp': 'Sharp',
  'filter.smooth': 'Smooth',
  'flash.joystickOn': 'Joystick: arrows + X / Z',
  'flash.joystickOff': 'Arrows are the cursor keys',
  'flash.gamepad': 'Gamepad connected: {name}',
  'flash.stateSaved': 'State saved',
  'flash.stateRestored': 'State restored',
  'flash.loaded': '{name} loaded',
  'drive.empty': 'No disc',
  'tape.empty': 'No tape',
  'tape.play': 'Play',
  'tape.stop': 'Stop',
  'debugger.running': 'Running',
  'debugger.stopped': 'Stopped at {address}',
  'debugger.break': 'Break',
  'debugger.continue': 'Continue',
  'games.play': 'Play {title}',
  'games.copyLink': 'Copy link',
  'games.linkCopied': 'Link copied: share it to start the game straight away',
  'games.loading': 'Loading {title}…',
} as const;

export type MessageKey = keyof typeof en;
