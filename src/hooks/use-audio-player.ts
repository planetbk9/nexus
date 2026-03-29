"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DubbingJob } from "@/types/dubbing";
import type {
  AudioPlayerState,
  AudioPlayerActions,
  PlaybackSpeed,
  PlaybackState,
} from "@/types/audio-player";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build the streaming audio URL for a given job ID */
export function buildAudioUrl(jobId: string): string {
  return `/api/audio/${encodeURIComponent(jobId)}`;
}

const DEFAULT_SKIP_SECONDS = 15;

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

interface UseAudioPlayerOptions {
  /** Ordered list of completed jobs for next/previous navigation */
  playlist?: DubbingJob[];
  /** Called when the current track ends (before auto-advance) */
  onTrackEnd?: (job: DubbingJob) => void;
}

export function useAudioPlayer(options: UseAudioPlayerOptions = {}) {
  const { playlist = [], onTrackEnd } = options;

  // ── Refs ──────────────────────────────────────────────────────────────
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentJobRef = useRef<DubbingJob | null>(null);
  const playNextRef = useRef<() => void>(() => {});
  const loadAndPlayRef = useRef<(job: DubbingJob) => void>(() => {});
  const onTrackEndRef = useRef(onTrackEnd);

  // ── State ─────────────────────────────────────────────────────────────
  const [playbackState, setPlaybackState] = useState<PlaybackState>("idle");
  const [currentJob, setCurrentJob] = useState<DubbingJob | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [speed, setSpeedState] = useState<PlaybackSpeed>(1);
  const [volume, setVolumeState] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // ── Create audio element once ─────────────────────────────────────────
  useEffect(() => {
    if (typeof window === "undefined") return;

    // Create a persistent audio element that lives for the lifetime of the app
    const audio = new Audio();

    // Enable streaming / partial content
    audio.preload = "auto";

    // Crucial for background playback on mobile
    // @ts-expect-error — webkitPreservesPitch is non-standard but widely supported
    audio.webkitPreservesPitch = true;
    audio.preservesPitch = true;

    audioRef.current = audio;

    return () => {
      audio.pause();
      audio.removeAttribute("src");
      audio.load(); // Release resources
      audioRef.current = null;
    };
  }, []);

  // ── Bind audio events ─────────────────────────────────────────────────
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onLoadStart = () => setPlaybackState("loading");

    const onCanPlay = () => {
      // Only set to playing if we were loading (not if paused)
      setPlaybackState((prev) =>
        prev === "loading" ? "playing" : prev
      );
    };

    const onPlay = () => setPlaybackState("playing");
    const onPause = () => {
      // Don't set paused if we're in an error state or idle
      setPlaybackState((prev) =>
        prev === "playing" || prev === "loading" ? "paused" : prev
      );
    };

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
    };

    const onDurationChange = () => {
      if (audio.duration && isFinite(audio.duration)) {
        setDuration(audio.duration);
      }
    };

    const onProgress = () => {
      if (audio.buffered.length > 0) {
        setBuffered(audio.buffered.end(audio.buffered.length - 1));
      }
    };

    const onEnded = () => {
      const job = currentJobRef.current;
      if (job) {
        onTrackEndRef.current?.(job);
      }
      // Auto-advance to next track in queue (does NOT loop back to beginning)
      playNextRef.current();
    };

    const onError = () => {
      const err = audio.error;
      let msg = "Playback error";
      if (err) {
        switch (err.code) {
          case MediaError.MEDIA_ERR_ABORTED:
            msg = "Playback aborted";
            break;
          case MediaError.MEDIA_ERR_NETWORK:
            msg = "Network error during playback";
            break;
          case MediaError.MEDIA_ERR_DECODE:
            msg = "Audio decode error";
            break;
          case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
            msg = "Audio format not supported";
            break;
        }
      }
      setErrorMessage(msg);
      setPlaybackState("error");
    };

    const onWaiting = () => setPlaybackState("loading");
    const onPlaying = () => setPlaybackState("playing");

    audio.addEventListener("loadstart", onLoadStart);
    audio.addEventListener("canplay", onCanPlay);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("durationchange", onDurationChange);
    audio.addEventListener("progress", onProgress);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);
    audio.addEventListener("waiting", onWaiting);
    audio.addEventListener("playing", onPlaying);

    return () => {
      audio.removeEventListener("loadstart", onLoadStart);
      audio.removeEventListener("canplay", onCanPlay);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("durationchange", onDurationChange);
      audio.removeEventListener("progress", onProgress);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
      audio.removeEventListener("waiting", onWaiting);
      audio.removeEventListener("playing", onPlaying);
    };
  }, []); // All callbacks use refs — no stale closures

  // ── Keep refs in sync ────────────────────────────────────────────────
  useEffect(() => {
    currentJobRef.current = currentJob;
  }, [currentJob]);

  useEffect(() => {
    onTrackEndRef.current = onTrackEnd;
  }, [onTrackEnd]);

  // ── Playlist ref (avoids stale closures in event handlers) ───────────
  const playlistRef = useRef(playlist);
  useEffect(() => {
    playlistRef.current = playlist;
  }, [playlist]);

  // ── Internal next/previous logic ──────────────────────────────────────
  // Uses refs throughout to avoid stale closure issues in the 'ended' event handler.
  // This ensures auto-advance always sees the latest playlist and correctly
  // advances to the next episode without looping back to the beginning.
  const playNextInternal = useCallback(() => {
    const job = currentJobRef.current;
    const currentPlaylist = playlistRef.current;
    if (!job || currentPlaylist.length === 0) {
      setPlaybackState("idle");
      return;
    }
    const idx = currentPlaylist.findIndex((j) => j.id === job.id);
    const nextIdx = idx + 1;
    if (nextIdx < currentPlaylist.length) {
      // Advance to next episode — do NOT loop back to beginning
      loadAndPlayRef.current(currentPlaylist[nextIdx]);
    } else {
      // Reached end of queue — stop playback, do not restart from first episode
      setPlaybackState("idle");
      setCurrentJob(null);
      setCurrentTime(0);
    }
  }, []); // All dependencies accessed via refs — stable callback

  // Keep the ref in sync so the 'ended' event handler always calls the latest version
  useEffect(() => {
    playNextRef.current = playNextInternal;
  }, [playNextInternal]);

  // ── Core load & play ──────────────────────────────────────────────────
  const loadAndPlay = useCallback((job: DubbingJob) => {
    const audio = audioRef.current;
    if (!audio) return;

    // Reset error state
    setErrorMessage(null);

    // Set source with streaming URL
    const url = buildAudioUrl(job.id);
    audio.src = url;
    audio.playbackRate = speed;
    audio.volume = isMuted ? 0 : volume;

    // Update state
    setCurrentJob(job);
    setCurrentTime(0);
    setDuration(0);
    setBuffered(0);
    setPlaybackState("loading");

    // Begin playback
    const playPromise = audio.play();
    if (playPromise) {
      playPromise.catch((err) => {
        // Autoplay blocked — fall back to paused state
        console.warn("Autoplay blocked:", err);
        setPlaybackState("paused");
      });
    }
  }, [speed, volume, isMuted]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep loadAndPlay ref in sync for auto-advance
  useEffect(() => {
    loadAndPlayRef.current = loadAndPlay;
  }, [loadAndPlay]);

  // ── Actions ───────────────────────────────────────────────────────────

  const play = useCallback(
    (job: DubbingJob) => {
      loadAndPlay(job);
    },
    [loadAndPlay]
  );

  const resume = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentJob) return;
    const p = audio.play();
    if (p) p.catch(() => {});
  }, [currentJob]);

  const pause = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentJob) return;
    if (audio.paused) {
      const p = audio.play();
      if (p) p.catch(() => {});
    } else {
      audio.pause();
    }
  }, [currentJob]);

  const seek = useCallback((time: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const clamped = Math.max(0, Math.min(time, audio.duration || 0));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  const skipForward = useCallback(
    (seconds = DEFAULT_SKIP_SECONDS) => {
      const audio = audioRef.current;
      if (!audio) return;
      seek(audio.currentTime + seconds);
    },
    [seek]
  );

  const skipBackward = useCallback(
    (seconds = DEFAULT_SKIP_SECONDS) => {
      const audio = audioRef.current;
      if (!audio) return;
      seek(audio.currentTime - seconds);
    },
    [seek]
  );

  const setSpeed = useCallback(
    (newSpeed: PlaybackSpeed) => {
      setSpeedState(newSpeed);
      const audio = audioRef.current;
      if (audio) {
        audio.playbackRate = newSpeed;
      }
    },
    []
  );

  const setVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    setVolumeState(clamped);
    const audio = audioRef.current;
    if (audio) {
      audio.volume = clamped;
      if (clamped > 0) setIsMuted(false);
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const audio = audioRef.current;
      if (audio) {
        audio.muted = !prev;
      }
      return !prev;
    });
  }, []);

  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    setCurrentJob(null);
    setPlaybackState("idle");
    setCurrentTime(0);
    setDuration(0);
    setBuffered(0);
    setErrorMessage(null);
  }, []);

  const playNext = useCallback(() => {
    playNextInternal();
  }, [playNextInternal]);

  const playPrevious = useCallback(() => {
    const job = currentJobRef.current;
    const currentPlaylist = playlistRef.current;
    if (!job || currentPlaylist.length === 0) return;

    // If we're more than 3 seconds in, restart current track instead
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }

    const idx = currentPlaylist.findIndex((j) => j.id === job.id);
    const prevIdx = idx - 1;
    if (prevIdx >= 0) {
      loadAndPlayRef.current(currentPlaylist[prevIdx]);
    } else {
      // Already at start — restart current track
      if (audio) {
        audio.currentTime = 0;
        setCurrentTime(0);
      }
    }
  }, []); // All dependencies accessed via refs

  // ── Return value ──────────────────────────────────────────────────────
  const state: AudioPlayerState = {
    playbackState,
    currentJob,
    currentTime,
    duration,
    buffered,
    speed,
    volume,
    isMuted,
    errorMessage,
  };

  const actions: AudioPlayerActions = {
    play,
    resume,
    pause,
    togglePlayPause,
    seek,
    skipForward,
    skipBackward,
    setSpeed,
    setVolume,
    toggleMute,
    stop,
    playNext,
    playPrevious,
  };

  return { ...state, ...actions, audioRef };
}
