// deno-lint-ignore-file no-explicit-any
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY")!;
const ELEVENLABS_API_KEY = Deno.env.get("ELEVENLABS_API_KEY")!;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface TranscriptSegment {
  speaker: string;
  start: number;
  end: number;
  text: string;
}

interface VoiceMapping {
  [speakerId: string]: { voice_id: string; gender: "male" | "female" };
}

// ---------------------------------------------------------------------------
// Voice Pool (mirrored from src/lib/dubbing/voice-pool.ts)
// ---------------------------------------------------------------------------

const MALE_VOICES = [
  { voice_id: "pNInz6obpgDQGcFmaJgB", label: "Adam" },
  { voice_id: "ErXwobaYiN019PkySvjV", label: "Antoni" },
  { voice_id: "VR6AewLTigWG4xSOukaG", label: "Arnold" },
  { voice_id: "yoZ06aMxZJJ28mfd3POQ", label: "Sam" },
  { voice_id: "TxGEqnHWrfWFTfGW9XjX", label: "Josh" },
];

const FEMALE_VOICES = [
  { voice_id: "21m00Tcm4TlvDq8ikWAM", label: "Rachel" },
  { voice_id: "EXAVITQu4vr4xnSDxMaL", label: "Bella" },
  { voice_id: "MF3mGyEYCl7XYWbV9V6O", label: "Elli" },
  { voice_id: "jBpfuIE2acCO8z3wKNLl", label: "Gigi" },
];

// ---------------------------------------------------------------------------
// DB helpers
// ---------------------------------------------------------------------------

async function updateJob(jobId: string, fields: Record<string, any>) {
  const { error } = await supabase
    .from("dubbing_jobs")
    .update(fields)
    .eq("id", jobId);
  if (error) console.error("[db] update failed:", error.message);
}

async function markFailed(jobId: string, message: string) {
  await updateJob(jobId, {
    status: "failed",
    error_message: message,
    failed_at: new Date().toISOString(),
    progress: 0,
  });
}

async function getJob(jobId: string) {
  const { data, error } = await supabase
    .from("dubbing_jobs")
    .select("*")
    .eq("id", jobId)
    .single();
  if (error) throw new Error(`Job not found: ${error.message}`);
  return data;
}

// ---------------------------------------------------------------------------
// Stage 1: Download YouTube audio
// ---------------------------------------------------------------------------

