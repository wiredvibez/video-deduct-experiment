/**
 * Video downloader using yt-dlp
 */

import { spawn, execSync } from 'child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'fs';
import { basename, dirname, join } from 'path';

// Debug logging
function debug(message, data = null) {
  const prefix = '\x1b[35m[YT-DLP]\x1b[0m';
  if (data !== null) {
    console.log(`${prefix} ${message}`, data);
  } else {
    console.log(`${prefix} ${message}`);
  }
}

/**
 * Get the current system PATH (refreshed from Windows registry)
 * This is needed because Node inherits PATH from when it started
 * @returns {object} Environment with updated PATH
 */
function getRefreshedEnv() {
  if (process.platform !== 'win32') {
    return process.env;
  }

  try {
    // Get current PATH from Windows environment
    const machinePath = execSync(
      'powershell -Command "[System.Environment]::GetEnvironmentVariable(\'Path\',\'Machine\')"',
      { encoding: 'utf-8', windowsHide: true }
    ).trim();

    const userPath = execSync(
      'powershell -Command "[System.Environment]::GetEnvironmentVariable(\'Path\',\'User\')"',
      { encoding: 'utf-8', windowsHide: true }
    ).trim();

    return {
      ...process.env,
      PATH: `${machinePath};${userPath}`,
      Path: `${machinePath};${userPath}`,
    };
  } catch {
    return process.env;
  }
}

// Cache for executable paths
let ytdlpPath = null;
let ffmpegPath = null;

/**
 * Find the full path to an executable using PowerShell
 * @param {string} name - Executable name (e.g., 'yt-dlp')
 * @returns {string} Full path or original name if not found
 */
function findExecutable(name) {
  if (process.platform !== 'win32') {
    return name;
  }

  try {
    const env = getRefreshedEnv();
    const path = execSync(
      `powershell -Command "(Get-Command ${name}).Source"`,
      { encoding: 'utf-8', windowsHide: true, env }
    ).trim();
    return path || name;
  } catch {
    return name;
  }
}

/**
 * Get the yt-dlp executable path (cached)
 * @returns {string}
 */
function getYtdlpPath() {
  if (!ytdlpPath) {
    ytdlpPath = findExecutable('yt-dlp');
  }
  return ytdlpPath;
}

/**
 * Get the ffmpeg executable path (cached)
 * @returns {string}
 */
function getFfmpegPath() {
  if (!ffmpegPath) {
    ffmpegPath = findExecutable('ffmpeg');
  }
  return ffmpegPath;
}

/**
 * Check if yt-dlp is available
 * @returns {Promise<{ available: boolean, version?: string, error?: string }>}
 */
export async function checkYtdlp() {
  return new Promise((resolve) => {
    const ytdlp = getYtdlpPath();
    const proc = spawn(ytdlp, ['--version'], {
      shell: false,
      windowsHide: true,
      env: getRefreshedEnv(),
    });
    let version = '';

    proc.stdout.on('data', (data) => {
      version += data.toString();
    });

    proc.on('close', (code) => {
      if (code === 0) {
        resolve({ available: true, version: version.trim() });
      } else {
        resolve({
          available: false,
          error: 'yt-dlp is not installed or not in PATH'
        });
      }
    });

    proc.on('error', () => {
      resolve({
        available: false,
        error: 'yt-dlp is not installed or not in PATH'
      });
    });
  });
}

/**
 * Check if ffmpeg is available
 * @returns {Promise<boolean>}
 */
export async function checkFfmpeg() {
  return new Promise((resolve) => {
    const ffmpeg = getFfmpegPath();
    const proc = spawn(ffmpeg, ['-version'], {
      shell: false,
      windowsHide: true,
      env: getRefreshedEnv(),
    });

    proc.on('close', (code) => {
      resolve(code === 0);
    });

    proc.on('error', () => {
      resolve(false);
    });
  });
}

/**
 * Get video info without downloading
 * @param {string} url - Instagram reel URL
 * @returns {Promise<object>} Video info
 */
export async function getVideoInfo(url) {
  return new Promise((resolve, reject) => {
    const args = [
      '--dump-json',
      '--no-download',
      '--no-warnings',
      url,
    ];

    const ytdlp = getYtdlpPath();
    const proc = spawn(ytdlp, args, {
      shell: false,
      windowsHide: true,
      env: getRefreshedEnv(),
    });
    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    proc.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      if (code === 0 && stdout) {
        try {
          const info = JSON.parse(stdout);
          resolve(info);
        } catch (e) {
          reject(new Error('Failed to parse video info'));
        }
      } else {
        // Parse common errors
        if (stderr.includes('Private video') || stderr.includes('login required')) {
          reject(new Error('This reel is private or requires login'));
        } else if (stderr.includes('Video unavailable') || stderr.includes('does not exist')) {
          reject(new Error('Reel not found. It may have been deleted'));
        } else if (stderr.includes('HTTP Error 429') || stderr.includes('rate limit')) {
          reject(new Error('Rate limited by Instagram. Try again in a few minutes'));
        } else if (stderr.includes('Unable to extract')) {
          reject(new Error('Could not extract video. Instagram may have changed their format'));
        } else {
          reject(new Error(stderr || 'Failed to fetch video info'));
        }
      }
    });

    proc.on('error', (err) => {
      reject(new Error(`Failed to run yt-dlp: ${err.message}`));
    });
  });
}

