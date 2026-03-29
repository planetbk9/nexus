/**
 * Main audio processing pipeline for dubbing.
 *
 * Orchestrates the full dubbing workflow:
 * 1. Speaker diarization  - identify distinct speakers, classify gender
 * 2. Voice assignment      - map each speaker to a differentiated ElevenLabs voice
 * 3. Tone analysis         - detect formality, energy, humor per segment
 * 4. TTS synthesis         - route each segment to its assigned voice
 *
 * This module ties together all sub-modules (diarization, voice-pool, tone-analysis,
 * tts) into a single coherent pipeline entry point that the Edge Function calls.
 *
 * Designed for chunked execution within Supabase Edge Function 150s time limits.
 */

import type {
  TranscriptSegment,
  SpeakerVoiceMapping,
} from "@/types/dubbing";
import { diarizeSpeakers, type DiarizationResult } from "./diarization";
import { VoiceAssignmentManager, type VoiceAssignmentSnapshot } from "./voice-pool";
import { analyzeTranscriptTone, type ToneAnalysisResult } from "./tone-analysis";
import {
  synthesizeAllSegments,
  type SynthesisResult,
  type SynthesizedSegment,
} from "./tts";

// ---------------------------------------------------------------------------
// Pipeline stage types
// ---------------------------------------------------------------------------

export type PipelineStage =
  | "diarization"
  | "tone_analysis"
  | "synthesis"
  | "complete";

/** Progress callback for the overall pipeline */
export type PipelineProgressCallback = (
  stage: PipelineStage,
  progress: number,
  message: string,
) => void | Promise<void>;

// ---------------------------------------------------------------------------
// Pipeline result types
// ---------------------------------------------------------------------------

/** Result of the diarization + voice assignment stage */
export interface DiarizationStageResult {
  diarization: DiarizationResult;
  voiceMapping: SpeakerVoiceMapping;
  /** Serializable snapshot for cross-chunk persistence */
  voiceAssignmentSnapshot: VoiceAssignmentSnapshot;
}

/** Result of the full audio processing pipeline */
export interface AudioProcessingResult {
  /** Diarization results with speaker profiles */
  diarization: DiarizationResult;
  /** Speaker -> voice mapping */
  voiceMapping: SpeakerVoiceMapping;
  /** Tone analysis results */
  toneAnalysis: ToneAnalysisResult;
  /** TTS synthesis results with audio data */
  synthesis: SynthesisResult;
  /** Serializable state for cross-chunk persistence */
  voiceAssignmentSnapshot: VoiceAssignmentSnapshot;
}

// ---------------------------------------------------------------------------
// Stage 1: Diarization + Voice Assignment
// ---------------------------------------------------------------------------

/**
 * Run speaker diarization and voice assignment on transcript segments.
 *
 * This stage:
 * 1. Extracts distinct speakers from transcript
 * 2. Classifies gender using GPT (with heuristic fallback)
 * 3. Assigns ElevenLabs voices from gender-specific pools
 *
 * Can resume from a previous voice assignment snapshot to maintain
 * consistent voice assignments across chunked pipeline invocations.
 *
 * @param segments - English transcript segments with speaker labels
 * @param existingSnapshot - Optional snapshot to resume from (cross-chunk persistence)
 * @param onProgress - Optional progress callback
 * @returns DiarizationStageResult with voice mapping and serializable snapshot
 */
export async function runDiarizationStage(
  segments: TranscriptSegment[],
  existingSnapshot?: VoiceAssignmentSnapshot,
  onProgress?: PipelineProgressCallback,
): Promise<DiarizationStageResult> {
  await onProgress?.("diarization", 0, "Starting speaker diarization...");

  // Restore existing manager if resuming from a previous chunk
  const existingManager = existingSnapshot
    ? VoiceAssignmentManager.fromSnapshot(existingSnapshot)
    : undefined;

  await onProgress?.("diarization", 20, "Extracting speakers...");

  // Run diarization (includes gender classification + voice assignment)
  // If we have an existing manager, we need to handle it specially
  let diarization: DiarizationResult;

  if (existingManager) {
    // Import functions directly for custom flow with existing manager
    const { extractSpeakers, classifyGenders, assignVoices } = await import(
      "./diarization"
    );

    await onProgress?.("diarization", 30, "Analyzing speakers...");

    const speakerMap = extractSpeakers(segments);

    await onProgress?.("diarization", 50, "Classifying speaker genders...");
    const genderMap = await classifyGenders(speakerMap);

    const profiles = Array.from(speakerMap.values()).map((sp) => ({
      ...sp,
      gender: genderMap.get(sp.id) ?? ("male" as const),
    }));

    await onProgress?.("diarization", 70, "Assigning voices...");

    const { mapping: voiceMapping, manager } = assignVoices(
      profiles,
      existingManager,
    );

    diarization = {
      speakerCount: profiles.length,
      profiles,
      voiceMapping,
      manager,
    };
  } else {
    await onProgress?.("diarization", 30, "Running full diarization...");
    diarization = await diarizeSpeakers(segments);
  }

  await onProgress?.(
    "diarization",
    100,
    `Diarization complete: ${diarization.speakerCount} speaker(s) detected`,
  );

  return {
    diarization,
    voiceMapping: diarization.voiceMapping,
    voiceAssignmentSnapshot: diarization.manager.toSnapshot(),
  };
}

