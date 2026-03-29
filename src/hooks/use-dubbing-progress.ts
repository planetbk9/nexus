"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  fetchJobProgress,
  subscribeToJobProgress,
} from "@/lib/db/jobs.client";
import type { DubbingStatus } from "@/types/dubbing";

export interface DubbingProgress {
  status: DubbingStatus;
  progress: number;
  errorMessage: string | null;
}

/**
 * Subscribe to real-time progress updates for a dubbing job via the client DAL.
 * Falls back to polling if the realtime channel fails.
 */
export function useDubbingProgress(jobId: string | null): DubbingProgress {
  const [progress, setProgress] = useState<DubbingProgress>({
    status: "pending",
    progress: 0,
    errorMessage: null,
  });

  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Fetch current state once (initial + fallback)
  const fetchOnce = useCallback(async () => {
    if (!jobId) return;
    const data = await fetchJobProgress(jobId);

    if (data) {
      setProgress({
        status: data.status,
        progress: data.progress ?? 0,
        errorMessage: data.error_message ?? null,
      });
    }
  }, [jobId]);

  useEffect(() => {
    if (!jobId) return;

    // Initial fetch
    fetchOnce();

    // Subscribe to realtime changes via client DAL
    const channel = subscribeToJobProgress(
      jobId,
      (row) => {
        setProgress({
          status: row.status,
          progress: row.progress ?? 0,
          errorMessage: row.error_message ?? null,
        });
      },
      (status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          // Fallback: poll every 3 seconds
          if (!pollingRef.current) {
            pollingRef.current = setInterval(fetchOnce, 3000);
          }
        }
      },
    );

    return () => {
      channel.unsubscribe();
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [jobId, fetchOnce]);

  // Stop polling once terminal state is reached
  useEffect(() => {
    if (progress.status === "completed" || progress.status === "failed") {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    }
  }, [progress.status]);

  return progress;
}
