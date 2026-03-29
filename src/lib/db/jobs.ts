/**
 * Server-side data access layer for dubbing jobs.
 *
 * All Supabase queries for the `dubbing_jobs` table are centralized here.
 * Uses the service-role client (bypasses RLS) — only import in API routes
 * and server components.
 */

import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { DubbingJob, DubbingStatus } from "@/types/dubbing";
import { ACTIVE_STATUSES } from "@/types/dubbing";
import type { DubbingJobsInsert, DubbingJobsUpdate } from "@/types/supabase";

// ---------------------------------------------------------------------------
// Error types
// ---------------------------------------------------------------------------

export class JobNotFoundError extends Error {
  constructor(jobId: string) {
    super(`Job not found: ${jobId}`);
    this.name = "JobNotFoundError";
  }
}

export class JobInsertError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JobInsertError";
  }
}

export class JobUpdateError extends Error {
  constructor(jobId: string, message: string) {
    super(`Failed to update job ${jobId}: ${message}`);
    this.name = "JobUpdateError";
  }
}

export class JobDeleteError extends Error {
  constructor(jobId: string, message: string) {
    super(`Failed to delete job ${jobId}: ${message}`);
    this.name = "JobDeleteError";
  }
}

// ---------------------------------------------------------------------------
// Query options
// ---------------------------------------------------------------------------

export interface ListJobsOptions {
  /** Filter by status */
  status?: DubbingStatus;
  /** Maximum number of rows (default 50, max 100) */
  limit?: number;
  /** Offset for pagination */
  offset?: number;
}

// ---------------------------------------------------------------------------
// READ operations
// ---------------------------------------------------------------------------

/**
 * Fetch all dubbing jobs, newest first.
 *
 * @param options - Optional filters and pagination
 * @returns Array of DubbingJob rows
 */
export async function listJobs(
  options: ListJobsOptions = {},
): Promise<DubbingJob[]> {
  const { status, limit = 50, offset = 0 } = options;
  const safeLimit = Math.min(Math.max(limit, 1), 100);

  const supabase = createServerSupabaseClient();

  let query = supabase
    .from("dubbing_jobs")
    .select("*")
    .order("created_at", { ascending: false })
    .range(offset, offset + safeLimit - 1);

  if (status) {
    query = query.eq("status", status);
  }

  const { data, error } = await query;

  if (error) {
    console.error("Failed to list dubbing jobs:", error);
    throw new Error(`Failed to list dubbing jobs: ${error.message}`);
  }

  return (data ?? []) as DubbingJob[];
}

/**
 * Fetch a single dubbing job by ID.
 *
 * @param jobId - UUID of the job
 * @returns The DubbingJob row
 * @throws JobNotFoundError if the job does not exist
 */
export async function getJob(jobId: string): Promise<DubbingJob> {
  const supabase = createServerSupabaseClient();

  const { data, error } = await supabase
    .from("dubbing_jobs")
    .select("*")
    .eq("id", jobId)
    .single();

  if (error || !data) {
    throw new JobNotFoundError(jobId);
  }

  return data as DubbingJob;
}

/**
 * Fetch a single dubbing job with only specific columns.
 * Useful for lightweight lookups (e.g., status checks, audio path retrieval).
 *
 * @param jobId - UUID of the job
 * @param columns - Comma-separated column names to select
 * @returns Partial row with requested columns
 * @throws JobNotFoundError if the job does not exist
 */
export async function getJobPartial<T extends Record<string, unknown>>(
  jobId: string,
  columns: string,
): Promise<T> {
  const supabase = createServerSupabaseClient();

  const { data, error } = await supabase
    .from("dubbing_jobs")
    .select(columns)
    .eq("id", jobId)
    .single<T>();

  if (error || !data) {
    throw new JobNotFoundError(jobId);
  }

  return data;
}

/**
 * Check for an active (non-terminal) dubbing job for a given video ID.
 *
 * @param videoId - YouTube video ID
 * @returns The first active job found, or null
 */
export async function findActiveJobByVideoId(
  videoId: string,
): Promise<Pick<DubbingJob, "id" | "status"> | null> {
  const supabase = createServerSupabaseClient();

  const { data } = await supabase
    .from("dubbing_jobs")
    .select("id, status")
    .eq("video_id", videoId)
    .in("status", ACTIVE_STATUSES)
    .limit(1);

  if (!data || data.length === 0) return null;

  return data[0] as Pick<DubbingJob, "id" | "status">;
}

// ---------------------------------------------------------------------------
// CREATE operations
// ---------------------------------------------------------------------------

/**
 * Insert a new dubbing job row.
 *
 * @param job - Fields for the new row (id and timestamps are optional)
 * @returns The inserted row
 * @throws JobInsertError if the insert fails
 */