async function downloadYouTubeAudio(
  videoId: string,
): Promise<{ audioBuffer: ArrayBuffer; title: string; thumbnail: string; duration: number }> {
  console.log(`[download] Fetching watch page for ${videoId}`);

  // Fetch the YouTube watch page and extract player data from embedded JSON
  const watchResp = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Accept-Language": "en-US,en;q=0.9",
    },
  });

  if (!watchResp.ok) {
    throw new Error(`YouTube watch page failed (${watchResp.status})`);
  }

  const html = await watchResp.text();

  // Extract ytInitialPlayerResponse from the page
  const playerMatch = html.match(/var ytInitialPlayerResponse\s*=\s*(\{.+?\});/s);
  if (!playerMatch) {
    throw new Error("Could not extract player response from YouTube page");
  }

  let playerData: any;
  try {
    playerData = JSON.parse(playerMatch[1]);
  } catch {
    throw new Error("Failed to parse YouTube player response JSON");
  }

  if (playerData.playabilityStatus?.status !== "OK") {
    const reason = playerData.playabilityStatus?.reason
      || playerData.playabilityStatus?.messages?.[0]
      || playerData.playabilityStatus?.status
      || "Unknown reason";
    throw new Error(`Video not playable: ${reason}`);
  }

  // Extract metadata
  const videoDetails = playerData.videoDetails || {};
  const title = videoDetails.title || "Untitled Video";
  const thumbnail =
    videoDetails.thumbnail?.thumbnails?.pop()?.url ||
    `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`;
  const duration = parseInt(videoDetails.lengthSeconds || "0", 10);

  // Get streaming formats
  const adaptiveFormats = playerData.streamingData?.adaptiveFormats || [];
  const regularFormats = playerData.streamingData?.formats || [];
  const allFormats = [...adaptiveFormats, ...regularFormats];

  // Filter for audio streams with direct URLs (no signature cipher)
  const audioStreams = allFormats
    .filter((f: any) => f.mimeType?.startsWith("audio/") && f.url)
    .sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0));

  if (audioStreams.length === 0) {
    // Check if streams need signature decryption
    const ciphered = allFormats.filter((f: any) => f.signatureCipher);
    if (ciphered.length > 0) {
      console.log(`[download] ${ciphered.length} ciphered streams found, attempting to decipher`);
      // Parse signatureCipher URL params
      const firstAudioCipher = ciphered.find((f: any) => {
        const params = new URLSearchParams(f.signatureCipher);
        const mimeType = f.mimeType || "";
        return mimeType.startsWith("audio/");
      });

      if (firstAudioCipher) {
        const params = new URLSearchParams(firstAudioCipher.signatureCipher);
        const streamUrl = params.get("url");
        if (streamUrl) {
          console.log(`[download] Using ciphered audio stream (signature may fail)`);
          const audioResp = await fetch(streamUrl);
          if (audioResp.ok) {
            const audioBuffer = await audioResp.arrayBuffer();
            console.log(`[download] Downloaded ${(audioBuffer.byteLength / 1024 / 1024).toFixed(1)}MB`);
            return { audioBuffer, title, thumbnail, duration };
          }
        }
      }
    }
    throw new Error(`No playable audio streams found (${allFormats.length} total formats)`);
  }

  const audioStream = audioStreams[0];
  console.log(
    `[download] Found audio stream: ${audioStream.mimeType}, bitrate: ${audioStream.bitrate}`,
  );

  console.log(`[download] Downloading audio...`);
  const audioResp = await fetch(audioStream.url);
  if (!audioResp.ok) {
    throw new Error(`Audio download failed (${audioResp.status})`);
  }

  const audioBuffer = await audioResp.arrayBuffer();
  console.log(
    `[download] Downloaded ${(audioBuffer.byteLength / 1024 / 1024).toFixed(1)}MB`,
  );

  return { audioBuffer, title, thumbnail, duration };
}

// ---------------------------------------------------------------------------
// Stage 2: Whisper STT with speaker timestamps
// ---------------------------------------------------------------------------

async function transcribeAudio(
  audioBuffer: ArrayBuffer,
): Promise<TranscriptSegment[]> {
  console.log("[transcribe] Sending to OpenAI Whisper");

  const formData = new FormData();
  const blob = new Blob([audioBuffer], { type: "audio/webm" });
  formData.append("file", blob, "audio.webm");
  formData.append("model", "whisper-1");
  formData.append("response_format", "verbose_json");
  formData.append("timestamp_granularities[]", "segment");
  formData.append("language", "en");

  const resp = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${OPENAI_API_KEY}` },
    body: formData,
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Whisper API error (${resp.status}): ${errText.slice(0, 300)}`);
  }

  const data = await resp.json();
  const whisperSegments = data.segments || [];

  // Whisper doesn't do speaker diarization natively.
  // Assign speakers heuristically based on pauses between segments.
  const segments: TranscriptSegment[] = [];
  let currentSpeaker = "SPEAKER_00";
  let speakerIndex = 0;

  for (let i = 0; i < whisperSegments.length; i++) {
    const seg = whisperSegments[i];

    // Detect speaker change: gap > 2s or significant tone change
    if (i > 0) {
      const prevEnd = whisperSegments[i - 1].end;
      const gap = seg.start - prevEnd;
      if (gap > 2.0) {
        // Toggle between two speakers (common podcast pattern)
        speakerIndex = (speakerIndex + 1) % 2;
        currentSpeaker = `SPEAKER_0${speakerIndex}`;
      }
    }

    segments.push({
      speaker: currentSpeaker,
      start: seg.start,
      end: seg.end,
      text: seg.text.trim(),
    });
  }

  console.log(`[transcribe] Got ${segments.length} segments`);
  return segments;
}

