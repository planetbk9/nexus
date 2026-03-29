/**
 * Tone analysis module for speaker transcript segments.
 *
 * Detects tone attributes from English transcript segments to inform
 * Korean TTS synthesis with appropriate prosody and style:
 *
 * - **Formality**: formal ↔ informal (affects Korean speech level / 존댓말 vs 반말)
 * - **Energy**: excited ↔ calm (affects TTS speed and emphasis)
 * - **Humor**: humorous ↔ serious (affects TTS playfulness)
 *
 * Uses GPT-4o-mini for accurate tone classification with heuristic fallback.
 */

import type { TranscriptSegment } from "@/types/dubbing";

// ---------------------------------------------------------------------------
// Tone attribute types
// ---------------------------------------------------------------------------

/** Formality level on a 0–1 scale (0 = very formal, 1 = very informal) */
export type FormalityScore = number;
/** Energy level on a 0–1 scale (0 = very calm, 1 = very excited) */
export type EnergyScore = number;
/** Humor level on a 0–1 scale (0 = very serious, 1 = very humorous) */
export type HumorScore = number;

/**
 * Tone attributes for a single transcript segment.
 */
export interface SegmentTone {
  /** Formality: 0 = formal, 1 = informal */
  formality: FormalityScore;
  /** Energy: 0 = calm, 1 = excited */
  energy: EnergyScore;
  /** Humor: 0 = serious, 1 = humorous */
  humor: HumorScore;
  /** Discrete formality label derived from score */
  formalityLabel: "formal" | "neutral" | "informal";
  /** Discrete energy label derived from score */
  energyLabel: "calm" | "neutral" | "excited";
  /** Discrete humor label derived from score */
  humorLabel: "serious" | "neutral" | "humorous";
}

/**
 * Tone profile for a single speaker, aggregated across all their segments.
 */
export interface SpeakerToneProfile {
  /** Speaker ID (e.g. "SPEAKER_00") */
  speakerId: string;
  /** Average formality across all segments */
  avgFormality: FormalityScore;
  /** Average energy across all segments */
  avgEnergy: EnergyScore;
  /** Average humor across all segments */
  avgHumor: HumorScore;
  /** Dominant formality label */
  dominantFormality: "formal" | "neutral" | "informal";
  /** Dominant energy label */
  dominantEnergy: "calm" | "neutral" | "excited";
  /** Dominant humor label */
  dominantHumor: "serious" | "neutral" | "humorous";
}

/**
 * Complete tone analysis result for a transcript.
 */
