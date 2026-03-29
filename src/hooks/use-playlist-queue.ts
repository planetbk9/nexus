"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { DubbingJob } from "@/types/dubbing";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PlaylistQueueState {
  /** Ordered list of episodes in the queue */
  episodes: DubbingJob[];
  /** Index of the currently active episode, or -1 if none */
  currentIndex: number;
  /** The currently active episode, or null */
  currentEpisode: DubbingJob | null;
  /** Whether there is a next episode available */
  hasNext: boolean;
  /** Whether there is a previous episode available */
  hasPrevious: boolean;
  /** Total number of episodes in the queue */
  length: number;
}

export interface PlaylistQueueActions {
  /** Returns the next episode in the queue, or null if at the end */
  getNextEpisode: () => DubbingJob | null;
  /** Returns the previous episode in the queue, or null if at the start */
  getPreviousEpisode: () => DubbingJob | null;
  /** Set the current episode by job ID. Returns the matched episode or null. */
  setCurrentById: (jobId: string) => DubbingJob | null;
  /** Set the current episode by index. Returns the episode or null if out of bounds. */
  setCurrentByIndex: (index: number) => DubbingJob | null;
  /** Advance to the next episode and return it, or null if at end */
  advanceToNext: () => DubbingJob | null;
  /** Go back to the previous episode and return it, or null if at start */
  goToPrevious: () => DubbingJob | null;
  /** Replace the entire episode list. Resets current index if the current episode is not in the new list. */
  setEpisodes: (episodes: DubbingJob[]) => void;
  /** Clear the queue entirely */
  clear: () => void;
}

export interface PlaylistQueue extends PlaylistQueueState, PlaylistQueueActions {}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

interface UsePlaylistQueueOptions {
  /** Initial list of episodes */
  initialEpisodes?: DubbingJob[];
}

export function usePlaylistQueue(
  options: UsePlaylistQueueOptions = {}
): PlaylistQueue {
  const { initialEpisodes = [] } = options;

  const [episodes, setEpisodesState] = useState<DubbingJob[]>(initialEpisodes);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);

  // Keep a ref in sync for use in callbacks without stale closures
  const episodesRef = useRef(episodes);
  episodesRef.current = episodes;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;

  // ── Derived state ──────────────────────────────────────────────────────

  const currentEpisode = useMemo(
    () =>
      currentIndex >= 0 && currentIndex < episodes.length
        ? episodes[currentIndex]
        : null,
    [episodes, currentIndex]
  );

  const hasNext = currentIndex >= 0 && currentIndex < episodes.length - 1;
  const hasPrevious = currentIndex > 0;

  // ── Actions ────────────────────────────────────────────────────────────

  const getNextEpisode = useCallback((): DubbingJob | null => {
    const eps = episodesRef.current;
    const idx = currentIndexRef.current;
    const nextIdx = idx + 1;
    if (nextIdx >= 0 && nextIdx < eps.length) {
      return eps[nextIdx];
    }
    return null;
  }, []);

  const getPreviousEpisode = useCallback((): DubbingJob | null => {
    const eps = episodesRef.current;
    const idx = currentIndexRef.current;
    const prevIdx = idx - 1;
    if (prevIdx >= 0) {
      return eps[prevIdx];
    }
    return null;
  }, []);

  const setCurrentById = useCallback((jobId: string): DubbingJob | null => {
    const eps = episodesRef.current;
    const idx = eps.findIndex((e) => e.id === jobId);
    if (idx >= 0) {
      setCurrentIndex(idx);
      return eps[idx];
    }
    return null;
  }, []);

  const setCurrentByIndex = useCallback(
    (index: number): DubbingJob | null => {
      const eps = episodesRef.current;
      if (index >= 0 && index < eps.length) {
        setCurrentIndex(index);
        return eps[index];
      }
      return null;
    },
    []
  );

  const advanceToNext = useCallback((): DubbingJob | null => {
    const eps = episodesRef.current;
    const idx = currentIndexRef.current;
    const nextIdx = idx + 1;
    if (nextIdx < eps.length) {
      setCurrentIndex(nextIdx);
      return eps[nextIdx];
    }
    return null;
  }, []);

  const goToPrevious = useCallback((): DubbingJob | null => {
    const eps = episodesRef.current;
    const idx = currentIndexRef.current;
    const prevIdx = idx - 1;
    if (prevIdx >= 0) {
      setCurrentIndex(prevIdx);
      return eps[prevIdx];
    }
    return null;
  }, []);

  const setEpisodes = useCallback(
    (newEpisodes: DubbingJob[]) => {
      setEpisodesState(newEpisodes);

      // Try to preserve the current selection
      const curIdx = currentIndexRef.current;
      const curEps = episodesRef.current;
      if (curIdx >= 0 && curIdx < curEps.length) {
        const currentId = curEps[curIdx].id;
        const newIdx = newEpisodes.findIndex((e) => e.id === currentId);
        setCurrentIndex(newIdx >= 0 ? newIdx : -1);
      }
    },
    []
  );

  const clear = useCallback(() => {
    setEpisodesState([]);
    setCurrentIndex(-1);
  }, []);

  // ── Return value ───────────────────────────────────────────────────────

  return {
    // State
    episodes,
    currentIndex,
    currentEpisode,
    hasNext,
    hasPrevious,
    length: episodes.length,

    // Actions
    getNextEpisode,
    getPreviousEpisode,
    setCurrentById,
    setCurrentByIndex,
    advanceToNext,
    goToPrevious,
    setEpisodes,
    clear,
  };
}
