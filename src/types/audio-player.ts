/**
 * Audio player types shared between the hook, context, and UI components.
 */

import type { DubbingJob } from "./dubbing";

// ---------------------------------------------------------------------------
// Playback state
// ---------------------------------------------------------------------------

export type PlaybackState = "idle" | "loading" | "playing" | "paused" | "error";

// ---------------------------------------------------------------------------
// Speed presets
// ---------------------------------------------------------------------------

export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

// ---------------------------------------------------------------------------
// Player state (read-only from consumers)
// ---------------------------------------------------------------------------

export interface AudioPlayerState {
  /** Current playback state */
  playbackState: PlaybackState;
  /** Currently loaded job, or null if nothing is loaded */
  currentJob: DubbingJob | null;
  /** Current playback position in seconds */
  currentTime: number;
  /** Total duration in seconds (0 if unknown) */
  duration: number;
  /** Buffered end time in seconds */
  buffered: number;
  /** Current playback speed */
  speed: PlaybackSpeed;
  /** Volume 0-1 */
  volume: number;
  /** Whether audio is muted */
  isMuted: boolean;
  /** Error message if playbackState === "error" */
  errorMessage: string | null;
}

// ---------------------------------------------------------------------------
// Player actions (dispatched by consumers)
// ---------------------------------------------------------------------------

export interface AudioPlayerActions {
  /** Load and play a dubbing job's audio */
  play: (job: DubbingJob) => void;
  /** Resume playback */
  resume: () => void;
  /** Pause playback */
  pause: () => void;
  /** Toggle play/pause */
  togglePlayPause: () => void;
  /** Seek to a specific time in seconds */
  seek: (time: number) => void;
  /** Skip forward by N seconds (default 15) */
  skipForward: (seconds?: number) => void;
  /** Skip backward by N seconds (default 15) */
  skipBackward: (seconds?: number) => void;
  /** Set playback speed */
  setSpeed: (speed: PlaybackSpeed) => void;
  /** Set volume (0-1) */
  setVolume: (volume: number) => void;
  /** Toggle mute */
  toggleMute: () => void;
  /** Stop playback and unload */
  stop: () => void;
  /** Play the next episode in the queue */
  playNext: () => void;
  /** Play the previous episode in the queue */
  playPrevious: () => void;
}

// ---------------------------------------------------------------------------
// Player view state (mini ↔ fullscreen transition)
// ---------------------------------------------------------------------------

export type { PlayerViewState } from "@/hooks/use-player-view";

// ---------------------------------------------------------------------------
// Combined context value
// ---------------------------------------------------------------------------

export interface AudioPlayerContextValue
  extends AudioPlayerState,
    AudioPlayerActions {
  /** Reference to the underlying HTMLAudioElement */
  audioRef: React.RefObject<HTMLAudioElement | null>;
}