export async function createJob(job: DubbingJobsInsert): Promise<DubbingJob> {
  const supabase = createServerSupabaseClient();

  const now = new Date().toISOString();

  const row: DubbingJobsInsert = {
    ...job,
    created_at: job.created_at ?? now,
    updated_at: job.updated_at ?? now,
  };

  const { data, error } = await supabase
    .from("dubbing_jobs")
    .insert(row)
    .select("*")
    .single();

  if (error) {
    console.error("Failed to insert dubbing job:", error);
    throw new JobInsertError(error.message);
  }

  return data as DubbingJob;
}

// ---------------------------------------------------------------------------
// UPDATE operations
// ---------------------------------------------------------------------------

/**
 * Update a dubbing job with the given fields.
 * Automatically sets `updated_at` to the current timestamp.
 *
 * @param jobId - UUID of the job to update
 * @param fields - Partial fields to update
 * @throws JobUpdateError if the update fails
 */
export async function updateJob(
  jobId: string,
  fields: DubbingJobsUpdate,
): Promise<void> {
  const supabase = createServerSupabaseClient();

  const { error } = await supabase
    .from("dubbing_jobs")
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq("id", jobId);

  if (error) {
    console.error(`Failed to update job ${jobId}:`, error);
    throw new JobUpdateError(jobId, error.message);
  }
}

/**
 * Update a dubbing job's pipeline status and progress.
 * Convenience wrapper around updateJob for the most common operation.
 *
 * @param jobId - UUID of the job
 * @param status - New pipeline status
 * @param progress - Progress percentage (0-100)
 */
export async function updateJobProgress(
  jobId: string,
  status: DubbingStatus,
  progress: number,
): Promise<void> {
  await updateJob(jobId, { status, progress });
}

/**
 * Mark a dubbing job as failed with an error message.
 *
 * This is the canonical way to transition a job to the "failed" state.
 * Stores the error message, sets the failed_at timestamp.
 *
 * @param jobId - UUID of the job
 * @param errorMessage - Human-readable description of what went wrong
 * @param context - Optional context about where in the pipeline the failure occurred
 */
export async function markJobFailed(
  jobId: string,
  errorMessage: string,
  context?: { stage?: string },
): Promise<void> {
  const now = new Date().toISOString();
  const fullMessage = context?.stage
    ? `[${context.stage}] ${errorMessage}`
    : errorMessage;

  console.error(`Marking job ${jobId} as failed: ${fullMessage}`);

  await updateJob(jobId, {
    status: "failed",
    error_message: fullMessage,
    failed_at: now,
  });
}

/**
 * Mark a dubbing job as completed.
 *
 * @param jobId - UUID of the job
 * @param audioStoragePath - Supabase Storage path to the final audio file
 */
export async function markJobCompleted(
  jobId: string,
  audioStoragePath: string,
): Promise<void> {
  const now = new Date().toISOString();

  await updateJob(jobId, {
    status: "completed",
    progress: 100,
    audio_storage_path: audioStoragePath,
    completed_at: now,
  });
}

// ---------------------------------------------------------------------------
// DELETE operations
// ---------------------------------------------------------------------------

/**
 * Delete a dubbing job row and optionally its associated audio from storage.
 *
 * Only allows deletion of completed or failed jobs.
 *
 * @param jobId - UUID of the job to delete
 * @param options - Whether to also remove audio from storage (default: true)
 * @throws JobNotFoundError if the job does not exist
 * @throws JobDeleteError if the job is still in-progress or deletion fails
 */
export async function deleteJob(
  jobId: string,
  options: { removeAudio?: boolean } = {},
): Promise<void> {
  const { removeAudio = true } = options;
  const supabase = createServerSupabaseClient();

  // Fetch the job to verify existence and status
  const job = await getJobPartial<{
    id: string;
    status: string;
    audio_storage_path: string | null;
  }>(jobId, "id, status, audio_storage_path");

  // Only allow deletion of terminal jobs
  if (job.status !== "completed" && job.status !== "failed") {
    throw new JobDeleteError(
      jobId,
      "Only completed or failed jobs can be deleted",
    );
  }

  // Remove audio from storage if requested
  if (removeAudio && job.audio_storage_path) {
    const { error: storageError } = await supabase.storage
      .from("dubbed-audio")
      .remove([job.audio_storage_path]);

    if (storageError) {
      console.warn(
        `Failed to delete audio file for job ${jobId}:`,
        storageError,
      );
      // Continue with row deletion even if storage cleanup fails
    }
  }

  // Delete the row
  const { error } = await supabase
    .from("dubbing_jobs")
    .delete()
    .eq("id", jobId);

  if (error) {
    console.error("Failed to delete dubbing job:", error);
    throw new JobDeleteError(jobId, error.message);
  }
}
