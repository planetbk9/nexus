"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import UrlInputForm from "@/components/url-input-form";
import DubbingList from "@/components/dubbing-list";
import MiniPlayerBar from "@/components/mini-player-bar";
import { useJobsRealtime } from "@/hooks/use-jobs-realtime";
import { AudioPlayerProvider, useAudioPlayerContext } from "@/contexts/audio-player-context";
import { PlayerViewProvider } from "@/contexts/player-view-context";
import type { DubbingJob, CreateDubResponse, ApiErrorResponse } from "@/types/dubbing";

export default function Home() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [deletingJobIds, setDeletingJobIds] = useState<Set<string>>(new Set());
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    jobs,
    isLoading,
    addJobOptimistic,
    removeJobOptimistic,
    restoreJob,
  } = useJobsRealtime();

  const handleSubmit = useCallback(async (url: string) => {
    // Clear previous feedback
    setApiError(null);
    setSuccessMessage(null);
    if (successTimerRef.current) {
      clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/dub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({ error: "Unexpected server error" }))) as ApiErrorResponse;
        const errorMsg = errData.error || `Request failed (${res.status})`;
        setApiError(errorMsg);
        throw new Error(errorMsg);
      }

      const data = (await res.json()) as CreateDubResponse;

      // Extract video ID from URL
      const videoId = url.match(/(?:v=|youtu\.be\/|\/embed\/|\/shorts\/)([a-zA-Z0-9_-]{11})/)?.[1] ?? "";

      // Optimistically add the new job to local state
      const now = new Date().toISOString();
      const newJob: DubbingJob = {
        id: data.job_id,
        youtube_url: url,
        video_id: videoId,
        title: null,
        thumbnail_url: videoId
          ? `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`
          : null,
        duration_seconds: null,
        status: data.status,
        progress: 0,
        error_message: null,
        audio_storage_path: null,
        speaker_count: null,
        speaker_voice_mapping: null,
        transcript_original: null,
        transcript_translated: null,
        created_at: now,
        updated_at: now,
        completed_at: null,
        failed_at: null,
      };
      addJobOptimistic(newJob);

      // Show success feedback, auto-dismiss after 4 seconds
      setSuccessMessage("Dubbing job queued! Processing will begin shortly.");
      successTimerRef.current = setTimeout(() => {
        setSuccessMessage(null);
        successTimerRef.current = null;
      }, 4000);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Network error — please check your connection and try again.";
      setApiError(message);
      throw err; // Re-throw so the form component knows submission failed (keeps URL in input)
    } finally {
      setIsSubmitting(false);
    }
  }, [addJobOptimistic]);

  // Completed jobs for the playlist (newest first — matches list order)
  const completedJobs = useMemo(
    () => jobs.filter((j) => j.status === "completed"),
    [jobs]
  );

  const handleRetryJob = useCallback(async (job: DubbingJob) => {
    // Retry a failed job by creating a new dubbing job for the same YouTube URL
    const res = await fetch("/api/dub", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: job.youtube_url }),
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({ error: "Retry failed" }))) as ApiErrorResponse;
      throw new Error(errData.error || `Retry request failed (${res.status})`);
    }

    const data = (await res.json()) as CreateDubResponse;

    // Create a new job entry reusing metadata from the failed job
    const now = new Date().toISOString();
    const retryJob: DubbingJob = {
      id: data.job_id,
      youtube_url: job.youtube_url,
      video_id: job.video_id,
      title: job.title,
      thumbnail_url: job.thumbnail_url,
      duration_seconds: job.duration_seconds,
      status: data.status,
      progress: 0,
      error_message: null,
      audio_storage_path: null,
      speaker_count: null,
      speaker_voice_mapping: null,
      transcript_original: null,
      transcript_translated: null,
      created_at: now,
      updated_at: now,
      completed_at: null,
      failed_at: null,
    };
    addJobOptimistic(retryJob);

    // Remove the old failed job from the list
    removeJobOptimistic(job.id);

    // Show brief success feedback
    setSuccessMessage("Retrying dubbing! Processing will begin shortly.");
    if (successTimerRef.current) clearTimeout(successTimerRef.current);
    successTimerRef.current = setTimeout(() => {
      setSuccessMessage(null);
      successTimerRef.current = null;
    }, 4000);
  }, [addJobOptimistic, removeJobOptimistic]);

  const handleDeleteJob = useCallback(async (job: DubbingJob) => {
    // Optimistic: mark as deleting + remove from list
    setDeletingJobIds((prev) => new Set(prev).add(job.id));
    removeJobOptimistic(job.id);

    try {
      const res = await fetch(`/api/dub/${job.id}`, { method: "DELETE" });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({ error: "Delete failed" }));
        console.error("Delete failed:", errData.error);
        // Restore on failure
        restoreJob(job);
      }
    } catch (err) {
      console.error("Delete error:", err);
      restoreJob(job);
    } finally {
      setDeletingJobIds((prev) => {
        const next = new Set(prev);
        next.delete(job.id);
        return next;
      });
    }
  }, [removeJobOptimistic, restoreJob]);

  return (
    <AudioPlayerProvider playlist={completedJobs}>
      <PlayerViewProvider>
        <HomeInner
          isSubmitting={isSubmitting}
          apiError={apiError}
          successMessage={successMessage}
          jobs={jobs}
          isLoading={isLoading}
          deletingJobIds={deletingJobIds}
          onSubmit={handleSubmit}
          onDeleteJob={handleDeleteJob}
          onRetryJob={handleRetryJob}
        />
      </PlayerViewProvider>
    </AudioPlayerProvider>
  );
}

