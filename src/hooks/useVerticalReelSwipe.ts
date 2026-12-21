import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';

export const REEL_SLIDE_DURATION_MS = 280;
export const REEL_SWIPE_DRAG_THRESHOLD_PX = 6;
export const REEL_SWIPE_COMMIT_RATIO = 0.18;
export const REEL_SWIPE_VELOCITY_THRESHOLD = 0.35; // px / ms

/**
 * Computes rubber-banded vertical drag offset so pulling past the first or last
 * item resists naturally instead of dragging freely into empty space.
 */
export function computeReelDragOffset(
  rawDeltaY: number,
  activeIndex: number,
  totalItems: number
): number {
  if (totalItems <= 0) return 0;
  const pullingPastStart = activeIndex <= 0 && rawDeltaY > 0;
  const pullingPastEnd = activeIndex >= totalItems - 1 && rawDeltaY < 0;
  if (pullingPastStart || pullingPastEnd) {
    return rawDeltaY * 0.25;
  }
  return rawDeltaY;
}

/**
 * Decides whether a completed vertical drag should commit to next (+1), prev (-1),
 * or bounce back (0).
 */
export function resolveReelSwipeDirection(params: {
  rawDeltaY: number;
  elapsedMs: number;
  containerHeight: number;
  activeIndex: number;
  totalItems: number;
}): -1 | 0 | 1 {
  const { rawDeltaY, elapsedMs, containerHeight, activeIndex, totalItems } = params;
  if (totalItems <= 1) return 0;
  const height = Math.max(containerHeight, 240);
  const absDelta = Math.abs(rawDeltaY);
  const velocity = absDelta / Math.max(elapsedMs, 1);
  const shouldCommit =
    absDelta >= height * REEL_SWIPE_COMMIT_RATIO ||
    (absDelta >= 32 && velocity >= REEL_SWIPE_VELOCITY_THRESHOLD);

  if (!shouldCommit) return 0;
  if (rawDeltaY < 0 && activeIndex < totalItems - 1) return 1; // swiped up -> next
  if (rawDeltaY > 0 && activeIndex > 0) return -1; // swiped down -> prev
  return 0;
}

export interface UseVerticalReelSwipeOptions {
  activeIndex: number;
  totalItems: number;
  onChangeIndex: (nextIndex: number) => void;
  disabled?: boolean;
}

