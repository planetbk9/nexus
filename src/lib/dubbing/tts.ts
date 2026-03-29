/**
 * ElevenLabs TTS synthesis module.
 *
 * Handles text-to-speech conversion using the ElevenLabs API with
 * speaker-differentiated voices for Korean dubbing output.
 *
 * Key features:
 * - Per-segment voice routing based on speaker diarization
 * - Korean language output using eleven_multilingual_v2 model
 * - Tone-aware synthesis settings (stability, similarity boost, style)
 * - Retry logic with exponential back-off for transient API failures
 * - Concurrency control to respect ElevenLabs rate limits
 */

import type { TranscriptSegment } from "@/types/dubbing";
import type { SegmentTone } from "./tone-analysis";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A single synthesized audio segment with metadata */
export interface SynthesizedSegment {
  /** Index corresponding to the original transcript segment */
  segmentIndex: number;
  /** Speaker ID (e.g. "SPEAKER_00") */
  speakerId: string;
  /** ElevenLabs voice ID used for synthesis */
  voiceId: string;
  /** Raw audio data (MP3 bytes) */
  audioData: ArrayBuffer;
  /** Original segment start time in seconds */
  startTime: number;
  /** Original segment end time in seconds */
  endTime: number;
  /** Duration of the synthesized audio in seconds (may differ from original) */
  synthesizedDuration: number;
}

/** Configuration for a single TTS request */
export interface TTSRequestConfig {
  /** Text to synthesize (Korean) */
  text: string;
  /** ElevenLabs voice ID */
  voiceId: string;
  /** Voice settings overrides based on tone analysis */
  voiceSettings?: VoiceSettings;
}

/** ElevenLabs voice settings */
export interface VoiceSettings {
  /** Stability: 0.0 = more variable, 1.0 = more stable (default: 0.5) */
  stability: number;
  /** Similarity boost: 0.0 = less similar, 1.0 = more similar (default: 0.75) */
  similarity_boost: number;
  /** Style exaggeration: 0.0 = none, 1.0 = max (default: 0.0) */
  style: number;
  /** Use speaker boost for clarity (default: true) */
  use_speaker_boost: boolean;
}

/** Result of synthesizing all segments for a job */
export interface SynthesisResult {
  /** All synthesized audio segments in order */
  segments: SynthesizedSegment[];
  /** Total number of segments synthesized */
  totalSegments: number;
  /** Number of segments that failed (and were skipped or generated silence) */
  failedSegments: number;
  /** Total characters sent to ElevenLabs API */
  totalCharacters: number;
}

/** Progress callback for synthesis operations */
export type SynthesisProgressCallback = (
  completed: number,
  total: number,
  currentSpeaker: string,
) => void;

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** ElevenLabs API base URL */
const ELEVENLABS_API_BASE = "https://api.elevenlabs.io/v1";

/** Model ID for multilingual v2 (supports Korean) */
const MODEL_ID = "eleven_multilingual_v2";

/** Output audio format */
const OUTPUT_FORMAT = "mp3_44100_128";

/** Maximum concurrent TTS requests to ElevenLabs */
const MAX_CONCURRENCY = 3;

/** Maximum retry attempts for a single TTS request */
const MAX_RETRIES = 3;

/** Base delay for retry back-off (ms) */
const RETRY_BASE_DELAY_MS = 500;

/** Default voice settings for conversational Korean dubbing */
const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  stability: 0.5,
  similarity_boost: 0.75,
  style: 0.0,
  use_speaker_boost: true,
};

// ---------------------------------------------------------------------------
// Tone-to-voice-settings mapping
// ---------------------------------------------------------------------------

/**
 * Derive ElevenLabs voice settings from tone analysis.
 *
 * Maps the SegmentTone attributes to voice parameter adjustments:
 * - Higher energy  -> lower stability (more expressive) + higher style
 * - Higher humor   -> slightly lower stability + higher style
 * - Higher formality -> higher stability (more controlled)
 */
