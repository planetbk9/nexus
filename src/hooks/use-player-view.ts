"use client";

import { useState, useCallback, useRef, useEffect } from "react";

/**
 * Player view mode — controls the mini ↔ fullscreen transition.
 *
 * "mini"        – bottom bar visible
 * "expanding"   – animating from mini → fullscreen
 * "fullscreen"  – fullscreen overlay visible
 * "collapsing"  – animating from fullscreen → mini
 */
export type PlayerViewMode = "mini" | "expanding" | "fullscreen" | "collapsing";

const EXPAND_DURATION = 420; // ms — spring settle time (matches framer-motion spring)
const COLLAPSE_DURATION = 340; // ms

export interface PlayerViewState {
  mode: PlayerViewMode;
  isFullscreen: boolean;
  isMini: boolean;
  isTransitioning: boolean;
  /** Whether the fullscreen overlay should be visible (expanding | fullscreen | collapsing) */
  showFullscreen: boolean;
  expand: () => void;
  collapse: () => void;
  /** Swipe-down progress (0 = top, 1 = fully dismissed) */
  swipeProgress: number;
  setSwipeProgress: (p: number) => void;
  /** Call when swipe gesture ends — decides whether to collapse or snap back */
  commitSwipe: () => void;
  /** Animation progress 0→1 for expand, 1→0 for collapse. Useful for interpolating intermediate states. */
  animationProgress: number;
  /** The tap origin rect (from the mini player bar) used for origin-based animation */
  tapOrigin: DOMRect | null;
  setTapOrigin: (rect: DOMRect | null) => void;
}

export function usePlayerView(): PlayerViewState {
  const [mode, setMode] = useState<PlayerViewMode>("mini");
  const [swipeProgress, setSwipeProgress] = useState(0);
  const [animationProgress, setAnimationProgress] = useState(0);
  const [tapOrigin, setTapOrigin] = useState<DOMRect | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  // Animate the progress value using requestAnimationFrame for smooth interpolation
  const animateProgress = useCallback(
    (from: number, to: number, durationMs: number, onDone: () => void) => {
      startTimeRef.current = performance.now();
      setAnimationProgress(from);

      const tick = (now: number) => {
        const elapsed = now - startTimeRef.current;
        const t = Math.min(1, elapsed / durationMs);
        // Ease-out cubic for smooth deceleration
        const eased = 1 - Math.pow(1 - t, 3);
        const current = from + (to - from) * eased;
        setAnimationProgress(current);

        if (t < 1) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          setAnimationProgress(to);
          onDone();
        }
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    []
  );

  const expand = useCallback(() => {
    clearTimer();
    setSwipeProgress(0);
    setMode("expanding");

    // Trigger haptic feedback if available (mobile devices)
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate(8);
      } catch {
        // Silently ignore — haptic is a nice-to-have
      }
    }

    animateProgress(0, 1, EXPAND_DURATION, () => {
      setMode("fullscreen");
    });
  }, [clearTimer, animateProgress]);

  const collapse = useCallback(() => {
    clearTimer();
    setSwipeProgress(0);
    setMode("collapsing");
    animateProgress(1, 0, COLLAPSE_DURATION, () => {
      setMode("mini");
      setTapOrigin(null);
    });
  }, [clearTimer, animateProgress]);

  const commitSwipe = useCallback(() => {
    // If user swiped down > 30% or swiped fast, collapse. Otherwise snap back.
    if (swipeProgress > 0.3) {
      collapse();
    } else {
      // Snap back with animated reset
      setSwipeProgress(0);
    }
  }, [swipeProgress, collapse]);

  // Prevent body scroll when fullscreen is open
  useEffect(() => {
    const isOpen = mode === "expanding" || mode === "fullscreen";
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [mode]);

  return {
    mode,
    isFullscreen: mode === "fullscreen" || mode === "expanding",
    isMini: mode === "mini" || mode === "collapsing",
    isTransitioning: mode === "expanding" || mode === "collapsing",
    showFullscreen:
      mode === "expanding" || mode === "fullscreen" || mode === "collapsing",
    expand,
    collapse,
    swipeProgress,
    setSwipeProgress,
    commitSwipe,
    animationProgress,
    tapOrigin,
    setTapOrigin,
  };
}
