/**
 * The CPC's clocks, shared by the machine, the tape deck and the scripts
 * and tests that run it.
 */

/** The Z80 runs at 4 MHz (the Gate Array divides its 16 MHz crystal by 4). */
export const CPU_CLOCK = 4_000_000;

/**
 * T-states in a microsecond. The CRTC is clocked at 1 MHz, one character a
 * microsecond, and the Gate Array lets the Z80 reach the bus once in each,
 * so instruction times are counted in steps of this many T-states.
 */
export const T_STATES_PER_US = CPU_CLOCK / 1_000_000;

/** CPC time for the firmware of a CPC 6128 to go from power-on to BASIC's Ready prompt. */
export const BOOT_SECONDS = 2;
