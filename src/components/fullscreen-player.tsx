"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type TouchEvent,
} from "react";
import { motion } from "framer-motion";
import { useAudioPlayerContext } from "@/contexts/audio-player-context";
import type { PlaybackSpeed } from "@/types/audio-player";
import { PLAYBACK_SPEEDS } from "@/types/audio-player";
import SpeedSelector from "@/components/speed-selector";
import type { SpeakerVoiceMapping, TranscriptSegment } from "@/types/dubbing";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatTime(seconds: number): string {
  if (!seconds || !isFinite(seconds)) return "0:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** Speaker color palette — each speaker gets a distinct vivid color */
const SPEAKER_COLORS = [
  { bg: "var(--neo-pink)", label: "Pink", hex: "#FF6B9D" },
  { bg: "var(--neo-blue)", label: "Blue", hex: "#56C1FF" },
  { bg: "var(--neo-green)", label: "Green", hex: "#7CFF6B" },
  { bg: "var(--neo-orange)", label: "Orange", hex: "#FF9F56" },
  { bg: "var(--neo-purple)", label: "Purple", hex: "#C56BFF" },
  { bg: "var(--neo-yellow)", label: "Yellow", hex: "#FFE156" },
  { bg: "var(--neo-red)", label: "Red", hex: "#FF5656" },
  { bg: "#56FFD4", label: "Teal", hex: "#56FFD4" },
];

function getSpeakerColor(index: number) {
  return SPEAKER_COLORS[index % SPEAKER_COLORS.length];
}

function getSpeakerDisplayName(_speakerId: string, index: number): string {
  return `Speaker ${index + 1}`;
}

function getGenderLabel(gender: "male" | "female" | "unknown"): string {
  switch (gender) {
    case "male": return "♂ Male";
    case "female": return "♀ Female";
    default: return "Voice";
  }
}

// ---------------------------------------------------------------------------
// Seek bar hook — supports click + drag
// ---------------------------------------------------------------------------

function useSeekBar(duration: number, seek: (time: number) => void) {
  const barRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragProgress, setDragProgress] = useState<number | null>(null);
  const [hoverProgress, setHoverProgress] = useState<number | null>(null);

  const getProgressFromEvent = useCallback((clientX: number) => {
    const bar = barRef.current;
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }, []);

  const handleMouseDown = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (duration <= 0) return;
      setIsDragging(true);
      const ratio = getProgressFromEvent(e.clientX);
      setDragProgress(ratio * 100);
    },
    [duration, getProgressFromEvent]
  );

  const handleTouchStart = useCallback(
    (e: TouchEvent<HTMLDivElement>) => {
      if (duration <= 0) return;
      setIsDragging(true);
      const touch = e.touches[0];
      const ratio = getProgressFromEvent(touch.clientX);
      setDragProgress(ratio * 100);
    },
    [duration, getProgressFromEvent]
  );

  const handleMouseMove = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (duration <= 0) return;
      const ratio = getProgressFromEvent(e.clientX);
      setHoverProgress(ratio * 100);
    },
    [duration, getProgressFromEvent]
  );

  const handleMouseLeave = useCallback(() => {
    setHoverProgress(null);
  }, []);

  useEffect(() => {
    if (!isDragging) return;

    const handleGlobalMouseMove = (e: globalThis.MouseEvent) => {
      const ratio = getProgressFromEvent(e.clientX);
      setDragProgress(ratio * 100);
    };

    const handleTouchMove = (e: globalThis.TouchEvent) => {
      const touch = e.touches[0];
      const ratio = getProgressFromEvent(touch.clientX);
      setDragProgress(ratio * 100);
    };

    const handleEnd = () => {
      if (dragProgress !== null) {
        seek((dragProgress / 100) * duration);
      }
      setIsDragging(false);
      setDragProgress(null);
    };

    window.addEventListener("mousemove", handleGlobalMouseMove);
    window.addEventListener("mouseup", handleEnd);
    window.addEventListener("touchmove", handleTouchMove);
    window.addEventListener("touchend", handleEnd);
    return () => {
      window.removeEventListener("mousemove", handleGlobalMouseMove);
      window.removeEventListener("mouseup", handleEnd);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleEnd);
    };
  }, [isDragging, dragProgress, duration, seek, getProgressFromEvent]);

  const handleClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (duration <= 0) return;
      const ratio = getProgressFromEvent(e.clientX);
      seek(ratio * duration);
    },
    [duration, seek, getProgressFromEvent]
  );

  return {
    barRef,
    isDragging,
    dragProgress,
    hoverProgress,
    handleMouseDown,
    handleTouchStart,
    handleMouseMove,
    handleMouseLeave,
    handleClick,
  };
}

// ---------------------------------------------------------------------------
// Active speaker detection
// ---------------------------------------------------------------------------

function useActiveSpeaker(
  transcript: TranscriptSegment[] | null | undefined,
  currentTime: number
): { speaker: string | null; segment: TranscriptSegment | null } {
  return useMemo(() => {
    if (!transcript || transcript.length === 0)
      return { speaker: null, segment: null };
    for (const seg of transcript) {
      if (currentTime >= seg.start && currentTime <= seg.end) {
        return { speaker: seg.speaker, segment: seg };
      }
    }
    return { speaker: null, segment: null };
  }, [transcript, currentTime]);
}

// ---------------------------------------------------------------------------
// Speaker stats computation
// ---------------------------------------------------------------------------

interface SpeakerInfo {
  id: string;
  name: string;
  gender: "male" | "female" | "unknown";
  color: { bg: string; label: string; hex: string };
  index: number;
  speakingTime: number; // total seconds of speaking
  speakingPercent: number; // % of total duration
  segmentCount: number;
}

