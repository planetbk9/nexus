"use client";

import type { DubbingJob } from "@/types/dubbing";
import { sortJobsNewestFirst, isActiveStatus } from "@/types/dubbing";
import DubbingJobCard from "@/components/dubbing-job-card";
import QueueStatusBar from "@/components/queue-status-bar";

interface DubbingListProps {
  jobs: DubbingJob[];
  /** Whether the initial load is in progress */
  isLoading?: boolean;
  /** Called when the user selects a job card (e.g. to play audio) */
  onSelectJob?: (job: DubbingJob) => void;
  /** Called when the user deletes a completed/failed job */
  onDeleteJob?: (job: DubbingJob) => void;
  /** Called when the user retries a failed job */
  onRetryJob?: (job: DubbingJob) => Promise<void>;
  /** Set of job IDs currently being deleted */
  deletingJobIds?: Set<string>;
  /** ID of the currently playing job (for visual highlight) */
  currentlyPlayingId?: string | null;
}

export default function DubbingList({
  jobs,
  isLoading = false,
  onSelectJob,
  onDeleteJob,
  onRetryJob,
  deletingJobIds,
  currentlyPlayingId,
}: DubbingListProps) {
  const sorted = sortJobsNewestFirst(jobs);
  const activeJobs = sorted.filter((j) => isActiveStatus(j.status));
  const terminalJobs = sorted.filter((j) => !isActiveStatus(j.status));

  return (
    <section className="flex flex-col gap-5">
      {/* Queue Status Summary */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-2">
          <h2 className="text-xl font-black uppercase tracking-wide text-black">
            Your Episodes
          </h2>
          {/* Decorative colored underline */}
          <div className="hidden sm:flex gap-1 items-center" aria-hidden="true">
            <span className="w-6 h-1 rounded-full bg-[var(--neo-pink)]" />
            <span className="w-4 h-1 rounded-full bg-[var(--neo-yellow)]" />
            <span className="w-2 h-1 rounded-full bg-[var(--neo-blue)]" />
          </div>
        </div>
        <QueueStatusBar jobs={jobs} />
      </div>

      {/* Loading state */}
      {isLoading && (
        <div className="bg-white border-3 border-black rounded-xl p-8 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] text-center neo-stripes">
          <div className="flex flex-col items-center gap-3">
            <div className="w-12 h-12 border-3 border-black border-t-[var(--neo-pink)] border-r-[var(--neo-blue)] border-b-[var(--neo-yellow)] rounded-full animate-spin" />
            <p className="text-black font-black text-base uppercase tracking-wide">
              Loading episodes...
            </p>
            {/* Decorative loading dots */}
            <div className="flex gap-2">
              <span className="w-2 h-2 rounded-full bg-[var(--neo-pink)] animate-pulse" />
              <span className="w-2 h-2 rounded-full bg-[var(--neo-yellow)] animate-pulse" style={{ animationDelay: '0.15s' }} />
              <span className="w-2 h-2 rounded-full bg-[var(--neo-blue)] animate-pulse" style={{ animationDelay: '0.3s' }} />
            </div>
          </div>
        </div>
      )}

      {/* Empty state */}
      {!isLoading && sorted.length === 0 && (
        <div className="relative bg-[var(--neo-cyan)]/20 border-3 border-black rounded-xl p-10 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] text-center neo-crosshatch overflow-hidden">
          {/* Decorative corner accents */}
          <div className="absolute top-3 left-3 w-4 h-4 rounded-full bg-[var(--neo-pink)] border-2 border-black opacity-60" aria-hidden="true" />
          <div className="absolute top-3 right-3 w-3 h-3 rounded-sm bg-[var(--neo-yellow)] border-2 border-black opacity-60 rotate-12" aria-hidden="true" />
          <div className="absolute bottom-3 left-6 w-3 h-3 rounded-sm bg-[var(--neo-blue)] border-2 border-black opacity-60 -rotate-12" aria-hidden="true" />
          <div className="absolute bottom-3 right-5 w-4 h-4 rounded-full bg-[var(--neo-green)] border-2 border-black opacity-60" aria-hidden="true" />

          <div className="flex flex-col items-center gap-4">
            <div className="w-16 h-16 bg-[var(--neo-yellow)] border-3 border-black rounded-2xl shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] flex items-center justify-center">
              <svg
                className="w-8 h-8 text-black"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z"
                />
              </svg>
            </div>
            <p className="text-black font-black text-lg uppercase tracking-wide">
              No episodes yet
            </p>
            <p className="text-black/60 font-bold text-sm max-w-xs">
              Paste a YouTube URL above to start dubbing your first podcast into Korean!
            </p>
            {/* Decorative arrow pointing up */}
            <svg className="w-6 h-6 text-[var(--neo-pink)] animate-bounce mt-1" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z" transform="rotate(-90 12 12)" />
            </svg>
          </div>
        </div>
      )}

      {/* Active Jobs Section */}
      {!isLoading && activeJobs.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--neo-blue)] opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[var(--neo-blue)] border border-black" />
            </span>
            <h3 className="text-sm font-black uppercase tracking-wider text-gray-600">
              Processing ({activeJobs.length})
            </h3>
          </div>
          <ul className="flex flex-col gap-3">
            {activeJobs.map((job) => (
              <li key={job.id}>
                <DubbingJobCard
                  job={job}
                  onDelete={onDeleteJob}
                  onRetry={onRetryJob}
                  isDeleting={deletingJobIds?.has(job.id)}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Completed / Failed Jobs Section */}
      {!isLoading && terminalJobs.length > 0 && (
        <div className="flex flex-col gap-3">
          {activeJobs.length > 0 && (
            <h3 className="text-sm font-black uppercase tracking-wider text-gray-600">
              Library ({terminalJobs.length})
            </h3>
          )}
          <ul className="flex flex-col gap-3">
            {terminalJobs.map((job) => (
              <li key={job.id}>
                <DubbingJobCard
                  job={job}
                  onSelect={onSelectJob}
                  onDelete={onDeleteJob}
                  onRetry={onRetryJob}
                  isDeleting={deletingJobIds?.has(job.id)}
                  isCurrentlyPlaying={currentlyPlayingId === job.id}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
