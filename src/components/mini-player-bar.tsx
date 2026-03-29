"use client";

import { useCallback, useRef, useState, forwardRef, type MouseEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useAudioPlayerContext } from "@/contexts/audio-player-context";
import { usePlayerViewContext } from "@/contexts/player-view-context";
import FullscreenPlayer from "@/components/fullscreen-player";
import SpeedSelector from "@/components/speed-selector";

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

// ---------------------------------------------------------------------------
// Mini Player Bar
// ---------------------------------------------------------------------------

export default function MiniPlayerBar() {
  const {
    playbackState,
    currentJob,
    currentTime,
    duration,
    buffered,
    speed,
    togglePlayPause,
    seek,
    skipForward,
    skipBackward,
    setSpeed,
    stop,
    playNext,
    playPrevious,
  } = useAudioPlayerContext();

  const progressBarRef = useRef<HTMLDivElement>(null);
  const miniBarRef = useRef<HTMLDivElement>(null);
  const playerView = usePlayerViewContext();
  const [ripple, setRipple] = useState<{ x: number; y: number } | null>(null);

  // Don't render if nothing is loaded
  if (playbackState === "idle" && !currentJob) return null;

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;
  const bufferedPercent = duration > 0 ? (buffered / duration) * 100 : 0;
  const isPlaying = playbackState === "playing";
  const isLoading = playbackState === "loading";
  const isError = playbackState === "error";
  const title = currentJob?.title || "Untitled Episode";
  const remaining = duration > 0 ? duration - currentTime : 0;

  const handleExpand = (e: React.MouseEvent) => {
    // Trigger a visual ripple at the tap point
    if (miniBarRef.current) {
      const rect = miniBarRef.current.getBoundingClientRect();
      setRipple({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      // Clear ripple after animation
      setTimeout(() => setRipple(null), 500);
    }

    // Capture the mini bar's rect as the animation origin
    if (miniBarRef.current) {
      playerView.setTapOrigin(miniBarRef.current.getBoundingClientRect());
    }
    playerView.expand();
  };

  // Mini bar should fade out and scale down when fullscreen is expanding,
  // creating a coordinated shared-element transition effect
  const miniBarOpacity =
    playerView.mode === "expanding"
      ? 1 - playerView.animationProgress * 1.5 // fade out quickly in first 67% of animation
      : playerView.mode === "collapsing"
        ? Math.min(1, playerView.animationProgress * 2) // fade in quickly at end
        : playerView.mode === "fullscreen"
          ? 0
          : 1;

  const miniBarScale =
    playerView.mode === "expanding"
      ? 1 - playerView.animationProgress * 0.05 // subtle scale down
      : playerView.mode === "collapsing"
        ? 0.95 + playerView.animationProgress * 0.05 // scale back up
        : 1;

  const miniBarPointerEvents =
    playerView.mode === "fullscreen" || playerView.mode === "expanding"
      ? "none"
      : "auto";

  return (
    <>
      {/* Backdrop overlay — dims behind fullscreen player */}
      <AnimatePresence>
        {playerView.showFullscreen && (
          <motion.div
            className="fixed inset-0 z-[90] bg-black"
            initial={{ opacity: 0 }}
            animate={{
              opacity:
                playerView.swipeProgress > 0
                  ? 0.5 * (1 - playerView.swipeProgress)
                  : 0.5,
            }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            onClick={playerView.collapse}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* Fullscreen player overlay with AnimatePresence for enter/exit */}
      <AnimatePresence>
        {playerView.showFullscreen && (
          <FullscreenPlayer
            onClose={playerView.collapse}
            isExpanding={playerView.mode === "expanding"}
            isCollapsing={playerView.mode === "collapsing"}
            swipeProgress={playerView.swipeProgress}
            onSwipeProgress={playerView.setSwipeProgress}
            onSwipeCommit={playerView.commitSwipe}
            tapOrigin={playerView.tapOrigin}
            animationProgress={playerView.animationProgress}
          />
        )}
      </AnimatePresence>

      {/* Mini player bar — slides up from bottom */}
      <motion.div
        ref={miniBarRef}
        className="fixed bottom-0 left-0 right-0 z-50"
        initial={{ y: 80 }}
        animate={{
          y: 0,
          opacity: Math.max(0, Math.min(1, miniBarOpacity)),
          scale: miniBarScale,
        }}
        exit={{ y: 80, opacity: 0 }}
        transition={{
          type: "spring",
          stiffness: 400,
          damping: 30,
          opacity: { duration: 0.15, ease: "easeOut" },
          scale: { duration: 0.2, ease: "easeOut" },
        }}
        style={{
          pointerEvents: miniBarPointerEvents,
          transformOrigin: "center bottom",
        }}
      >
        {/* Main bar */}
        <div className="border-t-3 border-black bg-[var(--neo-yellow)] shadow-[0_-4px_0px_0px_rgba(0,0,0,1)] relative overflow-hidden">
          {/* Tap ripple effect */}
          {ripple && (
            <span
              className="absolute rounded-full bg-[var(--neo-pink)]/30 animate-tap-ripple pointer-events-none z-10"
              style={{
                left: ripple.x - 10,
                top: ripple.y - 10,
                width: 20,
                height: 20,
              }}
            />
          )}
          {/* Clickable progress bar — above the controls */}
          <ProgressBar
            ref={progressBarRef}
            progress={progress}
            bufferedPercent={bufferedPercent}
            duration={duration}
            onSeek={seek}
          />

          {/* Controls row */}
          <div className="max-w-4xl mx-auto px-4 py-2.5 flex items-center gap-2 sm:gap-3">
            {/* Track info — clickable to expand fullscreen player */}
            <button
              type="button"
              onClick={handleExpand}
              className="flex-1 min-w-0 mr-1 text-left cursor-pointer group"
              aria-label="Open fullscreen player"
            >
              {/* Expand hint chevron */}
              <div className="flex items-center gap-1.5">
                <motion.span
                  className="text-black/30 flex-shrink-0"
                  animate={{ y: [0, -2, 0] }}
                  transition={{
                    repeat: Infinity,
                    duration: 2,
                    ease: "easeInOut",
                  }}
                  aria-hidden="true"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z" />
                  </svg>
                </motion.span>
                <p className="text-sm font-black text-black truncate leading-tight group-hover:text-[var(--neo-pink)] transition-colors">
                  {title}
                </p>
              </div>
              <p className="text-xs font-bold text-black/60 tabular-nums ml-[26px]">
                {formatTime(currentTime)}
                {duration > 0 && (
                  <span> / {formatTime(duration)}</span>
                )}
                {remaining > 0 && (
                  <span className="ml-1 text-black/40 hidden sm:inline">
                    (-{formatTime(remaining)})
                  </span>
                )}
                {isLoading && (
                  <span className="ml-2 inline-block animate-pulse">
                    Loading…
                  </span>
                )}
                {isError && (
                  <span className="ml-2 text-[var(--neo-red)]">Error</span>
                )}
              </p>
            </button>

            {/* Speed control — dropdown selector */}
            <SpeedSelector
              speed={speed}
              onSpeedChange={setSpeed}
              variant="mini"
            />

            {/* Previous episode */}
            <PlayerButton
              onClick={playPrevious}
              label="Previous episode"
              size="sm"
            >
              <PreviousIcon />
            </PlayerButton>

            {/* Skip backward */}
            <PlayerButton
              onClick={() => skipBackward(15)}
              label="Skip back 15 seconds"
              size="sm"
            >
              <SkipBackIcon />
            </PlayerButton>

            {/* Play / Pause */}
            <PlayerButton
              onClick={togglePlayPause}
              label={isPlaying ? "Pause" : "Play"}
              accent
            >
              {isLoading ? (
                <LoadingSpinner />
              ) : isPlaying ? (
                <PauseIcon />
              ) : (
                <PlayIcon />
              )}
            </PlayerButton>

            {/* Skip forward */}
            <PlayerButton
              onClick={() => skipForward(15)}
              label="Skip forward 15 seconds"
              size="sm"
            >
              <SkipForwardIcon />
            </PlayerButton>

            {/* Next episode */}
            <PlayerButton
              onClick={playNext}
              label="Next episode"
              size="sm"
            >
              <NextIcon />
            </PlayerButton>

            {/* Close / stop */}
            <PlayerButton
              onClick={stop}
              label="Close player"
              size="sm"
            >
              <CloseIcon />
            </PlayerButton>
          </div>
        </div>
      </motion.div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Progress Bar (seekable)
// ---------------------------------------------------------------------------

interface ProgressBarProps {
  progress: number;
  bufferedPercent: number;
  duration: number;
  onSeek: (time: number) => void;
}

const ProgressBar = forwardRef<HTMLDivElement, ProgressBarProps>(
  function ProgressBar({ progress, bufferedPercent, duration, onSeek }, ref) {
    const handleClick = useCallback(
      (e: MouseEvent<HTMLDivElement>) => {
        const bar = e.currentTarget as HTMLDivElement;
        const rect = bar.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        onSeek(ratio * duration);
      },
      [duration, onSeek]
    );

    return (
      <div
        ref={ref}
        role="slider"
        aria-valuenow={Math.round(progress)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Playback progress"
        tabIndex={0}
        className="relative h-2 cursor-pointer group bg-black/10 hover:h-3 transition-all"
        onClick={handleClick}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") onSeek(Math.min(duration, (progress / 100) * duration + 5));
          if (e.key === "ArrowLeft") onSeek(Math.max(0, (progress / 100) * duration - 5));
        }}
      >
        {/* Buffered */}
        <div
          className="absolute inset-y-0 left-0 bg-black/15 transition-[width] duration-300"
          style={{ width: `${bufferedPercent}%` }}
        />
        {/* Played */}
        <div
          className="absolute inset-y-0 left-0 bg-[var(--neo-pink)] transition-[width] duration-150"
          style={{ width: `${progress}%` }}
        />
        {/* Thumb indicator on hover */}
        <div
          className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-[var(--neo-pink)] border-2 border-black opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
          style={{ left: `calc(${progress}% - 7px)` }}
        />
      </div>
    );
  }
);

// ---------------------------------------------------------------------------
// Reusable player button
// ---------------------------------------------------------------------------

interface PlayerButtonProps {
  onClick: () => void;
  label: string;
  children: React.ReactNode;
  accent?: boolean;
  size?: "sm" | "md";
}

function PlayerButton({
  onClick,
  label,
  children,
  accent = false,
  size = "md",
}: PlayerButtonProps) {
  const sizeClasses =
    size === "sm"
      ? "w-8 h-8"
      : "w-10 h-10";

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`
        ${sizeClasses}
        flex items-center justify-center rounded-lg
        border-2 border-black font-black
        transition-all active:translate-y-0.5 active:shadow-none
        ${
          accent
            ? "bg-[var(--neo-pink)] shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:bg-[#ff5a8f]"
            : "bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:bg-gray-100"
        }
      `}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Icons (inline SVG for zero dependencies)
// ---------------------------------------------------------------------------

function PlayIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
    </svg>
  );
}

function SkipBackIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
    </svg>
  );
}

function SkipForwardIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
    </svg>
  );
}

function PreviousIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
    </svg>
  );
}

function NextIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
    </svg>
  );
}

function LoadingSpinner() {
  return (
    <svg
      width="18"
      height="18"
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