// ---------------------------------------------------------------------------
// Stage 2: Tone Analysis
// ---------------------------------------------------------------------------

/**
 * Run tone analysis on transcript segments.
 *
 * Analyzes formality, energy, and humor attributes for each segment
 * to inform TTS voice settings (stability, style exaggeration, etc.)
 *
 * @param segments - Transcript segments to analyze
 * @param onProgress - Optional progress callback
 * @returns ToneAnalysisResult with per-segment and per-speaker tone data
 */
export async function runToneAnalysisStage(
  segments: TranscriptSegment[],
  onProgress?: PipelineProgressCallback,
): Promise<ToneAnalysisResult> {
  await onProgress?.("tone_analysis", 0, "Starting tone analysis...");

  const result = await analyzeTranscriptTone(segments);

  await onProgress?.(
    "tone_analysis",
    100,
    `Tone analysis complete for ${result.speakerProfiles.length} speaker(s)`,
  );

  return result;
}

// ---------------------------------------------------------------------------
// Stage 3: TTS Synthesis with Speaker Voice Routing
// ---------------------------------------------------------------------------

/**
 * Synthesize all translated segments using speaker-assigned voices.
 *
 * This is the core integration point where diarization results meet TTS:
 * - Each segment is routed to the ElevenLabs voice assigned to its speaker
 * - Voice settings are adjusted based on tone analysis for natural prosody
 * - Concurrent synthesis with rate limiting
 *
 * @param translatedSegments - Korean translated segments with speaker labels
 * @param voiceMapping - Speaker ID -> voice ID mapping from diarization
 * @param toneAnalysis - Tone analysis results for voice settings adjustment
 * @param onProgress - Optional progress callback
 * @returns SynthesisResult with all synthesized audio segments
 */
export async function runSynthesisStage(
  translatedSegments: TranscriptSegment[],
  voiceMapping: SpeakerVoiceMapping,
  toneAnalysis: ToneAnalysisResult,
  onProgress?: PipelineProgressCallback,
): Promise<SynthesisResult> {
  await onProgress?.("synthesis", 0, "Starting TTS synthesis...");

  // Narrow gender type: diarization always assigns "male" | "female",
  // but the SpeakerVoiceMapping type allows "unknown" for future-proofing.
  // Default any "unknown" to "male" for TTS voice routing.
  const narrowedMapping: Record<
    string,
    { voice_id: string; gender: "male" | "female" }
  > = {};
  for (const [speakerId, entry] of Object.entries(voiceMapping)) {
    narrowedMapping[speakerId] = {
      voice_id: entry.voice_id,
      gender: entry.gender === "female" ? "female" : "male",
    };
  }

  const result = await synthesizeAllSegments(
    translatedSegments,
    narrowedMapping,
    {
      segmentTones: toneAnalysis.segmentTones,
      onProgress: (completed, total, speaker) => {
        const pct = Math.round((completed / total) * 100);
        onProgress?.(
          "synthesis",
          pct,
          `Synthesizing: ${completed}/${total} segments (${speaker})`,
        );
      },
    },
  );

  await onProgress?.(
    "synthesis",
    100,
    `Synthesis complete: ${result.segments.length} segments, ${result.failedSegments} failed`,
  );

  return result;
}

// ---------------------------------------------------------------------------
// Full pipeline: Diarization + Tone Analysis + Synthesis
// ---------------------------------------------------------------------------

/**
 * Run the full audio processing pipeline.
 *
 * This is the main entry point for the dubbing pipeline's audio processing
 * stages. It orchestrates:
 *
 * 1. **Speaker Diarization** - Extract speakers from the original English
 *    transcript, classify their gender, and assign distinct ElevenLabs voices
 *    from gender-specific pools.
 *
 * 2. **Tone Analysis** - Analyze each segment's formality, energy, and humor
 *    to adjust TTS voice settings for natural-sounding Korean output.
 *
 * 3. **TTS Synthesis** - Route each translated Korean segment to its assigned
 *    speaker voice and synthesize audio via ElevenLabs API. Each speaker gets
 *    a unique voice ensuring clear differentiation in the final audio.
 *
 * The pipeline supports cross-chunk persistence via VoiceAssignmentSnapshot:
 * if the Edge Function hits the 150s limit and needs to resume, the snapshot
 * ensures voice assignments remain consistent.
 *
 * @param originalSegments - English transcript segments with speaker labels
 * @param translatedSegments - Korean translated segments (1:1 with original)
 * @param options - Optional: existing voice snapshot, progress callback
 * @returns AudioProcessingResult with all pipeline outputs
 *
 * @example
 * ```ts
 * const result = await runAudioProcessingPipeline(
 *   englishSegments,
 *   koreanSegments,
 *   {
 *     onProgress: async (stage, pct, msg) => {
 *       await updateJob(jobId, {
 *         status: stage === "synthesis" ? "synthesizing" : "transcribing",
 *         progress: pct,
 *       });
 *     },
 *   },
 * );
 *
 * // result.synthesis.segments contains audio data per segment
 * // result.voiceMapping shows speaker -> voice assignments
 * ```
 */
