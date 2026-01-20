/**
 * Web server for Instagram Reel Downloader & Analyzer
 */

import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { createReadStream, existsSync, unlinkSync, statSync, mkdirSync, copyFileSync } from 'fs';
import { join, dirname, basename } from 'path';
import { fileURLToPath } from 'url';
import { tmpdir } from 'os';
import { config } from 'dotenv';

import { validateInstagramUrl } from './validator.js';
import { checkYtdlp, getVideoInfo, downloadVideo } from './downloader.js';
import { parseMetadata } from './metadata.js';
import { runAnalysisPipeline, STAGES, loadExistingAnalysis } from './analyzer/index.js';
import { getFields } from './analyzer/fieldNormalizer.js';

config();

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = 3000;

// ═══════════════════════════════════════════════════════════════════
// DEBUG LOGGING
// ═══════════════════════════════════════════════════════════════════
const DEBUG = true;
const startTime = Date.now();

function debug(category, message, data = null) {
  if (!DEBUG) return;
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
  const prefix = `[${elapsed}s] [${category}]`;

  const colors = {
    'SERVER': '\x1b[36m',    // Cyan
    'WS': '\x1b[32m',        // Green
    'PIPELINE': '\x1b[33m',  // Yellow
    'DOWNLOAD': '\x1b[35m',  // Magenta
    'ANALYZE': '\x1b[34m',   // Blue
    'ERROR': '\x1b[31m',     // Red
    'RESET': '\x1b[0m'
  };

  const color = colors[category] || colors.RESET;

  if (data) {
    console.log(`${color}${prefix}\x1b[0m ${message}`, typeof data === 'object' ? JSON.stringify(data, null, 2) : data);
  } else {
    console.log(`${color}${prefix}\x1b[0m ${message}`);
  }
}

// Create HTTP server for WebSocket support
const server = createServer(app);
const wss = new WebSocketServer({ server });

// Store active WebSocket connections by session ID
const sessions = new Map();

// Middleware
app.use(express.json());
app.use(express.static(join(__dirname, 'public')));

// Ensure temp directory exists
const tempDir = join(__dirname, '../temp');
if (!existsSync(tempDir)) {
  mkdirSync(tempDir, { recursive: true });
}

// Serve temp videos for preview with logging
app.use('/temp', (req, res, next) => {
  const filePath = join(tempDir, req.path);
  debug('SERVER', `Static file request: ${req.path}`);
  debug('SERVER', `Full path: ${filePath}`);
  debug('SERVER', `File exists: ${existsSync(filePath)}`);
  next();
}, express.static(tempDir));

// Health check
app.get('/api/health', async (req, res) => {
  const ytdlp = await checkYtdlp();
  res.json({
    status: 'ok',
    ytdlp: ytdlp.available,
    version: ytdlp.version,
    openai: !!process.env.OPENAI_API_KEY,
    gemini: !!process.env.GEMINI_API_KEY
  });
});

// Get field registry
app.get('/api/fields', (req, res) => {
  res.json({ fields: getFields() });
});

// Get existing analysis
app.get('/api/analysis/:videoId', (req, res) => {
  const { videoId } = req.params;
  const existing = loadExistingAnalysis(videoId);
  if (existing) {
    res.json({ exists: true, result: existing });
  } else {
    res.json({ exists: false });
  }
});

// WebSocket connection handler
wss.on('connection', (ws) => {
  const sessionId = Math.random().toString(36).substring(7);
  sessions.set(sessionId, ws);

  debug('WS', `✓ Client connected (session: ${sessionId})`);
  ws.send(JSON.stringify({ type: 'connected', sessionId }));

  ws.on('message', async (message) => {
    try {
      const data = JSON.parse(message);
      debug('WS', `← Received message: ${data.type}`, data.type === 'analyze' ? { url: data.url, level: data.level, model: data.model } : null);

      if (data.type === 'analyze') {
        const level = data.level || 2;
        const model = data.model || 'gpt'; // 'gpt' or 'gemini'
        await handleAnalyzeRequest(ws, data.url, sessionId, level, model);
      }
    } catch (error) {
      debug('ERROR', `Message handling error: ${error.message}`);
      ws.send(JSON.stringify({ type: 'error', message: error.message }));
    }
  });

  ws.on('close', () => {
    debug('WS', `✗ Client disconnected (session: ${sessionId})`);
    sessions.delete(sessionId);
  });
});

