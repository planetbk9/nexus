"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PLAYBACK_SPEEDS, type PlaybackSpeed } from "@/types/audio-player";

// ---------------------------------------------------------------------------
// Speed Selector — dropdown with selectable playback rates
// ---------------------------------------------------------------------------

/**
 * Required speeds per spec: 0.5x, 0.75x, 1x, 1.25x, 1.5x, 2x
 * PLAYBACK_SPEEDS also includes 1.75x which we keep for completeness.
 */

interface SpeedSelectorProps {
  /** Current playback speed */
  speed: PlaybackSpeed;
  /** Callback when a speed is selected */
  onSpeedChange: (speed: PlaybackSpeed) => void;
  /** Visual variant */
  variant?: "mini" | "full";
}

export default function SpeedSelector({
  speed,
  onSpeedChange,
  variant = "full",
}: SpeedSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    if (!isOpen) return;
    function handleClickOutside(e: globalThis.MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setIsOpen(false);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  const handleSelect = useCallback(
    (s: PlaybackSpeed) => {
      onSpeedChange(s);
      setIsOpen(false);
    },
    [onSpeedChange]
  );

  const toggleOpen = useCallback(() => {
    setIsOpen((prev) => !prev);
  }, []);

  const isMini = variant === "mini";

  return (
    <div ref={containerRef} className="relative">
      {/* Trigger button */}
      <button
        type="button"
        onClick={toggleOpen}
        aria-label={`Playback speed: ${speed}x. Click to change.`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={`
          rounded-lg border-2 border-black font-black text-black
          transition-all active:translate-y-0.5 active:translate-x-0.5 active:shadow-none
          ${
            isMini
              ? "w-8 h-8 text-[10px] leading-none flex items-center justify-center bg-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:bg-gray-100"
              : "px-4 py-1.5 text-sm bg-[var(--neo-orange)] shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:bg-[#ffb070] min-w-[60px]"
          }
          ${isOpen ? "translate-y-0.5 translate-x-0.5 shadow-none" : ""}
        `}
      >
        {speed}x
      </button>

      {/* Dropdown popover */}
      {isOpen && (
        <div
          role="listbox"
          aria-label="Select playback speed"
          className={`
            absolute z-[100] border-3 border-black bg-white rounded-xl
            shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]
            overflow-hidden
            ${
              isMini
                ? "bottom-full mb-2 right-0 min-w-[120px]"
                : "bottom-full mb-2 left-1/2 -translate-x-1/2 min-w-[140px]"
            }
          `}
        >
          <div className="py-1">
            {PLAYBACK_SPEEDS.map((s) => {
              const isActive = s === speed;
              return (
                <button
                  key={s}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  onClick={() => handleSelect(s)}
                  className={`
                    w-full px-4 py-2 text-left text-sm font-bold
                    transition-colors flex items-center justify-between
                    ${
                      isActive
                        ? "bg-[var(--neo-orange)] text-black"
                        : "text-black/80 hover:bg-[var(--neo-yellow)]/40"
                    }
                  `}
                >
                  <span>{s}x</span>
                  {isActive && (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      className="ml-2 flex-shrink-0"
                    >
                      <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
