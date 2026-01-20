/**
 * Gemini 1.5 Flash Video Analyzer
 * Uses native video understanding - no frame extraction needed
 */

import { GoogleGenerativeAI } from '@google/generative-ai';
import { readFileSync, statSync } from 'fs';
import { config } from 'dotenv';
import { SYSTEM_PROMPT, buildUserPrompt } from './prompts.js';

config();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Debug logging
function debug(message, data = null) {
  const prefix = '\x1b[36m[GEMINI]\x1b[0m';
  if (data !== null) {
    console.log(`${prefix} ${message}`, typeof data === 'object' ? JSON.stringify(data, null, 2) : data);
  } else {
    console.log(`${prefix} ${message}`);
  }
}

/**
 * Convert video file to base64 inline data
 * Gemini supports inline video up to 20MB
 */
function encodeVideoToBase64(videoPath) {
  const buffer = readFileSync(videoPath);
  return buffer.toString('base64');
}

/**
 * Analyze video directly with Gemini 1.5 Flash
 * No frame extraction needed - sends the full video
 *
 * @param {object} params
 * @param {string} params.videoPath - Path to video file
 * @param {string} params.transcription - Audio transcription
 * @param {object} params.metadata - Instagram metadata
 * @param {string[]} params.fields - Current field registry
 * @returns {Promise<{ analysis: object, tokens: { input: number, output: number } }>}
 */
export async function analyzeVideoWithGemini({ videoPath, transcription, metadata, fields }) {
  debug('─────────────────────────────────────');
  debug('Starting Gemini 1.5 Flash video analysis');

  // Check video size
  const videoSize = statSync(videoPath).size;
  const videoSizeMB = videoSize / (1024 * 1024);
  debug(`Video size: ${videoSizeMB.toFixed(2)} MB`);

  if (videoSizeMB > 20) {
    debug('WARNING: Video > 20MB, may need Files API for larger videos');
  }

  // Build the prompt
  const userPrompt = buildUserPrompt({
    metadata,
    transcription,
    fields,
    frameCount: 'video' // Indicates we're sending full video
  });
  debug(`User prompt length: ${userPrompt.length} chars`);

  try {
    // Get the model - using gemini-2.5-flash (balanced model with 1M context)
    const model = genAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 4096,
      }
    });

    debug('Encoding video to base64...');
    const videoBase64 = encodeVideoToBase64(videoPath);
    debug(`✓ Video encoded (${(videoBase64.length / 1024 / 1024).toFixed(2)} MB base64)`);

    debug('Sending to Gemini API...');
    const startTime = Date.now();

    const result = await model.generateContent([
      {
        inlineData: {
          mimeType: 'video/mp4',
          data: videoBase64
        }
      },
      {
        text: `${SYSTEM_PROMPT}\n\n${userPrompt}`
      }
    ]);

    const duration = Date.now() - startTime;
    debug(`✓ API response received in ${duration}ms`);

    const response = result.response;
    const content = response.text();
    debug(`Response length: ${content.length} chars`);

    // Get token usage if available
    const usageMetadata = response.usageMetadata || {};
    debug(`Tokens - Input: ${usageMetadata.promptTokenCount || 'N/A'}, Output: ${usageMetadata.candidatesTokenCount || 'N/A'}`);

    // Parse JSON from response
    let analysis;
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        analysis = JSON.parse(jsonMatch[0]);
        debug('✓ JSON parsed successfully');
        debug('Result:', {
          primary: analysis.primary_field?.field,
          secondary: analysis.secondary_fields?.map(f => f.field),
          summary: analysis.content_summary?.substring(0, 50) + '...',
          breakdownable: analysis.breakdownable?.is_breakdownable,
          breakdown_confidence: analysis.breakdownable?.confidence
        });
      } else {
        debug('ERROR: No JSON found in response');
        debug('Raw response:', content.substring(0, 300));
        throw new Error('No JSON found in response');
      }
    } catch (parseError) {
      debug(`ERROR: JSON parse failed: ${parseError.message}`);
      throw new Error(`Failed to parse analysis JSON: ${parseError.message}\nResponse: ${content}`);
    }

    return {
      analysis,
      tokens: {
        input: usageMetadata.promptTokenCount || 0,
        output: usageMetadata.candidatesTokenCount || 0
      },
      model: 'gemini-2.5-flash'
    };

  } catch (error) {
    debug(`ERROR: ${error.message}`);

    // Provide more specific error messages
    if (error.message.includes('API key')) {
      throw new Error('Gemini API key is invalid or missing. Check GEMINI_API_KEY in .env');
    }
    if (error.message.includes('quota')) {
      throw new Error('Gemini API quota exceeded. Try again later.');
    }

    throw new Error(`Gemini video analysis failed: ${error.message}`);
  }
}

