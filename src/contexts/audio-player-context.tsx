"use client";

import {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import { useAudioPlayer } from "@/hooks/use-audio-player";
import { useMediaSession } from "@/hooks/use-media-session";
import type { DubbingJob } from "@/types/dubbing";
import type { AudioPlayerContextValue } from "@/types/audio-player";

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

const AudioPlayerContext = createContext<AudioPlayerContextValue | null>(null);

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

interface AudioPlayerProviderProps {
  children: ReactNode;
  /**
   * Completed dubbing jobs, ordered for auto-play navigation.
   * The hook uses this as the "playlist" for next/previous.
   */
  playlist?: DubbingJob[];
  /** Optional callback when a track finishes playing */
  onTrackEnd?: (job: DubbingJob) => void;
}

export function AudioPlayerProvider({
  children,
  playlist = [],
  onTrackEnd,
}: AudioPlayerProviderProps) {
  const player = useAudioPlayer({ playlist, onTrackEnd });

  // ── Media Session API integration ────────────────────────────────────
  // Enables lock-screen controls, notification center playback, and
  // background audio on mobile devices.
  useMediaSession({
    currentJob: player.currentJob,
    playbackState: player.playbackState,
    currentTime: player.currentTime,
    duration: player.duration,
    speed: player.speed,
    onPlay: player.resume,
    onPause: player.pause,
    onSeekBackward: player.skipBackward,
    onSeekForward: player.skipForward,
    onSeekTo: player.seek,
    onNextTrack: player.playNext,
    onPreviousTrack: player.playPrevious,
    onStop: player.stop,
  });

  // Memoize context value to avoid unnecessary re-renders in consumers
  // that destructure specific fields
  const value = useMemo<AudioPlayerContextValue>(
    () => ({
      // State
      playbackState: player.playbackState,
      currentJob: player.currentJob,
      currentTime: player.currentTime,
      duration: player.duration,
      buffered: player.buffered,
      speed: player.speed,
      volume: player.volume,
      isMuted: player.isMuted,
      errorMessage: player.errorMessage,

      // Actions
      play: player.play,
      resume: player.resume,
      pause: player.pause,
      togglePlayPause: player.togglePlayPause,
      seek: player.seek,
      skipForward: player.skipForward,
      skipBackward: player.skipBackward,
      setSpeed: player.setSpeed,
      setVolume: player.setVolume,
      toggleMute: player.toggleMute,
      stop: player.stop,
      playNext: player.playNext,
      playPrevious: player.playPrevious,

      // Ref
      audioRef: player.audioRef,
    }),
    [
      player.playbackState,
      player.currentJob,
      player.currentTime,
      player.duration,
      player.buffered,
      player.speed,
      player.volume,
      player.isMuted,
      player.errorMessage,
      player.play,
      player.resume,
      player.pause,
      player.togglePlayPause,
      player.seek,
      player.skipForward,
      player.skipBackward,
      player.setSpeed,
      player.setVolume,
      player.toggleMute,
      player.stop,
      player.playNext,
      player.playPrevious,
      player.audioRef,
    ]
  );

  return (
    <AudioPlayerContext.Provider value={value}>
      {children}
    </AudioPlayerContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Consumer hook
// ---------------------------------------------------------------------------

export function useAudioPlayerContext(): AudioPlayerContextValue {
  const ctx = useContext(AudioPlayerContext);
  if (!ctx) {
    throw new Error(
      "useAudioPlayerContext must be used within an <AudioPlayerProvider>"
    );
  }
  return ctx;
}