/**
 * Handle full analysis request via WebSocket
 * @param {WebSocket} ws - WebSocket connection
 * @param {string} url - Instagram URL
 * @param {string} sessionId - Session ID
 * @param {number} level - Analysis level (1=download, 2=analyze, 3=deep)
 * @param {string} model - Model to use ('gpt' or 'gemini')
 */
async function handleAnalyzeRequest(ws, url, sessionId, level = 2, model = 'gpt') {
  const pipelineStart = Date.now();

  const sendUpdate = (type, data) => {
    if (ws.readyState === ws.OPEN) {
      debug('WS', `→ Sending: ${type}`, type === 'stage_update' ? `Stage ${data.stage}: ${data.progress}%` : null);
      ws.send(JSON.stringify({ type, ...data }));
    }
  };

  debug('PIPELINE', '═══════════════════════════════════════════════════');
  debug('PIPELINE', `Starting L${level} pipeline for session: ${sessionId}`);
  debug('PIPELINE', `URL: ${url}`);
  debug('PIPELINE', `Model: ${model === 'gemini' ? 'Gemini 1.5 Flash (native video)' : 'GPT-4o-mini (frames)'}`);
  debug('PIPELINE', '═══════════════════════════════════════════════════');

  try {
    // Validate URL
    debug('PIPELINE', 'Step 1: Validating URL...');
    const validation = validateInstagramUrl(url);
    if (!validation.valid) {
      debug('ERROR', `URL validation failed: ${validation.error}`);
      sendUpdate('error', { message: validation.error });
      return;
    }
    debug('PIPELINE', `✓ URL valid, shortcode: ${validation.shortcode}`);

    const videoId = validation.shortcode;
    const videoTempDir = join(__dirname, '../temp', videoId);
    const videoPath = join(videoTempDir, 'video.mp4');

    // Ensure temp directory exists
    if (!existsSync(videoTempDir)) {
      mkdirSync(videoTempDir, { recursive: true });
      debug('PIPELINE', `Created temp directory: ${videoTempDir}`);
    }

    // Stage 1: Download video
    debug('DOWNLOAD', '───────────────────────────────────────');
    debug('DOWNLOAD', 'Stage 1: Downloading video...');
    sendUpdate('stage_update', {
      stage: STAGES.DOWNLOADING.id,
      name: STAGES.DOWNLOADING.name,
      progress: 0,
      totalStages: level === 1 ? 1 : (level === 2 ? 6 : 8)
    });

    // Get video info first
    debug('DOWNLOAD', 'Fetching video info from Instagram...');
    const infoStart = Date.now();
    const videoInfo = await getVideoInfo(url);
    debug('DOWNLOAD', `✓ Got video info in ${Date.now() - infoStart}ms`, {
      duration: videoInfo.duration,
      uploader: videoInfo.uploader,
      title: videoInfo.title?.substring(0, 50)
    });

    const metadata = parseMetadata(videoInfo, url, '');

    // Download video
    debug('DOWNLOAD', 'Starting video download...');
    const downloadStart = Date.now();
    await downloadVideo(url, videoPath, (progress) => {
      if (progress % 20 === 0 || progress >= 99) {
        debug('DOWNLOAD', `Download progress: ${progress.toFixed(1)}%`);
      }
      sendUpdate('stage_update', {
        stage: STAGES.DOWNLOADING.id,
        name: STAGES.DOWNLOADING.name,
        progress
      });
    });
    debug('DOWNLOAD', `✓ Download complete in ${((Date.now() - downloadStart) / 1000).toFixed(1)}s`);

    sendUpdate('stage_update', {
      stage: STAGES.DOWNLOADING.id,
      name: STAGES.DOWNLOADING.name,
      progress: 100
    });

    // Send video ready event
    debug('PIPELINE', 'Sending video_ready event to client');
    sendUpdate('video_ready', {
      videoUrl: `/temp/${videoId}/video.mp4`,
      metadata: {
        author: metadata.author,
        duration_seconds: metadata.duration_seconds,
        like_count: metadata.like_count,
        caption: metadata.caption
      }
    });

    // L1: Download only - stop here
    if (level === 1) {
      debug('PIPELINE', '═══════════════════════════════════════════════════');
      debug('PIPELINE', `✓ L1 COMPLETE in ${((Date.now() - pipelineStart) / 1000).toFixed(1)}s`);
      debug('PIPELINE', '═══════════════════════════════════════════════════');

      sendUpdate('analysis_complete', {
        result: {
          level: 1,
          instagram_metadata: metadata,
          processing_metadata: {
            level: 1,
            processing_time_ms: Date.now() - pipelineStart
          }
        }
      });
      return;
    }

    // L2+: Run standard analysis
    debug('ANALYZE', '───────────────────────────────────────');
    debug('ANALYZE', `Starting L2 AI analysis pipeline with ${model.toUpperCase()}...`);
    const analysisStart = Date.now();

    const l2Result = await runAnalysisPipeline({
      videoPath,
      videoId,
      metadata,
      fps: 1, // L2 uses 1fps
      model, // 'gpt' or 'gemini'
      skipCleanup: level === 3, // Don't cleanup if L3 deep analysis will follow
      onStageUpdate: (stage, progress) => {
        sendUpdate('stage_update', {
          stage: stage.id,
          name: stage.name,
          progress
        });
      }
    });

    debug('ANALYZE', `✓ L2 Analysis complete in ${((Date.now() - analysisStart) / 1000).toFixed(1)}s`);
    debug('ANALYZE', 'L2 Results:', {
      primary: l2Result.analysis?.context_fields?.primary?.field,
      secondary: l2Result.analysis?.context_fields?.secondary?.map(f => f.field),
      tokens: l2Result.processing_metadata?.tokens_used
    });

    // L2: Standard analysis - stop here
    if (level === 2) {
      debug('PIPELINE', '═══════════════════════════════════════════════════');
      debug('PIPELINE', `✓ L2 COMPLETE in ${((Date.now() - pipelineStart) / 1000).toFixed(1)}s`);
      debug('PIPELINE', '═══════════════════════════════════════════════════');

      sendUpdate('analysis_complete', { result: { ...l2Result, level: 2 } });
      return;
    }

    // L3: Check if content is breakdownable
    debug('ANALYZE', '───────────────────────────────────────');
    debug('ANALYZE', 'L3: Checking if content is breakdownable...');

    const breakdownable = l2Result.analysis?.breakdownable;
    const breakdownConfidence = breakdownable?.confidence || 0;

    debug('ANALYZE', `Breakdownable: ${breakdownable?.is_breakdownable}, Confidence: ${breakdownConfidence}`);

    if (!breakdownable?.is_breakdownable || breakdownConfidence < 0.8) {
      debug('ANALYZE', 'Content not suitable for deep breakdown, returning L2 results');
      debug('PIPELINE', '═══════════════════════════════════════════════════');
      debug('PIPELINE', `✓ L3 COMPLETE (no breakdown) in ${((Date.now() - pipelineStart) / 1000).toFixed(1)}s`);
      debug('PIPELINE', '═══════════════════════════════════════════════════');

      sendUpdate('analysis_complete', {
        result: {
          ...l2Result,
          level: 3,
          deep_analysis: null,
          deep_analysis_skipped: true,
          skip_reason: `Content not breakdownable (confidence: ${(breakdownConfidence * 100).toFixed(0)}%)`
        }
      });
      return;
    }

    // L3: Run deep analysis
    debug('ANALYZE', '───────────────────────────────────────');
    const deepMode = model === 'gemini' ? 'native video' : '3fps frames';
    debug('ANALYZE', `L3: Running deep breakdown analysis with ${model.toUpperCase()} (${deepMode})...`);

    sendUpdate('stage_update', {
      stage: 7,
      name: `Deep Analysis (${model === 'gemini' ? 'Gemini' : '3fps'})`,
      progress: 0
    });

    try {
      let deepResult;

      if (model === 'gemini') {
        // Use Gemini for deep analysis (native video)
        const { deepAnalyzeWithGemini } = await import('./analyzer/geminiAnalyzer.js');
        deepResult = await deepAnalyzeWithGemini({
          videoPath,
          videoId,
          metadata,
          l2Analysis: l2Result.analysis,
          onProgress: (progress) => {
            sendUpdate('stage_update', {
              stage: 7,
              name: 'Deep Analysis (Gemini)',
              progress
            });
          }
        });
      } else {
        // Use GPT for deep analysis (3fps frames)
        const { runDeepAnalysis } = await import('./analyzer/deepAnalyzer.js');
        deepResult = await runDeepAnalysis({
          videoPath,
          videoId,
          metadata,
          l2Analysis: l2Result.analysis,
          onProgress: (progress) => {
            sendUpdate('stage_update', {
              stage: 7,
              name: 'Deep Analysis (3fps)',
              progress
            });
          }
        });
      }

      debug('ANALYZE', `✓ Deep analysis complete`);
      debug('ANALYZE', `Found ${deepResult.breakdown?.items?.length || 0} items`);

      // Merge L2 and L3 results
      const finalResult = {
        ...l2Result,
        level: 3,
        deep_analysis: deepResult,
        processing_metadata: {
          ...l2Result.processing_metadata,
          level: 3,
          deep_analysis_prompt: deepResult.prompt_used,
          deep_tokens_used: deepResult.tokens_used
        }
      };

      debug('PIPELINE', '═══════════════════════════════════════════════════');
      debug('PIPELINE', `✓ L3 COMPLETE in ${((Date.now() - pipelineStart) / 1000).toFixed(1)}s`);
      debug('PIPELINE', '═══════════════════════════════════════════════════');

      // Cleanup temp files after L3 success
      try {
        const { rmSync } = await import('fs');
        rmSync(videoTempDir, { recursive: true, force: true });
        debug('PIPELINE', '✓ Cleaned up temp files');
      } catch (e) {
        debug('PIPELINE', `⚠ Cleanup failed: ${e.message}`);
      }

      sendUpdate('analysis_complete', { result: finalResult });

    } catch (deepError) {
      debug('ERROR', `Deep analysis failed: ${deepError.message}`);
      debug('ANALYZE', 'Returning L2 results due to L3 failure');

      // Cleanup temp files even on L3 failure
      try {
        const { rmSync } = await import('fs');
        rmSync(videoTempDir, { recursive: true, force: true });
        debug('PIPELINE', '✓ Cleaned up temp files');
      } catch (e) {
        // Ignore cleanup errors
      }

      sendUpdate('analysis_complete', {
        result: {
          ...l2Result,
          level: 3,
          deep_analysis: null,
          deep_analysis_failed: true,
          deep_analysis_error: deepError.message
        }
      });
    }

  } catch (error) {
    debug('ERROR', '═══════════════════════════════════════════════════');
    debug('ERROR', `PIPELINE FAILED: ${error.message}`);
    debug('ERROR', error.stack);
    debug('ERROR', '═══════════════════════════════════════════════════');
    sendUpdate('error', { message: error.message });
  }
}

