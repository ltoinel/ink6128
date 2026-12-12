import { t } from '../i18n/i18n';
import type { Cpc } from '../cpc/cpc';
import { Debugger, parseAddress, type Register } from '../cpc/debugger';
import type { SymbolTable } from '../cpc/symbols';
import { hex16 } from '../z80/disasm';
import { child } from './dom';
import { onShortcut, type Shortcut } from './shortcuts';

/** What the panel needs from the emulator loop. */
export interface DebugHost {
  readonly paused: boolean;
  setPaused(paused: boolean): void;
}

const CODE_LINES = 18;
const MEMORY_ROWS = 8;
/** While the machine runs, the panel is refreshed every few frames only. */
const REFRESH_FRAMES = 10;

const plain = (value: number, digits: number): string =>
  value.toString(16).toUpperCase().padStart(digits, '0');

const field = (root: HTMLElement, name: string): HTMLElement => child(root, `[data-field="${name}"]`);

/** The panel's buttons, by their data-action. */
const ACTIONS = { break: 'break', step: 'step', over: 'over' } as const;
type Action = keyof typeof ACTIONS;
/** The panel's address forms, by their data-form. */
const FORMS = { goto: 'goto', memory: 'memory', breakpoint: 'breakpoint' } as const;
type Form = keyof typeof FORMS;
const SHORTCUT_ACTIONS: readonly [Shortcut, Action][] = [
  ['debugBreak', 'break'],
  ['debugStep', 'step'],
  ['debugOver', 'over'],
];

/** A value read from the page that must name one of the keys of names; a typo throws. */
function named<T extends string>(
  names: Readonly<Record<T, string>>,
  value: string | undefined,
  what: string,
): T {
  if (value === undefined || !Object.hasOwn(names, value))
    throw new Error(`Unknown debugger ${what}: ${value}`);
  return value as T;
}

/**
 * The debugger panel under the screen: registers, flags, stack, disassembly
 * with breakpoints, memory dump; break, step into, step over.
 */
export class DebuggerPanel {
  readonly debug: Debugger;
  /** Address the disassembly starts from; undefined follows the PC. */
  private codeAddress: number | undefined;
  private memoryAddress = 0;
  private frames = 0;

