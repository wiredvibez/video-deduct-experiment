#!/usr/bin/env node

/**
 * Instagram Reel Downloader CLI
 * Downloads public Instagram reels to your desktop
 */

import { program } from 'commander';
import ora from 'ora';
import { writeFileSync } from 'fs';
import { basename } from 'path';

import { validateInstagramUrl } from './validator.js';
import { checkYtdlp, checkFfmpeg, getVideoInfo, downloadVideo } from './downloader.js';
import { parseMetadata } from './metadata.js';
import { getOutputPaths } from './utils/paths.js';
import {
  printHeader,
  printUrl,
  printReelDetails,
  printSuccess,
  printError,
  printWarning,
} from './utils/logger.js';

// Exit codes
const EXIT_CODES = {
  SUCCESS: 0,
  INVALID_URL: 1,
  NOT_FOUND: 2,
  NETWORK_ERROR: 3,
  RATE_LIMITED: 4,
  EXTRACTION_ERROR: 5,
  WRITE_ERROR: 6,
  DEPENDENCY_ERROR: 7,
};

// Setup CLI
program
  .name('insta-reel-dl')
  .description('Download Instagram Reels to your desktop')
  .version('1.0.0')
  .argument('<url>', 'Instagram Reel URL')
  .action(async (url) => {
    await main(url);
  });

/**
 * Main application entry point
 * @param {string} url - Instagram reel URL
 */
async function main(url) {
  printHeader();
  printUrl(url);

  // Step 1: Validate URL
  const validation = validateInstagramUrl(url);
  if (!validation.valid) {
    printError(
      validation.error,
      'Expected format: https://www.instagram.com/reel/xxxxx/'
    );
    process.exit(EXIT_CODES.INVALID_URL);
  }

  const shortcode = validation.shortcode;

  // Step 2: Check dependencies
  const depSpinner = ora('Checking dependencies...').start();

  const ytdlpCheck = await checkYtdlp();
  if (!ytdlpCheck.available) {
    depSpinner.fail('yt-dlp is not installed');
    printError(
      'yt-dlp is required but not found',
      'Install it with: winget install yt-dlp (or scoop/choco)'
    );
    process.exit(EXIT_CODES.DEPENDENCY_ERROR);
  }

  const ffmpegAvailable = await checkFfmpeg();
  if (!ffmpegAvailable) {
    depSpinner.warn('ffmpeg not found - some videos may not download correctly');
    printWarning('Install ffmpeg for best compatibility: winget install ffmpeg');
  } else {
    depSpinner.succeed(`Dependencies OK (yt-dlp ${ytdlpCheck.version})`);
  }

  // Step 3: Fetch video info
  const infoSpinner = ora('Fetching reel info...').start();

  let videoInfo;
  try {
    videoInfo = await getVideoInfo(url);
    infoSpinner.succeed('Reel info fetched');
  } catch (error) {
    infoSpinner.fail('Failed to fetch reel info');

    const errorMsg = error.message.toLowerCase();
    if (errorMsg.includes('private') || errorMsg.includes('login')) {
      printError('This reel is private or requires login', 'Only public reels are supported');
      process.exit(EXIT_CODES.NOT_FOUND);
    } else if (errorMsg.includes('not found') || errorMsg.includes('deleted')) {
      printError('Reel not found', 'It may have been deleted or the URL is incorrect');
      process.exit(EXIT_CODES.NOT_FOUND);
    } else if (errorMsg.includes('rate limit')) {
      printError('Rate limited by Instagram', 'Wait a few minutes and try again');
      process.exit(EXIT_CODES.RATE_LIMITED);
    } else if (errorMsg.includes('extract')) {
      printError('Could not extract video', 'Instagram may have changed their format');
      process.exit(EXIT_CODES.EXTRACTION_ERROR);
    } else {
      printError(error.message);
      process.exit(EXIT_CODES.NETWORK_ERROR);
    }
  }

  // Step 4: Get output paths
  const { videoPath, metadataPath } = getOutputPaths(shortcode);

  // Step 5: Parse and display metadata
  const metadata = parseMetadata(videoInfo, url, basename(videoPath));
  printReelDetails(metadata);

  // Step 6: Download video
  const downloadSpinner = ora('Downloading video (720p max)...').start();

  let finalVideoPath;
  try {
    finalVideoPath = await downloadVideo(url, videoPath, (progress) => {
      downloadSpinner.text = `Downloading video... ${progress.toFixed(1)}%`;
    });
    downloadSpinner.succeed('Video downloaded');
  } catch (error) {
    downloadSpinner.fail('Download failed');

    const errorMsg = error.message.toLowerCase();
    if (errorMsg.includes('rate limit')) {
      printError('Rate limited by Instagram', 'Wait a few minutes and try again');
      process.exit(EXIT_CODES.RATE_LIMITED);
    } else {
      printError(error.message);
      process.exit(EXIT_CODES.NETWORK_ERROR);
    }
  }

  // Step 7: Save metadata
  const metaSpinner = ora('Saving metadata...').start();

  try {
    // Update metadata with actual video filename (in case extension changed)
    metadata.video_file = basename(finalVideoPath);
    writeFileSync(metadataPath, JSON.stringify(metadata, null, 2), 'utf-8');
    metaSpinner.succeed('Metadata saved');
  } catch (error) {
    metaSpinner.fail('Failed to save metadata');
    printError(`Could not save metadata: ${error.message}`);
    // Don't exit - video was downloaded successfully
  }

  // Done!
  printSuccess(finalVideoPath, metadataPath);
  process.exit(EXIT_CODES.SUCCESS);
}

// Run the program
program.parse();
