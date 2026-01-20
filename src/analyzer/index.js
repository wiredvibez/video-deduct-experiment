/**
 * Analysis Pipeline Orchestrator
 * Manages the full video analysis workflow
 */

import { existsSync, mkdirSync, rmSync, renameSync, writeFileSync, readFileSync } from 'fs';
import { join, dirname, basename } from 'path';
import { fileURLToPath } from 'url';

import { extractFrames, extractAudio } from './frameExtractor.js';
import { transcribeAudio } from './transcriber.js';
import { analyzeFrames } from './visionAnalyzer.js';
import { analyzeVideoWithGemini } from './geminiAnalyzer.js';
import { getFields, normalizeAndUpdateRegistry } from './fieldNormalizer.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMP_DIR = join(__dirname, '../../temp');
const OUTPUT_DIR = join(__dirname, '../../output/analyses');
const DEBUG_ARCHIVE = join(__dirname, '../../debug_archive');

// ═══════════════════════════════════════════════════════════════════
// DEBUG LOGGING
// ═══════════════════════════════════════════════════════════════════
function debug(stage, message, data = null) {
  const prefix = `\x1b[34m[ANALYZER:${stage}]\x1b[0m`;
  if (data) {
    console.log(`${prefix} ${message}`, typeof data === 'object' ? JSON.stringify(data) : data);
  } else {
    console.log(`${prefix} ${message}`);
  }
}

// Pipeline stages
export const STAGES = {
  DOWNLOADING: { id: 1, name: 'Downloading video', weight: 25 },
  EXTRACTING_FRAMES: { id: 2, name: 'Extracting frames', weight: 15 },
  EXTRACTING_AUDIO: { id: 3, name: 'Extracting audio', weight: 10 },
  TRANSCRIBING: { id: 4, name: 'Transcribing audio', weight: 20 },
  ANALYZING: { id: 5, name: 'Analyzing content', weight: 25 },
  FINALIZING: { id: 6, name: 'Finalizing results', weight: 5 }
};

/**
 * Run the full analysis pipeline
 * @param {object} params
 * @param {string} params.videoPath - Path to downloaded video
 * @param {string} params.videoId - Video shortcode/ID
 * @param {object} params.metadata - Instagram metadata
 * @param {string} params.model - Model to use ('gpt' or 'gemini')
 * @param {boolean} params.skipCleanup - Skip temp file cleanup (for L3)
 * @param {function} params.onStageUpdate - Callback for stage updates
 * @returns {Promise<object>} Final analysis result
 */
