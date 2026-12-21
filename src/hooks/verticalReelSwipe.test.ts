import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReelDragOffset,
  resolveReelSwipeDirection,
} from './useVerticalReelSwipe.ts';

describe('vertical reel swipe math', () => {
  it('applies rubber-band damping past first and last items', () => {
    assert.equal(computeReelDragOffset(100, 0, 5), 25); // pulling down on first
    assert.equal(computeReelDragOffset(-100, 4, 5), -25); // pulling up on last
    assert.equal(computeReelDragOffset(-100, 0, 5), -100); // normal swipe up to next
    assert.equal(computeReelDragOffset(100, 4, 5), 100); // normal swipe down to prev
  });

  it('commits next/prev based on distance ratio or quick flick velocity', () => {
    // Sufficient distance up -> next (+1)
    assert.equal(
      resolveReelSwipeDirection({
        rawDeltaY: -150,
        elapsedMs: 500,
        containerHeight: 600,
        activeIndex: 1,
        totalItems: 5,
      }),
      1
    );

    // Quick flick down -> prev (-1)
    assert.equal(
      resolveReelSwipeDirection({
        rawDeltaY: 48,
        elapsedMs: 90,
        containerHeight: 600,
        activeIndex: 2,
        totalItems: 5,
      }),
      -1
    );

    // Short slow drag -> snap back (0)
    assert.equal(
      resolveReelSwipeDirection({
        rawDeltaY: -40,
        elapsedMs: 600,
        containerHeight: 600,
        activeIndex: 1,
        totalItems: 5,
      }),
      0
    );

    // Respects bounds at index 0 and last index
    assert.equal(
      resolveReelSwipeDirection({
        rawDeltaY: 200,
        elapsedMs: 120,
        containerHeight: 600,
        activeIndex: 0,
        totalItems: 5,
      }),
      0
    );
    assert.equal(
      resolveReelSwipeDirection({
        rawDeltaY: -200,
        elapsedMs: 120,
        containerHeight: 600,
        activeIndex: 4,
        totalItems: 5,
      }),
      0
    );
  });
});
