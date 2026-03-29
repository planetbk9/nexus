/**
 * ElevenLabs voice pool configuration for Korean dubbing.
 *
 * Curated male and female voices from the ElevenLabs multilingual v2 library
 * that produce high-quality Korean speech output. Voices are selected for
 * tonal variety to maximize speaker differentiation in podcast dubbing.
 *
 * Voice IDs reference the ElevenLabs voice library:
 * https://elevenlabs.io/voice-library
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface VoiceEntry {
  /** ElevenLabs voice ID */
  voice_id: string;
  /** Human-readable label */
  label: string;
  /** Gender category for pool selection */
  gender: "male" | "female";
  /** Short description of vocal characteristics */
  description: string;
  /** Priority order within the gender pool (lower = assigned first) */
  priority: number;
}

// ---------------------------------------------------------------------------
// Curated voice pool
// ---------------------------------------------------------------------------

/**
 * Curated pool of ElevenLabs voices for Korean dubbing.
 *
 * All voices use the "eleven_multilingual_v2" model which supports Korean.
 * Voices are ordered by priority within each gender pool — the first voice
 * in each pool is the "default" voice for that gender and is assigned to
 * the primary speaker (by speaking time).
 *
 * To update voices:
 * 1. Test candidate voices with Korean text via the ElevenLabs playground
 * 2. Prefer voices with clear enunciation and natural Korean prosody
 * 3. Ensure tonal diversity across the pool (deep, mid, bright, etc.)
 */
export const VOICE_POOL: VoiceEntry[] = [
  // ── Male voices ──────────────────────────────────────────────────────
  {
    voice_id: "pNInz6obpgDQGcFmaJgB",
    label: "Adam",
    gender: "male",
    description: "Deep, authoritative male voice — ideal for main host",
    priority: 0,
  },
  {
    voice_id: "ErXwobaYiN019PkySvjV",
    label: "Antoni",
    gender: "male",
    description: "Warm, conversational mid-range male voice",
    priority: 1,
  },
  {
    voice_id: "VR6AewLTigWG4xSOukaG",
    label: "Arnold",
    gender: "male",
    description: "Strong, crisp male voice with presence",
    priority: 2,
  },
  {
    voice_id: "yoZ06aMxZJJ28mfd3POQ",
    label: "Sam",
    gender: "male",
    description: "Bright, energetic male voice — good for younger speakers",
    priority: 3,
  },
  {
    voice_id: "TxGEqnHWrfWFTfGW9XjX",
    label: "Josh",
    gender: "male",
    description: "Casual, relaxed male voice with natural cadence",
    priority: 4,
  },
  {
    voice_id: "ODq5zmih8GrVes37Dizd",
    label: "Patrick",
    gender: "male",
    description: "Smooth baritone — distinctive contrast voice",
    priority: 5,
  },

  // ── Female voices ────────────────────────────────────────────────────
  {
    voice_id: "21m00Tcm4TlvDq8ikWAM",
    label: "Rachel",
    gender: "female",
    description: "Clear, professional female voice — ideal for main host",
    priority: 0,
  },
  {
    voice_id: "EXAVITQu4vr4xnSDxMaL",
    label: "Bella",
    gender: "female",
    description: "Warm, friendly mid-range female voice",
    priority: 1,
  },
  {
    voice_id: "MF3mGyEYCl7XYWbV9V6O",
    label: "Elli",
    gender: "female",
    description: "Youthful, bright female voice with clear articulation",
    priority: 2,
  },
  {
    voice_id: "jBpfuIE2acCO8z3wKNLl",
    label: "Gigi",
    gender: "female",
    description: "Expressive, animated female voice for lively segments",
    priority: 3,
  },
  {
    voice_id: "oWAxZDx7w5VEj9dCyTzz",
    label: "Grace",
    gender: "female",
    description: "Calm, mature female voice — good contrast voice",
    priority: 4,
  },
  {
    voice_id: "z9fAnlkpzviPz146aGWa",
    label: "Glinda",
    gender: "female",
    description: "Soft, gentle female voice with smooth delivery",
    priority: 5,
  },
];

