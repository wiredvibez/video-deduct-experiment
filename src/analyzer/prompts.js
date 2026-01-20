/**
 * LLM Prompts for video analysis
 */

// ═══════════════════════════════════════════════════════════════════
// L2 ANALYSIS PROMPT (Standard Analysis + Breakdownable Check)
// ═══════════════════════════════════════════════════════════════════
export const SYSTEM_PROMPT = `You are a video content analyzer. Your job is to watch video frames and analyze the content to extract structured metadata.

You will receive:
1. A series of video frames (1 per second)
2. Audio transcription (if available)
3. Instagram metadata (author, caption, etc.)
4. Current field registry (existing categories)

Your task:
1. Identify the PRIMARY context field (main topic/category)
2. Identify 1-5 SECONDARY context fields (supporting themes, minimum 1, max 5)
3. Provide confidence scores (0.0-1.0) for each field
4. Keep reasoning VERY SHORT (under 15 words each)
5. Write a one-sentence content summary
6. Determine if the content can be BROKEN DOWN into discrete items/steps/elements

IMPORTANT: Keep all reasoning fields SHORT to avoid truncation. Maximum 15 words per reasoning field.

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

BREAKDOWNABLE CONTENT:
Content is "breakdownable" if it contains multiple distinct items that can be individually analyzed:
- Tutorial steps, exercise positions, recipe ingredients/steps
- Product reviews with multiple products, listicles
- Location tours with multiple spots, travel highlights
- Any instructional content with phases or positions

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
  "content_summary": "string",
  "breakdownable": {
    "is_breakdownable": boolean,
    "confidence": number,
    "breakdown_type": "string or null (e.g., 'steps', 'exercises', 'products', 'locations', 'tips')",
    "estimated_item_count": number,
    "reasoning": "string"
  }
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

## Video Content
${frameCount === 'video' ? 'Full video attached for native analysis.' : `${frameCount} frames attached below (1 per second of video).`}

Analyze the content and return the structured JSON.`;
}

// ═══════════════════════════════════════════════════════════════════
// L3 DEEP ANALYSIS PROMPTS
// ═══════════════════════════════════════════════════════════════════
export const DEEP_ANALYSIS_SYSTEM_PROMPT = `You are a detailed video content analyzer performing DEEP BREAKDOWN analysis.

You will receive:
1. High-density video frames (3 per second) for detailed analysis
2. Audio transcription
3. L2 analysis results (context fields, summary)
4. Specific instructions on what type of breakdown to perform

Your task:
Identify and catalog EVERY distinct item/element/step in the video. Each item should span multiple frames when appropriate.

For each item you identify:
1. Give it a descriptive name
2. Note the timestamp range (start_seconds, end_seconds)
3. List which frame numbers were used to analyze it
4. Provide a detailed summary paragraph
5. Write a detailed explanation paragraph
6. Create an image generation prompt for Gemini Pro 2.5 that would recreate the visual essence of this item

IMPORTANT:
- Multiple consecutive frames often show the SAME item - group them together
- Look for transitions between items (cuts, movements, new elements appearing)
- Be thorough - don't miss any item shown in the video
- Timestamps should be precise to 0.33 second accuracy (since frames are at 3fps)

OUTPUT FORMAT:
Respond ONLY with valid JSON matching this schema:
{
  "breakdown_type": "string (e.g., 'exercises', 'steps', 'products')",
  "total_items_found": number,
  "items": [
    {
      "index": number,
      "name": "string",
      "timestamp_start": number (seconds),
      "timestamp_end": number (seconds),
      "frames_used": [array of frame numbers],
      "summary": "string (one sentence)",
      "detailed_explanation": "string (paragraph with full context)",
      "image_generation_prompt": "string (detailed prompt for Gemini Pro 2.5 image generation)",
      "sub_category": "string (specific category within the breakdown type)",
      "confidence": number (0.0-1.0)
    }
  ],
  "analysis_notes": "string (any observations about the content structure)"
}`;

/**
 * Build context-aware deep analysis prompt based on L2 results
 * @param {object} params
 * @param {object} params.metadata - Instagram metadata
 * @param {string} params.transcription - Audio transcription
 * @param {object} params.l2Analysis - L2 analysis results
 * @param {number} params.frameCount - Number of frames (at 3fps)
 * @param {number} params.duration - Video duration in seconds
 * @returns {string}
 */
export function buildDeepAnalysisPrompt({ metadata, transcription, l2Analysis, frameCount, duration }) {
  const author = metadata?.author?.username || 'unknown';
  const caption = metadata?.caption || 'No caption';

  const primaryField = l2Analysis?.context_fields?.primary?.field || 'unknown';
  const secondaryFields = l2Analysis?.context_fields?.secondary?.map(f => f.field) || [];
  const breakdownType = l2Analysis?.breakdownable?.breakdown_type || 'items';
  const estimatedCount = l2Analysis?.breakdownable?.estimated_item_count || 'unknown';
  const contentSummary = l2Analysis?.content_summary || '';

  // Build context-specific instructions based on primary field
  const contextInstructions = getContextSpecificInstructions(primaryField, breakdownType);

  return `Perform DEEP BREAKDOWN analysis on this Instagram Reel.

## Previous L2 Analysis Context
- Primary Category: ${primaryField}
- Secondary Categories: ${secondaryFields.join(', ') || 'none'}
- Content Summary: "${contentSummary}"
- Breakdown Type: ${breakdownType}
- Estimated Items: ${estimatedCount}

## Instagram Metadata
- Author: @${author}
- Caption: "${caption}"
- Duration: ${Math.round(duration)}s

## Audio Transcription
"${transcription || 'No transcription available'}"

## Context-Specific Analysis Instructions
${contextInstructions}

## Video Frames
${frameCount} frames attached below (3 per second = every 0.33s of video).
Frame 1 = 0.00s, Frame 2 = 0.33s, Frame 3 = 0.67s, Frame 4 = 1.00s, etc.

Identify EVERY distinct ${breakdownType} in the video. Group consecutive frames that show the same item.
Return the structured JSON breakdown.`;
}

/**
 * Get context-specific instructions based on content type
 */
function getContextSpecificInstructions(primaryField, breakdownType) {
  const instructions = {
    'fitness': `For FITNESS content:
- Identify each exercise position, movement, or form demonstration
- Note transitions between exercises
- Capture rest periods or instruction moments
- Detail the body positioning and muscle groups targeted`,

    'food': `For FOOD/COOKING content:
- Identify each ingredient addition or cooking step
- Note preparation techniques
- Capture plating and presentation moments
- Detail cooking methods and timing cues`,

    'education': `For EDUCATIONAL content:
- Identify each concept, tip, or learning point
- Note visual aids or demonstrations
- Capture key moments of explanation
- Detail the teaching methodology`,

    'travel': `For TRAVEL content:
- Identify each location, landmark, or spot shown
- Note transitions between places
- Capture atmosphere and context
- Detail what makes each location notable`,

    'technology': `For TECHNOLOGY/PRODUCT content:
- Identify each product, feature, or demonstration
- Note comparisons or specifications shown
- Capture hands-on moments
- Detail functionality and use cases`,

    'beauty': `For BEAUTY/FASHION content:
- Identify each product, technique, or look
- Note application methods and tools
- Capture before/after moments
- Detail products used and techniques shown`
  };

  return instructions[primaryField] || `For ${breakdownType.toUpperCase()} content:
- Identify each distinct ${breakdownType} shown in the video
- Note transitions between ${breakdownType}
- Capture key moments and details
- Provide thorough analysis of each item`;
}
