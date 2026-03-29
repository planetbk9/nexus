"use client";

import { useEffect, useCallback, useRef } from "react";
import type { DubbingJob } from "@/types/dubbing";
import type { PlaybackState, PlaybackSpeed } from "@/types/audio-player";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface UseMediaSessionOptions {
  /** Currently playing job (null if idle) */
  currentJob: DubbingJob | null;
  /** Current playback state */
  playbackState: PlaybackState;
  /** Current position in seconds */
  currentTime: number;
  /** Total duration in seconds */
  duration: number;
  /** Playback speed multiplier */
  speed: PlaybackSpeed;

  // Action callbacks
  onPlay: () => void;
  onPause: () => void;
  onSeekBackward: (seconds?: number) => void;
  onSeekForward: (seconds?: number) => void;
  onSeekTo?: (time: number) => void;
  onNextTrack?: () => void;
  onPreviousTrack?: () => void;
  onStop?: () => void;
}

const DEFAULT_SKIP_SECONDS = 15;

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * Integrates with the Media Session API to provide:
 * - Lock-screen / notification center controls (play, pause, seek, skip)
 * - Rich metadata display (title, artist, artwork from YouTube thumbnail)
 * - Position state updates for progress display on lock screen
 *
 * This enables background audio playback on mobile devices and
 * system-level media controls on desktop.
 */
export function useMediaSession(options: UseMediaSessionOptions) {
  const {
    currentJob,
    playbackState,
    currentTime,
    duration,
    speed,
    onPlay,
    onPause,
    onSeekBackward,
    onSeekForward,
    onSeekTo,
    onNextTrack,
    onPreviousTrack,
    onStop,
  } = options;

  // Keep refs for callbacks to avoid re-registering handlers on every render
  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  // ── Check for Media Session API support ──────────────────────────────
  const isSupported = typeof navigator !== "undefined" && "mediaSession" in navigator;

  // ── Set metadata when current job changes ────────────────────────────
  useEffect(() => {
    if (!isSupported || !currentJob) {
      // Clear metadata when nothing is playing
      if (isSupported) {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = "none";
      }
      return;
    }

    const title = currentJob.title || "Untitled Episode";
    const artist = "Nexus · Korean Dub";

    // Build artwork array from YouTube thumbnail (multiple sizes)
    const artwork: MediaImage[] = [];
    if (currentJob.thumbnail_url) {
      // YouTube provides standard thumbnail sizes via video ID
      const videoId = currentJob.video_id;
      if (videoId) {
        artwork.push(
          {
            src: `https://img.youtube.com/vi/${videoId}/default.jpg`,
            sizes: "120x90",
            type: "image/jpeg",
          },
          {
            src: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
            sizes: "320x180",
            type: "image/jpeg",
          },
          {
            src: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
            sizes: "480x360",
            type: "image/jpeg",
          },
          {
            src: `https://img.youtube.com/vi/${videoId}/sddefault.jpg`,
            sizes: "640x480",
            type: "image/jpeg",
          },
          {
            src: `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`,
            sizes: "1280x720",
            type: "image/jpeg",
          }
        );
      } else {
        // Fallback: use the thumbnail_url directly
        artwork.push({
          src: currentJob.thumbnail_url,
          sizes: "480x360",
          type: "image/jpeg",
        });
      }
    }

    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      artist,
      album: "Nexus Podcasts",
      artwork,
    });
  }, [isSupported, currentJob]);

  // ── Update playback state ────────────────────────────────────────────
  useEffect(() => {
    if (!isSupported) return;

    switch (playbackState) {
      case "playing":
        navigator.mediaSession.playbackState = "playing";
        break;
      case "paused":
        navigator.mediaSession.playbackState = "paused";
        break;
      default:
        navigator.mediaSession.playbackState = "none";
        break;
    }
  }, [isSupported, playbackState]);

  // ── Update position state (for lock-screen progress bar) ─────────────
  useEffect(() => {
    if (!isSupported || !currentJob) return;
    if (playbackState !== "playing" && playbackState !== "paused") return;
    if (!duration || !isFinite(duration) || duration <= 0) return;

    try {
      navigator.mediaSession.setPositionState({
        duration: Math.max(0, duration),
        playbackRate: speed,
        position: Math.max(0, Math.min(currentTime, duration)),
      });
    } catch {
      // setPositionState can throw if values are invalid — silently ignore
    }
  }, [isSupported, currentJob, currentTime, duration, speed, playbackState]);

  // ── Register action handlers ─────────────────────────────────────────
  // We register once and use refs so the handlers always call the latest
  // callbacks without needing to re-register on every render.
  useEffect(() => {
    if (!isSupported) return;

    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      [
        "play",
        () => {
          callbacksRef.current.onPlay();
        },
      ],
      [
        "pause",
        () => {
          callbacksRef.current.onPause();
        },
      ],
      [
        "seekbackward",
        (details) => {
          const offset = (details as MediaSessionActionDetails & { seekOffset?: number }).seekOffset || DEFAULT_SKIP_SECONDS;
          callbacksRef.current.onSeekBackward(offset);
        },
      ],
      [
        "seekforward",
        (details) => {
          const offset = (details as MediaSessionActionDetails & { seekOffset?: number }).seekOffset || DEFAULT_SKIP_SECONDS;
          callbacksRef.current.onSeekForward(offset);
        },
      ],
      [
        "seekto",
        (details) => {
          const seekTime = (details as MediaSessionActionDetails & { seekTime?: number }).seekTime;
          if (seekTime != null && callbacksRef.current.onSeekTo) {
            callbacksRef.current.onSeekTo(seekTime);
          }
        },
      ],
      [
        "previoustrack",
        () => {
          callbacksRef.current.onPreviousTrack?.();
        },
      ],
      [
        "nexttrack",
        () => {
          callbacksRef.current.onNextTrack?.();
        },
      ],
      [
        "stop",
        () => {
          callbacksRef.current.onStop?.();
        },
      ],
    ];

    // Set all action handlers
    for (const [action, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Some actions may not be supported on all platforms — ignore
      }
    }

    // Cleanup: remove all handlers on unmount
    return () => {
      for (const [action] of handlers) {
        try {
          navigator.mediaSession.setActionHandler(action, null);
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [isSupported]);

  return { isMediaSessionSupported: isSupported };
}
