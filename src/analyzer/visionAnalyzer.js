/**
 * Vision analysis using GPT-4o-mini
 */

import OpenAI from 'openai';
import { readFileSync, statSync } from 'fs';
import { config } from 'dotenv';
import { SYSTEM_PROMPT, buildUserPrompt } from './prompts.js';

config();

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

// Debug logging
function debug(message, data = null) {
  const prefix = '\x1b[33m[GPT-4o-mini]\x1b[0m';
  if (data !== null) {
    console.log(`${prefix} ${message}`, typeof data === 'object' ? JSON.stringify(data, null, 2) : data);
  } else {
    console.log(`${prefix} ${message}`);
  }
}

/**
 * Encode image to base64 for API
 * @param {string} imagePath
 * @returns {string}
 */
function encodeImage(imagePath) {
  const buffer = readFileSync(imagePath);
  return buffer.toString('base64');
}

/**
 * Analyze video frames with GPT-4o-mini vision
 * @param {object} params
 * @param {string[]} params.framePaths - Array of frame image paths
 * @param {string} params.transcription - Audio transcription
 * @param {object} params.metadata - Instagram metadata
 * @param {string[]} params.fields - Current field registry
 * @returns {Promise<{ analysis: object, tokens: { input: number, output: number } }>}
 */
export async function analyzeFrames({ framePaths, transcription, metadata, fields }) {
  debug('─────────────────────────────────────');
  debug(`Preparing request with ${framePaths.length} frames`);

  // Calculate total image size
  const totalImageSize = framePaths.reduce((sum, path) => sum + statSync(path).size, 0);
  debug(`Total image data: ${(totalImageSize / 1024).toFixed(1)} KB`);

  // Build image content array
  debug('Encoding frames to base64...');
  const imageContent = framePaths.map(path => ({
    type: 'image_url',
    image_url: {
      url: `data:image/jpeg;base64,${encodeImage(path)}`,
      detail: 'low'  // Use low detail to reduce tokens
    }
  }));
  debug(`✓ Encoded ${imageContent.length} frames`);

  // Build user prompt
  const userPrompt = buildUserPrompt({
    metadata,
    transcription,
    fields,
    frameCount: framePaths.length
  });
  debug(`User prompt length: ${userPrompt.length} chars`);
  debug(`Transcription included: ${transcription ? 'Yes' : 'No'}`);
  debug(`Field registry: ${fields.length} fields`);

  try {
    debug('Sending to OpenAI API...');
    const startTime = Date.now();

    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: SYSTEM_PROMPT
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: userPrompt },
            ...imageContent
          ]
        }
      ],
      max_tokens: 1500,  // Increased for breakdownable field
      temperature: 0.3  // Lower temperature for more consistent output
    });

    const duration = Date.now() - startTime;
    debug(`✓ API response received in ${duration}ms`);

    const content = response.choices[0]?.message?.content || '';
    debug(`Response length: ${content.length} chars`);
    debug(`Tokens - Input: ${response.usage?.prompt_tokens}, Output: ${response.usage?.completion_tokens}`);

    // Parse JSON from response
    let analysis;
    try {
      // Try to extract JSON from the response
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
        debug('Raw response:', content.substring(0, 200));
        throw new Error('No JSON found in response');
      }
    } catch (parseError) {
      debug(`ERROR: JSON parse failed: ${parseError.message}`);
      throw new Error(`Failed to parse analysis JSON: ${parseError.message}\nResponse: ${content}`);
    }

    return {
      analysis,
      tokens: {
        input: response.usage?.prompt_tokens || 0,
        output: response.usage?.completion_tokens || 0
      }
    };
  } catch (error) {
    debug(`ERROR: ${error.message}`);
    throw new Error(`Vision analysis failed: ${error.message}`);
  }
}
