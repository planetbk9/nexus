"use client";

import type { DubbingJob, DubbingStatus } from "@/types/dubbing";
import { isActiveStatus } from "@/types/dubbing";
import JobErrorDisplay from "@/components/job-error-display";

interface DubbingJobCardProps {
  job: DubbingJob;
  /** Called when the user clicks the card (e.g. to play audio) */
  onSelect?: (job: DubbingJob) => void;
  /** Called when the user deletes a completed/failed job */
  onDelete?: (job: DubbingJob) => void;
  /** Called when the user retries a failed job — triggers a new dubbing job */
  onRetry?: (job: DubbingJob) => Promise<void>;
  /** Whether a delete operation is currently in progress for this job */
  isDeleting?: boolean;
  /** Whether this episode is currently playing */
  isCurrentlyPlaying?: boolean;
}

/** Format seconds into MM:SS or HH:MM:SS */
function formatDuration(seconds: number | null): string {
  if (seconds == null || seconds <= 0) return "--:--";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** Human-readable status label */
function statusLabel(status: DubbingStatus): string {
  const labels: Record<DubbingStatus, string> = {
    pending: "Queued",
    downloading: "Downloading",
    transcribing: "Transcribing",
    translating: "Translating",
    synthesizing: "Synthesizing",
    merging: "Merging",
    completed: "Completed",
    failed: "Failed",
  };
  return labels[status];
}

/** Status badge color classes */
function statusColorClasses(status: DubbingStatus): string {
  switch (status) {
    case "completed":
      return "bg-[var(--neo-green)] text-black";
    case "failed":
      return "bg-[var(--neo-red)] text-white";
    case "pending":
      return "bg-gray-200 text-black";
    default:
      return "bg-[var(--neo-blue)] text-black";
  }
}

/** Accent left-border color for the card based on status */
function cardAccentColor(status: DubbingStatus): string {
  switch (status) {
    case "completed":
      return "border-l-[var(--neo-green)]";
    case "failed":
      return "border-l-[var(--neo-red)]";
    case "pending":
      return "border-l-gray-400";
    default:
      return "border-l-[var(--neo-blue)]";
  }
}

/** Progress bar color for each active stage */
function progressBarColor(status: DubbingStatus): string {
  switch (status) {
    case "downloading":
      return "bg-[var(--neo-blue)]";
    case "transcribing":
      return "bg-[var(--neo-purple)]";
    case "translating":
      return "bg-[var(--neo-orange)]";
    case "synthesizing":
      return "bg-[var(--neo-pink)]";
    case "merging":
      return "bg-[var(--neo-yellow)]";
    default:
      return "bg-gray-400";
  }
}

/** Pipeline stages in order */
const PIPELINE_STAGES: DubbingStatus[] = [
  "downloading",
  "transcribing",
  "translating",
  "synthesizing",
  "merging",
];

function stageIndex(status: DubbingStatus): number {
  return PIPELINE_STAGES.indexOf(status);
}

export default function DubbingJobCard({ job, onSelect, onDelete, onRetry, isDeleting, isCurrentlyPlaying = false }: DubbingJobCardProps) {
  const isClickable = !!onSelect && job.status === "completed";
  const isDeletable = (job.status === "completed" || job.status === "failed") && !!onDelete;
  const isActive = isActiveStatus(job.status);
  const isFailed = job.status === "failed";
  const thumbnailUrl =
    job.thumbnail_url ??
    (job.video_id
      ? `https://img.youtube.com/vi/${job.video_id}/mqdefault.jpg`
      : null);

  const displayTitle = job.title || "Untitled Video";

  return (
    <article
      role={isClickable ? "button" : undefined}
      tabIndex={isClickable ? 0 : undefined}
      onClick={() => isClickable && onSelect?.(job)}
      onKeyDown={(e) => {
        if (isClickable && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onSelect?.(job);
        }
      }}
      className={`
        group relative
        border-3 border-black rounded-xl
        shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]
        overflow-hidden
        border-l-[6px] ${isCurrentlyPlaying ? "border-l-[var(--neo-pink)]" : cardAccentColor(job.status)}
        transition-all duration-150
        ${isCurrentlyPlaying ? "bg-[var(--neo-pink)]/10 ring-2 ring-[var(--neo-pink)]" : "bg-white"}
        ${
          isClickable
            ? `cursor-pointer
               hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]
               hover:translate-x-[-2px] hover:translate-y-[-2px]
               active:shadow-[0px_0px_0px_0px_rgba(0,0,0,1)]
               active:translate-x-[4px] active:translate-y-[4px]`
            : ""
        }
      `}
    >
      <div className="flex items-stretch">
        {/* Thumbnail */}
        <div className="relative flex-shrink-0 w-[120px] sm:w-[160px] bg-black">
          {thumbnailUrl ? (
            <img
              src={thumbnailUrl}
              alt={`Thumbnail for ${displayTitle}`}
              className="w-full h-full object-cover min-h-[80px]"
              loading="lazy"
            />
          ) : (
            <div className="w-full h-full min-h-[80px] flex items-center justify-center bg-gray-200">
              <svg
                className="w-10 h-10 text-gray-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15.91 11.672a.375.375 0 010 .656l-5.603 3.113a.375.375 0 01-.557-.328V8.887c0-.286.307-.466.557-.327l5.603 3.112z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M2.25 12c0-5.385 4.365-9.75 9.75-9.75s9.75 4.365 9.75 9.75-4.365 9.75-9.75 9.75S2.25 17.385 2.25 12z"
                />
              </svg>
            </div>
          )}

          {/* Duration badge overlaid on thumbnail */}
          {job.duration_seconds != null && job.duration_seconds > 0 && (
            <span className="absolute bottom-1 right-1 bg-black/80 text-white text-[11px] font-bold px-1.5 py-0.5 rounded">
              {formatDuration(job.duration_seconds)}
            </span>
          )}

          {/* Active processing overlay */}
          {isActive && (
            <div className="absolute inset-0 bg-black/20 flex items-center justify-center">
              <div className="w-8 h-8 border-3 border-white border-t-transparent rounded-full animate-spin" />
            </div>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 p-3 sm:p-4 flex flex-col justify-between gap-2">
          {/* Now Playing indicator */}
          {isCurrentlyPlaying && (
            <div className="flex items-center gap-1.5 mb-0.5">
              <div className="flex items-end gap-0.5 h-3">
                <div className="w-1 bg-[var(--neo-pink)] rounded-full animate-equalizer-1" />
                <div className="w-1 bg-[var(--neo-pink)] rounded-full animate-equalizer-2" />
                <div className="w-1 bg-[var(--neo-pink)] rounded-full animate-equalizer-3" />
              </div>
              <span className="text-[10px] font-black uppercase tracking-wider text-[var(--neo-pink)]">
                Now Playing
              </span>
            </div>
          )}

          {/* Title */}
          <h3
            className="font-black text-black text-sm sm:text-base leading-tight line-clamp-2"
            title={displayTitle}
          >
            {displayTitle}
          </h3>

          {/* Inline Progress Bar for active jobs */}
          {isActive && (
            <div className="flex flex-col gap-1.5">
              {/* Progress bar */}
              <div className="relative w-full h-4 bg-gray-100 border-2 border-black rounded-md overflow-hidden">
                <div
                  className={`absolute inset-y-0 left-0 ${progressBarColor(job.status)} transition-[width] duration-500 ease-out`}
                  style={{ width: `${Math.min(100, Math.max(0, job.progress))}%` }}
                >
                  {/* Animated stripes */}
                  {job.progress > 0 && (
                    <div
                      className="absolute inset-0 opacity-20"
                      style={{
                        backgroundImage:
                          "repeating-linear-gradient(45deg, transparent, transparent 6px, rgba(0,0,0,0.3) 6px, rgba(0,0,0,0.3) 12px)",
                        animation: "progress-stripe 0.6s linear infinite",
                      }}
                    />
                  )}
                </div>
              </div>

              {/* Stage dots + percentage */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1">
                  {PIPELINE_STAGES.map((stage, i) => {
                    const current = stageIndex(job.status);
                    const isDone = current > i;
                    const isCurrent = current === i;
                    return (
                      <span
                        key={stage}
                        title={statusLabel(stage)}
                        className={`
                          w-2 h-2 rounded-full border border-black transition-all duration-300
                          ${isDone ? "bg-[var(--neo-green)]" : isCurrent ? `${progressBarColor(stage)} animate-pulse` : "bg-gray-200"}
                        `}
                      />
                    );
                  })}
                </div>
                <span className="text-[11px] font-black tabular-nums text-black">
                  {Math.round(job.progress)}%
                </span>
              </div>
            </div>
          )}

          {/* Bottom row: status badge + meta */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Status Badge */}
            <span
              className={`
                text-[11px] font-black uppercase tracking-wider
                border-2 border-black rounded-md px-2.5 py-0.5
                shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]
                whitespace-nowrap select-none
                ${statusColorClasses(job.status)}
                ${isActive ? "animate-pulse" : ""}
              `}
            >
              {statusLabel(job.status)}
            </span>

            {/* Duration text */}
            <span className="text-xs font-semibold text-gray-500">
              {formatDuration(job.duration_seconds)}
            </span>

            {/* Created date */}
            <span className="text-xs font-semibold text-gray-400 ml-auto hidden sm:inline">
              {new Date(job.created_at).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>

            {/* Delete button for completed/failed jobs */}
            {isDeletable && (
              <button
                type="button"
                disabled={isDeleting}
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete?.(job);
                }}
                onKeyDown={(e) => e.stopPropagation()}
                className={`
                  ml-2 flex-shrink-0
                  text-[11px] font-black uppercase tracking-wider
                  border-2 border-black rounded-md px-2.5 py-0.5
                  shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]
                  transition-all duration-100
                  ${
                    isDeleting
                      ? "bg-gray-200 text-gray-400 cursor-not-allowed"
                      : `bg-[var(--neo-red)] text-white cursor-pointer
                         hover:shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]
                         hover:translate-x-[-1px] hover:translate-y-[-1px]
                         active:shadow-[0px_0px_0px_0px_rgba(0,0,0,1)]
                         active:translate-x-[2px] active:translate-y-[2px]`
                  }
                `}
                title="Delete episode"
                aria-label={`Delete ${job.title || "episode"}`}
              >
                {isDeleting ? "..." : "DELETE"}
              </button>
            )}
          </div>

          {/* Error display with retry button for failed jobs */}
          {isFailed && onRetry && (
            <JobErrorDisplay job={job} onRetry={onRetry} />
          )}
          {/* Fallback: show error message without retry if no onRetry handler */}
          {isFailed && !onRetry && job.error_message && (
            <div className="text-[11px] font-bold text-[var(--neo-red)] bg-red-50 border border-[var(--neo-red)] rounded px-2 py-1 line-clamp-2">
              {job.error_message}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
