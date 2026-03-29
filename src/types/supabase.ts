/**
 * Supabase database type definitions for the Nexus project.
 * Generated manually to match supabase/migrations/001_create_dubbing_jobs.sql
 *
 * These types provide type-safe access to the Supabase client.
 */

import type { TranscriptSegment, SpeakerVoiceMapping, DubbingStatus } from "./dubbing";

// ---------------------------------------------------------------------------
// Database schema types
// ---------------------------------------------------------------------------

export type Database = {
  public: {
    Tables: {
      dubbing_jobs: {
        Row: DubbingJobsRow;
        Insert: DubbingJobsInsert;
        Update: DubbingJobsUpdate;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

// ---------------------------------------------------------------------------
// dubbing_jobs table types
// ---------------------------------------------------------------------------

/** Full row as returned by SELECT — must be `type` (not interface) to extend Record<string, unknown> */
export type DubbingJobsRow = {
  id: string;
  youtube_url: string;
  video_id: string;
  title: string | null;
  thumbnail_url: string | null;
  duration_seconds: number | null;
  status: DubbingStatus;
  progress: number;
  error_message: string | null;
  audio_storage_path: string | null;
  speaker_count: number | null;
  speaker_voice_mapping: SpeakerVoiceMapping | null;
  transcript_original: TranscriptSegment[] | null;
  transcript_translated: TranscriptSegment[] | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  failed_at: string | null;
};

/** Fields for INSERT (required + optional with defaults) — must be `type` (not interface) */
export type DubbingJobsInsert = {
  id?: string;
  youtube_url: string;
  video_id: string;
  title?: string | null;
  thumbnail_url?: string | null;
  duration_seconds?: number | null;
  status?: DubbingStatus;
  progress?: number;
  error_message?: string | null;
  audio_storage_path?: string | null;
  speaker_count?: number | null;
  speaker_voice_mapping?: SpeakerVoiceMapping | null;
  transcript_original?: TranscriptSegment[] | null;
  transcript_translated?: TranscriptSegment[] | null;
  created_at?: string;
  updated_at?: string;
  completed_at?: string | null;
  failed_at?: string | null;
};

/** Fields for UPDATE (all optional) — must be `type` (not interface) */
export type DubbingJobsUpdate = {
  id?: string;
  youtube_url?: string;
  video_id?: string;
  title?: string | null;
  thumbnail_url?: string | null;
  duration_seconds?: number | null;
  status?: DubbingStatus;
  progress?: number;
  error_message?: string | null;
  audio_storage_path?: string | null;
  speaker_count?: number | null;
  speaker_voice_mapping?: SpeakerVoiceMapping | null;
  transcript_original?: TranscriptSegment[] | null;
  transcript_translated?: TranscriptSegment[] | null;
  updated_at?: string;
  completed_at?: string | null;
  failed_at?: string | null;
};
