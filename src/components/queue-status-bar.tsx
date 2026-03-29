"use client";

import type { DubbingJob } from "@/types/dubbing";
import { isActiveStatus } from "@/types/dubbing";

interface QueueStatusBarProps {
  jobs: DubbingJob[];
}

export default function QueueStatusBar({ jobs }: QueueStatusBarProps) {
  const activeCount = jobs.filter((j) => isActiveStatus(j.status)).length;
  const completedCount = jobs.filter((j) => j.status === "completed").length;
  const failedCount = jobs.filter((j) => j.status === "failed").length;
  const totalCount = jobs.length;

  if (totalCount === 0) return null;

  return (
    <div className="flex items-center gap-3 flex-wrap">
      {/* Active processing indicator */}
      {activeCount > 0 && (
        <div className="flex items-center gap-2 bg-[var(--neo-blue)] border-3 border-black rounded-lg px-3 py-1.5 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
          <span className="relative flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-black opacity-40" />
            <span className="relative inline-flex rounded-full h-3 w-3 bg-black" />
          </span>
          <span className="text-xs font-black uppercase tracking-wider text-black">
            {activeCount} Processing
          </span>
        </div>
      )}

      {/* Completed count */}
      {completedCount > 0 && (
        <div className="flex items-center gap-1.5 bg-[var(--neo-green)] border-3 border-black rounded-lg px-3 py-1.5 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
          <svg className="w-3.5 h-3.5 text-black" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
          <span className="text-xs font-black uppercase tracking-wider text-black">
            {completedCount} Done
          </span>
        </div>
      )}

      {/* Failed count */}
      {failedCount > 0 && (
        <div className="flex items-center gap-1.5 bg-[var(--neo-red)] border-3 border-black rounded-lg px-3 py-1.5 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
          <svg className="w-3.5 h-3.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
          <span className="text-xs font-black uppercase tracking-wider text-white">
            {failedCount} Failed
          </span>
        </div>
      )}

      {/* Total count chip */}
      <span className="text-xs font-bold text-gray-500 ml-auto">
        {totalCount} total episode{totalCount !== 1 ? "s" : ""}
      </span>
    </div>
  );
}
