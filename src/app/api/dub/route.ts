import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { isValidYouTubeUrl, extractVideoId } from "@/lib/validators";
import { triggerDubbingPipeline } from "@/lib/dubbing/trigger";
import {
  listJobs,
  createJob,
  findActiveJobByVideoId,
  markJobFailed,
} from "@/lib/db/jobs";
import type {
  CreateDubRequest,
  CreateDubResponse,
  ApiErrorResponse,
  DubbingJob,
  DubbingStatus,
} from "@/types/dubbing";

// ---------------------------------------------------------------------------
// GET /api/dub — List all dubbing jobs (newest first)
// ---------------------------------------------------------------------------

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const status = searchParams.get("status") as DubbingStatus | null;
    const limit = parseInt(searchParams.get("limit") ?? "50", 10);

    const jobs = await listJobs({
      status: status ?? undefined,
      limit,
    });

    return NextResponse.json<{ jobs: DubbingJob[] }>(
      { jobs },
      { status: 200 }
    );
  } catch (err) {
    console.error("Unexpected error in GET /api/dub:", err);
    return NextResponse.json<ApiErrorResponse>(
      { error: "Failed to fetch dubbing jobs" },
      { status: 500 }
    );
  }
}

// ---------------------------------------------------------------------------
// POST /api/dub — Accept a new dubbing request (non-blocking)
//
// 1. Validates input
// 2. Checks for duplicate active jobs on the same video
// 3. Creates a "pending" job row in Supabase
// 4. Returns the job ID immediately (HTTP 201)
// 5. Triggers the dubbing pipeline **after** the response is sent using
//    Next.js `after()` so the serverless function stays alive on Vercel
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as CreateDubRequest;

    // ── Validate input ──────────────────────────────────────
    if (!body.url || typeof body.url !== "string") {
      return NextResponse.json<ApiErrorResponse>(
        { error: "Missing required field: url" },
        { status: 400 }
      );
    }

    const url = body.url.trim();

    if (!isValidYouTubeUrl(url)) {
      return NextResponse.json<ApiErrorResponse>(
        { error: "Invalid YouTube URL" },
        { status: 400 }
      );
    }

    const videoId = extractVideoId(url);
    if (!videoId) {
      return NextResponse.json<ApiErrorResponse>(
        { error: "Could not extract video ID from URL" },
        { status: 400 }
      );
    }

    // ── Check for duplicate active jobs on the same video ───
    const existingJob = await findActiveJobByVideoId(videoId);

    if (existingJob) {
      return NextResponse.json<CreateDubResponse>(
        {
          job_id: existingJob.id,
          status: existingJob.status,
        },
        { status: 200 } // Return existing job instead of creating a duplicate
      );
    }

    // ── Create job record ───────────────────────────────────
    const jobId = uuidv4();

    const job = await createJob({
      id: jobId,
      youtube_url: url,
      video_id: videoId,
      status: "pending",
      progress: 0,
    }).catch((err) => {
      console.error("Failed to create dubbing job:", err);
      return null;
    });

    if (!job) {
      return NextResponse.json<ApiErrorResponse>(
        { error: "Failed to create dubbing job" },
        { status: 500 }
      );
    }

    // ── Schedule async pipeline AFTER the response is sent ──
    // `after()` ensures the serverless function stays alive on Vercel
    // even after the HTTP response has been flushed to the client.
    after(async () => {
      try {
        await triggerDubbingPipeline(jobId);
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message : String(err);
        console.error(
          `[after] Failed to trigger pipeline for job ${jobId}:`,
          err
        );
        // Mark the job as failed so the UI can display the error
        await markJobFailed(jobId, errorMessage, { stage: "trigger" });
      }
    });

    // ── Return immediately with job ID ──────────────────────
    return NextResponse.json<CreateDubResponse>(
      { job_id: jobId, status: "pending" },
      { status: 201 }
    );
  } catch (err) {
    console.error("Unexpected error in POST /api/dub:", err);
    return NextResponse.json<ApiErrorResponse>(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
