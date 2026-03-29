import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  updateJob,
  markJobFailed,
} from "@/lib/db/jobs";

// Re-export DAL functions so existing callers don't break
export { updateJob, markJobFailed };

/** Maximum number of times to retry the Edge Function invocation */
const MAX_RETRIES = 2;
/** Delay between retry attempts (ms) — exponential back-off base */
const RETRY_BASE_DELAY_MS = 1_000;

/**
 * Sleep helper for retry delays.
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Triggers the dubbing pipeline for a given job.
 *
 * This invokes the Supabase Edge Function `dubbing-pipeline` which
 * orchestrates the full pipeline (download → transcribe → translate → TTS → merge).
 * The Edge Function is chunked to stay within the 150s execution limit.
 *
 * Called inside `after()` so it runs **after** the HTTP response is sent
 * but the serverless function stays alive on Vercel.
 *
 * Includes retry logic with exponential back-off for transient failures.
 */
export async function triggerDubbingPipeline(jobId: string): Promise<void> {
  // Update status to show the pipeline has been triggered
  await updateJob(jobId, { status: "downloading", progress: 5 });

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
      console.log(
        `Retrying pipeline trigger for job ${jobId} (attempt ${attempt + 1}/${MAX_RETRIES + 1}) after ${delay}ms`
      );
      await sleep(delay);
    }

    try {
      const supabase = createServerSupabaseClient();
      const { error } = await supabase.functions.invoke("dubbing-pipeline", {
        body: { job_id: jobId },
      });

      if (!error) {
        // Successfully invoked — the Edge Function now owns the pipeline
        console.log(`Pipeline triggered successfully for job ${jobId}`);
        return;
      }

      lastError = new Error(error.message);
      console.error(
        `Edge function invocation failed for job ${jobId} (attempt ${attempt + 1}):`,
        error
      );
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      console.error(
        `Unexpected error triggering pipeline for job ${jobId} (attempt ${attempt + 1}):`,
        err
      );
    }
  }

  // All retries exhausted — mark job as failed
  const errorMsg = lastError?.message ?? "Unknown error";
  await markJobFailed(
    jobId,
    `Pipeline trigger failed after ${MAX_RETRIES + 1} attempts: ${errorMsg}`,
    { stage: "trigger" }
  );
}