// ---------------------------------------------------------------------------
// Inner component — has access to AudioPlayerContext
// ---------------------------------------------------------------------------

interface HomeInnerProps {
  isSubmitting: boolean;
  apiError: string | null;
  successMessage: string | null;
  jobs: DubbingJob[];
  isLoading: boolean;
  deletingJobIds: Set<string>;
  onSubmit: (url: string) => Promise<void>;
  onDeleteJob: (job: DubbingJob) => Promise<void>;
  onRetryJob: (job: DubbingJob) => Promise<void>;
}

function HomeInner({
  isSubmitting,
  apiError,
  successMessage,
  jobs,
  isLoading,
  deletingJobIds,
  onSubmit,
  onDeleteJob,
  onRetryJob,
}: HomeInnerProps) {
  const { play, currentJob, playbackState } = useAudioPlayerContext();

  const handleSelectJob = useCallback(
    (job: DubbingJob) => {
      // If it's the same job and already playing, don't restart
      if (currentJob?.id === job.id && playbackState === "playing") return;
      play(job);
    },
    [play, currentJob, playbackState]
  );

  return (
    <div className="flex flex-col flex-1 min-h-screen bg-[var(--color-background)]">
      {/* Header — neobrutalism sticky bar with bold vivid colors */}
      <header className="sticky top-0 z-40 w-full border-b-3 border-black bg-[var(--neo-pink)] px-4 sm:px-6 py-3 sm:py-4 shadow-[0_4px_0px_0px_rgba(0,0,0,1)]">
        <div className="max-w-4xl mx-auto flex items-center gap-3">
          {/* Logo mark — vivid black with yellow accent shadow */}
          <div className="flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 bg-black rounded-lg border-3 border-black shadow-[2px_2px_0px_0px_var(--neo-yellow)] flex-shrink-0">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              className="text-[var(--neo-yellow)]"
            >
              <path
                d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 14.5v-9l6 4.5-6 4.5z"
                fill="currentColor"
              />
            </svg>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-black uppercase">
              Nexus
            </h1>
            <span className="text-[10px] sm:text-sm font-black bg-[var(--neo-yellow)] border-2 border-black rounded-md px-2 py-0.5 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] uppercase tracking-wider whitespace-nowrap">
              KR DUB
            </span>
          </div>
          {/* Decorative color shapes — hidden on mobile for clean look */}
          <div className="hidden sm:flex items-center gap-2 ml-auto" aria-hidden="true">
            <span className="w-3.5 h-3.5 rounded-full bg-[var(--neo-yellow)] border-2 border-black" />
            <span className="w-3 h-3 rounded-sm bg-[var(--neo-blue)] border-2 border-black rotate-45" />
            <span className="w-3.5 h-3.5 rounded-full bg-[var(--neo-green)] border-2 border-black" />
            <span className="w-3 h-3 rounded-sm bg-[var(--neo-purple)] border-2 border-black rotate-45" />
            <span className="w-3 h-3 rounded-full bg-[var(--neo-orange)] border-2 border-black" />
          </div>
        </div>
      </header>

      {/* Main Content — responsive padding, safe bottom spacing for mini player */}
      <main
        className={`
          flex-1 w-full max-w-4xl mx-auto
          px-3 sm:px-6 lg:px-8
          py-5 sm:py-8
          ${currentJob ? "pb-32 sm:pb-28" : "pb-8"}
        `}
      >
        {/* URL Input Section — neobrutalism card with vivid yellow accent */}
        <section className="mb-6 sm:mb-8 bg-white border-3 border-black rounded-xl p-4 sm:p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] relative overflow-hidden">
          {/* Top accent stripe */}
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[var(--neo-pink)] via-[var(--neo-yellow)] to-[var(--neo-blue)]" aria-hidden="true" />
          <UrlInputForm
            onSubmit={onSubmit}
            isSubmitting={isSubmitting}
            apiError={apiError}
            successMessage={successMessage}
          />
        </section>

        {/* Dubbing Jobs List with real-time updates */}
        <DubbingList
          jobs={jobs}
          isLoading={isLoading}
          onSelectJob={handleSelectJob}
          onDeleteJob={onDeleteJob}
          onRetryJob={onRetryJob}
          deletingJobIds={deletingJobIds}
          currentlyPlayingId={currentJob?.id ?? null}
        />
      </main>

      {/* Fixed mini player bar at the bottom */}
      <MiniPlayerBar />
    </div>
  );
}