export interface ToneAnalysisResult {
  /** Per-segment tone annotations, indexed by segment position */
  segmentTones: SegmentTone[];
  /** Aggregated tone profiles per speaker */
  speakerProfiles: SpeakerToneProfile[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Max segments to send in a single GPT batch (to stay within token limits) */
const GPT_BATCH_SIZE = 30;

/** Min text length to analyze (shorter segments get neutral defaults) */
const MIN_ANALYZABLE_LENGTH = 8;

// ---------------------------------------------------------------------------
// Label derivation helpers
// ---------------------------------------------------------------------------

function formalityLabel(score: number): "formal" | "neutral" | "informal" {
  if (score <= 0.33) return "formal";
  if (score >= 0.67) return "informal";
  return "neutral";
}

function energyLabel(score: number): "calm" | "neutral" | "excited" {
  if (score <= 0.33) return "calm";
  if (score >= 0.67) return "excited";
  return "neutral";
}

function humorLabel(score: number): "serious" | "neutral" | "humorous" {
  if (score <= 0.33) return "serious";
  if (score >= 0.67) return "humorous";
  return "neutral";
}

function buildSegmentTone(
  formality: number,
  energy: number,
  humor: number
): SegmentTone {
  return {
    formality: clamp01(formality),
    energy: clamp01(energy),
    humor: clamp01(humor),
    formalityLabel: formalityLabel(formality),
    energyLabel: energyLabel(energy),
    humorLabel: humorLabel(humor),
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/** Default neutral tone for segments too short to analyze */
const NEUTRAL_TONE: SegmentTone = buildSegmentTone(0.5, 0.5, 0.5);

// ---------------------------------------------------------------------------
// Heuristic tone analysis (fallback)
// ---------------------------------------------------------------------------

/**
 * Simple heuristic-based tone analysis using text features.
 *
 * Used when GPT is unavailable. Examines punctuation, capitalization,
 * word choice, and other surface-level signals.
 */
export function analyzeSegmentToneHeuristic(text: string): SegmentTone {
  const trimmed = text.trim();
  if (trimmed.length < MIN_ANALYZABLE_LENGTH) {
    return NEUTRAL_TONE;
  }

  // --- Formality (0 = formal, 1 = informal) ---
  let formality = 0.5;

  // Informal markers
  const informalPatterns = [
    /\b(yeah|yep|nah|nope|gonna|wanna|gotta|kinda|sorta|dunno|ain't)\b/i,
    /\b(dude|bro|man|guys|buddy|yo)\b/i,
    /\b(lol|lmao|omg|wtf|haha|hehe)\b/i,
    /\b(like|literally|basically|honestly|actually)\b/i,
    /[!]{2,}/,       // multiple exclamation marks
    /\.{3,}/,        // ellipsis
  ];
  const informalCount = informalPatterns.filter((p) => p.test(trimmed)).length;
  formality += informalCount * 0.1;

  // Formal markers
  const formalPatterns = [
    /\b(therefore|however|furthermore|consequently|moreover|nevertheless)\b/i,
    /\b(regarding|concerning|accordingly|subsequently|approximately)\b/i,
    /\b(shall|ought|whom|whereby|hereby|therein)\b/i,
    /\b(ladies and gentlemen|if you will|as it were|one might say)\b/i,
  ];
  const formalCount = formalPatterns.filter((p) => p.test(trimmed)).length;
  formality -= formalCount * 0.15;

  // Contractions signal informality
  const contractionCount = (trimmed.match(/\b\w+'(t|s|re|ve|ll|d|m)\b/gi) || []).length;
  formality += Math.min(contractionCount * 0.05, 0.2);

  // --- Energy (0 = calm, 1 = excited) ---
  let energy = 0.4;

  // Exclamation marks
  const exclamationCount = (trimmed.match(/!/g) || []).length;
  energy += Math.min(exclamationCount * 0.15, 0.4);

  // ALL CAPS words (excluding common acronyms like "I", "AI", "US")
  const capsWords = (trimmed.match(/\b[A-Z]{2,}\b/g) || []).filter(
    (w) => !["AI", "US", "UK", "OK", "TV", "IT", "HR", "PR", "CEO", "CTO", "PhD"].includes(w)
  );
  energy += Math.min(capsWords.length * 0.1, 0.3);

  // Excitement words
  const excitedPatterns = [
    /\b(amazing|awesome|incredible|fantastic|insane|crazy|wild|unbelievable)\b/i,
    /\b(wow|whoa|oh my god|oh my gosh|holy|no way)\b/i,
    /\b(love|loved|loving|super|absolutely|totally)\b/i,
  ];
  energy += excitedPatterns.filter((p) => p.test(trimmed)).length * 0.1;

  // Question marks suggest engaged tone
  const questionCount = (trimmed.match(/\?/g) || []).length;
  energy += Math.min(questionCount * 0.05, 0.15);

  // Calm markers
  const calmPatterns = [
    /\b(perhaps|maybe|somewhat|slightly|rather|quite)\b/i,
    /\b(in my opinion|i think|it seems|it appears)\b/i,
  ];
  energy -= calmPatterns.filter((p) => p.test(trimmed)).length * 0.1;

  // --- Humor (0 = serious, 1 = humorous) ---
  let humor = 0.3;

  const humorPatterns = [
    /\b(haha|hehe|lol|lmao|rofl)\b/i,
    /\b(joke|joking|kidding|funny|hilarious|laughing)\b/i,
    /\b(just kidding|no but seriously|i'm messing with you)\b/i,
    /[😂🤣😄😆😜]/,
  ];
  humor += humorPatterns.filter((p) => p.test(trimmed)).length * 0.15;

  // Sarcasm / irony signals (rough heuristic)
  if (/\b(sure|right|oh really|totally)\b/i.test(trimmed) && /[.]{3}|\.$/i.test(trimmed)) {
    humor += 0.1;
  }

  return buildSegmentTone(formality, energy, humor);
}

// ---------------------------------------------------------------------------
// GPT-based tone analysis
// ---------------------------------------------------------------------------

/**
 * Raw GPT response shape for a single segment.
 */
interface GptToneEntry {
  formality: number;
  energy: number;
  humor: number;
}

/**
 * Analyze a batch of transcript segments for tone using GPT-4o-mini.
 */
async function gptToneAnalysisBatch(
  segments: Array<{ index: number; text: string; speaker: string }>,
  apiKey: string
): Promise<Map<number, GptToneEntry>> {
  const segmentList = segments
    .map(
      (s) =>
        `[${s.index}] (${s.speaker}): "${s.text.slice(0, 300)}"`
    )
    .join("\n");

  const prompt = `Analyze the tone of each transcript segment below. For each segment, provide three scores from 0.0 to 1.0:

- **formality**: 0.0 = very formal, 1.0 = very informal/casual
- **energy**: 0.0 = very calm/subdued, 1.0 = very excited/animated
- **humor**: 0.0 = very serious, 1.0 = very humorous/playful

Consider:
- Word choice, slang, contractions (formality)
- Punctuation, capitalization, exclamations (energy)
- Jokes, sarcasm, wordplay, laughter markers (humor)

Segments:
${segmentList}

Respond with ONLY a JSON array where each element has: {"i": <segment_index>, "f": <formality>, "e": <energy>, "h": <humor>}
Example: [{"i": 0, "f": 0.7, "e": 0.5, "h": 0.3}]`;

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content:
            "You are a speech tone analysis assistant. You classify the tone of transcript segments along formality, energy, and humor dimensions. Always respond with valid JSON only.",
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.1,
      max_tokens: 2048,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(
      `OpenAI API error (${response.status}): ${errText.slice(0, 200)}`
    );
  }

  const data = await response.json();
  const content: string = data.choices?.[0]?.message?.content ?? "";

  // Parse JSON from response (handle markdown code blocks)
  const jsonStr = content
    .replace(/```json\s*/g, "")
    .replace(/```\s*/g, "")
    .trim();

  const parsed = JSON.parse(jsonStr) as Array<{
    i: number;
    f: number;
    e: number;
    h: number;
  }>;

  const result = new Map<number, GptToneEntry>();
  for (const entry of parsed) {
    result.set(entry.i, {
      formality: entry.f,
      energy: entry.e,
      humor: entry.h,
    });
  }

  return result;
}

// ---------------------------------------------------------------------------
// Speaker profile aggregation
// ---------------------------------------------------------------------------

/**
 * Aggregate per-segment tones into per-speaker profiles.
 */
function aggregateSpeakerProfiles(
  segments: TranscriptSegment[],
  segmentTones: SegmentTone[]
): SpeakerToneProfile[] {
  const speakerTones = new Map<
    string,
    { formalities: number[]; energies: number[]; humors: number[] }
  >();

  for (let i = 0; i < segments.length; i++) {
    const speaker = segments[i].speaker;
    const tone = segmentTones[i];

    if (!speakerTones.has(speaker)) {
      speakerTones.set(speaker, {
        formalities: [],
        energies: [],
        humors: [],
      });
    }

    const acc = speakerTones.get(speaker)!;
    acc.formalities.push(tone.formality);
    acc.energies.push(tone.energy);
    acc.humors.push(tone.humor);
  }

  const profiles: SpeakerToneProfile[] = [];
  for (const [speakerId, acc] of speakerTones) {
    const avg = (arr: number[]) =>
      arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0.5;

    const avgF = avg(acc.formalities);
    const avgE = avg(acc.energies);
    const avgH = avg(acc.humors);

    profiles.push({
      speakerId,
      avgFormality: Math.round(avgF * 100) / 100,
      avgEnergy: Math.round(avgE * 100) / 100,
      avgHumor: Math.round(avgH * 100) / 100,
      dominantFormality: formalityLabel(avgF),
      dominantEnergy: energyLabel(avgE),
      dominantHumor: humorLabel(avgH),
    });
  }

  return profiles;
}

// ---------------------------------------------------------------------------
// Main tone analysis entry point
// ---------------------------------------------------------------------------

/**
 * Analyze tone attributes for all transcript segments.
 *
 * This is the main entry point for tone analysis. It:
 * 1. Attempts GPT-based analysis for accurate tone detection
 * 2. Falls back to heuristic analysis if GPT is unavailable
 * 3. Aggregates results into per-speaker tone profiles
 *
 * The returned `SegmentTone` array is 1:1 with the input `segments` array,
 * so `result.segmentTones[i]` corresponds to `segments[i]`.
 *
 * @param segments - Transcript segments with speaker labels
 * @returns ToneAnalysisResult with per-segment and per-speaker tone data
 */
export async function analyzeTranscriptTone(
  segments: TranscriptSegment[]
): Promise<ToneAnalysisResult> {
  if (segments.length === 0) {
    return { segmentTones: [], speakerProfiles: [] };
  }

  const openaiApiKey = process.env.OPENAI_API_KEY;

  let segmentTones: SegmentTone[];

  if (!openaiApiKey) {
    console.warn(
      "[tone-analysis] OPENAI_API_KEY not set — using heuristic tone analysis"
    );
    segmentTones = segments.map((s) => analyzeSegmentToneHeuristic(s.text));
  } else {
    try {
      segmentTones = await gptToneAnalysis(segments, openaiApiKey);
    } catch (err) {
      console.error(
        "[tone-analysis] GPT tone analysis failed, falling back to heuristics:",
        err
      );
      segmentTones = segments.map((s) => analyzeSegmentToneHeuristic(s.text));
    }
  }

  const speakerProfiles = aggregateSpeakerProfiles(segments, segmentTones);

  // Log summary
  for (const profile of speakerProfiles) {
    console.log(
      `[tone-analysis] ${profile.speakerId}: ` +
        `formality=${profile.dominantFormality} (${profile.avgFormality}), ` +
        `energy=${profile.dominantEnergy} (${profile.avgEnergy}), ` +
        `humor=${profile.dominantHumor} (${profile.avgHumor})`
    );
  }

  return { segmentTones, speakerProfiles };
}

/**
 * Full GPT-based tone analysis with batching for large transcripts.
 */
async function gptToneAnalysis(
  segments: TranscriptSegment[],
  apiKey: string
): Promise<SegmentTone[]> {
  // Initialize all segments with neutral defaults
  const results: SegmentTone[] = segments.map(() => ({ ...NEUTRAL_TONE }));

  // Collect analyzable segments (skip very short ones)
  const analyzable: Array<{ index: number; text: string; speaker: string }> =
    [];
  for (let i = 0; i < segments.length; i++) {
    const text = segments[i].text.trim();
    if (text.length >= MIN_ANALYZABLE_LENGTH) {
      analyzable.push({ index: i, text, speaker: segments[i].speaker });
    }
  }

  if (analyzable.length === 0) {
    return results;
  }

  // Process in batches
  for (let batchStart = 0; batchStart < analyzable.length; batchStart += GPT_BATCH_SIZE) {
    const batch = analyzable.slice(batchStart, batchStart + GPT_BATCH_SIZE);

    console.log(
      `[tone-analysis] Analyzing batch ${Math.floor(batchStart / GPT_BATCH_SIZE) + 1}/${Math.ceil(analyzable.length / GPT_BATCH_SIZE)} (${batch.length} segments)`
    );

    const batchResults = await gptToneAnalysisBatch(batch, apiKey);

    for (const seg of batch) {
      const gptResult = batchResults.get(seg.index);
      if (gptResult) {
        results[seg.index] = buildSegmentTone(
          gptResult.formality,
          gptResult.energy,
          gptResult.humor
        );
      } else {
        // GPT didn't return this segment — use heuristic
        results[seg.index] = analyzeSegmentToneHeuristic(seg.text);
      }
    }
  }

  return results;
}