function useSpeakerStats(
  voiceMapping: SpeakerVoiceMapping | null | undefined,
  transcript: TranscriptSegment[] | null | undefined,
  duration: number
): SpeakerInfo[] {
  return useMemo(() => {
    if (!voiceMapping) return [];
    const entries = Object.entries(voiceMapping);

    // Calculate speaking time from transcript
    const speakingTimeMap: Record<string, { time: number; count: number }> = {};
    if (transcript) {
      for (const seg of transcript) {
        if (!speakingTimeMap[seg.speaker]) {
          speakingTimeMap[seg.speaker] = { time: 0, count: 0 };
        }
        speakingTimeMap[seg.speaker].time += seg.end - seg.start;
        speakingTimeMap[seg.speaker].count += 1;
      }
    }

    const totalDur = duration > 0 ? duration : 1;

    return entries.map(([id, info], index) => {
      const stats = speakingTimeMap[id] || { time: 0, count: 0 };
      return {
        id,
        name: getSpeakerDisplayName(id, index),
        gender: info.gender,
        color: getSpeakerColor(index),
        index,
        speakingTime: stats.time,
        speakingPercent: Math.round((stats.time / totalDur) * 100),
        segmentCount: stats.count,
      };
    });
  }, [voiceMapping, transcript, duration]);
}

// ---------------------------------------------------------------------------
// Speaker segment map for seek bar coloring
// ---------------------------------------------------------------------------

interface SpeakerSegmentBar {
  startPercent: number;
  widthPercent: number;
  color: string;
  speakerId: string;
}

function useSpeakerSegmentBars(
  transcript: TranscriptSegment[] | null | undefined,
  voiceMapping: SpeakerVoiceMapping | null | undefined,
  duration: number
): SpeakerSegmentBar[] {
  return useMemo(() => {
    if (!transcript || !voiceMapping || duration <= 0) return [];
    const speakerIds = Object.keys(voiceMapping);

    return transcript.map((seg) => {
      const speakerIndex = speakerIds.indexOf(seg.speaker);
      const color =
        speakerIndex >= 0
          ? getSpeakerColor(speakerIndex).hex
          : "#999";
      return {
        startPercent: (seg.start / duration) * 100,
        widthPercent: ((seg.end - seg.start) / duration) * 100,
        color,
        speakerId: seg.speaker,
      };
    });
  }, [transcript, voiceMapping, duration]);
}

// ---------------------------------------------------------------------------
// Tab type for the main content area
// ---------------------------------------------------------------------------

type PlayerTab = "artwork" | "transcript";

// ---------------------------------------------------------------------------
// Fullscreen Player
// ---------------------------------------------------------------------------

interface FullscreenPlayerProps {
  /** Called when the user closes the fullscreen view */
  onClose: () => void;
  /** Whether the player is expanding from mini → fullscreen */
  isExpanding?: boolean;
  /** Whether the player is collapsing from fullscreen → mini */
  isCollapsing?: boolean;
  /** Swipe-down progress 0–1 for gesture-driven dismiss */
  swipeProgress?: number;
  /** Called with updated swipe progress as user drags */
  onSwipeProgress?: (p: number) => void;
  /** Called when swipe gesture ends to decide collapse or snap back */
  onSwipeCommit?: () => void;
  /** The bounding rect of the mini player bar — used for origin-based expand/collapse */
  tapOrigin?: DOMRect | null;
  /** Animation progress 0→1 for expand, 1→0 for collapse */
  animationProgress?: number;
}

