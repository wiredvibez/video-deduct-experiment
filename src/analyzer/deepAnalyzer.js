/**
 * Deep Analysis Module for L3 breakdown
 * Performs high-density (3fps) analysis for itemized content breakdown
 */

import OpenAI from 'openai';
import { readFileSync, existsSync, mkdirSync, rmSync } from 'fs';
import { join, dirname } from 'path';
import { config } from 'dotenv';
import { extractFrames } from './frameExtractor.js';
import { DEEP_ANALYSIS_SYSTEM_PROMPT, buildDeepAnalysisPrompt } from './prompts.js';

config();

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

// Debug logging
function debug(message, data = null) {
  const prefix = '\x1b[33m[DEEP-ANALYZE]\x1b[0m';
  if (data !== null) {
    console.log(`${prefix} ${message}`, typeof data === 'object' ? JSON.stringify(data, null, 2) : data);
  } else {
    console.log(`${prefix} ${message}`);
  }
}

/**
 * Encode image file to base64
 */
function encodeImage(imagePath) {
  const imageBuffer = readFileSync(imagePath);
  return imageBuffer.toString('base64');
}

/**
 * Run deep analysis on video at 3fps
 * @param {object} params
 * @param {string} params.videoPath - Path to video file
 * @param {string} params.videoId - Video ID
 * @param {object} params.metadata - Instagram metadata
 * @param {object} params.l2Analysis - L2 analysis results
 * @param {function} params.onProgress - Progress callback (0-100)
 * @returns {Promise<object>} Deep analysis results with prompt used
 */
export async function runDeepAnalysis({ videoPath, videoId, metadata, l2Analysis, onProgress }) {
  const startTime = Date.now();
  const tempDir = dirname(videoPath);
  const deepFramesDir = join(tempDir, 'deep_frames');

  debug('═════════════════════════════════════════════════');
  debug('Starting L3 Deep Analysis');
  debug(`Video: ${videoId}`);
  debug(`Primary field: ${l2Analysis?.context_fields?.primary?.field}`);
  debug(`Breakdown type: ${l2Analysis?.breakdownable?.breakdown_type}`);
  debug('═════════════════════════════════════════════════');

  try {
    // Clean up any previous deep frames
    if (existsSync(deepFramesDir)) {
      rmSync(deepFramesDir, { recursive: true, force: true });
    }
    mkdirSync(deepFramesDir, { recursive: true });

    // Extract frames at 3fps
    debug('Extracting frames at 3fps...');
    onProgress?.(10);

    const framePaths = await extractFrames(videoPath, deepFramesDir, null, {
      fps: 3,
      prefix: 'deep'
    });

    debug(`✓ Extracted ${framePaths.length} frames at 3fps`);
    onProgress?.(30);

    // Get video duration for timestamp calculation
    const duration = metadata?.duration_seconds || (framePaths.length / 3);

    // Build the context-aware prompt
    const transcription = l2Analysis?.transcription?.text || '';
    const userPrompt = buildDeepAnalysisPrompt({
      metadata,
      transcription,
      l2Analysis,
      frameCount: framePaths.length,
      duration
    });

    debug('Built context-aware prompt');
    debug(`Prompt length: ${userPrompt.length} chars`);
    onProgress?.(40);

    // Build image content array
    debug('Encoding frames to base64...');
    const imageContent = framePaths.map(path => ({
      type: 'image_url',
      image_url: {
        url: `data:image/jpeg;base64,${encodeImage(path)}`,
        detail: 'low'
      }
    }));
    debug(`✓ Encoded ${imageContent.length} frames`);
    onProgress?.(50);

    // Call OpenAI Vision API
    debug('Sending to OpenAI API for deep analysis...');
    const apiStart = Date.now();

    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: DEEP_ANALYSIS_SYSTEM_PROMPT
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: userPrompt },
            ...imageContent
          ]
        }
      ],
      max_tokens: 4000,
      temperature: 0.3
    });

    const apiDuration = Date.now() - apiStart;
    debug(`✓ API response received in ${apiDuration}ms`);
    onProgress?.(80);

    const content = response.choices[0]?.message?.content || '';
    debug(`Response length: ${content.length} chars`);
    debug(`Tokens - Input: ${response.usage?.prompt_tokens}, Output: ${response.usage?.completion_tokens}`);

    // Parse JSON from response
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

    // Add frame-to-timestamp mapping to items
    if (breakdown.items) {
      breakdown.items = breakdown.items.map(item => ({
        ...item,
        // Calculate frame numbers from timestamps (at 3fps)
        frame_range: {
          start: Math.floor(item.timestamp_start * 3) + 1,
          end: Math.floor(item.timestamp_end * 3) + 1
        }
      }));
    }

    // Clean up deep frames
    try {
      rmSync(deepFramesDir, { recursive: true, force: true });
      debug('✓ Cleaned up deep frames');
    } catch (e) {
      debug(`⚠ Failed to cleanup deep frames: ${e.message}`);
    }

    onProgress?.(100);

    const result = {
      breakdown,
      prompt_used: userPrompt,
      tokens_used: {
        input: response.usage?.prompt_tokens || 0,
        output: response.usage?.completion_tokens || 0,
        total: (response.usage?.prompt_tokens || 0) + (response.usage?.completion_tokens || 0)
      },
      frames_analyzed: framePaths.length,
      fps_used: 3,
      processing_time_ms: Date.now() - startTime
    };

    debug('═════════════════════════════════════════════════');
    debug(`✓ DEEP ANALYSIS COMPLETE in ${result.processing_time_ms}ms`);
    debug(`  Items found: ${breakdown.items?.length || 0}`);
    debug(`  Tokens used: ${result.tokens_used.total}`);
    debug('═════════════════════════════════════════════════');

    return result;

  } catch (error) {
    debug(`ERROR: ${error.message}`);

    // Clean up on error
    try {
      if (existsSync(deepFramesDir)) {
        rmSync(deepFramesDir, { recursive: true, force: true });
      }
    } catch (e) {
      // Ignore cleanup errors
    }

    throw error;
  }
}