// ---------------------------------------------------------------------------
// Pool accessors
// ---------------------------------------------------------------------------

/** Get all voices of a specific gender, sorted by priority. */
export function getVoicesByGender(gender: "male" | "female"): VoiceEntry[] {
  return VOICE_POOL
    .filter((v) => v.gender === gender)
    .sort((a, b) => a.priority - b.priority);
}

/** Get the total number of voices available for a gender. */
export function getPoolSize(gender: "male" | "female"): number {
  return getVoicesByGender(gender).length;
}

/**
 * Pick the Nth voice from a gender pool (wraps around if more speakers than voices).
 *
 * @param gender - "male" or "female"
 * @param index  - 0-based index into the gender pool
 * @returns VoiceEntry for the selected voice
 * @throws Error if no voices exist for the given gender
 */
export function pickVoice(
  gender: "male" | "female",
  index: number,
): VoiceEntry {
  const pool = getVoicesByGender(gender);
  if (pool.length === 0) {
    throw new Error(`No voices available for gender: ${gender}`);
  }
  return pool[index % pool.length];
}

/**
 * Look up a voice entry by its ElevenLabs voice ID.
 * Returns undefined if not found in the pool.
 */
export function findVoiceById(voiceId: string): VoiceEntry | undefined {
  return VOICE_POOL.find((v) => v.voice_id === voiceId);
}

// ---------------------------------------------------------------------------
// Voice Assignment Manager
// ---------------------------------------------------------------------------

export interface VoiceAssignment {
  speakerId: string;
  voiceId: string;
  voiceLabel: string;
  gender: "male" | "female";
}

/**
 * VoiceAssignmentManager — maps identified speakers to distinct ElevenLabs
 * voices from the appropriate gender pool.
 *
 * Features:
 * - Assigns voices round-robin from gender-specific pools
 * - Primary speaker (most speaking time) gets the highest-priority voice
 * - Ensures no two speakers of the same gender share a voice (up to pool size)
 * - Serializable state for persistence across chunked pipeline invocations
 * - Supports dynamic speaker addition (for late-detected speakers)
 *
 * Usage:
 *   const manager = new VoiceAssignmentManager();
 *   manager.assign("SPEAKER_00", "male");
 *   manager.assign("SPEAKER_01", "female");
 *   const voiceId = manager.getVoiceId("SPEAKER_00"); // → "pNInz6obpgDQGcFmaJgB"
 */
export class VoiceAssignmentManager {
  /** Internal map: speakerId → VoiceAssignment */
  private assignments = new Map<string, VoiceAssignment>();

  /** Tracks how many voices have been allocated per gender */
  private genderCounters: Record<"male" | "female", number> = {
    male: 0,
    female: 0,
  };

  // ─── Construction & restoration ──────────────────────────────────────

  constructor() {}

  /**
   * Restore a VoiceAssignmentManager from a serialized snapshot.
   * Use this to resume state across chunked Edge Function invocations.
   */
  static fromSnapshot(snapshot: VoiceAssignmentSnapshot): VoiceAssignmentManager {
    const manager = new VoiceAssignmentManager();
    manager.genderCounters = { ...snapshot.genderCounters };
    for (const assignment of snapshot.assignments) {
      manager.assignments.set(assignment.speakerId, { ...assignment });
    }
    return manager;
  }

  // ─── Core operations ─────────────────────────────────────────────────

