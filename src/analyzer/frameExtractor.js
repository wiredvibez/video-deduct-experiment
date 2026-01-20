/**
 * Extract frames from video using ffmpeg
 * Extracts 1 frame per second
 */

import { spawn, execSync } from 'child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'fs';
import { join, dirname } from 'path';

// Debug logging
function debug(message, data = null) {
  const prefix = '\x1b[35m[FFMPEG]\x1b[0m';
  if (data !== null) {
    console.log(`${prefix} ${message}`, data);
  } else {
    console.log(`${prefix} ${message}`);
  }
}

// ═══════════════════════════════════════════════════════════════════
// FFMPEG PATH RESOLUTION (Windows PATH fix)
// ═══════════════════════════════════════════════════════════════════
let ffmpegPath = null;

function getRefreshedEnv() {
  if (process.platform !== 'win32') {
    return process.env;
  }
  try {
    const machinePath = execSync(
      'powershell -Command "[System.Environment]::GetEnvironmentVariable(\'Path\',\'Machine\')"',
      { encoding: 'utf-8', windowsHide: true }
    ).trim();
    const userPath = execSync(
      'powershell -Command "[System.Environment]::GetEnvironmentVariable(\'Path\',\'User\')"',
      { encoding: 'utf-8', windowsHide: true }
    ).trim();
    return { ...process.env, PATH: `${machinePath};${userPath}`, Path: `${machinePath};${userPath}` };
  } catch {
    return process.env;
  }
}

function getFfmpegPath() {
  if (ffmpegPath) return ffmpegPath;

  if (process.platform === 'win32') {
    try {
      const env = getRefreshedEnv();
      const path = execSync('powershell -Command "(Get-Command ffmpeg).Source"', {
        encoding: 'utf-8',
        windowsHide: true,
        env
      }).trim();
      ffmpegPath = path || 'ffmpeg';
      debug(`Found ffmpeg at: ${ffmpegPath}`);
    } catch {
      ffmpegPath = 'ffmpeg';
      debug('Using default ffmpeg command');
    }
  } else {
    ffmpegPath = 'ffmpeg';
  }
  return ffmpegPath;
}

/**
 * Extract frames from a video file
 * @param {string} videoPath - Path to video file
 * @param {string} outputDir - Directory to save frames
 * @param {function} onProgress - Progress callback (0-100)
 * @param {object} options - Extraction options
 * @param {number} options.fps - Frames per second to extract (default: 1)
 * @param {string} options.prefix - Filename prefix (default: 'frame')
 * @returns {Promise<string[]>} Array of frame file paths
 */
export async function extractFrames(videoPath, outputDir, onProgress, options = {}) {
  const { fps = 1, prefix = 'frame' } = options;

  return new Promise((resolve, reject) => {
    debug(`Input: ${videoPath}`);
    debug(`Output dir: ${outputDir}`);
    debug(`FPS: ${fps}`);

    // Ensure output directory exists
    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
      debug('Created output directory');
    }

    const outputPattern = join(outputDir, `${prefix}_%04d.jpg`);

    // ffmpeg command: extract frames at specified fps, resize to max 512px width
    const args = [
      '-i', videoPath,
      '-vf', `fps=${fps},scale=512:-1`,
      '-q:v', '2',                   // High quality JPEG
      '-y',                          // Overwrite
      outputPattern
    ];

    const ffmpeg = getFfmpegPath();
    debug(`Command: ${ffmpeg} ${args.join(' ')}`);

    const proc = spawn(ffmpeg, args, {
      windowsHide: true,
      shell: false,
      env: getRefreshedEnv()
    });

    let stderr = '';

    proc.stderr.on('data', (data) => {
      stderr += data.toString();

      // Parse progress from ffmpeg output (time=XX:XX:XX.XX)
      const timeMatch = stderr.match(/time=(\d+):(\d+):(\d+\.\d+)/);
      if (timeMatch && onProgress) {
        onProgress(-1); // -1 means "working but unknown progress"
      }
    });

    proc.on('close', (code) => {
      debug(`ffmpeg exited with code ${code}`);

      if (code === 0) {
        // Get list of extracted frames
        const frames = readdirSync(outputDir)
          .filter(f => f.startsWith(`${prefix}_`) && f.endsWith('.jpg'))
          .sort()
          .map(f => join(outputDir, f));

        if (frames.length === 0) {
          debug('ERROR: No frames extracted');
          reject(new Error('No frames extracted from video'));
        } else {
          const totalSize = frames.reduce((sum, f) => sum + statSync(f).size, 0);
          debug(`✓ Extracted ${frames.length} frames at ${fps}fps (${(totalSize / 1024).toFixed(1)} KB total)`);
          resolve(frames);
        }
      } else {
        debug(`ERROR: ${stderr.slice(-200)}`);
        reject(new Error(`ffmpeg failed: ${stderr.slice(-500)}`));
      }
    });

    proc.on('error', (err) => {
      debug(`ERROR: Failed to spawn ffmpeg: ${err.message}`);
      reject(new Error(`Failed to run ffmpeg: ${err.message}`));
    });
  });
}

/**
 * Extract audio from video for transcription
 * @param {string} videoPath - Path to video file
 * @param {string} outputPath - Path for output audio file
 * @returns {Promise<string>} Path to audio file
 */
export async function extractAudio(videoPath, outputPath) {
  return new Promise((resolve, reject) => {
    debug(`Extracting audio from: ${videoPath}`);
    debug(`Output: ${outputPath}`);

    // Ensure output directory exists
    const dir = dirname(outputPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    // Extract audio as mp3
    const args = [
      '-i', videoPath,
      '-vn',                    // No video
      '-acodec', 'libmp3lame',  // MP3 codec
      '-q:a', '4',              // Good quality
      '-y',                     // Overwrite
      outputPath
    ];

    const ffmpeg = getFfmpegPath();
    const proc = spawn(ffmpeg, args, {
      windowsHide: true,
      shell: false,
      env: getRefreshedEnv()
    });

    let stderr = '';

    proc.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      debug(`Audio extraction exited with code ${code}`);

      if (code === 0) {
        if (existsSync(outputPath)) {
          const size = statSync(outputPath).size;
          debug(`✓ Audio extracted: ${(size / 1024).toFixed(1)} KB`);
          resolve(outputPath);
        } else {
          debug('ERROR: Audio extraction produced no output');
          reject(new Error('Audio extraction produced no output'));
        }
      } else {
        // Check if there's no audio stream
        if (stderr.includes('does not contain any stream') || stderr.includes('no audio')) {
          debug('⚠ Video has no audio stream');
          resolve(null); // No audio in video
        } else {
          debug(`ERROR: ${stderr.slice(-200)}`);
          reject(new Error(`ffmpeg audio extraction failed: ${stderr.slice(-500)}`));
        }
      }
    });

    proc.on('error', (err) => {
      debug(`ERROR: Failed to spawn ffmpeg: ${err.message}`);
      reject(new Error(`Failed to run ffmpeg: ${err.message}`));
    });
  });
}