/**
 * Perform deep analysis with Gemini 1.5 Flash
 * Sends the full video for itemized breakdown
 *
 * @param {object} params
 * @param {string} params.videoPath - Path to video file
 * @param {string} params.videoId - Video ID
 * @param {object} params.metadata - Instagram metadata
 * @param {object} params.l2Analysis - L2 analysis results
 * @param {function} params.onProgress - Progress callback
 * @returns {Promise<object>}
 */
export async function deepAnalyzeWithGemini({ videoPath, videoId, metadata, l2Analysis, onProgress }) {
  const startTime = Date.now();

  debug('═════════════════════════════════════════════════');
  debug('Starting L3 Deep Analysis with Gemini');
  debug(`Video: ${videoId}`);
  debug(`Primary field: ${l2Analysis?.context_fields?.primary?.field}`);
  debug('═════════════════════════════════════════════════');

  onProgress?.(10);

  // Build context-aware deep analysis prompt
  const { buildDeepAnalysisPrompt, DEEP_ANALYSIS_SYSTEM_PROMPT } = await import('./prompts.js');

  const transcription = l2Analysis?.transcription?.text || '';
  const duration = metadata?.duration_seconds || 30;

  const userPrompt = buildDeepAnalysisPrompt({
    metadata,
    transcription,
    l2Analysis,
    frameCount: 'full video (native)', // Gemini processes full video
    duration
  });

  debug('Built deep analysis prompt');
  debug(`Prompt length: ${userPrompt.length} chars`);
  onProgress?.(20);

  try {
    const model = genAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 16384, // Increased for detailed L3 breakdown
      }
    });

    debug('Encoding video...');
    const videoBase64 = encodeVideoToBase64(videoPath);
    onProgress?.(40);

    debug('Sending to Gemini API for deep analysis...');
    const apiStart = Date.now();

    const result = await model.generateContent([
      {
        inlineData: {
          mimeType: 'video/mp4',
          data: videoBase64
        }
      },
      {
        text: `${DEEP_ANALYSIS_SYSTEM_PROMPT}\n\n${userPrompt}`
      }
    ]);

    const apiDuration = Date.now() - apiStart;
    debug(`✓ API response received in ${apiDuration}ms`);
    onProgress?.(80);

    const response = result.response;
    const content = response.text();
    debug(`Response length: ${content.length} chars`);

    const usageMetadata = response.usageMetadata || {};
    debug(`Tokens - Input: ${usageMetadata.promptTokenCount || 'N/A'}, Output: ${usageMetadata.candidatesTokenCount || 'N/A'}`);

    // Parse JSON
    let breakdown;
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        breakdown = JSON.parse(jsonMatch[0]);
        debug('✓ JSON parsed successfully');
        debug(`Found ${breakdown.items?.length || 0} items`);
      } else {
        throw new Error('No JSON found in response');
      }
    } catch (parseError) {
      debug(`ERROR: JSON parse failed: ${parseError.message}`);
      throw new Error(`Failed to parse deep analysis JSON: ${parseError.message}`);
    }

    onProgress?.(100);

    const resultObj = {
      breakdown,
      prompt_used: userPrompt,
      tokens_used: {
        input: usageMetadata.promptTokenCount || 0,
        output: usageMetadata.candidatesTokenCount || 0,
        total: (usageMetadata.promptTokenCount || 0) + (usageMetadata.candidatesTokenCount || 0)
      },
      model: 'gemini-2.5-flash',
      frames_analyzed: 'native video',
      fps_used: 'native',
      processing_time_ms: Date.now() - startTime
    };

    debug('═════════════════════════════════════════════════');
    debug(`✓ GEMINI DEEP ANALYSIS COMPLETE in ${resultObj.processing_time_ms}ms`);
    debug(`  Items found: ${breakdown.items?.length || 0}`);
    debug(`  Tokens used: ${resultObj.tokens_used.total}`);
    debug('═════════════════════════════════════════════════');

    return resultObj;

  } catch (error) {
    debug(`ERROR: ${error.message}`);
    throw error;
  }
}