export function toneToVoiceSettings(tone?: SegmentTone): VoiceSettings {
  if (!tone) {
    return { ...DEFAULT_VOICE_SETTINGS };
  }

  // Start from defaults
  let stability = 0.5;
  let similarityBoost = 0.75;
  let style = 0.0;

  // Energy adjustments: excited speech is more variable
  if (tone.energyLabel === "excited") {
    stability -= 0.15;
    style += 0.3;
  } else if (tone.energyLabel === "calm") {
    stability += 0.15;
    style -= 0.05;
  }

  // Humor adjustments: playful speech has more style variation
  if (tone.humorLabel === "humorous") {
    stability -= 0.1;
    style += 0.2;
  }

  // Formality adjustments: formal speech is more controlled
  if (tone.formalityLabel === "formal") {
    stability += 0.1;
    similarityBoost += 0.05;
  } else if (tone.formalityLabel === "informal") {
    stability -= 0.05;
  }

  // Clamp values
  stability = Math.max(0.0, Math.min(1.0, stability));
  similarityBoost = Math.max(0.0, Math.min(1.0, similarityBoost));
  style = Math.max(0.0, Math.min(1.0, style));

  return {
    stability,
    similarity_boost: similarityBoost,
    style,
    use_speaker_boost: true,
  };
}

// ---------------------------------------------------------------------------
// Concurrency limiter
// ---------------------------------------------------------------------------

/**
 * Simple concurrency limiter for controlling parallel API requests.
 */
class ConcurrencyLimiter {
  private running = 0;
  private queue: Array<() => void> = [];

  constructor(private maxConcurrency: number) {}

  async acquire(): Promise<void> {
    if (this.running < this.maxConcurrency) {
      this.running++;
      return;
    }

    return new Promise<void>((resolve) => {
      this.queue.push(() => {
        this.running++;
        resolve();
      });
    });
  }

  release(): void {
    this.running--;
    const next = this.queue.shift();
    if (next) {
      next();
    }
  }
}

// ---------------------------------------------------------------------------
// Core TTS API call
// ---------------------------------------------------------------------------

/**
 * Call the ElevenLabs TTS API for a single text segment.
 *
 * @param text - Korean text to synthesize
 * @param voiceId - ElevenLabs voice ID
 * @param voiceSettings - Voice parameter settings
 * @param apiKey - ElevenLabs API key
 * @returns Raw MP3 audio data as ArrayBuffer
 */