// Start server
server.listen(PORT, () => {
  console.log('');
  console.log('\x1b[35m═══════════════════════════════════════════════════\x1b[0m');
  console.log('\x1b[35m   🎬 Instagram Reel Analyzer - DEBUG MODE\x1b[0m');
  console.log('\x1b[35m═══════════════════════════════════════════════════\x1b[0m');
  console.log('');
  console.log(`   Server: \x1b[36mhttp://localhost:${PORT}\x1b[0m`);
  console.log(`   OpenAI: ${process.env.OPENAI_API_KEY ? '\x1b[32m✓ API Key loaded\x1b[0m' : '\x1b[31m✗ Missing API Key\x1b[0m'}`);
  console.log(`   Gemini: ${process.env.GEMINI_API_KEY ? '\x1b[32m✓ API Key loaded\x1b[0m' : '\x1b[31m✗ Missing API Key\x1b[0m'}`);
  console.log('');
  console.log('   \x1b[33mConsole logs will show:\x1b[0m');
  console.log('   • \x1b[36m[SERVER]\x1b[0m HTTP requests');
  console.log('   • \x1b[32m[WS]\x1b[0m WebSocket events');
  console.log('   • \x1b[33m[PIPELINE]\x1b[0m Analysis flow');
  console.log('   • \x1b[35m[DOWNLOAD]\x1b[0m Video download');
  console.log('   • \x1b[34m[ANALYZE]\x1b[0m AI analysis');
  console.log('   • \x1b[31m[ERROR]\x1b[0m Errors');
  console.log('');
  console.log('\x1b[35m═══════════════════════════════════════════════════\x1b[0m');
  console.log('');

  debug('SERVER', '✓ Server started and ready');
});