  constructor(
    readonly root: HTMLElement,
    private readonly cpc: Cpc,
    private readonly host: DebugHost,
  ) {
    this.debug = new Debugger(cpc);
    root.addEventListener('click', (event) => {
      this.onClick(event);
    });
    root.addEventListener('submit', (event) => {
      event.preventDefault();
      this.onSubmit(event.target as HTMLFormElement);
    });
    for (const [shortcut, action] of SHORTCUT_ACTIONS) {
      onShortcut(
        shortcut,
        () => {
          this.run(action);
        },
        () => this.visible,
      );
    }
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** The labels of the program running, when its disc came with them (npm run disks). */
  symbols: () => SymbolTable | undefined = () => undefined;

  /** Brings the panel into view (it lives in a tab). */
  show?: () => void;

  /** The machine stopped on a breakpoint. */
  onBreak(): void {
    this.debug.stopped();
    this.host.setPaused(true);
    this.codeAddress = undefined;
    if (!this.visible) this.show?.();
    this.update();
  }

  /** Called on every frame. */
  tick(): void {
    if (!this.visible || this.host.paused) return;
    if (++this.frames % REFRESH_FRAMES === 0) this.update();
  }

  private run(action: Action): void {
    this.codeAddress = undefined;
    switch (action) {
      case 'break':
        if (!this.host.paused) this.debug.stopped();
        this.host.setPaused(!this.host.paused);
        break;
      case 'step':
        this.host.setPaused(true);
        this.debug.stepInto();
        break;
      case 'over':
        this.host.setPaused(true);
        // A CALL runs at full speed until it returns: onBreak() comes then.
        if (this.debug.stepOver()) this.host.setPaused(false);
        break;
    }
    this.update();
  }

  private onClick(event: Event): void {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>('button[data-action]');
    if (button) {
      this.run(named(ACTIONS, button.dataset.action, 'action'));
      return;
    }
    const line = target.closest<HTMLElement>('[data-address]');
    if (line?.dataset.address) {
      const address = Number(line.dataset.address);
      // A stack entry shows the code it returns to; a code line or a listed breakpoint toggles it.
      if (line.dataset.kind === 'jump') this.codeAddress = address;
      else this.debug.toggleBreakpoint(address);
      this.update();
    }
  }

  private onSubmit(form: HTMLFormElement): void {
    const input = form.elements.namedItem('address') as HTMLInputElement | null;
    if (!input) return;
    const kind: Form = named(FORMS, form.dataset.form, 'form');
    const address = parseAddress(input.value, this.debug.registers(), this.symbols());
    input.classList.toggle('invalid', address === undefined);
    if (address === undefined) return;
    switch (kind) {
      case 'goto':
        this.codeAddress = address;
        break;
      case 'memory':
        this.memoryAddress = address;
        break;
      case 'breakpoint':
        this.debug.toggleBreakpoint(address);
        input.value = '';
        break;
    }
    this.update();
  }

  update(): void {
    if (!this.visible) return;
    const paused = this.host.paused;
    this.root.classList.toggle('running', !paused);
    const breakButton = this.root.querySelector<HTMLButtonElement>('[data-action="break"]');
    if (breakButton) breakButton.textContent = t(paused ? 'debugger.continue' : 'debugger.break');
    field(this.root, 'state').textContent = paused
      ? t('debugger.stopped', { address: hex16(this.cpc.cpu.pc) })
      : t('debugger.running');
    this.renderRegisters(this.debug.registers());
    this.renderCode();
    this.renderStack();
    this.renderBreakpoints();
    this.renderMemory();
  }

  private renderRegisters(registers: Register[]): void {
    field(this.root, 'registers').innerHTML = registers
      .map((r) => `<span class="name">${r.name}</span><span class="value">${plain(r.value, r.digits)}</span>`)
      .join('');
    field(this.root, 'flags').innerHTML = this.debug
      .flags()
      .map((f) => `<span class="${f.set ? 'set' : ''}">${f.name}</span>`)
      .join('');
    field(this.root, 'interrupts').textContent = this.debug.interruptState();
  }

  private renderCode(): void {
    const pc = this.cpc.cpu.pc;
    const lines = this.debug.disassembly(CODE_LINES, this.codeAddress ?? pc);
    const symbols = this.symbols();
    field(this.root, 'code').innerHTML = lines
      .map((line) => {
        const classes = [
          line.address === pc ? 'current' : '',
          this.cpc.breakpoints.has(line.address) ? 'breakpoint' : '',
        ].join(' ');
        const bytes = line.bytes.map((b) => plain(b, 2)).join(' ');
        // Label names are letters, digits, _ . and @ (parseSymbols keeps no other): no escaping needed.
        const label = symbols?.labelAt(line.address);
        const target = symbols?.jumpTarget(line.text);
        return (
          (label ? `<li class="label" data-address="${line.address}">${label}:</li>` : '') +
          `<li class="${classes}" data-address="${line.address}">` +
          `<span class="gutter" title="${t('debugger.toggle')}"></span>` +
          `<span class="address">${plain(line.address, 4)}</span>` +
          `<span class="bytes">${bytes}</span><span class="text">${line.text}` +
          `${target ? ` <span class="symbol">${target}</span>` : ''}</span></li>`
        );
      })
      .join('');
  }

  private renderStack(): void {
    field(this.root, 'stack').innerHTML = this.debug
      .stack()
      .map(
        (entry) =>
          `<li data-address="${entry.value}" data-kind="jump" title="${t('debugger.jump', { address: hex16(entry.value) })}">` +
          `<span class="address">${plain(entry.address, 4)}</span> ${plain(entry.value, 4)}</li>`,
      )
      .join('');
  }

  private renderBreakpoints(): void {
    const breakpoints = this.debug.breakpoints();
    const symbols = this.symbols();
    field(this.root, 'breakpoints').innerHTML = breakpoints.length
      ? breakpoints
          .map((address) => {
            const label = symbols?.labelAt(address);
            const name = label ? ` <span class="symbol">${label}</span>` : '';
            return `<li data-address="${address}" data-kind="breakpoint" title="Remove">${hex16(address)}${name} ✕</li>`;
          })
          .join('')
      : `<li class="empty">${t('debugger.noBreakpoints')}</li>`;
  }

  private renderMemory(): void {
    field(this.root, 'memory').textContent = this.debug
      .memory(this.memoryAddress, MEMORY_ROWS)
      .map((row) => `${plain(row.address, 4)}  ${row.bytes.map((b) => plain(b, 2)).join(' ')}  ${row.text}`)
      .join('\n');
  }
}
