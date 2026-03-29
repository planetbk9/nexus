"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  fetchJobs as fetchJobsFromDb,
  subscribeToJobs,
} from "@/lib/db/jobs.client";
import type { DubbingJob } from "@/types/dubbing";
import { isActiveStatus } from "@/types/dubbing";

/**
 * Hook that manages the full jobs list with real-time updates from Supabase.
 *
 * - Fetches all jobs on mount via the client DAL
 * - Subscribes to INSERT / UPDATE / DELETE events via the client DAL
 * - Falls back to polling if the realtime channel fails
 * - Provides helpers to optimistically add/remove jobs from local state
 */
export function useJobsRealtime() {
  const [jobs, setJobs] = useState<DubbingJob[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Fetch all jobs from Supabase ────────────────────────────────────────
  const fetchJobs = useCallback(async () => {
    try {
      const data = await fetchJobsFromDb();
      setJobs(data);
      setError(null);
    } catch (err) {
      console.error("Unexpected error fetching jobs:", err);
      setError("Failed to load episodes");
    }
  }, []);

  // ── Initial load ────────────────────────────────────────────────────────
  useEffect(() => {
    let mounted = true;

    (async () => {
      await fetchJobs();
      if (mounted) setIsLoading(false);
    })();

    return () => {
      mounted = false;
    };
  }, [fetchJobs]);

  // ── Realtime subscription ───────────────────────────────────────────────
  useEffect(() => {
    const channel = subscribeToJobs({
      onInsert: (newJob) => {
        setJobs((prev) => {
          // Avoid duplicates (optimistic add may already have this job)
          if (prev.some((j) => j.id === newJob.id)) {
            return prev.map((j) => (j.id === newJob.id ? newJob : j));
          }
          return [newJob, ...prev];
        });
      },
      onUpdate: (updated) => {
        setJobs((prev) =>
          prev.map((j) => (j.id === updated.id ? updated : j)),
        );
      },
      onDelete: (deletedId) => {
        setJobs((prev) => prev.filter((j) => j.id !== deletedId));
      },
      onStatusChange: (status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn("Realtime channel failed, falling back to polling");
          if (!pollingRef.current) {
            pollingRef.current = setInterval(fetchJobs, 5000);
          }
        } else if (status === "SUBSCRIBED") {
          if (pollingRef.current) {
            clearInterval(pollingRef.current);
            pollingRef.current = null;
          }
        }
      },
    });

    return () => {
      channel.unsubscribe();
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [fetchJobs]);

  // ── Optimistic helpers ──────────────────────────────────────────────────

  /** Add a job optimistically (before server confirms) */
  const addJobOptimistic = useCallback((job: DubbingJob) => {
    setJobs((prev) => {
      if (prev.some((j) => j.id === job.id)) return prev;
      return [job, ...prev];
    });
  }, []);

  /** Remove a job optimistically */
  const removeJobOptimistic = useCallback((jobId: string) => {
    setJobs((prev) => prev.filter((j) => j.id !== jobId));
  }, []);

  /** Restore a job (undo optimistic removal) */
  const restoreJob = useCallback((job: DubbingJob) => {
    setJobs((prev) => {
      if (prev.some((j) => j.id === job.id)) return prev;
      return [job, ...prev];
    });
  }, []);

  // ── Derived state ───────────────────────────────────────────────────────
  const activeJobs = jobs.filter((j) => isActiveStatus(j.status));
  const completedJobs = jobs.filter((j) => j.status === "completed");
  const failedJobs = jobs.filter((j) => j.status === "failed");

  return {
    jobs,
    activeJobs,
    completedJobs,
    failedJobs,
    isLoading,
    error,
    addJobOptimistic,
    removeJobOptimistic,
    restoreJob,
    refetch: fetchJobs,
  };
}
