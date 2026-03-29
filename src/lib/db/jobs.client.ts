/**
 * Client-side data access layer for dubbing jobs.
 *
 * Uses the browser Supabase client (anon key, RLS enforced).
 * Only import in client components and hooks.
 */

import { supabase } from "@/lib/supabase/client";
import type { DubbingJob, DubbingStatus } from "@/types/dubbing";

// ---------------------------------------------------------------------------
// READ operations
// ---------------------------------------------------------------------------

/**
 * Fetch all dubbing jobs from Supabase (client-side), newest first.
 *
 * @param limit - Maximum rows to return (default 50)
 * @returns Array of DubbingJob rows
 * @throws Error if the fetch fails
 */
export async function fetchJobs(limit = 50): Promise<DubbingJob[]> {
  const { data, error } = await supabase
    .from("dubbing_jobs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    console.error("Failed to fetch jobs:", error);
    throw new Error(`Failed to load episodes: ${error.message}`);
  }

  return (data ?? []) as DubbingJob[];
}

/**
 * Fetch a single dubbing job's progress fields (status, progress, error).
 * Lightweight query for progress tracking.
 *
 * @param jobId - UUID of the job
 * @returns Progress fields or null if not found
 */
export async function fetchJobProgress(
  jobId: string,
): Promise<{
  status: DubbingStatus;
  progress: number;
  error_message: string | null;
} | null> {
  const { data, error } = await supabase
    .from("dubbing_jobs")
    .select("status, progress, error_message")
    .eq("id", jobId)
    .single();

  if (error || !data) return null;

  return data as {
    status: DubbingStatus;
    progress: number;
    error_message: string | null;
  };
}

// ---------------------------------------------------------------------------
// Realtime subscription helpers
// ---------------------------------------------------------------------------

/**
 * Subscribe to all changes on the dubbing_jobs table.
 * Returns a Supabase channel that the caller is responsible for unsubscribing.
 *
 * @param handlers - Callbacks for INSERT, UPDATE, DELETE events
 * @param onStatusChange - Callback for channel status changes (e.g., for fallback polling)
 * @returns The Supabase Realtime channel
 */
export function subscribeToJobs(handlers: {
  onInsert?: (job: DubbingJob) => void;
  onUpdate?: (job: DubbingJob) => void;
  onDelete?: (deletedId: string) => void;
  onStatusChange?: (
    status: "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED",
  ) => void;
}) {
  const channel = supabase
    .channel("jobs-realtime")
    .on<DubbingJob>(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "dubbing_jobs",
      },
      (payload) => {
        handlers.onInsert?.(payload.new as DubbingJob);
      },
    )
    .on<DubbingJob>(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "dubbing_jobs",
      },
      (payload) => {
        handlers.onUpdate?.(payload.new as DubbingJob);
      },
    )
    .on(
      "postgres_changes",
      {
        event: "DELETE",
        schema: "public",
        table: "dubbing_jobs",
      },
      (payload) => {
        const deletedId = (payload.old as { id?: string }).id;
        if (deletedId) {
          handlers.onDelete?.(deletedId);
        }
      },
    )
    .subscribe((status) => {
      handlers.onStatusChange?.(
        status as "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED",
      );
    });

  return channel;
}

/**
 * Subscribe to updates for a specific dubbing job (progress tracking).
 * Returns a Supabase channel that the caller is responsible for unsubscribing.
 *
 * @param jobId - UUID of the job to track
 * @param onUpdate - Callback when the job row changes
 * @param onStatusChange - Callback for channel status changes
 * @returns The Supabase Realtime channel
 */
export function subscribeToJobProgress(
  jobId: string,
  onUpdate: (job: DubbingJob) => void,
  onStatusChange?: (
    status: "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED",
  ) => void,
) {
  const channel = supabase
    .channel(`job-progress-${jobId}`)
    .on<DubbingJob>(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "dubbing_jobs",
        filter: `id=eq.${jobId}`,
      },
      (payload) => {
        onUpdate(payload.new as DubbingJob);
      },
    )
    .subscribe((status) => {
      onStatusChange?.(
        status as "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED",
      );
    });

  return channel;
}
