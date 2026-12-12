import { describe, expect, it } from 'vitest';
import {
  caretOffset,
  caretPlace,
  DEFAULT_TAB,
  EDITOR_TABS,
  nextTab,
  readTab,
  rowCount,
} from '../src/ui/editor-status';

describe("the BASIC editor's status bar", () => {
  it('counts the rows the text area shows, the empty last one included', () => {
    expect(rowCount('')).toBe(1);
    expect(rowCount('10 CLS')).toBe(1);
    expect(rowCount('10 CLS\n20 PRINT 1')).toBe(2);
    expect(rowCount('10 CLS\n20 PRINT 1\n')).toBe(3);
  });

  it('places the cursor by row and column, from 1', () => {
    const text = '10 CLS\n20 PRINT 1\n';
    expect(caretPlace(text, 0)).toEqual({ row: 1, column: 1 });
    expect(caretPlace(text, 6)).toEqual({ row: 1, column: 7 });
    expect(caretPlace(text, 7)).toEqual({ row: 2, column: 1 });
    expect(caretPlace(text, 10)).toEqual({ row: 2, column: 4 });
    expect(caretPlace(text, text.length)).toEqual({ row: 3, column: 1 });
  });

  it('keeps an offset out of the text within it', () => {
    expect(caretPlace('10 CLS', 99)).toEqual({ row: 1, column: 7 });
    expect(caretPlace('10 CLS', -3)).toEqual({ row: 1, column: 1 });
  });

  it('follows the end of a selection the cursor is at', () => {
    expect(caretOffset(2, 8, 'forward')).toBe(8);
    expect(caretOffset(2, 8, 'none')).toBe(8);
    expect(caretOffset(2, 8, null)).toBe(8);
    expect(caretOffset(2, 8, 'backward')).toBe(2);
  });
});

describe("the BASIC editor's file tabs", () => {
  it('opens the tab of the last visit, or the examples', () => {
    expect(readTab('disc')).toBe('disc');
    expect(readTab('browser')).toBe('browser');
    expect(readTab(null)).toBe(DEFAULT_TAB);
    expect(readTab('elsewhere')).toBe('examples');
  });

  it('moves with the arrows, wrapping round, and jumps with Home and End', () => {
    expect(nextTab('disc', 'ArrowRight')).toBe('browser');
    expect(nextTab('examples', 'ArrowRight')).toBe('disc');
    expect(nextTab('disc', 'ArrowLeft')).toBe('examples');
    expect(nextTab('browser', 'ArrowLeft')).toBe('disc');
    expect(nextTab('browser', 'Home')).toBe(EDITOR_TABS[0]);
    expect(nextTab('disc', 'End')).toBe('examples');
    expect(nextTab('disc', 'Enter')).toBeUndefined();
  });
});
