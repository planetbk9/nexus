"use client";

import { useDubbingProgress } from "@/hooks/use-dubbing-progress";
import type { DubbingStatus } from "@/types/dubbing";

interface DubbingProgressBarProps {
  jobId: string;
  title?: string | null;
}

/** Human-readable label + color for each pipeline stage */
const STAGE_META: Record<DubbingStatus, { label: string; color: string; barColor: string }> = {
  pending:      { label: "Queued",        color: "bg-gray-300",           barColor: "bg-gray-400" },
  downloading:  { label: "Downloading",   color: "bg-[var(--neo-blue)]",  barColor: "bg-[var(--neo-blue)]" },
  transcribing: { label: "Transcribing",  color: "bg-[var(--neo-purple)]",barColor: "bg-[var(--neo-purple)]" },
  translating:  { label: "Translating",   color: "bg-[var(--neo-orange)]",barColor: "bg-[var(--neo-orange)]" },
  synthesizing: { label: "Synthesizing",  color: "bg-[var(--neo-pink)]",  barColor: "bg-[var(--neo-pink)]" },
  merging:      { label: "Merging Audio", color: "bg-[var(--neo-yellow)]",barColor: "bg-[var(--neo-yellow)]" },
  completed:    { label: "Done!",         color: "bg-[var(--neo-green)]", barColor: "bg-[var(--neo-green)]" },
  failed:       { label: "Failed",        color: "bg-[var(--neo-red)]",   barColor: "bg-[var(--neo-red)]" },
};

/** Ordered stages for the step indicator */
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

export default function DubbingProgressBar({ jobId, title }: DubbingProgressBarProps) {
  const { status, progress, errorMessage } = useDubbingProgress(jobId);
  const meta = STAGE_META[status];
  const isTerminal = status === "completed" || status === "failed";
  const isFailed = status === "failed";

  return (
    <div
      className={`
        w-full border-3 border-black rounded-xl p-5
        shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]
        transition-all duration-300
        ${isFailed ? "bg-red-50" : "bg-white"}
      `}
    >
      {/* Top row: title + percentage */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2 min-w-0">
          {/* Status dot */}
          <span
            className={`
              inline-block w-3 h-3 rounded-full border-2 border-black flex-shrink-0
              ${meta.color}
              ${!isTerminal ? "animate-pulse" : ""}
            `}
          />
          <span className="text-sm font-black uppercase tracking-wide text-black truncate">
            {title || "Processing..."}
          </span>
        </div>
        <span
          className={`
            text-lg font-black tabular-nums ml-3
            ${isFailed ? "text-[var(--neo-red)]" : "text-black"}
          `}
        >
          {isFailed ? "ERR" : `${Math.round(progress)}%`}
        </span>
      </div>

      {/* Progress bar track */}
      <div className="relative w-full h-7 bg-gray-100 border-3 border-black rounded-lg overflow-hidden">
        {/* Filled bar */}
        <div
          className={`
            absolute inset-y-0 left-0 ${meta.barColor}
            transition-[width] duration-500 ease-out
          `}
          style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
        >
          {/* Stripe pattern overlay for active states */}
          {!isTerminal && progress > 0 && (
            <div
              className="absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(45deg, transparent, transparent 8px, rgba(0,0,0,0.3) 8px, rgba(0,0,0,0.3) 16px)",
                animation: "progress-stripe 0.6s linear infinite",
              }}
            />
          )}
        </div>

        {/* Inner border for depth */}
        <div className="absolute inset-0 rounded-[5px] border border-black/10 pointer-events-none" />
      </div>

      {/* Stage label */}
      <div className="flex items-center justify-between mt-3">
        <span
          className={`
            inline-block text-xs font-black uppercase tracking-wider
            px-2.5 py-1 rounded-md border-2 border-black
            shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]
            ${meta.color} text-black
          `}
        >
          {meta.label}
        </span>

        {/* Pipeline step dots */}
        {!isTerminal && (
          <div className="flex items-center gap-1.5">
            {PIPELINE_STAGES.map((stage, i) => {
              const current = stageIndex(status);
              const isDone = current > i;
              const isActive = current === i;
              return (
                <span
                  key={stage}
                  title={STAGE_META[stage].label}
                  className={`
                    w-2.5 h-2.5 rounded-full border-2 border-black transition-all duration-300
                    ${isDone ? "bg-[var(--neo-green)]" : isActive ? `${STAGE_META[stage].color} animate-pulse` : "bg-gray-200"}
                  `}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Error message */}
      {isFailed && errorMessage && (
        <div className="mt-3 text-sm font-bold text-[var(--neo-red)] bg-red-100 border-2 border-[var(--neo-red)] rounded-md px-3 py-2">
          {errorMessage}
        </div>
      )}
    </div>
  );
}