/**
 * Download video to specified path
 * @param {string} url - Instagram reel URL
 * @param {string} outputPath - Full path for output file (without extension)
 * @param {function} onProgress - Progress callback
 * @returns {Promise<string>} Path to downloaded file
 */
export async function downloadVideo(url, outputPath, onProgress) {
  return new Promise((resolve, reject) => {
    debug(`Download requested: ${url}`);
    debug(`Target path: ${outputPath}`);
    
    // Remove extension from outputPath as yt-dlp will add it
    const outputTemplate = outputPath.replace(/\.mp4$/i, '');
    debug(`Output template: ${outputTemplate}`);

    // Build output path - quote it for Windows shell compatibility
    const outputArg = `${outputTemplate}.%(ext)s`;

    const args = [
      // Format selection: best video up to 720p + best audio, merged to mp4
      '-f', 'bestvideo[height<=720]+bestaudio/best[height<=720]/best',
      // Merge to mp4
      '--merge-output-format', 'mp4',
      // Output template (quoted for Windows)
      '-o', outputArg,
      // Show progress
      '--progress',
      '--newline',
      // No playlist
      '--no-playlist',
      // Quiet mode with progress
      '--no-warnings',
      url,
    ];

    // Ensure the output directory exists
    const outputDir = dirname(outputTemplate);
    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
      debug(`Created output directory: ${outputDir}`);
    }

    const ytdlp = getYtdlpPath();
    debug(`Using yt-dlp: ${ytdlp}`);
    debug(`Command: ${ytdlp} ${args.join(' ')}`);
    
    const proc = spawn(ytdlp, args, {
      shell: false,
      windowsHide: true,
      env: getRefreshedEnv(),
    });
    let stderr = '';
    let lastProgress = 0;

    proc.stdout.on('data', (data) => {
      const line = data.toString();

      // Parse progress from yt-dlp output
      // Format: [download]  50.0% of 5.00MiB at 1.00MiB/s ETA 00:02
      const progressMatch = line.match(/(\d+\.?\d*)%/);
      if (progressMatch && onProgress) {
        const progress = parseFloat(progressMatch[1]);
        if (progress > lastProgress) {
          lastProgress = progress;
          onProgress(progress);
        }
      }
    });

    proc.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      debug(`yt-dlp exited with code: ${code}`);
      
      // List what's in the output directory
      if (existsSync(outputDir)) {
        const files = readdirSync(outputDir);
        debug(`Files in output dir:`, files.join(', '));
        files.forEach(file => {
          const filePath = join(outputDir, file);
          const stats = statSync(filePath);
          debug(`  ${file}: ${(stats.size / 1024).toFixed(1)} KB`);
        });
      }
      
      if (code === 0) {
        // Find the actual output file
        const expectedPath = `${outputTemplate}.mp4`;
        debug(`Looking for: ${expectedPath}`);
        debug(`Exists: ${existsSync(expectedPath)}`);
        
        if (existsSync(expectedPath)) {
          const stats = statSync(expectedPath);
          debug(`✓ Found video: ${expectedPath} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`);
          resolve(expectedPath);
        } else {
          // Check for other extensions yt-dlp might have used
          const webmPath = `${outputTemplate}.webm`;
          const mkvPath = `${outputTemplate}.mkv`;
          if (existsSync(webmPath)) {
            debug(`✓ Found video (webm): ${webmPath}`);
            resolve(webmPath);
          } else if (existsSync(mkvPath)) {
            debug(`✓ Found video (mkv): ${mkvPath}`);
            resolve(mkvPath);
          } else {
            debug(`⚠ Video file not found at expected path`);
            // Try to find any video file in the directory
            if (existsSync(outputDir)) {
              const files = readdirSync(outputDir);
              const videoFile = files.find(f => /\.(mp4|webm|mkv)$/i.test(f));
              if (videoFile) {
                const foundPath = join(outputDir, videoFile);
                debug(`✓ Found alternate video: ${foundPath}`);
                resolve(foundPath);
              } else {
                reject(new Error('Download completed but video file not found'));
              }
            } else {
              reject(new Error('Output directory does not exist'));
            }
          }
        }
      } else {
        debug(`ERROR: ${stderr.slice(-300)}`);
        if (stderr.includes('Private video') || stderr.includes('login required')) {
          reject(new Error('This reel is private or requires login'));
        } else if (stderr.includes('HTTP Error 429')) {
          reject(new Error('Rate limited by Instagram. Try again in a few minutes'));
        } else {
          reject(new Error(stderr || 'Download failed'));
        }
      }
    });

    proc.on('error', (err) => {
      debug(`ERROR: Failed to spawn yt-dlp: ${err.message}`);
      reject(new Error(`Failed to run yt-dlp: ${err.message}`));
    });
  });
}
