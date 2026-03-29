/**
 * Speaker diarization service.
 *
 * Analyzes transcript segments (from Whisper STT with speaker labels) to:
 * 1. Extract distinct speakers and their speech statistics
 * 2. Classify gender (male/female) using GPT analysis
 * 3. Assign differentiated ElevenLabs voices from gendered pools
 *
 * The service works with Whisper's word-level or segment-level speaker
 * diarization output, where each segment is tagged with a speaker label
 * (e.g. "SPEAKER_00", "SPEAKER_01").
 */

import type { TranscriptSegment, SpeakerVoiceMapping } from "@/types/dubbing";
import { VoiceAssignmentManager } from "./voice-pool";

// ---------------------------------------------------------------------------
// Speaker profile types
// ---------------------------------------------------------------------------

export interface SpeakerProfile {
  /** Speaker ID from Whisper diarization (e.g. "SPEAKER_00") */
  id: string;
  /** Total speaking time in seconds */
  totalDuration: number;
  /** Number of segments this speaker appears in */
  segmentCount: number;
  /** Representative text samples for gender classification */
  textSamples: string[];
  /** Classified gender */
  gender: "male" | "female";
}

export interface DiarizationResult {
  /** Number of distinct speakers detected */
  speakerCount: number;
  /** Detailed profile for each speaker */
  profiles: SpeakerProfile[];
  /** Ready-to-use mapping of speaker IDs → ElevenLabs voice IDs */
  voiceMapping: SpeakerVoiceMapping;
  /** Voice assignment manager (serializable for cross-chunk persistence) */
  manager: VoiceAssignmentManager;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Maximum text samples to collect per speaker for gender classification */
const MAX_SAMPLES_PER_SPEAKER = 10;

/** Minimum segment text length to consider as a meaningful sample */
const MIN_SAMPLE_LENGTH = 5;

// ---------------------------------------------------------------------------
// Speaker extraction
// ---------------------------------------------------------------------------

/**
 * Extract distinct speakers and compute speech statistics from transcript segments.
 */
export function extractSpeakers(
  segments: TranscriptSegment[]
): Map<string, Omit<SpeakerProfile, "gender">> {
  const speakers = new Map<
    string,
    Omit<SpeakerProfile, "gender">
  >();

  for (const seg of segments) {
    const speakerId = seg.speaker;

    if (!speakers.has(speakerId)) {
      speakers.set(speakerId, {
        id: speakerId,
        totalDuration: 0,
        segmentCount: 0,
        textSamples: [],
      });
    }

    const profile = speakers.get(speakerId)!;
    profile.totalDuration += Math.max(0, seg.end - seg.start);
    profile.segmentCount += 1;

    // Collect representative text samples
    if (
      seg.text.trim().length >= MIN_SAMPLE_LENGTH &&
      profile.textSamples.length < MAX_SAMPLES_PER_SPEAKER
    ) {
      profile.textSamples.push(seg.text.trim());
    }
  }

  return speakers;
}

// ---------------------------------------------------------------------------
// Gender classification via GPT
// ---------------------------------------------------------------------------

/**
 * Classify speaker gender using GPT analysis of speech content and patterns.
 *
 * Sends representative text samples from each speaker to GPT-4o-mini
 * and asks it to infer gender based on:
 * - Pronoun usage and self-references
 * - Contextual clues in conversation
 * - Name mentions and social cues
 *
 * Falls back to alternating male/female if the API call fails.
 */
export async function classifyGenders(
  speakers: Map<string, Omit<SpeakerProfile, "gender">>
): Promise<Map<string, "male" | "female">> {
  const speakerList = Array.from(speakers.values());

  // If only one speaker, default to male
  if (speakerList.length === 0) {
    return new Map();
  }

  if (speakerList.length === 1) {
    return new Map([[speakerList[0].id, "male"]]);
  }

  const openaiApiKey = process.env.OPENAI_API_KEY;

  if (!openaiApiKey) {
    console.warn(
      "OPENAI_API_KEY not set — falling back to heuristic gender assignment"
    );
    return heuristicGenderAssignment(speakerList);
  }

  try {
    return await gptGenderClassification(speakerList, openaiApiKey);
  } catch (err) {
    console.error("GPT gender classification failed, using fallback:", err);
    return heuristicGenderAssignment(speakerList);
  }
}

/**
 * Use GPT to classify speaker genders based on speech samples.
 */
async function gptGenderClassification(
  speakers: Array<Omit<SpeakerProfile, "gender">>,
  apiKey: string
): Promise<Map<string, "male" | "female">> {
  const speakerDescriptions = speakers
    .map((s) => {
      const samples = s.textSamples.slice(0, 5).join("\n    ");
      return `${s.id} (${s.segmentCount} segments, ${Math.round(s.totalDuration)}s total):\n    ${samples}`;
    })
    .join("\n\n");

  const prompt = `Analyze the following speakers from a podcast transcript and classify each speaker's likely gender as "male" or "female".

Consider:
- Self-references and pronouns used
- Names mentioned in conversation
- Contextual clues (e.g., "as a mother", "my wife", etc.)
- Voice/speech patterns suggested by the text
- If host introduces guests with gendered terms

Speakers:
${speakerDescriptions}

Respond with ONLY a JSON object mapping speaker IDs to genders. Example:
{"SPEAKER_00": "male", "SPEAKER_01": "female"}

If you cannot determine gender from the text, make your best guess based on available clues. Every speaker must be classified as either "male" or "female".`;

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
            "You are a speech analysis assistant. You classify speaker gender from transcript text. Always respond with valid JSON only.",
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.1,
      max_tokens: 256,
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

  const parsed = JSON.parse(jsonStr) as Record<string, string>;
  const result = new Map<string, "male" | "female">();

  for (const speaker of speakers) {
    const gender = parsed[speaker.id]?.toLowerCase();
    result.set(
      speaker.id,
      gender === "female" ? "female" : "male"
    );
  }

  return result;
}

/**
 * Fallback: alternate genders when GPT is unavailable.
 *
 * Assigns the first (by segment count, descending) speaker as male,
 * then alternates. This gives a reasonable default for 2-speaker podcasts.
 */
function heuristicGenderAssignment(
  speakers: Array<Omit<SpeakerProfile, "gender">>
): Map<string, "male" | "female"> {
  // Sort by total speaking time descending (primary speaker first)
  const sorted = [...speakers].sort(
    (a, b) => b.totalDuration - a.totalDuration
  );

  const result = new Map<string, "male" | "female">();
  for (let i = 0; i < sorted.length; i++) {
    result.set(sorted[i].id, i % 2 === 0 ? "male" : "female");
  }

  return result;
}

// ---------------------------------------------------------------------------
// Voice assignment
// ---------------------------------------------------------------------------

/**
 * Assign ElevenLabs voices to each speaker based on their classified gender.
 *
 * Uses VoiceAssignmentManager to pick voices round-robin from gender-specific
 * pools. Primary speaker (most speaking time) gets the highest-priority voice.
 *
 * @returns Object with the SpeakerVoiceMapping and the manager instance
 *          (manager can be serialized for cross-chunk persistence)
 */
export function assignVoices(
  profiles: SpeakerProfile[],
  existingManager?: VoiceAssignmentManager,
): { mapping: SpeakerVoiceMapping; manager: VoiceAssignmentManager } {
  const manager = existingManager ?? new VoiceAssignmentManager();

  manager.assignBulk(
    profiles.map((p) => ({
      id: p.id,
      gender: p.gender,
      totalDuration: p.totalDuration,
    })),
  );

  return {
    mapping: manager.toSpeakerVoiceMapping(),
    manager,
  };
}

// ---------------------------------------------------------------------------
// Main diarization pipeline
// ---------------------------------------------------------------------------

/**
 * Perform full speaker diarization on transcript segments.
 *
 * This is the main entry point for the diarization service:
 * 1. Extracts distinct speakers and their speech statistics
 * 2. Classifies gender using GPT (with heuristic fallback)
 * 3. Assigns differentiated ElevenLabs voices
 *
 * @param segments - Whisper transcript segments with speaker labels
 * @returns DiarizationResult with speaker profiles and voice mapping
 */
export async function diarizeSpeakers(
  segments: TranscriptSegment[]
): Promise<DiarizationResult> {
  if (segments.length === 0) {
    return {
      speakerCount: 0,
      profiles: [],
      voiceMapping: {},
      manager: new VoiceAssignmentManager(),
    };
  }

  // Step 1: Extract distinct speakers
  const speakerMap = extractSpeakers(segments);
  console.log(
    `[diarization] Detected ${speakerMap.size} distinct speaker(s)`
  );

  // Step 2: Classify genders
  const genderMap = await classifyGenders(speakerMap);

  // Step 3: Build full profiles
  const profiles: SpeakerProfile[] = Array.from(speakerMap.values()).map(
    (sp) => ({
      ...sp,
      gender: genderMap.get(sp.id) ?? "male",
    })
  );

  // Log classification results
  for (const p of profiles) {
    console.log(
      `[diarization] ${p.id}: ${p.gender} (${p.segmentCount} segments, ${Math.round(p.totalDuration)}s)`
    );
  }

  // Step 4: Assign voices via manager
  const { mapping: voiceMapping, manager } = assignVoices(profiles);

  return {
    speakerCount: profiles.length,
    profiles,
    voiceMapping,
    manager,
  };
}