  /**
   * Assign a voice to a speaker from the appropriate gender pool.
   *
   * If the speaker is already assigned, returns the existing assignment.
   * Otherwise picks the next available voice from the gender pool.
   *
   * @param speakerId - Unique speaker identifier (e.g. "SPEAKER_00")
   * @param gender    - Classified gender for voice pool selection
   * @returns The voice assignment for this speaker
   */
  assign(speakerId: string, gender: "male" | "female"): VoiceAssignment {
    // Return existing assignment if already mapped
    const existing = this.assignments.get(speakerId);
    if (existing) {
      return existing;
    }

    // Pick next voice from the gender pool
    const voice = pickVoice(gender, this.genderCounters[gender]);
    this.genderCounters[gender] += 1;

    const assignment: VoiceAssignment = {
      speakerId,
      voiceId: voice.voice_id,
      voiceLabel: voice.label,
      gender,
    };

    this.assignments.set(speakerId, assignment);
    return assignment;
  }

  /**
   * Bulk-assign voices to multiple speakers at once.
   *
   * Speakers are sorted by speaking time descending so the primary speaker
   * gets the highest-priority (index 0) voice in their gender pool.
   *
   * @param speakers - Array of { id, gender, totalDuration } objects
   * @returns Array of VoiceAssignment in the same order as input
   */
  assignBulk(
    speakers: Array<{
      id: string;
      gender: "male" | "female";
      totalDuration: number;
    }>,
  ): VoiceAssignment[] {
    // Sort by total speaking time descending (primary speaker first)
    const sorted = [...speakers].sort(
      (a, b) => b.totalDuration - a.totalDuration,
    );

    // Assign in priority order
    for (const speaker of sorted) {
      this.assign(speaker.id, speaker.gender);
    }

    // Return in original input order
    return speakers.map((s) => this.assignments.get(s.id)!);
  }

  // ─── Lookups ─────────────────────────────────────────────────────────

  /** Get the ElevenLabs voice ID for a speaker. Returns undefined if not assigned. */
  getVoiceId(speakerId: string): string | undefined {
    return this.assignments.get(speakerId)?.voiceId;
  }

  /** Get the full assignment for a speaker. Returns undefined if not assigned. */
  getAssignment(speakerId: string): VoiceAssignment | undefined {
    return this.assignments.get(speakerId);
  }

  /** Check whether a speaker has been assigned a voice. */
  hasAssignment(speakerId: string): boolean {
    return this.assignments.has(speakerId);
  }

  /** Get all current assignments as an array. */
  getAllAssignments(): VoiceAssignment[] {
    return Array.from(this.assignments.values());
  }

  /** Get the number of assigned speakers. */
  get size(): number {
    return this.assignments.size;
  }

  // ─── Conversion to SpeakerVoiceMapping ───────────────────────────────

  /**
   * Convert the internal state to a SpeakerVoiceMapping object
   * compatible with the DubbingJob.speaker_voice_mapping field.
   */
  toSpeakerVoiceMapping(): Record<
    string,
    { voice_id: string; gender: "male" | "female" }
  > {
    const mapping: Record<
      string,
      { voice_id: string; gender: "male" | "female" }
    > = {};

    for (const [speakerId, assignment] of this.assignments) {
      mapping[speakerId] = {
        voice_id: assignment.voiceId,
        gender: assignment.gender,
      };
    }

    return mapping;
  }

  // ─── Serialization ──────────────────────────────────────────────────

  /** Serialize state for persistence (e.g. storing in Supabase between chunks). */
  toSnapshot(): VoiceAssignmentSnapshot {
    return {
      assignments: Array.from(this.assignments.values()),
      genderCounters: { ...this.genderCounters },
    };
  }

  /** Serialize to JSON string. */
  toJSON(): string {
    return JSON.stringify(this.toSnapshot());
  }

  /** Restore from JSON string. */
  static fromJSON(json: string): VoiceAssignmentManager {
    return VoiceAssignmentManager.fromSnapshot(JSON.parse(json));
  }
}

// ---------------------------------------------------------------------------
// Snapshot type (for serialization)
// ---------------------------------------------------------------------------

export interface VoiceAssignmentSnapshot {
  assignments: VoiceAssignment[];
  genderCounters: Record<"male" | "female", number>;
}
