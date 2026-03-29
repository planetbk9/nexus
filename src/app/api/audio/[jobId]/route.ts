import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getJobPartial, JobNotFoundError } from "@/lib/db/jobs";
import type { ApiErrorResponse } from "@/types/dubbing";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BUCKET = "dubbed-audio";

// ---------------------------------------------------------------------------
// GET /api/audio/[jobId] — Stream dubbed audio from Supabase Storage
//
// Supports HTTP Range requests so the browser can seek without downloading
// the entire file. This is critical for:
// - Background playback (Media Session API)
// - Seek/scrub in the player
// - Efficient chunked streaming
// ---------------------------------------------------------------------------

export async function GET(
  request: NextRequest,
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

    // Look up the job to get the storage path
    let job: { id: string; status: string; audio_storage_path: string | null };
    try {
      job = await getJobPartial<{
        id: string;
        status: string;
        audio_storage_path: string | null;
      }>(jobId, "id, status, audio_storage_path");
    } catch (err) {
      if (err instanceof JobNotFoundError) {
        return NextResponse.json<ApiErrorResponse>(
          { error: "Job not found" },
          { status: 404 }
        );
      }
      throw err;
    }

    if (job.status !== "completed" || !job.audio_storage_path) {
      return NextResponse.json<ApiErrorResponse>(
        { error: "Audio not yet available" },
        { status: 404 }
      );
    }

    const storagePath = job.audio_storage_path;

    // ------------------------------------------------------------------
    // Get a signed URL (valid for 1 hour) to proxy the audio.
    // We proxy instead of redirecting so that:
    //   1. The client doesn't need to know about Supabase
    //   2. We can add cache headers
    //   3. CORS is simpler
    // ------------------------------------------------------------------
    const supabase = createServerSupabaseClient();
    const { data: signedUrlData, error: signedError } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(storagePath, 3600); // 1 hour

    if (signedError || !signedUrlData?.signedUrl) {
      console.error("Failed to create signed URL:", signedError);
      return NextResponse.json<ApiErrorResponse>(
        { error: "Failed to access audio file" },
        { status: 500 }
      );
    }

    // ------------------------------------------------------------------
    // Proxy the request to Supabase Storage, forwarding Range headers
    // ------------------------------------------------------------------
    const rangeHeader = request.headers.get("range");

    const proxyHeaders: HeadersInit = {};
    if (rangeHeader) {
      proxyHeaders["Range"] = rangeHeader;
    }

    const upstream = await fetch(signedUrlData.signedUrl, {
      headers: proxyHeaders,
    });

    if (!upstream.ok && upstream.status !== 206) {
      console.error(
        `Upstream storage error: ${upstream.status} ${upstream.statusText}`
      );
      return NextResponse.json<ApiErrorResponse>(
        { error: "Failed to stream audio" },
        { status: 502 }
      );
    }

    // Build response headers
    const responseHeaders = new Headers();

    // Forward essential headers from upstream
    const forwardHeaders = [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges",
    ];
    for (const h of forwardHeaders) {
      const val = upstream.headers.get(h);
      if (val) responseHeaders.set(h, val);
    }

    // Ensure content-type is set (fallback to mp3)
    if (!responseHeaders.has("content-type")) {
      responseHeaders.set("content-type", "audio/mpeg");
    }

    // Enable range requests
    if (!responseHeaders.has("accept-ranges")) {
      responseHeaders.set("accept-ranges", "bytes");
    }

    // Cache for 1 day on CDN, 1 hour in browser
    responseHeaders.set(
      "cache-control",
      "public, max-age=3600, s-maxage=86400"
    );

    // Return the stream
    return new Response(upstream.body, {
      status: upstream.status, // 200 or 206
      headers: responseHeaders,
    });
  } catch (err) {
    console.error("Unexpected error in GET /api/audio/[jobId]:", err);
    return NextResponse.json<ApiErrorResponse>(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
