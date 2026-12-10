import { describe, expect, it } from 'vitest';
import { intersectRect, isEmptyRect, rect, translateRect, unionRect } from './rect';

describe('rect', () => {
  it('intersects overlapping rects', () => {
    expect(intersectRect(rect(0, 0, 10, 10), rect(5, 5, 10, 10))).toEqual(rect(5, 5, 5, 5));
  });

  it('returns an empty rect for disjoint rects', () => {
    expect(isEmptyRect(intersectRect(rect(0, 0, 2, 2), rect(5, 5, 2, 2)))).toBe(true);
  });

  it('unions rects and ignores empty ones', () => {
    expect(unionRect(rect(0, 0, 2, 2), rect(4, 4, 2, 2))).toEqual(rect(0, 0, 6, 6));
    expect(unionRect(rect(0, 0, 0, 0), rect(4, 4, 2, 2))).toEqual(rect(4, 4, 2, 2));
  });

  it('translates', () => {
    expect(translateRect(rect(1, 2, 3, 4), 10, -2)).toEqual(rect(11, 0, 3, 4));
  });
});
