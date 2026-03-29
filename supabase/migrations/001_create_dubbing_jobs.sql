-- ============================================================================
-- Nexus: Dubbing Jobs Schema
-- Single global store for podcast conversion jobs (no auth / no RLS)
-- ============================================================================

-- Create enum-like status check via constraint
CREATE TABLE IF NOT EXISTS dubbing_jobs (
  -- Primary key
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- YouTube metadata
  youtube_url TEXT NOT NULL,
  video_id TEXT NOT NULL,
  title TEXT,
  thumbnail_url TEXT,
  duration_seconds DOUBLE PRECISION,

  -- Pipeline state
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN (
      'pending',
      'downloading',
      'transcribing',
      'translating',
      'synthesizing',
      'merging',
      'completed',
      'failed'
    )),
  progress INTEGER NOT NULL DEFAULT 0
    CHECK (progress >= 0 AND progress <= 100),
  error_message TEXT,

  -- Audio output
  audio_storage_path TEXT,

  -- Speaker & transcript data (stored as JSONB for flexibility)
  speaker_count INTEGER,
  speaker_voice_mapping JSONB,
  transcript_original JSONB,
  transcript_translated JSONB,

  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  failed_at TIMESTAMPTZ
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

-- Listing jobs newest-first
CREATE INDEX IF NOT EXISTS idx_dubbing_jobs_created_at
  ON dubbing_jobs (created_at DESC);

-- Dedup check: lookup by YouTube video ID
CREATE INDEX IF NOT EXISTS idx_dubbing_jobs_video_id
  ON dubbing_jobs (video_id);

-- Quick filtering by status (active jobs dashboard, cleanup queries)
CREATE INDEX IF NOT EXISTS idx_dubbing_jobs_status
  ON dubbing_jobs (status);

-- ---------------------------------------------------------------------------
-- Auto-update updated_at on row modification
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_dubbing_jobs_updated_at
  BEFORE UPDATE ON dubbing_jobs
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- ---------------------------------------------------------------------------
-- Row Level Security: disabled (no auth, single global store, personal use)
-- ---------------------------------------------------------------------------

ALTER TABLE dubbing_jobs ENABLE ROW LEVEL SECURITY;

-- Allow all operations for anonymous/authenticated users (no auth required)
CREATE POLICY "Allow all access to dubbing_jobs"
  ON dubbing_jobs
  FOR ALL
  USING (true)
  WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- Enable Realtime so the frontend can subscribe to status/progress changes
-- ---------------------------------------------------------------------------

ALTER PUBLICATION supabase_realtime ADD TABLE dubbing_jobs;
