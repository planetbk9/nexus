/**
 * Dubbing job types, status definitions, and list utilities
 */

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

export type DubbingStatus =
  | "pending"
  | "downloading"
  | "transcribing"
  | "translating"
  | "synthesizing"
  | "merging"
  | "completed"
  | "failed";

/** Status values that indicate the job is still in-progress */
export const ACTIVE_STATUSES: DubbingStatus[] = [
  "pending",
  "downloading",
  "transcribing",
  "translating",
  "synthesizing",
  "merging",
];

/** Check whether a status represents an active (non-terminal) job */
export function isActiveStatus(status: DubbingStatus): boolean {
  return ACTIVE_STATUSES.includes(status);
}

// ---------------------------------------------------------------------------
// Transcript segment
// ---------------------------------------------------------------------------

export interface TranscriptSegment {
  /** Speaker label (e.g. "SPEAKER_00") */
  speaker: string;
  /** Segment start time in seconds */
  start: number;
  /** Segment end time in seconds */
  end: number;
  /** Text content */
  text: string;
}

// ---------------------------------------------------------------------------
// Speaker voice mapping
// ---------------------------------------------------------------------------

/** Maps detected speaker IDs to assigned ElevenLabs voice IDs */
export interface SpeakerVoiceMapping {
  [speakerId: string]: {
    voice_id: string;
    /** Inferred gender used for voice pool selection */
    gender: "male" | "female" | "unknown";
  };
}

// ---------------------------------------------------------------------------
// Core dubbing job model
// ---------------------------------------------------------------------------

export interface DubbingJob {
  /** Unique identifier (UUID) for the dubbing job */
  id: string;

  // -- YouTube metadata --
  /** Original YouTube video URL */
  youtube_url: string;
  /** Extracted YouTube video ID */
  video_id: string;
  /** YouTube video title */
  title: string | null;
  /** YouTube video thumbnail URL */
  thumbnail_url: string | null;
  /** Original video duration in seconds */
  duration_seconds: number | null;

  // -- Pipeline state --
  /** Current dubbing pipeline status */
  status: DubbingStatus;
  /** Dubbing progress percentage 0-100 */
  progress: number;
  /** Error description if dubbing failed */
  error_message: string | null;

  // -- Audio output --
  /** Supabase Storage path to the dubbed Korean audio file */
  audio_storage_path: string | null;

  // -- Speaker & transcript data --
  /** Number of detected speakers in the original audio */
  speaker_count: number | null;
  /** Mapping of detected speaker IDs → ElevenLabs voice IDs */
  speaker_voice_mapping: SpeakerVoiceMapping | null;
  /** Original English transcript segments with speaker labels & timestamps */
  transcript_original: TranscriptSegment[] | null;
  /** Korean translated transcript segments with speaker labels */
  transcript_translated: TranscriptSegment[] | null;

  // -- Timestamps --
  /** ISO-8601 timestamp when dubbing was requested */
  created_at: string;
  /** ISO-8601 timestamp when the row was last updated */
  updated_at: string;
  /** ISO-8601 timestamp when dubbing finished (null if not yet completed) */
  completed_at: string | null;
  /** ISO-8601 timestamp when the job failed (null if not failed) */
  failed_at: string | null;
}

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

/**
 * Sort dubbing jobs newest-first by `created_at`.
 * Returns a new array (does not mutate the original).
 */
export function sortJobsNewestFirst(jobs: DubbingJob[]): DubbingJob[] {
  return [...jobs].sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

// ---------------------------------------------------------------------------
// API request / response types
// ---------------------------------------------------------------------------

/** POST /api/dub request body */
export interface CreateDubRequest {
  url: string;
}

/** POST /api/dub response body */
export interface CreateDubResponse {
  job_id: string;
  status: DubbingStatus;
}

/** Generic API error response */
export interface ApiErrorResponse {
  error: string;
  details?: string;
}

// ---------------------------------------------------------------------------
// Supabase row type (matches the DB schema 1:1)
// ---------------------------------------------------------------------------

/**
 * Database row type — identical shape to DubbingJob but useful
 * as a branded alias so DB-layer code is explicit about what it handles.
 */
export type DubbingJobRow = DubbingJob;
