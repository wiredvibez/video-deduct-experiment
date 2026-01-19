/**
 * Audio transcription using OpenAI Whisper API
 */

import OpenAI from 'openai';
import { createReadStream, statSync } from 'fs';
import { config } from 'dotenv';

config();

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

// Debug logging
function debug(message, data = null) {
  const prefix = '\x1b[32m[WHISPER]\x1b[0m';
  if (data !== null) {
    console.log(`${prefix} ${message}`, data);
  } else {
    console.log(`${prefix} ${message}`);
  }
}

/**
 * Transcribe audio file using Whisper
 * @param {string} audioPath - Path to audio file
 * @returns {Promise<{ text: string, language: string }>}
 */
export async function transcribeAudio(audioPath) {
  if (!audioPath) {
    debug('No audio path provided, skipping');
    return { text: '', language: 'unknown' };
  }

  // Check file size (Whisper has 25MB limit)
  const stats = statSync(audioPath);
  const fileSizeMB = stats.size / (1024 * 1024);
  debug(`Audio file: ${audioPath} (${fileSizeMB.toFixed(2)} MB)`);

  if (fileSizeMB > 25) {
    debug(`⚠ File too large (${fileSizeMB.toFixed(1)}MB > 25MB limit), skipping`);
    return { text: '', language: 'unknown' };
  }

  try {
    debug('Sending to Whisper API...');
    const startTime = Date.now();

    const response = await openai.audio.transcriptions.create({
      file: createReadStream(audioPath),
      model: 'whisper-1',
      response_format: 'verbose_json'
    });

    const duration = Date.now() - startTime;
    debug(`✓ Transcription complete in ${duration}ms`);
    debug(`Language detected: ${response.language}`);
    debug(`Text length: ${response.text?.length || 0} chars`);
    debug(`Preview: "${(response.text || '').substring(0, 80)}..."`);

    return {
      text: response.text || '',
      language: response.language || 'unknown'
    };
  } catch (error) {
    debug(`ERROR: ${error.message}`);
    // Return empty on error, don't fail the whole pipeline
    return { text: '', language: 'unknown' };
  }
}