export default function FullscreenPlayer({
  onClose,
  isExpanding = false,
  isCollapsing = false,
  swipeProgress = 0,
  onSwipeProgress,
  onSwipeCommit,
  tapOrigin,
  animationProgress = 1,
}: FullscreenPlayerProps) {
  const {
    playbackState,
    currentJob,
    currentTime,
    duration,
    buffered,
    speed,
    volume,
    isMuted,
    togglePlayPause,
    seek,
    skipForward,
    skipBackward,
    setSpeed,
    setVolume,
    toggleMute,
    playNext,
    playPrevious,
  } = useAudioPlayerContext();

  const [showVolumeSlider, setShowVolumeSlider] = useState(false);
  const [activeTab, setActiveTab] = useState<PlayerTab>("artwork");

  const seekBar = useSeekBar(duration, seek);

  const transcript =
    currentJob?.transcript_translated ?? currentJob?.transcript_original;

  const { speaker: activeSpeaker, segment: activeSegment } = useActiveSpeaker(
    transcript,
    currentTime
  );

  const speakers = useSpeakerStats(
    currentJob?.speaker_voice_mapping,
    transcript,
    duration
  );

  const speakerSegmentBars = useSpeakerSegmentBars(
    transcript,
    currentJob?.speaker_voice_mapping,
    duration
  );

  // Current transcript text
  const currentTranscriptText = activeSegment?.text ?? null;

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  // ── Global keyboard shortcuts when fullscreen player is mounted ──────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;

      switch (e.key) {
        case " ":
          e.preventDefault();
          togglePlayPause();
          break;
        case "Escape":
          e.preventDefault();
          handleClose();
          break;
        case "ArrowLeft":
          if (!e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            skipBackward(e.shiftKey ? 30 : 15);
          }
          break;
        case "ArrowRight":
          if (!e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            skipForward(e.shiftKey ? 30 : 15);
          }
          break;
        case "ArrowUp":
          e.preventDefault();
          setVolume(Math.min(1, volume + 0.05));
          break;
        case "ArrowDown":
          e.preventDefault();
          setVolume(Math.max(0, volume - 0.05));
          break;
        case "m":
        case "M":
          e.preventDefault();
          toggleMute();
          break;
        case "t":
        case "T":
          e.preventDefault();
          setActiveTab((t) => (t === "artwork" ? "transcript" : "artwork"));
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    togglePlayPause,
    handleClose,
    skipBackward,
    skipForward,
    setVolume,
    volume,
    toggleMute,
  ]);

  // Don't render when no content (parent controls mount/unmount via AnimatePresence)
  if (!currentJob) return null;

  const displayProgress =
    seekBar.isDragging && seekBar.dragProgress !== null
      ? seekBar.dragProgress
      : duration > 0
        ? (currentTime / duration) * 100
        : 0;
  const bufferedPercent = duration > 0 ? (buffered / duration) * 100 : 0;
  const dragTime =
    seekBar.dragProgress !== null
      ? (seekBar.dragProgress / 100) * duration
      : null;
  const hoverTime =
    seekBar.hoverProgress !== null
      ? (seekBar.hoverProgress / 100) * duration
      : null;
  const isPlaying = playbackState === "playing";
  const isLoading = playbackState === "loading";
  const isError = playbackState === "error";
  const title = currentJob.title || "Untitled Episode";
  const thumbnailUrl = currentJob.thumbnail_url;
  const speakerCount = currentJob.speaker_count ?? speakers.length;
  const hasTranscript = transcript && transcript.length > 0;

  // Swipe-to-dismiss handler for touch devices with velocity tracking
  const swipeTouchStart = useRef<{ y: number; time: number } | null>(null);
  const swipeVelocity = useRef<number>(0);
  const lastTouchY = useRef<number>(0);
  const lastTouchTime = useRef<number>(0);

  const handleSwipeTouchStart = useCallback((e: React.TouchEvent) => {
    const y = e.touches[0].clientY;
    const time = Date.now();
    swipeTouchStart.current = { y, time };
    lastTouchY.current = y;
    lastTouchTime.current = time;
    swipeVelocity.current = 0;
  }, []);

  const handleSwipeTouchMove = useCallback((e: React.TouchEvent) => {
    if (swipeTouchStart.current === null) return;
    const y = e.touches[0].clientY;
    const now = Date.now();
    const delta = y - swipeTouchStart.current.y;

    // Track velocity (px/ms)
    const dt = now - lastTouchTime.current;
    if (dt > 0) {
      swipeVelocity.current = (y - lastTouchY.current) / dt;
    }
    lastTouchY.current = y;
    lastTouchTime.current = now;

    if (delta > 0 && onSwipeProgress) {
      // Use a slightly larger denominator for a more natural feel
      onSwipeProgress(Math.min(1, delta / 350));
    }
  }, [onSwipeProgress]);

  const handleSwipeTouchEnd = useCallback(() => {
    const velocity = swipeVelocity.current;
    swipeTouchStart.current = null;

    // Fast swipe (velocity > 0.5 px/ms) or > 30% progress = dismiss
    if (onSwipeCommit) {
      if (velocity > 0.5 && swipeProgress > 0.1) {
        // Fast swipe — force collapse via onClose
        onClose();
      } else {
        onSwipeCommit();
      }
    }
  }, [onSwipeCommit, onClose, swipeProgress]);

  // Compute the border-radius for the expanding/collapsing animation
  const isAnimating = isExpanding || isCollapsing;

  // ── Origin-based initial transform ──────────────────────────────────
  // When tapOrigin is available, compute an initial transform that places
  // the fullscreen overlay at the mini player bar's position/size, then
  // animate to full screen. This creates a natural shared-element feel.
  const windowH = typeof window !== "undefined" ? window.innerHeight : 900;
  const windowW = typeof window !== "undefined" ? window.innerWidth : 400;

  // Initial values when expanding from tap origin
  const hasOrigin = !!tapOrigin;
  const originY = hasOrigin ? tapOrigin!.top : windowH;
  const originScaleX = hasOrigin ? Math.max(0.3, tapOrigin!.width / windowW) : 1;
  const originScaleY = hasOrigin ? Math.max(0.05, tapOrigin!.height / windowH) : 0.1;

  // During expand/collapse animation, interpolate border radius
  const animRadius = isAnimating
    ? `${Math.round(16 * (1 - (isExpanding ? animationProgress : 1 - animationProgress)))}px`
    : swipeProgress > 0
      ? "16px"
      : "0px";

  return (
    <motion.div
      className="fixed inset-0 z-[100] flex flex-col bg-[var(--color-background)] will-change-transform"
      role="dialog"
      aria-label="Fullscreen player"
      style={{ transformOrigin: hasOrigin ? `${tapOrigin!.left + tapOrigin!.width / 2}px ${tapOrigin!.top + tapOrigin!.height / 2}px` : "center bottom" }}
      initial={
        hasOrigin
          ? {
              y: originY,
              scaleX: originScaleX,
              scaleY: originScaleY,
              opacity: 0.6,
              borderRadius: "16px",
            }
          : { y: "100%", borderRadius: "16px" }
      }
      animate={{
        y: swipeProgress > 0 ? `${swipeProgress * 100}%` : 0,
        scaleX: swipeProgress > 0 ? 1 - swipeProgress * 0.05 : 1,
        scaleY: swipeProgress > 0 ? 1 - swipeProgress * 0.05 : 1,
        opacity: swipeProgress > 0 ? 1 - swipeProgress * 0.4 : 1,
        borderRadius: animRadius,
      }}
      exit={
        hasOrigin
          ? {
              y: originY,
              scaleX: originScaleX,
              scaleY: originScaleY,
              opacity: 0,
              borderRadius: "16px",
              transition: {
                type: "spring",
                stiffness: 400,
                damping: 36,
                mass: 0.6,
              },
            }
          : {
              y: "100%",
              borderRadius: "16px",
              transition: {
                type: "spring",
                stiffness: 350,
                damping: 32,
              },
            }
      }
      transition={{
        type: "spring",
        stiffness: swipeProgress > 0 ? 800 : 420,
        damping: swipeProgress > 0 ? 40 : 36,
        mass: swipeProgress > 0 ? 0.1 : 0.7,
        borderRadius: { duration: 0.15 },
        opacity: { duration: 0.2, ease: "easeOut" },
      }}
      onTouchStart={handleSwipeTouchStart}
      onTouchMove={handleSwipeTouchMove}
      onTouchEnd={handleSwipeTouchEnd}
    >
      {/* ── Swipe handle indicator (touch) ──────────────────────────────── */}
      <div className="flex justify-center pt-2 pb-0 bg-gradient-to-r from-[var(--neo-purple)] to-[var(--neo-pink)]">
        <div
          className="w-10 h-1.5 rounded-full bg-black/25 cursor-grab active:cursor-grabbing"
          aria-hidden="true"
        />
      </div>

      {/* ── Top bar ─────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between px-5 py-2.5 border-b-3 border-black bg-gradient-to-r from-[var(--neo-purple)] to-[var(--neo-pink)] shadow-[0_4px_0px_0px_rgba(0,0,0,1)] animate-player-topbar-enter">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-black text-black uppercase tracking-tight">
            Now Playing
          </h2>
          {speakerCount > 0 && (
            <span className="text-xs font-bold bg-white/80 border-2 border-black rounded-md px-2 py-0.5">
              {speakerCount} voice{speakerCount !== 1 ? "s" : ""}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Tab switcher */}
          {hasTranscript && (
            <div className="flex border-2 border-black rounded-lg overflow-hidden shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
              <button
                type="button"
                onClick={() => setActiveTab("artwork")}
                aria-label="Show artwork view"
                className={`px-3 py-1.5 text-xs font-black uppercase transition-colors ${
                  activeTab === "artwork"
                    ? "bg-white text-black"
                    : "bg-black/20 text-black/60 hover:bg-black/10"
                }`}
              >
                Info
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("transcript")}
                aria-label="Show transcript view"
                className={`px-3 py-1.5 text-xs font-black uppercase border-l-2 border-black transition-colors ${
                  activeTab === "transcript"
                    ? "bg-white text-black"
                    : "bg-black/20 text-black/60 hover:bg-black/10"
                }`}
              >
                Script
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close fullscreen player"
            className="w-10 h-10 flex items-center justify-center rounded-lg border-2 border-black bg-white font-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:bg-gray-100 active:translate-y-0.5 active:translate-x-0.5 active:shadow-none transition-all"
          >
            <ChevronDownIcon />
          </button>
        </div>
      </div>

      {/* ── Main scrollable content ──────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto flex flex-col items-center px-5 py-6 gap-5 animate-player-content-enter">
        {activeTab === "artwork" ? (
          <ArtworkView
            title={title}
            thumbnailUrl={thumbnailUrl}
            isPlaying={isPlaying}
            isError={isError}
            currentJob={currentJob}
            speakers={speakers}
            activeSpeaker={activeSpeaker}
            currentTranscriptText={currentTranscriptText}
          />
        ) : (
          <TranscriptView
            transcript={transcript}
            speakers={speakers}
            voiceMapping={currentJob.speaker_voice_mapping}
            currentTime={currentTime}
            activeSpeaker={activeSpeaker}
            onSeek={seek}
          />
        )}
      </div>

      {/* ── Bottom controls ──────────────────────────────────────────── */}
      <div className="px-5 pb-8 pt-4 border-t-3 border-black bg-white shadow-[0_-4px_0px_0px_rgba(0,0,0,1)] animate-player-controls-enter">
        {/* Seek bar */}
        <div className="max-w-sm mx-auto w-full mb-5">
          <div className="relative">
            {/* Hover time tooltip */}
            {(seekBar.hoverProgress !== null || seekBar.isDragging) &&
              duration > 0 && (
                <div
                  className="absolute -top-9 -translate-x-1/2 bg-black text-white text-[10px] font-black px-2 py-1 rounded-md border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,0.3)] pointer-events-none z-10 tabular-nums whitespace-nowrap"
                  style={{
                    left: `${seekBar.isDragging && seekBar.dragProgress !== null ? seekBar.dragProgress : (seekBar.hoverProgress ?? 0)}%`,
                  }}
                >
                  {formatTime(
                    seekBar.isDragging && dragTime !== null
                      ? dragTime
                      : (hoverTime ?? 0)
                  )}
                  <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-black rotate-45" />
                </div>
              )}

            <div
              ref={seekBar.barRef}
              role="slider"
              aria-valuenow={Math.round(displayProgress)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Seek through track"
              tabIndex={0}
              className={`
                relative cursor-pointer group rounded-full overflow-hidden border-2 border-black
                transition-all select-none
                ${seekBar.isDragging ? "h-5" : "h-4 hover:h-5"}
              `}
              style={{ backgroundColor: "rgba(0,0,0,0.06)" }}
              onMouseDown={seekBar.handleMouseDown}
              onTouchStart={seekBar.handleTouchStart}
              onMouseMove={seekBar.handleMouseMove}
              onMouseLeave={seekBar.handleMouseLeave}
              onClick={seekBar.isDragging ? undefined : seekBar.handleClick}
              onKeyDown={(e) => {
                const step = 5;
                const bigStep = 30;
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  seek(Math.min(duration, currentTime + step));
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  seek(Math.max(0, currentTime - step));
                } else if (
                  e.key === "ArrowUp" ||
                  e.key === "PageUp"
                ) {
                  e.preventDefault();
                  seek(Math.min(duration, currentTime + bigStep));
                } else if (
                  e.key === "ArrowDown" ||
                  e.key === "PageDown"
                ) {
                  e.preventDefault();
                  seek(Math.max(0, currentTime - bigStep));
                } else if (e.key === "Home") {
                  e.preventDefault();
                  seek(0);
                } else if (e.key === "End") {
                  e.preventDefault();
                  seek(duration);
                }
              }}
            >
              {/* Speaker segment colored bands */}
              {speakerSegmentBars.map((seg, i) => (
                <div
                  key={i}
                  className="absolute inset-y-0 opacity-30"
                  style={{
                    left: `${seg.startPercent}%`,
                    width: `${seg.widthPercent}%`,
                    backgroundColor: seg.color,
                  }}
                />
              ))}
              {/* Buffered */}
              <div
                className="absolute inset-y-0 left-0 bg-black/10 rounded-full transition-[width] duration-300"
                style={{ width: `${bufferedPercent}%` }}
              />
              {/* Hover preview area */}
              {seekBar.hoverProgress !== null && !seekBar.isDragging && (
                <div
                  className="absolute inset-y-0 left-0 bg-[var(--neo-pink)]/20 rounded-full pointer-events-none"
                  style={{ width: `${seekBar.hoverProgress}%` }}
                />
              )}
              {/* Played */}
              <div
                className="absolute inset-y-0 left-0 bg-[var(--neo-pink)] rounded-full"
                style={{
                  width: `${displayProgress}%`,
                  transition: seekBar.isDragging
                    ? "none"
                    : "width 0.15s ease",
                }}
              />
              {/* Loading shimmer when buffering */}
              {isLoading && (
                <div
                  className="absolute inset-y-0 left-0 rounded-full opacity-50"
                  style={{
                    width: `${displayProgress}%`,
                    background:
                      "linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent)",
                    backgroundSize: "200% 100%",
                    animation: "shimmer 1.5s infinite",
                  }}
                />
              )}
              {/* Thumb */}
              <div
                className={`
                  absolute top-1/2 -translate-y-1/2 w-5 h-5 rounded-full
                  bg-[var(--neo-pink)] border-2 border-black
                  shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]
                  pointer-events-none transition-opacity
                  ${seekBar.isDragging ? "opacity-100 scale-110" : "opacity-0 group-hover:opacity-100"}
                `}
                style={{ left: `calc(${displayProgress}% - 10px)` }}
              />
            </div>
          </div>

          {/* Time labels */}
          <div className="flex justify-between mt-1.5">
            <span className="text-xs font-bold text-black/60 tabular-nums">
              {dragTime !== null
                ? formatTime(dragTime)
                : formatTime(currentTime)}
            </span>
            <span className="text-xs font-bold text-black/40 tabular-nums">
              {duration > 0 ? formatTime(duration) : "--:--"}
            </span>
            <span className="text-xs font-bold text-black/60 tabular-nums">
              {duration > 0
                ? `-${formatTime(duration - currentTime)}`
                : "--:--"}
            </span>
          </div>
        </div>

        {/* Main controls row */}
        <div className="max-w-sm mx-auto w-full flex items-center justify-center gap-3">
          {/* Previous */}
          <ControlButton
            onClick={playPrevious}
            label="Previous episode"
            size="sm"
          >
            <PreviousIcon />
          </ControlButton>

          {/* Skip backward 15s */}
          <ControlButton
            onClick={() => skipBackward(15)}
            label="Skip back 15 seconds"
            size="md"
          >
            <SkipBackIcon />
            <span className="absolute -bottom-0.5 text-[8px] font-black text-black/60">
              15
            </span>
          </ControlButton>

          {/* Play/Pause — large accent button with loading ring */}
          <div className="relative">
            {isLoading && (
              <div className="absolute -inset-1.5 rounded-2xl border-3 border-dashed border-[var(--neo-pink)] animate-spin-slow pointer-events-none" />
            )}
            <ControlButton
              onClick={togglePlayPause}
              label={isPlaying ? "Pause (Space)" : "Play (Space)"}
              size="lg"
              accent
            >
              {isLoading ? (
                <LoadingSpinner size={28} />
              ) : isPlaying ? (
                <PauseIcon size={28} />
              ) : (
                <PlayIcon size={28} />
              )}
            </ControlButton>
          </div>

          {/* Skip forward 15s */}
          <ControlButton
            onClick={() => skipForward(15)}
            label="Skip forward 15 seconds"
            size="md"
          >
            <SkipForwardIcon />
            <span className="absolute -bottom-0.5 text-[8px] font-black text-black/60">
              15
            </span>
          </ControlButton>

          {/* Next */}
          <ControlButton
            onClick={playNext}
            label="Next episode"
            size="sm"
          >
            <NextIcon />
          </ControlButton>
        </div>

        {/* Secondary controls: Speed + Volume */}
        <div className="max-w-sm mx-auto w-full flex items-center justify-center gap-3 mt-4">
          <SpeedSelector
            speed={speed}
            onSpeedChange={setSpeed}
            variant="full"
          />
          <VolumeControl
            volume={volume}
            isMuted={isMuted}
            showSlider={showVolumeSlider}
            onToggleSlider={() => setShowVolumeSlider((v) => !v)}
            onDismissSlider={() => setShowVolumeSlider(false)}
            onToggleMute={toggleMute}
            onVolumeChange={(val) => {
              setVolume(val);
              if (isMuted && val > 0) toggleMute();
            }}
          />
        </div>
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Artwork View — track info, artwork, speaker cards
// ---------------------------------------------------------------------------

interface ArtworkViewProps {
  title: string;
  thumbnailUrl: string | null;
  isPlaying: boolean;
  isError: boolean;
  currentJob: NonNullable<ReturnType<typeof useAudioPlayerContext>["currentJob"]>;
  speakers: SpeakerInfo[];
  activeSpeaker: string | null;
  currentTranscriptText: string | null;
}

function ArtworkView({
  title,
  thumbnailUrl,
  isPlaying,
  isError,
  currentJob,
  speakers,
  activeSpeaker,
  currentTranscriptText,
}: ArtworkViewProps) {
  return (
    <>
      {/* Artwork with animated border glow */}
      <div className="relative w-full max-w-xs">
        {isPlaying && (
          <div className="absolute -inset-2 rounded-2xl bg-gradient-to-br from-[var(--neo-pink)] via-[var(--neo-purple)] to-[var(--neo-blue)] opacity-40 blur-lg animate-pulse-slow" />
        )}
        <div className="relative w-full aspect-video rounded-xl border-3 border-black shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] overflow-hidden bg-[var(--neo-blue)]">
          {thumbnailUrl ? (
            <img
              src={thumbnailUrl}
              alt={title}
              className="w-full h-full object-cover"
              draggable={false}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[var(--neo-pink)] to-[var(--neo-purple)]">
              <MusicNoteIcon />
            </div>
          )}
          {/* Playing indicator overlay */}
          {isPlaying && (
            <div className="absolute bottom-2 right-2 flex items-center gap-1 bg-black/70 rounded-md px-2 py-1">
              <div className="flex items-end gap-0.5 h-3">
                <div className="w-1 bg-[var(--neo-green)] rounded-full animate-equalizer-1" />
                <div className="w-1 bg-[var(--neo-green)] rounded-full animate-equalizer-2" />
                <div className="w-1 bg-[var(--neo-green)] rounded-full animate-equalizer-3" />
              </div>
              <span className="text-[10px] font-bold text-white ml-1">
                LIVE
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Episode info */}
      <div className="w-full max-w-sm text-center">
        <h3 className="text-lg font-black text-black leading-tight mb-2 line-clamp-3">
          {title}
        </h3>
        <div className="flex items-center justify-center gap-2 flex-wrap">
          <span className="inline-block bg-[var(--neo-green)] border-2 border-black rounded-md px-3 py-0.5 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] text-xs font-bold text-black uppercase">
            Korean Dub
          </span>
          {currentJob.duration_seconds && (
            <span className="inline-block bg-[var(--neo-blue)] border-2 border-black rounded-md px-3 py-0.5 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] text-xs font-bold text-black uppercase">
              {formatTime(currentJob.duration_seconds)}
            </span>
          )}
        </div>
        {isError && (
          <p className="mt-2 text-sm font-bold text-[var(--neo-red)]">
            Playback error — try reloading
          </p>
        )}
      </div>

      {/* ── Speaker / Voice Indicators — enhanced cards ──────────────── */}
      {speakers.length > 0 && (
        <div className="w-full max-w-sm">
          <div className="bg-white border-3 border-black rounded-xl p-4 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
            <h4 className="text-xs font-black text-black uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <SpeakerWaveIcon />
              Speakers &amp; Voices
            </h4>
            <div className="grid gap-2">
              {speakers.map((speaker) => {
                const isActive = activeSpeaker === speaker.id;
                return (
                  <div
                    key={speaker.id}
                    className={`
                      flex items-center gap-3 px-3 py-2.5 rounded-lg border-2 border-black
                      transition-all duration-200
                      ${
                        isActive
                          ? "shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] scale-[1.02] ring-2 ring-black"
                          : "shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] opacity-60"
                      }
                    `}
                    style={{ backgroundColor: speaker.color.bg }}
                  >
                    {/* Speaker avatar circle */}
                    <div
                      className={`
                        w-8 h-8 rounded-full border-2 border-black flex items-center justify-center
                        bg-white/60 font-black text-sm flex-shrink-0
                        ${isActive ? "ring-2 ring-white" : ""}
                      `}
                    >
                      {speaker.index + 1}
                    </div>

                    {/* Speaker details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-black text-black truncate">
                          {speaker.name}
                        </span>
                        {isActive && (
                          <span className="flex items-end gap-px h-3 ml-0.5">
                            <span className="w-0.5 bg-black rounded-full animate-equalizer-1" />
                            <span className="w-0.5 bg-black rounded-full animate-equalizer-2" />
                            <span className="w-0.5 bg-black rounded-full animate-equalizer-3" />
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[10px] font-bold text-black/70">
                          {getGenderLabel(speaker.gender)}
                        </span>
                        {speaker.speakingPercent > 0 && (
                          <>
                            <span className="text-[10px] text-black/40">
                              •
                            </span>
                            <span className="text-[10px] font-bold text-black/70">
                              {speaker.speakingPercent}% speaking
                            </span>
                          </>
                        )}
                        {speaker.segmentCount > 0 && (
                          <>
                            <span className="text-[10px] text-black/40">
                              •
                            </span>
                            <span className="text-[10px] font-bold text-black/70">
                              {speaker.segmentCount} seg
                              {speaker.segmentCount !== 1 ? "s" : ""}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Speaking time bar */}
                    {speaker.speakingPercent > 0 && (
                      <div className="w-12 h-2 rounded-full border border-black/40 overflow-hidden bg-white/40 flex-shrink-0">
                        <div
                          className="h-full rounded-full bg-black/40"
                          style={{ width: `${speaker.speakingPercent}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ── Live transcript text ─────────────────────────────────────── */}
      {currentTranscriptText && (
        <div className="w-full max-w-sm">
          <div className="bg-black/5 border-2 border-black/20 rounded-lg px-4 py-3 text-center transition-all duration-300">
            {activeSpeaker && speakers.length > 0 && (
              <ActiveSpeakerLabel
                activeSpeaker={activeSpeaker}
                speakers={speakers}
              />
            )}
            <p className="text-sm font-bold text-black/80 leading-relaxed">
              {currentTranscriptText}
            </p>
          </div>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Active speaker label (small colored badge above transcript)
// ---------------------------------------------------------------------------

function ActiveSpeakerLabel({
  activeSpeaker,
  speakers,
}: {
  activeSpeaker: string;
  speakers: SpeakerInfo[];
}) {
  const speaker = speakers.find((s) => s.id === activeSpeaker);
  if (!speaker) return null;
  return (
    <div className="flex items-center justify-center gap-1.5 mb-1.5">
      <div
        className="w-2.5 h-2.5 rounded-full border border-black/40"
        style={{ backgroundColor: speaker.color.hex }}
      />
      <span className="text-[10px] font-black text-black/50 uppercase tracking-wider">
        {speaker.name}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Transcript View — scrollable list of all segments with auto-scroll
// ---------------------------------------------------------------------------

interface TranscriptViewProps {
  transcript: TranscriptSegment[] | null | undefined;
  speakers: SpeakerInfo[];
  voiceMapping: SpeakerVoiceMapping | null | undefined;
  currentTime: number;
  activeSpeaker: string | null;
  onSeek: (time: number) => void;
}

function TranscriptView({
  transcript,
  speakers,
  voiceMapping,
  currentTime,
  activeSpeaker,
  onSeek,
}: TranscriptViewProps) {
  const activeSegmentRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  const speakerIds = useMemo(
    () => (voiceMapping ? Object.keys(voiceMapping) : []),
    [voiceMapping]
  );

  // Find active segment index
  const activeSegmentIndex = useMemo(() => {
    if (!transcript) return -1;
    return transcript.findIndex(
      (seg) => currentTime >= seg.start && currentTime <= seg.end
    );
  }, [transcript, currentTime]);

  // Auto-scroll to active segment
  useEffect(() => {
    if (!autoScroll || !activeSegmentRef.current) return;
    activeSegmentRef.current.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [activeSegmentIndex, autoScroll]);

  // Detect user scrolling to pause auto-scroll
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    let timeout: ReturnType<typeof setTimeout>;
    const handler = () => {
      setAutoScroll(false);
      clearTimeout(timeout);
      timeout = setTimeout(() => setAutoScroll(true), 5000);
    };
    container.addEventListener("scroll", handler, { passive: true });
    return () => {
      container.removeEventListener("scroll", handler);
      clearTimeout(timeout);
    };
  }, []);

  if (!transcript || transcript.length === 0) {
    return (
      <div className="w-full max-w-md text-center py-12">
        <div className="bg-white border-3 border-black rounded-xl p-6 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
          <TranscriptIcon />
          <p className="text-sm font-bold text-black/50 mt-3">
            No transcript available for this episode
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md flex flex-col gap-3">
      {/* Header with auto-scroll indicator */}
      <div className="flex items-center justify-between px-1">
        <h4 className="text-xs font-black text-black uppercase tracking-wider flex items-center gap-1.5">
          <TranscriptIcon />
          Transcript
          <span className="text-black/40 font-bold normal-case tracking-normal">
            ({transcript.length} segments)
          </span>
        </h4>
        <button
          type="button"
          onClick={() => {
            setAutoScroll(true);
            if (activeSegmentRef.current) {
              activeSegmentRef.current.scrollIntoView({
                behavior: "smooth",
                block: "center",
              });
            }
          }}
          className={`text-[10px] font-black uppercase px-2 py-1 rounded-md border-2 border-black transition-all ${
            autoScroll
              ? "bg-[var(--neo-green)] shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
              : "bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:bg-[var(--neo-yellow)]"
          }`}
        >
          {autoScroll ? "Following" : "Follow"}
        </button>
      </div>

      {/* Scrollable transcript segments */}
      <div
        ref={scrollContainerRef}
        className="bg-white border-3 border-black rounded-xl shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] overflow-hidden"
      >
        <div className="max-h-[50vh] overflow-y-auto px-1 py-2">
          {transcript.map((seg, i) => {
            const isActive = i === activeSegmentIndex;
            const isPast = currentTime > seg.end;
            const speakerIndex = speakerIds.indexOf(seg.speaker);
            const color =
              speakerIndex >= 0
                ? getSpeakerColor(speakerIndex)
                : { bg: "#ddd", label: "Unknown", hex: "#999" };
            const speakerInfo = speakers.find((s) => s.id === seg.speaker);

            return (
              <div
                key={`${seg.start}-${i}`}
                ref={isActive ? activeSegmentRef : null}
                onClick={() => onSeek(seg.start)}
                className={`
                  flex gap-2.5 px-3 py-2 mx-1 rounded-lg cursor-pointer transition-all duration-200
                  ${
                    isActive
                      ? "bg-black/5 ring-2 ring-black/20 scale-[1.01]"
                      : isPast
                        ? "opacity-50 hover:opacity-80"
                        : "hover:bg-black/3"
                  }
                `}
              >
                {/* Speaker color dot + time */}
                <div className="flex flex-col items-center gap-1 pt-0.5 flex-shrink-0 w-14">
                  <div
                    className={`w-3 h-3 rounded-full border-2 border-black/40 flex-shrink-0 ${isActive ? "ring-2 ring-black" : ""}`}
                    style={{ backgroundColor: color.hex }}
                  />
                  <span className="text-[10px] font-bold text-black/40 tabular-nums">
                    {formatTime(seg.start)}
                  </span>
                </div>

                {/* Text content */}
                <div className="flex-1 min-w-0">
                  <span
                    className="text-[10px] font-black uppercase tracking-wider"
                    style={{ color: color.hex }}
                  >
                    {speakerInfo?.name ?? `Speaker ${speakerIndex + 1}`}
                  </span>
                  <p
                    className={`text-sm leading-relaxed mt-0.5 ${
                      isActive
                        ? "font-bold text-black"
                        : "font-medium text-black/70"
                    }`}
                  >
                    {seg.text}
                  </p>
                </div>

                {/* Active indicator */}
                {isActive && (
                  <div className="flex items-center flex-shrink-0">
                    <div className="flex items-end gap-0.5 h-4">
                      <div
                        className="w-1 rounded-full animate-equalizer-1"
                        style={{ backgroundColor: color.hex }}
                      />
                      <div
                        className="w-1 rounded-full animate-equalizer-2"
                        style={{ backgroundColor: color.hex }}
                      />
                      <div
                        className="w-1 rounded-full animate-equalizer-3"
                        style={{ backgroundColor: color.hex }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// VolumeControl — mute toggle + inline slider with touch/click support
// ---------------------------------------------------------------------------

interface VolumeControlProps {
  volume: number;
  isMuted: boolean;
  showSlider: boolean;
  onToggleSlider: () => void;
  onDismissSlider: () => void;
  onToggleMute: () => void;
  onVolumeChange: (val: number) => void;
}

function VolumeControl({
  volume,
  isMuted,
  showSlider,
  onToggleSlider,
  onDismissSlider,
  onToggleMute,
  onVolumeChange,
}: VolumeControlProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sliderBarRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const displayVolume = isMuted ? 0 : volume;
  const percent = displayVolume * 100;

  // Click outside to dismiss slider
  useEffect(() => {
    if (!showSlider) return;
    const handler = (e: globalThis.MouseEvent | globalThis.TouchEvent) => {
      const target = e.target as Node;
      if (containerRef.current && !containerRef.current.contains(target)) {
        onDismissSlider();
      }
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("touchstart", handler);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("touchstart", handler);
    };
  }, [showSlider, onDismissSlider]);

  const getVolumeFromX = useCallback(
    (clientX: number) => {
      const bar = sliderBarRef.current;
      if (!bar) return volume;
      const rect = bar.getBoundingClientRect();
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    },
    [volume]
  );

  // Drag support for volume slider
  useEffect(() => {
    if (!isDragging) return;

    const handleMove = (e: globalThis.MouseEvent) => {
      onVolumeChange(getVolumeFromX(e.clientX));
    };
    const handleTouchMove = (e: globalThis.TouchEvent) => {
      onVolumeChange(getVolumeFromX(e.touches[0].clientX));
    };
    const handleEnd = () => setIsDragging(false);

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleEnd);
    window.addEventListener("touchmove", handleTouchMove);
    window.addEventListener("touchend", handleEnd);
    return () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleEnd);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleEnd);
    };
  }, [isDragging, getVolumeFromX, onVolumeChange]);

  return (
    <div ref={containerRef} className="relative flex items-center">
      <button
        type="button"
        onClick={() => onToggleSlider()}
        onDoubleClick={(e) => {
          e.preventDefault();
          onToggleMute();
        }}
        onMouseEnter={() => {
          if (!showSlider) onToggleSlider();
        }}
        aria-label={isMuted ? "Unmute" : "Mute"}
        className="w-10 h-10 flex items-center justify-center rounded-lg border-2 border-black bg-[var(--neo-blue)] font-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:bg-[#78d0ff] active:translate-y-0.5 active:translate-x-0.5 active:shadow-none transition-all"
      >
        {isMuted || volume === 0 ? (
          <VolumeMuteIcon />
        ) : volume < 0.5 ? (
          <VolumeLowIcon />
        ) : (
          <VolumeHighIcon />
        )}
      </button>

      {showSlider && (
        <div
          className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 bg-white border-2 border-black rounded-xl px-4 py-3 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] z-10 min-w-[140px]"
          onMouseLeave={() => {
            if (!isDragging) onDismissSlider();
          }}
        >
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={onToggleMute}
              className="text-xs font-black text-black/70 hover:text-black uppercase tracking-wide transition-colors"
            >
              {isMuted ? "Unmute" : "Mute"}
            </button>
            <span className="text-xs font-black text-black/50 tabular-nums">
              {Math.round(percent)}%
            </span>
          </div>

          <div
            ref={sliderBarRef}
            role="slider"
            aria-valuenow={Math.round(percent)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Volume"
            tabIndex={0}
            className="relative h-3 cursor-pointer bg-black/10 rounded-full overflow-visible border-2 border-black touch-none"
            onMouseDown={(e) => {
              setIsDragging(true);
              onVolumeChange(getVolumeFromX(e.clientX));
            }}
            onTouchStart={(e) => {
              setIsDragging(true);
              onVolumeChange(getVolumeFromX(e.touches[0].clientX));
            }}
            onKeyDown={(e) => {
              const step = 0.05;
              if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                e.preventDefault();
                onVolumeChange(Math.min(1, volume + step));
              } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                e.preventDefault();
                onVolumeChange(Math.max(0, volume - step));
              }
            }}
          >
            <div
              className="absolute inset-y-0 left-0 bg-[var(--neo-blue)] rounded-full"
              style={{
                width: `${percent}%`,
                transition: isDragging ? "none" : "width 0.1s",
              }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-[var(--neo-blue)] border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] pointer-events-none"
              style={{ left: `calc(${percent}% - 8px)` }}
            />
          </div>

          <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-white border-r-2 border-b-2 border-black rotate-45" />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Control Button
// ---------------------------------------------------------------------------

interface ControlButtonProps {
  onClick: () => void;
  label: string;
  children: React.ReactNode;
  accent?: boolean;
  size?: "sm" | "md" | "lg";
}

function ControlButton({
  onClick,
  label,
  children,
  accent = false,
  size = "md",
}: ControlButtonProps) {
  const sizeClasses = {
    sm: "w-10 h-10",
    md: "w-12 h-12",
    lg: "w-16 h-16",
  }[size];

  const shadowSize =
    size === "lg"
      ? "shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]"
      : "shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]";

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`
        ${sizeClasses}
        relative flex items-center justify-center rounded-xl
        border-2 border-black font-black
        transition-all active:translate-y-0.5 active:translate-x-0.5 active:shadow-none
        ${
          accent
            ? `bg-[var(--neo-pink)] ${shadowSize} hover:bg-[#ff5a8f]`
            : `bg-white ${shadowSize} hover:bg-gray-100`
        }
      `}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Icons (inline SVG — zero dependencies)
// ---------------------------------------------------------------------------

function ChevronDownIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
    </svg>
  );
}

function MusicNoteIcon() {
  return (
    <svg
      width="48"
      height="48"
      viewBox="0 0 24 24"
      fill="white"
      opacity={0.6}
    >
      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
    </svg>
  );
}

function PlayIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function PauseIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
    </svg>
  );
}

function SkipBackIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      <path d="M11 18V6l-8.5 6 8.5 6zm.5-6l8.5 6V6l-8.5 6z" />
    </svg>
  );
}

function SkipForwardIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      <path d="M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z" />
    </svg>
  );
}

function PreviousIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
    </svg>
  );
}

function NextIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
    </svg>
  );
}

function SpeakerWaveIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
    </svg>
  );
}

function TranscriptIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="currentColor"
      className="inline-block"
    >
      <path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zM6 20V4h7v5h5v11H6zm2-6h8v2H8v-2zm0-4h8v2H8v-2zm0 8h5v2H8v-2z" />
    </svg>
  );
}

function VolumeHighIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
    </svg>
  );
}

function VolumeLowIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M18.5 12c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 9v6h4l5 5V4L9 9H5z" />
    </svg>
  );
}

function VolumeMuteIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z" />
    </svg>
  );
}

function LoadingSpinner({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className="animate-spin"
    >
      <circle
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray="31.4 31.4"
      />
    </svg>
  );
}