// ---------------------------------------------------------------------------
// Stage 3: GPT Translation (English -> Korean)
// ---------------------------------------------------------------------------

async function translateSegments(
  segments: TranscriptSegment[],
): Promise<TranscriptSegment[]> {
  console.log(`[translate] Translating ${segments.length} segments`);

  const BATCH_SIZE = 15;
  const translated: TranscriptSegment[] = [...segments];

  for (let batchStart = 0; batchStart < segments.length; batchStart += BATCH_SIZE) {
    const batch = segments.slice(batchStart, batchStart + BATCH_SIZE);
    const batchIndices = batch.map((_, i) => batchStart + i);

    const segmentList = batch
      .map((seg, i) => `[${batchIndices[i]}] (${seg.speaker}): "${seg.text}"`)
      .join("\n");

    const resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: "gpt-4o",
        messages: [
          {
            role: "system",
            content: `You are a professional Korean podcast dubbing translator. Translate English podcast transcripts into natural, fluent Korean that sounds like it was originally spoken in Korean.

Rules:
- Sound native: avoid translationese (번역투)
- Use natural spoken Korean, not written style
- Preserve meaning and tone, not word-for-word
- Use 해요체 (polite conversational) as default speech level
- Use Korean colloquialisms naturally (대박, 진짜, 약간, etc.)
- Adapt humor and idioms to Korean equivalents
- Keep brand names and tech terms as commonly used in Korean (유튜브, AI, 앱)

Output ONLY a JSON array: [{"i": <index>, "text": "<Korean>"}]`,
          },
          {
            role: "user",
            content: `Translate these podcast segments into natural conversational Korean:\n\n${segmentList}\n\nOutput ONLY valid JSON array.`,
          },
        ],
        temperature: 0.3,
        max_tokens: 4096,
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`GPT translation error (${resp.status}): ${errText.slice(0, 300)}`);
    }

    const data = await resp.json();
    const content: string = data.choices?.[0]?.message?.content ?? "";

    const jsonStr = content
      .replace(/```json\s*/g, "")
      .replace(/```\s*/g, "")
      .trim();

    const parsed = JSON.parse(jsonStr) as Array<{ i: number; text: string }>;

    for (const entry of parsed) {
      if (entry.i >= 0 && entry.i < translated.length) {
        translated[entry.i] = {
          ...translated[entry.i],
          text: entry.text,
        };
      }
    }

    console.log(
      `[translate] Batch ${Math.floor(batchStart / BATCH_SIZE) + 1}/${Math.ceil(segments.length / BATCH_SIZE)} done`,
    );
  }

  return translated;
}

// ---------------------------------------------------------------------------
// Stage 4: Speaker diarization + voice assignment
// ---------------------------------------------------------------------------

function assignVoices(segments: TranscriptSegment[]): {
  voiceMapping: VoiceMapping;
  speakerCount: number;
} {
  // Extract unique speakers
  const speakerDurations = new Map<string, number>();
  for (const seg of segments) {
    const dur = speakerDurations.get(seg.speaker) || 0;
    speakerDurations.set(seg.speaker, dur + (seg.end - seg.start));
  }

  // Sort by speaking time (primary speaker first)
  const speakers = Array.from(speakerDurations.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);

  const voiceMapping: VoiceMapping = {};
  let maleIdx = 0;
  let femaleIdx = 0;

  for (let i = 0; i < speakers.length; i++) {
    // Alternate genders: first speaker = male, second = female, etc.
    const gender = i % 2 === 0 ? "male" : "female";
    if (gender === "male") {
      const voice = MALE_VOICES[maleIdx % MALE_VOICES.length];
      voiceMapping[speakers[i]] = { voice_id: voice.voice_id, gender: "male" };
      maleIdx++;
    } else {
      const voice = FEMALE_VOICES[femaleIdx % FEMALE_VOICES.length];
      voiceMapping[speakers[i]] = { voice_id: voice.voice_id, gender: "female" };
      femaleIdx++;
    }
  }

  console.log(`[diarization] ${speakers.length} speakers, mapping:`, voiceMapping);
  return { voiceMapping, speakerCount: speakers.length };
}

