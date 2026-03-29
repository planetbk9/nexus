import { NextRequest, NextResponse } from "next/server";
import {
  getJob,
  deleteJob,
  JobNotFoundError,
  JobDeleteError,
} from "@/lib/db/jobs";
import type { DubbingJob, ApiErrorResponse } from "@/types/dubbing";

// ---------------------------------------------------------------------------
// Job status response types
// ---------------------------------------------------------------------------

/** Response body for a successful job lookup */
interface JobStatusResponse {
  job: DubbingJob;
  /** Present only when job.status === "failed" — structured error details */
  error_details?: {
    message: string;
    failed_at: string | null;
  };
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// GET /api/dub/[jobId] — Retrieve a single dubbing job by ID
// ---------------------------------------------------------------------------

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await params;

    if (!UUID_RE.test(jobId)) {
      return NextResponse.json<ApiErrorResponse>(
        { error: "Invalid job ID format" },
        { status: 400 }
      );
    }

    const job = await getJob(jobId);

    // Build response with structured error details for failed jobs
    const response: JobStatusResponse = { job };

    if (job.status === "failed" && job.error_message) {
      response.error_details = {
        message: job.error_message,
        failed_at: job.failed_at ?? job.updated_at,
      };
    }

    return NextResponse.json<JobStatusResponse>(response, { status: 200 });
  } catch (err) {
    if (err instanceof JobNotFoundError) {
      return NextResponse.json<ApiErrorResponse>(
        { error: "Job not found" },
        { status: 404 }
      );
    }
    console.error("Unexpected error in GET /api/dub/[jobId]:", err);
    return NextResponse.json<ApiErrorResponse>(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

// ---------------------------------------------------------------------------
// DELETE /api/dub/[jobId] — Delete a completed or failed dubbing job
// ---------------------------------------------------------------------------

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await params;

    if (!UUID_RE.test(jobId)) {
      return NextResponse.json<ApiErrorResponse>(
        { error: "Invalid job ID format" },
        { status: 400 }
      );
    }

    await deleteJob(jobId);

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (err) {
    if (err instanceof JobNotFoundError) {
      return NextResponse.json<ApiErrorResponse>(
        { error: "Job not found" },
        { status: 404 }
      );
    }
    if (err instanceof JobDeleteError) {
      const isConflict = (err as Error).message.includes(
        "Only completed or failed"
      );
      return NextResponse.json<ApiErrorResponse>(
        { error: err.message },
        { status: isConflict ? 409 : 500 }
      );
    }
    console.error("Unexpected error in DELETE /api/dub/[jobId]:", err);
    return NextResponse.json<ApiErrorResponse>(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