export function useVerticalReelSwipe({
  activeIndex,
  totalItems,
  onChangeIndex,
  disabled = false,
}: UseVerticalReelSwipeOptions) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [offsetPx, setOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [pendingIndex, setPendingIndex] = useState<number | null>(null);
  const [slideDir, setSlideDir] = useState<-1 | 0 | 1>(0);
  const [measuredHeight, setMeasuredHeight] = useState(640);

  const touchStartYRef = useRef<number | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartAtRef = useRef<number>(0);
  const dragLockedAxisRef = useRef<'y' | 'x' | null>(null);
  const wheelLockRef = useRef<number>(0);
  const settleTimerRef = useRef<number | null>(null);
  const animatingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const activeIndexRef = useRef(activeIndex);
  const totalItemsRef = useRef(totalItems);
  const onChangeIndexRef = useRef(onChangeIndex);

  activeIndexRef.current = activeIndex;
  totalItemsRef.current = totalItems;
  onChangeIndexRef.current = onChangeIndex;

  const getFrameHeight = useCallback(() => {
    const h = frameRef.current?.getBoundingClientRect().height;
    return h && h > 100 ? h : 640;
  }, []);

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearSettleTimer, [clearSettleTimer]);

  const finishTransition = useCallback(
    (commitIndex: number | null) => {
      clearSettleTimer();
      animatingRef.current = false;
      setIsDragging(false);
      setIsAnimating(false);
      setSlideDir(0);
      setPendingIndex(null);
      setOffsetPx(0);
      if (commitIndex !== null) {
        onChangeIndexRef.current(commitIndex);
      }
    },
    [clearSettleTimer]
  );

  const triggerSlide = useCallback(
    (dir: -1 | 1) => {
      if (disabled || animatingRef.current) return false;
      const current = activeIndexRef.current;
      const total = totalItemsRef.current;
      const target = current + dir;
      if (target < 0 || target >= total) return false;

      const h = getFrameHeight();
      setMeasuredHeight(h);
      animatingRef.current = true;
      setIsDragging(false);
      setSlideDir(dir);
      setPendingIndex(target);
      setIsAnimating(true);

      // Force two-frame paint from offset 0 -> target offset so browser always animates smoothly
      setOffsetPx(0);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setOffsetPx(dir === 1 ? -h : h);
        });
      });

      clearSettleTimer();
      settleTimerRef.current = window.setTimeout(() => {
        finishTransition(target);
      }, REEL_SLIDE_DURATION_MS + 20);
      return true;
    },
    [disabled, getFrameHeight, clearSettleTimer, finishTransition]
  );

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (disabled || animatingRef.current) return;
      const t = e.touches[0];
      if (!t) return;
      touchStartYRef.current = t.clientY;
      touchStartXRef.current = t.clientX;
      touchStartAtRef.current = Date.now();
      dragLockedAxisRef.current = null;
      suppressClickRef.current = false;
      setMeasuredHeight(getFrameHeight());
    },
    [disabled, getFrameHeight]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (disabled || animatingRef.current) return;
      if (touchStartYRef.current === null || touchStartXRef.current === null) return;
      const t = e.touches[0];
      if (!t) return;

      const rawDeltaY = t.clientY - touchStartYRef.current;
      const rawDeltaX = t.clientX - touchStartXRef.current;

      if (!dragLockedAxisRef.current) {
        if (Math.abs(rawDeltaX) > Math.abs(rawDeltaY) * 1.2 && Math.abs(rawDeltaX) > REEL_SWIPE_DRAG_THRESHOLD_PX) {
          dragLockedAxisRef.current = 'x';
          return;
        }
        if (Math.abs(rawDeltaY) > REEL_SWIPE_DRAG_THRESHOLD_PX) {
          dragLockedAxisRef.current = 'y';
          suppressClickRef.current = true;
          setIsDragging(true);
          setIsAnimating(false);
        } else {
          return;
        }
      }

      if (dragLockedAxisRef.current !== 'y') return;

      const current = activeIndexRef.current;
      const total = totalItemsRef.current;
      const damped = computeReelDragOffset(rawDeltaY, current, total);
      setOffsetPx(damped);

      if (rawDeltaY < 0 && current < total - 1) {
        setSlideDir(1);
        setPendingIndex(current + 1);
      } else if (rawDeltaY > 0 && current > 0) {
        setSlideDir(-1);
        setPendingIndex(current - 1);
      } else {
        setSlideDir(0);
        setPendingIndex(null);
      }
    },
    [disabled]
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      const startY = touchStartYRef.current;
      const axis = dragLockedAxisRef.current;
      touchStartYRef.current = null;
      touchStartXRef.current = null;
      dragLockedAxisRef.current = null;

      if (disabled || animatingRef.current || startY === null || axis !== 'y') {
        return;
      }

      const endY = e.changedTouches[0]?.clientY ?? startY;
      const rawDeltaY = endY - startY;
      const elapsedMs = Date.now() - touchStartAtRef.current;
      const h = getFrameHeight();
      const current = activeIndexRef.current;
      const total = totalItemsRef.current;

      const dir = resolveReelSwipeDirection({
        rawDeltaY,
        elapsedMs,
        containerHeight: h,
        activeIndex: current,
        totalItems: total,
      });

      setMeasuredHeight(h);
      animatingRef.current = true;
      setIsDragging(false);
      setIsAnimating(true);

      if (dir !== 0) {
        const target = current + dir;
        setSlideDir(dir);
        setPendingIndex(target);
        setOffsetPx(dir === 1 ? -h : h);
        clearSettleTimer();
        settleTimerRef.current = window.setTimeout(() => {
          finishTransition(target);
        }, REEL_SLIDE_DURATION_MS + 10);
      } else {
        setOffsetPx(0);
        clearSettleTimer();
        settleTimerRef.current = window.setTimeout(() => {
          finishTransition(null);
        }, REEL_SLIDE_DURATION_MS);
      }
    },
    [disabled, getFrameHeight, clearSettleTimer, finishTransition]
  );

  const handleTouchCancel = useCallback(() => {
    touchStartYRef.current = null;
    touchStartXRef.current = null;
    dragLockedAxisRef.current = null;
    if (isDragging) {
      setIsDragging(false);
      setIsAnimating(true);
      setOffsetPx(0);
      clearSettleTimer();
      settleTimerRef.current = window.setTimeout(() => {
        finishTransition(null);
      }, REEL_SLIDE_DURATION_MS);
    }
  }, [isDragging, clearSettleTimer, finishTransition]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLElement>) => {
      if (disabled || Math.abs(e.deltaY) < 28) return;
      const now = Date.now();
      if (now - wheelLockRef.current < REEL_SLIDE_DURATION_MS + 140) return;
      wheelLockRef.current = now;
      if (e.deltaY > 0) {
        triggerSlide(1);
      } else {
        triggerSlide(-1);
      }
    },
    [disabled, triggerSlide]
  );

  // Clean style objects for the active card and the sliding preview card
  const transitionCss = isAnimating
    ? `transform ${REEL_SLIDE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
    : 'none';

  const activeTransform =
    offsetPx !== 0 || isAnimating ? `translate3d(0, ${offsetPx}px, 0)` : 'translate3d(0, 0, 0)';

  const incomingOffset =
    slideDir === 1 ? measuredHeight + offsetPx : slideDir === -1 ? -measuredHeight + offsetPx : measuredHeight;

  const incomingTransform = `translate3d(0, ${incomingOffset}px, 0)`;

  return {
    frameRef,
    offsetPx,
    isDragging,
    isAnimating,
    isSwiping: isDragging || isAnimating,
    slideDir,
    pendingIndex,
    suppressClickRef,
    activeStyle: {
      transform: activeTransform,
      transition: transitionCss,
      willChange: isDragging || isAnimating ? 'transform' : 'auto',
    } as React.CSSProperties,
    incomingStyle: {
      transform: incomingTransform,
      transition: transitionCss,
      willChange: 'transform',
    } as React.CSSProperties,
    triggerSlide,
    swipeHandlers: {
      onTouchStart: handleTouchStart,
      onTouchMove: handleTouchMove,
      onTouchEnd: handleTouchEnd,
      onTouchCancel: handleTouchCancel,
      onWheel: handleWheel,
    },
  };
}