export async function runAudioProcessingPipeline(
  originalSegments: TranscriptSegment[],
  translatedSegments: TranscriptSegment[],
  options?: {
    /** Resume from existing voice assignment snapshot */
    existingVoiceSnapshot?: VoiceAssignmentSnapshot;
    /** Progress callback */
    onProgress?: PipelineProgressCallback;
  },
): Promise<AudioProcessingResult> {
  const { existingVoiceSnapshot, onProgress } = options ?? {};

  // ── Stage 1: Diarization + Voice Assignment ──────────────────────────
  console.log("[pipeline] Starting Stage 1: Diarization + Voice Assignment");

  const diarizationResult = await runDiarizationStage(
    originalSegments,
    existingVoiceSnapshot,
    onProgress,
  );

  console.log(
    `[pipeline] Stage 1 complete: ${diarizationResult.diarization.speakerCount} speakers, ` +
      `voice mapping: ${JSON.stringify(
        Object.fromEntries(
          Object.entries(diarizationResult.voiceMapping).map(([k, v]) => [
            k,
            v.voice_id,
          ]),
        ),
      )}`,
  );

  // ── Stage 2: Tone Analysis ───────────────────────────────────────────
  // Run on original English segments (tone detection works better on English)
  console.log("[pipeline] Starting Stage 2: Tone Analysis");

  const toneAnalysis = await runToneAnalysisStage(
    originalSegments,
    onProgress,
  );

  // ── Stage 3: TTS Synthesis ───────────────────────────────────────────
  console.log("[pipeline] Starting Stage 3: TTS Synthesis");

  const synthesis = await runSynthesisStage(
    translatedSegments,
    diarizationResult.voiceMapping,
    toneAnalysis,
    onProgress,
  );

  // ── Complete ─────────────────────────────────────────────────────────
  await onProgress?.(
    "complete",
    100,
    `Pipeline complete: ${synthesis.segments.length} audio segments`,
  );

  return {
    diarization: diarizationResult.diarization,
    voiceMapping: diarizationResult.voiceMapping,
    toneAnalysis,
    synthesis,
    voiceAssignmentSnapshot: diarizationResult.voiceAssignmentSnapshot,
  };
}

// ---------------------------------------------------------------------------
// Chunked synthesis helper
// ---------------------------------------------------------------------------

/**
 * Synthesize a subset of segments (for chunked Edge Function execution).
 *
 * When the full pipeline can't complete within the 150s Edge Function limit,
 * use this to process segments in batches. The voiceMapping and toneAnalysis
 * from a previous full diarization run are reused.
 *
 * @param translatedSegments - Subset of Korean translated segments to process
 * @param voiceMapping - Speaker voice mapping from prior diarization
 * @param toneAnalysis - Tone analysis from prior run (per-segment, full array)
 * @param segmentOffset - Index offset for tone data alignment
 * @param onProgress - Optional progress callback
 * @returns SynthesisResult for this chunk
 */
export async function synthesizeChunk(
  translatedSegments: TranscriptSegment[],
  voiceMapping: SpeakerVoiceMapping,
  toneAnalysis: ToneAnalysisResult,
  segmentOffset: number,
  onProgress?: PipelineProgressCallback,
): Promise<SynthesisResult> {
  // Slice the tone data to match the chunk
  const chunkTones = toneAnalysis.segmentTones.slice(
    segmentOffset,
    segmentOffset + translatedSegments.length,
  );

  const chunkToneAnalysis: ToneAnalysisResult = {
    segmentTones: chunkTones,
    speakerProfiles: toneAnalysis.speakerProfiles,
  };

  return runSynthesisStage(
    translatedSegments,
    voiceMapping,
    chunkToneAnalysis,
    onProgress,
  );
}

// ---------------------------------------------------------------------------
// Utility: Collect audio segments into ordered buffer list
// ---------------------------------------------------------------------------

/**
 * Collect synthesized segments into an ordered list of audio buffers,
 * ready for concatenation/merging.
 *
 * Returns audio data in chronological order (by original segment start time).
 * Gaps between segments can be optionally filled with silence.
 */
export function collectOrderedAudio(
  synthesisResult: SynthesisResult,
): Array<{
  audioData: ArrayBuffer;
  startTime: number;
  endTime: number;
  speakerId: string;
  voiceId: string;
}> {
  return synthesisResult.segments
    .sort((a, b) => a.startTime - b.startTime)
    .map((seg) => ({
      audioData: seg.audioData,
      startTime: seg.startTime,
      endTime: seg.endTime,
      speakerId: seg.speakerId,
      voiceId: seg.voiceId,
    }));
}
