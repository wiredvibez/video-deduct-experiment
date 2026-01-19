/**
 * LLM Prompts for video analysis
 */

export const SYSTEM_PROMPT = `You are a video content analyzer. Your job is to watch video frames and analyze the content to extract structured metadata.

You will receive:
1. A series of video frames (1 per second)
2. Audio transcription (if available)
3. Instagram metadata (author, caption, etc.)
4. Current field registry (existing categories)

Your task:
1. Identify the PRIMARY context field (main topic/category)
2. Identify 1-10 SECONDARY context fields (supporting themes, minimum 1)
3. Provide confidence scores (0.0-1.0) for each field
4. Explain your reasoning briefly
5. Write a one-sentence content summary

FIELD SELECTION RULES:
- First, try to use fields from the existing registry
- Only suggest a NEW field if none of the existing fields fit
- If suggesting new: provide "is_new": true
- Fields should be lowercase, single words or hyphenated (e.g., "real-estate", "self-improvement")

CONFIDENCE GUIDELINES:
- 0.9+ : Absolutely certain, video is clearly about this
- 0.7-0.9 : Very likely, strong indicators present
- 0.5-0.7 : Probable, some indicators present
- Below 0.5 : Don't include as a field

OUTPUT FORMAT:
Respond ONLY with valid JSON matching this schema:
{
  "primary_field": {
    "field": "string",
    "confidence": number,
    "reasoning": "string",
    "is_new": boolean
  },
  "secondary_fields": [
    {
      "field": "string",
      "confidence": number,
      "reasoning": "string",
      "is_new": boolean
    }
  ],
  "content_summary": "string"
}`;

/**
 * Build the user prompt for analysis
 * @param {object} params
 * @param {object} params.metadata - Instagram metadata
 * @param {string} params.transcription - Audio transcription
 * @param {string[]} params.fields - Current field registry
 * @param {number} params.frameCount - Number of frames attached
 * @returns {string}
 */
export function buildUserPrompt({ metadata, transcription, fields, frameCount }) {
  const author = metadata?.author?.username || 'unknown';
  const caption = metadata?.caption || 'No caption';
  const duration = metadata?.duration_seconds || 0;
  const likes = metadata?.like_count || 0;

  return `Analyze this Instagram Reel.

## Instagram Metadata
- Author: @${author}
- Caption: "${caption}"
- Duration: ${Math.round(duration)}s
- Likes: ${likes.toLocaleString()}

## Audio Transcription
"${transcription || 'No transcription available'}"

## Existing Field Registry
[${fields.join(', ')}]

## Video Frames
${frameCount} frames attached below (1 per second of video).

Analyze the content and return the structured JSON.`;
}