export async function runAnalysisPipeline({ videoPath, videoId, metadata, model = 'gpt', skipCleanup = false, onStageUpdate }) {
  const startTime = Date.now();
  const tempDir = join(TEMP_DIR, videoId);
  const framesDir = join(tempDir, 'frames');
  const audioPath = join(tempDir, 'audio.mp3');
  const useGemini = model === 'gemini';

  debug('INIT', `Starting pipeline for video: ${videoId}`);
  debug('INIT', `Video path: ${videoPath}`);
  debug('INIT', `Model: ${useGemini ? 'Gemini 1.5 Flash (native video)' : 'GPT-4o-mini (frames)'}`);
  debug('INIT', `Temp dir: ${tempDir}`);

  let processingMetadata = {
    frames_extracted: 0,
    model_used: useGemini ? 'gemini-2.5-flash' : 'gpt-4o-mini',
    tokens_used: { input: 0, output: 0, total: 0 },
    transcription_model: 'whisper-1',
    processing_time_ms: 0,
    stages_completed: []
  };

  try {
    // Ensure temp directory exists
    if (!existsSync(tempDir)) {
      mkdirSync(tempDir, { recursive: true });
      debug('INIT', 'Created temp directory');
    }

    let framePaths = [];
    let transcription = { text: '', language: 'unknown' };
    let analysis;
    let tokens;

    // Gemini: Skip frame extraction, send video directly
    if (useGemini) {
      debug('GEMINI', '─────────────────────────────────');
      debug('GEMINI', 'Using Gemini 1.5 Flash - skipping frame extraction');

      // Skip Stage 2 (frames) - Gemini handles video natively
      onStageUpdate(STAGES.EXTRACTING_FRAMES, 0);
      onStageUpdate(STAGES.EXTRACTING_FRAMES, 100);
      processingMetadata.frames_extracted = 'native video';
      processingMetadata.stages_completed.push('frames-skipped');

      // Stage 3: Extract audio (still needed for transcription)
      debug('AUDIO', '─────────────────────────────────');
      debug('AUDIO', 'Starting audio extraction...');
      const audioStart = Date.now();
      onStageUpdate(STAGES.EXTRACTING_AUDIO, 0);
      let extractedAudioPath = null;
      try {
        extractedAudioPath = await extractAudio(videoPath, audioPath);
        debug('AUDIO', `✓ Audio extracted in ${Date.now() - audioStart}ms`);
      } catch (e) {
        debug('AUDIO', `⚠ Audio extraction failed: ${e.message}`);
      }
      processingMetadata.stages_completed.push('audio');
      onStageUpdate(STAGES.EXTRACTING_AUDIO, 100);

      // Stage 4: Transcribe audio
      debug('TRANSCRIBE', '─────────────────────────────────');
      debug('TRANSCRIBE', 'Starting transcription...');
      const transcribeStart = Date.now();
      onStageUpdate(STAGES.TRANSCRIBING, 0);
      if (extractedAudioPath) {
        transcription = await transcribeAudio(extractedAudioPath);
        debug('TRANSCRIBE', `✓ Transcribed in ${Date.now() - transcribeStart}ms`);
        debug('TRANSCRIBE', `Language: ${transcription.language}`);
        debug('TRANSCRIBE', `Text preview: ${transcription.text.substring(0, 100)}...`);
      } else {
        debug('TRANSCRIBE', '⚠ No audio to transcribe');
      }
      processingMetadata.stages_completed.push('transcribe');
      onStageUpdate(STAGES.TRANSCRIBING, 100);

      // Stage 5: Analyze with Gemini (native video)
      debug('GEMINI', '─────────────────────────────────');
      debug('GEMINI', 'Starting Gemini 1.5 Flash video analysis...');
      const visionStart = Date.now();
      onStageUpdate(STAGES.ANALYZING, 0);
      const fields = getFields();
      debug('GEMINI', `Field registry has ${fields.length} fields`);

      const geminiResult = await analyzeVideoWithGemini({
        videoPath,
        transcription: transcription.text,
        metadata,
        fields
      });

      analysis = geminiResult.analysis;
      tokens = geminiResult.tokens;

      processingMetadata.tokens_used = {
        input: tokens.input,
        output: tokens.output,
        total: tokens.input + tokens.output
      };
      debug('GEMINI', `✓ Gemini analysis complete in ${Date.now() - visionStart}ms`);
      debug('GEMINI', `Tokens used: ${tokens.input} in / ${tokens.output} out = ${tokens.input + tokens.output} total`);
      debug('GEMINI', `Primary field: ${analysis.primary_field?.field} (${analysis.primary_field?.confidence})`);
      debug('GEMINI', `Secondary fields: ${analysis.secondary_fields?.map(f => f.field).join(', ')}`);
      processingMetadata.stages_completed.push('analyze');
      onStageUpdate(STAGES.ANALYZING, 100);

    } else {
      // GPT: Extract frames and analyze with GPT-4o-mini

      // Stage 2: Extract frames
      debug('FRAMES', '─────────────────────────────────');
      debug('FRAMES', 'Starting frame extraction...');
      const frameStart = Date.now();
      onStageUpdate(STAGES.EXTRACTING_FRAMES, 0);
      framePaths = await extractFrames(videoPath, framesDir, (progress) => {
        onStageUpdate(STAGES.EXTRACTING_FRAMES, progress === -1 ? 50 : progress);
      });
      processingMetadata.frames_extracted = framePaths.length;
      processingMetadata.stages_completed.push('frames');
      debug('FRAMES', `✓ Extracted ${framePaths.length} frames in ${Date.now() - frameStart}ms`);
      onStageUpdate(STAGES.EXTRACTING_FRAMES, 100);

      // Stage 3: Extract audio
      debug('AUDIO', '─────────────────────────────────');
      debug('AUDIO', 'Starting audio extraction...');
      const audioStart = Date.now();
      onStageUpdate(STAGES.EXTRACTING_AUDIO, 0);
      let extractedAudioPath = null;
      try {
        extractedAudioPath = await extractAudio(videoPath, audioPath);
        debug('AUDIO', `✓ Audio extracted in ${Date.now() - audioStart}ms`);
      } catch (e) {
        debug('AUDIO', `⚠ Audio extraction failed: ${e.message}`);
      }
      processingMetadata.stages_completed.push('audio');
      onStageUpdate(STAGES.EXTRACTING_AUDIO, 100);

      // Stage 4: Transcribe audio
      debug('TRANSCRIBE', '─────────────────────────────────');
      debug('TRANSCRIBE', 'Starting transcription...');
      const transcribeStart = Date.now();
      onStageUpdate(STAGES.TRANSCRIBING, 0);
      if (extractedAudioPath) {
        transcription = await transcribeAudio(extractedAudioPath);
        debug('TRANSCRIBE', `✓ Transcribed in ${Date.now() - transcribeStart}ms`);
        debug('TRANSCRIBE', `Language: ${transcription.language}`);
        debug('TRANSCRIBE', `Text preview: ${transcription.text.substring(0, 100)}...`);
      } else {
        debug('TRANSCRIBE', '⚠ No audio to transcribe');
      }
      processingMetadata.stages_completed.push('transcribe');
      onStageUpdate(STAGES.TRANSCRIBING, 100);

      // Stage 5: Analyze with GPT-4o-mini vision
      debug('VISION', '─────────────────────────────────');
      debug('VISION', 'Starting GPT-4o-mini vision analysis...');
      debug('VISION', `Sending ${framePaths.length} frames to API`);
      const visionStart = Date.now();
      onStageUpdate(STAGES.ANALYZING, 0);
      const fields = getFields();
      debug('VISION', `Field registry has ${fields.length} fields`);

      const gptResult = await analyzeFrames({
        framePaths,
        transcription: transcription.text,
        metadata,
        fields
      });

      analysis = gptResult.analysis;
      tokens = gptResult.tokens;

      processingMetadata.tokens_used = {
        input: tokens.input,
        output: tokens.output,
        total: tokens.input + tokens.output
      };
      debug('VISION', `✓ Vision analysis complete in ${Date.now() - visionStart}ms`);
      debug('VISION', `Tokens used: ${tokens.input} in / ${tokens.output} out = ${tokens.input + tokens.output} total`);
      debug('VISION', `Primary field: ${analysis.primary_field?.field} (${analysis.primary_field?.confidence})`);
      debug('VISION', `Secondary fields: ${analysis.secondary_fields?.map(f => f.field).join(', ')}`);
      processingMetadata.stages_completed.push('analyze');
      onStageUpdate(STAGES.ANALYZING, 100);
    }

    // Stage 6: Normalize and finalize
    debug('FINALIZE', '─────────────────────────────────');
    debug('FINALIZE', 'Normalizing fields and saving results...');
    onStageUpdate(STAGES.FINALIZING, 0);
    const normalizedAnalysis = normalizeAndUpdateRegistry(analysis);
    if (normalizedAnalysis._new_fields_added?.length > 0) {
      debug('FINALIZE', `✓ Added new fields to registry: ${normalizedAnalysis._new_fields_added.join(', ')}`);
    }
    processingMetadata.stages_completed.push('normalize');
    processingMetadata.processing_time_ms = Date.now() - startTime;

    // Build final result
    const result = {
      video_id: videoId,
      source_url: metadata?.url || `https://www.instagram.com/reel/${videoId}/`,
      analyzed_at: new Date().toISOString(),
      analysis_version: '1.0',

      instagram_metadata: {
        author: metadata?.author || {},
        caption: metadata?.caption || '',
        timestamp: metadata?.timestamp || null,
        duration_seconds: metadata?.duration_seconds || 0,
        view_count: metadata?.view_count || null,
        like_count: metadata?.like_count || null,
        comment_count: metadata?.comment_count || null,
        mentions: metadata?.mentions || [],
        hashtags: metadata?.hashtags || []
      },

      analysis: {
        context_fields: {
          primary: normalizedAnalysis.primary_field,
          secondary: normalizedAnalysis.secondary_fields
        },
        transcription: {
          text: transcription.text,
          language_detected: transcription.language
        },
        content_summary: normalizedAnalysis.content_summary,
        breakdownable: normalizedAnalysis.breakdownable || null
      },

      processing_metadata: processingMetadata
    };

    // Save result
    if (!existsSync(OUTPUT_DIR)) {
      mkdirSync(OUTPUT_DIR, { recursive: true });
    }
    const outputPath = join(OUTPUT_DIR, `${videoId}.json`);
    writeFileSync(outputPath, JSON.stringify(result, null, 2), 'utf-8');
    debug('FINALIZE', `✓ Saved result to: ${outputPath}`);

    // Cleanup temp files on success (skip if L3 deep analysis will follow)
    if (!skipCleanup) {
      try {
        rmSync(tempDir, { recursive: true, force: true });
        debug('FINALIZE', '✓ Cleaned up temp files');
      } catch (e) {
        debug('FINALIZE', `⚠ Failed to cleanup temp directory: ${e.message}`);
      }
    } else {
      debug('FINALIZE', '⚠ Skipping cleanup (L3 deep analysis pending)');
    }

    debug('COMPLETE', '═════════════════════════════════════════');
    debug('COMPLETE', `✓ PIPELINE COMPLETE in ${processingMetadata.processing_time_ms}ms`);
    debug('COMPLETE', `  Frames: ${processingMetadata.frames_extracted}`);
    debug('COMPLETE', `  Tokens: ${processingMetadata.tokens_used.total}`);
    debug('COMPLETE', `  Stages: ${processingMetadata.stages_completed.join(' → ')}`);
    debug('COMPLETE', '═════════════════════════════════════════');

    onStageUpdate(STAGES.FINALIZING, 100);
    return result;

  } catch (error) {
    debug('ERROR', '═════════════════════════════════════════');
    debug('ERROR', `Pipeline failed: ${error.message}`);
    debug('ERROR', `Stages completed: ${processingMetadata.stages_completed.join(' → ')}`);

    // Move to debug archive on failure
    if (!existsSync(DEBUG_ARCHIVE)) {
      mkdirSync(DEBUG_ARCHIVE, { recursive: true });
    }

    const archivePath = join(DEBUG_ARCHIVE, `${videoId}_${Date.now()}`);
    try {
      if (existsSync(tempDir)) {
        renameSync(tempDir, archivePath);
        debug('ERROR', `Archived temp files to: ${archivePath}`);
      }
      // Save error info
      writeFileSync(
        join(archivePath, 'error.json'),
        JSON.stringify({
          error: error.message,
          stack: error.stack,
          timestamp: new Date().toISOString(),
          stages_completed: processingMetadata.stages_completed
        }, null, 2),
        'utf-8'
      );
    } catch (e) {
      debug('ERROR', `Failed to archive debug info: ${e.message}`);
    }

    debug('ERROR', '═════════════════════════════════════════');
    throw error;
  }
}

/**
 * Load existing analysis result if available
 * @param {string} videoId
 * @returns {object|null}
 */
export function loadExistingAnalysis(videoId) {
  const resultPath = join(OUTPUT_DIR, `${videoId}.json`);
  if (existsSync(resultPath)) {
    const content = readFileSync(resultPath, 'utf-8');
    return JSON.parse(content);
  }
  return null;
}