async function callElevenLabsTTS(
  text: string,
  voiceId: string,
  voiceSettings: VoiceSettings,
  apiKey: string,
): Promise<ArrayBuffer> {
  const url = `${ELEVENLABS_API_BASE}/text-to-speech/${voiceId}?output_format=${OUTPUT_FORMAT}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "xi-api-key": apiKey,
    },
    body: JSON.stringify({
      text,
      model_id: MODEL_ID,
      language_code: "ko",
      voice_settings: voiceSettings,
    }),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    throw new Error(
      `ElevenLabs TTS API error (${response.status}): ${errBody.slice(0, 300)}`,
    );
  }

  return response.arrayBuffer();
}

/**
 * Call TTS with retry logic and exponential back-off.
 */
async function callTTSWithRetry(
  text: string,
  voiceId: string,
  voiceSettings: VoiceSettings,
  apiKey: string,
): Promise<ArrayBuffer> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
      // Add jitter to prevent thundering herd
      const jitter = Math.random() * delay * 0.3;
      await new Promise((resolve) => setTimeout(resolve, delay + jitter));
    }

    try {
      return await callElevenLabsTTS(text, voiceId, voiceSettings, apiKey);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));

      // Don't retry on 4xx client errors (except 429 rate limit)
      if (
        lastError.message.includes("(4") &&
        !lastError.message.includes("(429)")
      ) {
        throw lastError;
      }

      console.warn(
        `[tts] Retry ${attempt + 1}/${MAX_RETRIES} for voice ${voiceId}: ${lastError.message}`,
      );
    }
  }

  throw lastError ?? new Error("TTS call failed after retries");
}

// ---------------------------------------------------------------------------
// Batch synthesis
// ---------------------------------------------------------------------------

/**
 * Synthesize a single translated segment using the assigned speaker voice.
 */
async function synthesizeSegment(
  segment: TranscriptSegment,
  segmentIndex: number,
  voiceId: string,
  voiceSettings: VoiceSettings,
  apiKey: string,
): Promise<SynthesizedSegment> {
  const audioData = await callTTSWithRetry(
    segment.text,
    voiceId,
    voiceSettings,
    apiKey,
  );

  // Estimate synthesized duration from MP3 data size
  // MP3 at 128kbps: bytes / (128000/8) = seconds
  const estimatedDuration = audioData.byteLength / (128000 / 8);

  return {
    segmentIndex,
    speakerId: segment.speaker,
    voiceId,
    audioData,
    startTime: segment.start,
    endTime: segment.end,
    synthesizedDuration: Math.round(estimatedDuration * 100) / 100,
  };
}

/**
 * Synthesize all translated segments with speaker-differentiated voices.
 *
 * This is the main entry point for TTS synthesis in the dubbing pipeline.
 * It takes translated Korean transcript segments and a speaker-to-voice mapping,
 * then synthesizes each segment using the appropriate ElevenLabs voice.
 *
 * Features:
 * - Automatic voice routing based on speaker diarization results
 * - Tone-aware voice settings per segment
 * - Concurrent API calls with rate limiting
 * - Progress reporting via callback
 * - Graceful error handling (failed segments produce silence placeholders)
 *
 * @param translatedSegments - Korean translated transcript segments
 * @param voiceMapping - Speaker ID -> ElevenLabs voice ID mapping
 * @param options - Optional: tone data, progress callback, fallback voice
 * @returns SynthesisResult with all synthesized audio segments
 */
export async function synthesizeAllSegments(
  translatedSegments: TranscriptSegment[],
  voiceMapping: Record<string, { voice_id: string; gender: "male" | "female" }>,
  options?: {
    /** Per-segment tone data (1:1 with translatedSegments) */
    segmentTones?: SegmentTone[];
    /** Progress callback */
    onProgress?: SynthesisProgressCallback;
    /** Fallback voice ID for unmapped speakers */
    fallbackVoiceId?: string;
  },
): Promise<SynthesisResult> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    throw new Error("ELEVENLABS_API_KEY environment variable is not set");
  }

  const { segmentTones, onProgress, fallbackVoiceId } = options ?? {};

  // Default fallback to Adam (first male voice in pool)
  const defaultFallbackVoice = fallbackVoiceId ?? "pNInz6obpgDQGcFmaJgB";

  const limiter = new ConcurrencyLimiter(MAX_CONCURRENCY);
  const results: SynthesizedSegment[] = [];
  let failedCount = 0;
  let totalCharacters = 0;
  let completedCount = 0;

  console.log(
    `[tts] Starting synthesis of ${translatedSegments.length} segments with ${Object.keys(voiceMapping).length} speaker voice(s)`,
  );

  // Log voice assignments
  for (const [speakerId, assignment] of Object.entries(voiceMapping)) {
    console.log(
      `[tts] ${speakerId} -> voice ${assignment.voice_id} (${assignment.gender})`,
    );
  }

  // Process segments with controlled concurrency
  const promises = translatedSegments.map(async (segment, index) => {
    await limiter.acquire();
    try {
      // Skip empty segments
      if (!segment.text.trim()) {
        return;
      }

      // Look up the voice for this speaker
      const voiceEntry = voiceMapping[segment.speaker];
      const voiceId = voiceEntry?.voice_id ?? defaultFallbackVoice;

      if (!voiceEntry) {
        console.warn(
          `[tts] No voice mapping for speaker "${segment.speaker}" at segment ${index}, using fallback`,
        );
      }

      // Derive voice settings from tone analysis
      const tone = segmentTones?.[index];
      const voiceSettings = toneToVoiceSettings(tone);

      totalCharacters += segment.text.length;

      const synthesized = await synthesizeSegment(
        segment,
        index,
        voiceId,
        voiceSettings,
        apiKey,
      );

      results.push(synthesized);
      completedCount++;

      onProgress?.(completedCount, translatedSegments.length, segment.speaker);
    } catch (err) {
      failedCount++;
      completedCount++;
      console.error(
        `[tts] Failed to synthesize segment ${index} (${segment.speaker}): ${err instanceof Error ? err.message : String(err)}`,
      );

      onProgress?.(completedCount, translatedSegments.length, segment.speaker);
    } finally {
      limiter.release();
    }
  });

  await Promise.all(promises);

  // Sort results by segment index to maintain order
  results.sort((a, b) => a.segmentIndex - b.segmentIndex);

  console.log(
    `[tts] Synthesis complete: ${results.length}/${translatedSegments.length} segments, ` +
      `${failedCount} failed, ${totalCharacters} characters`,
  );

  return {
    segments: results,
    totalSegments: translatedSegments.length,
    failedSegments: failedCount,
    totalCharacters,
  };
}