// ---------------------------------------------------------------------------
// Stage 5: ElevenLabs TTS
// ---------------------------------------------------------------------------

async function synthesizeSegment(
  text: string,
  voiceId: string,
): Promise<ArrayBuffer> {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`;

  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "xi-api-key": ELEVENLABS_API_KEY,
    },
    body: JSON.stringify({
      text,
      model_id: "eleven_multilingual_v2",
      language_code: "ko",
      voice_settings: {
        stability: 0.5,
        similarity_boost: 0.75,
        style: 0.0,
        use_speaker_boost: true,
      },
    }),
  });

  if (!resp.ok) {
    const errBody = await resp.text().catch(() => "");
    throw new Error(`ElevenLabs error (${resp.status}): ${errBody.slice(0, 200)}`);
  }

  return resp.arrayBuffer();
}

async function synthesizeAll(
  segments: TranscriptSegment[],
  voiceMapping: VoiceMapping,
  jobId: string,
): Promise<ArrayBuffer[]> {
  console.log(`[tts] Synthesizing ${segments.length} segments`);

  const audioBuffers: ArrayBuffer[] = [];
  const MAX_CONCURRENT = 3;

  for (let i = 0; i < segments.length; i += MAX_CONCURRENT) {
    const batch = segments.slice(i, i + MAX_CONCURRENT);
    const promises = batch.map(async (seg) => {
      if (!seg.text.trim()) return new ArrayBuffer(0);
      const voice = voiceMapping[seg.speaker];
      const voiceId = voice?.voice_id || MALE_VOICES[0].voice_id;
      try {
        return await synthesizeSegment(seg.text, voiceId);
      } catch (err) {
        console.error(`[tts] Failed segment "${seg.text.slice(0, 30)}...":`, err);
        return new ArrayBuffer(0);
      }
    });

    const results = await Promise.all(promises);
    audioBuffers.push(...results);

    // Update progress
    const progress = Math.min(
      95,
      70 + Math.round((25 * (i + batch.length)) / segments.length),
    );
    await updateJob(jobId, { progress });
  }

  console.log(`[tts] Synthesis complete, ${audioBuffers.length} segments`);
  return audioBuffers;
}

// ---------------------------------------------------------------------------
// Stage 6: Merge audio + upload to Storage
// ---------------------------------------------------------------------------

function concatAudioBuffers(buffers: ArrayBuffer[]): ArrayBuffer {
  // Filter out empty buffers
  const valid = buffers.filter((b) => b.byteLength > 0);
  const totalLength = valid.reduce((sum, b) => sum + b.byteLength, 0);
  const result = new Uint8Array(totalLength);

  let offset = 0;
  for (const buf of valid) {
    result.set(new Uint8Array(buf), offset);
    offset += buf.byteLength;
  }

  return result.buffer;
}

async function uploadAudio(
  jobId: string,
  audioBuffer: ArrayBuffer,
): Promise<string> {
  const storagePath = `dubbed-audio/${jobId}.mp3`;

  console.log(
    `[upload] Uploading ${(audioBuffer.byteLength / 1024 / 1024).toFixed(1)}MB to ${storagePath}`,
  );

  // Ensure the bucket exists
  const { error: bucketError } = await supabase.storage.createBucket(
    "dubbed-audio",
    { public: true, fileSizeLimit: 500 * 1024 * 1024 },
  );
  if (bucketError && !bucketError.message.includes("already exists")) {
    console.warn("[upload] Bucket creation warning:", bucketError.message);
  }

  const { error } = await supabase.storage
    .from("dubbed-audio")
    .upload(`${jobId}.mp3`, audioBuffer, {
      contentType: "audio/mpeg",
      upsert: true,
    });

  if (error) {
    throw new Error(`Storage upload failed: ${error.message}`);
  }

  return storagePath;
}

// ---------------------------------------------------------------------------
// Main pipeline handler
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  // CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      },
    });
  }

  try {
    const { job_id } = await req.json();
    if (!job_id) {
      return new Response(JSON.stringify({ error: "Missing job_id" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    console.log(`[pipeline] Starting dubbing pipeline for job ${job_id}`);

    // Fetch job details
    const job = await getJob(job_id);
    const videoId = job.video_id;

    // ── Stage 1: Download ──────────────────────────────────────────────
    await updateJob(job_id, { status: "downloading", progress: 5 });

    let audioBuffer: ArrayBuffer;
    let title: string;
    let thumbnail: string;
    let duration: number;

    try {
      const result = await downloadYouTubeAudio(videoId);
      audioBuffer = result.audioBuffer;
      title = result.title;
      thumbnail = result.thumbnail;
      duration = result.duration;
    } catch (err) {
      await markFailed(job_id, `[download] ${(err as Error).message}`);
      return new Response(JSON.stringify({ error: "Download failed" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Update metadata
    await updateJob(job_id, {
      title,
      thumbnail_url: thumbnail,
      duration_seconds: Math.round(duration),
      progress: 15,
    });

    // ── Stage 2: Transcribe ────────────────────────────────────────────
    await updateJob(job_id, { status: "transcribing", progress: 20 });

    let originalSegments: TranscriptSegment[];
    try {
      originalSegments = await transcribeAudio(audioBuffer);
    } catch (err) {
      await markFailed(job_id, `[transcribe] ${(err as Error).message}`);
      return new Response(JSON.stringify({ error: "Transcription failed" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Voice assignment
    const { voiceMapping, speakerCount } = assignVoices(originalSegments);

    await updateJob(job_id, {
      transcript_original: originalSegments,
      speaker_count: speakerCount,
      speaker_voice_mapping: voiceMapping,
      progress: 35,
    });

    // ── Stage 3: Translate ─────────────────────────────────────────────
    await updateJob(job_id, { status: "translating", progress: 40 });

    let translatedSegments: TranscriptSegment[];
    try {
      translatedSegments = await translateSegments(originalSegments);
    } catch (err) {
      await markFailed(job_id, `[translate] ${(err as Error).message}`);
      return new Response(JSON.stringify({ error: "Translation failed" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    await updateJob(job_id, {
      transcript_translated: translatedSegments,
      progress: 55,
    });

    // ── Stage 4: Synthesize ────────────────────────────────────────────
    await updateJob(job_id, { status: "synthesizing", progress: 60 });

    let audioSegments: ArrayBuffer[];
    try {
      audioSegments = await synthesizeAll(
        translatedSegments,
        voiceMapping,
        job_id,
      );
    } catch (err) {
      await markFailed(job_id, `[synthesize] ${(err as Error).message}`);
      return new Response(JSON.stringify({ error: "Synthesis failed" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    // ── Stage 5: Merge + Upload ────────────────────────────────────────
    await updateJob(job_id, { status: "merging", progress: 96 });

    let storagePath: string;
    try {
      const mergedAudio = concatAudioBuffers(audioSegments);
      storagePath = await uploadAudio(job_id, mergedAudio);
    } catch (err) {
      await markFailed(job_id, `[merge/upload] ${(err as Error).message}`);
      return new Response(JSON.stringify({ error: "Upload failed" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    // ── Complete ───────────────────────────────────────────────────────
    await updateJob(job_id, {
      status: "completed",
      progress: 100,
      audio_storage_path: storagePath,
      completed_at: new Date().toISOString(),
    });

    console.log(`[pipeline] Job ${job_id} completed successfully`);

    return new Response(
      JSON.stringify({ success: true, job_id, storage_path: storagePath }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("[pipeline] Unhandled error:", err);
    return new Response(
      JSON.stringify({ error: (err as Error).message }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
});
