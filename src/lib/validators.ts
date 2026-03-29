/**
 * YouTube URL validation utilities
 */

const YOUTUBE_URL_PATTERNS = [
  // Standard: https://www.youtube.com/watch?v=VIDEO_ID
  /^https?:\/\/(?:www\.)?youtube\.com\/watch\?(?:.*&)?v=([a-zA-Z0-9_-]{11})(?:&.*)?$/,
  // Short: https://youtu.be/VIDEO_ID
  /^https?:\/\/youtu\.be\/([a-zA-Z0-9_-]{11})(?:\?.*)?$/,
  // Embed: https://www.youtube.com/embed/VIDEO_ID
  /^https?:\/\/(?:www\.)?youtube\.com\/embed\/([a-zA-Z0-9_-]{11})(?:\?.*)?$/,
  // Mobile: https://m.youtube.com/watch?v=VIDEO_ID
  /^https?:\/\/m\.youtube\.com\/watch\?(?:.*&)?v=([a-zA-Z0-9_-]{11})(?:&.*)?$/,
  // Shorts: https://www.youtube.com/shorts/VIDEO_ID
  /^https?:\/\/(?:www\.)?youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})(?:\?.*)?$/,
];

export function isValidYouTubeUrl(url: string): boolean {
  const trimmed = url.trim();
  return YOUTUBE_URL_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function extractVideoId(url: string): string | null {
  const trimmed = url.trim();
  for (const pattern of YOUTUBE_URL_PATTERNS) {
    const match = trimmed.match(pattern);
    if (match) return match[1];
  }
  return null;
}
