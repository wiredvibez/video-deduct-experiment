/**
 * Post-install script to download yt-dlp binary
 */

import { exec } from 'child_process';
import { existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const binDir = join(__dirname, '..', 'bin');

async function setup() {
  console.log('🔧 Setting up yt-dlp...\n');

  // Create bin directory if it doesn't exist
  if (!existsSync(binDir)) {
    mkdirSync(binDir, { recursive: true });
  }

  // Check if yt-dlp is already installed globally
  exec('yt-dlp --version', (error, stdout) => {
    if (!error) {
      console.log(`✅ yt-dlp is already installed globally (version: ${stdout.trim()})`);
      console.log('   You\'re good to go!\n');
      return;
    }

    // yt-dlp not found, provide instructions
    console.log('⚠️  yt-dlp is not installed on your system.\n');
    console.log('Please install it using one of these methods:\n');

    if (process.platform === 'win32') {
      console.log('Windows:');
      console.log('  1. Using winget:  winget install yt-dlp');
      console.log('  2. Using scoop:   scoop install yt-dlp');
      console.log('  3. Using choco:   choco install yt-dlp');
      console.log('  4. Manual: Download from https://github.com/yt-dlp/yt-dlp/releases\n');
    } else if (process.platform === 'darwin') {
      console.log('macOS:');
      console.log('  brew install yt-dlp\n');
    } else {
      console.log('Linux:');
      console.log('  sudo apt install yt-dlp');
      console.log('  # or');
      console.log('  pip install yt-dlp\n');
    }

    console.log('After installing, run the app again.\n');
  });

  // Check for ffmpeg (needed for HLS)
  exec('ffmpeg -version', (error) => {
    if (error) {
      console.log('⚠️  ffmpeg is not installed (needed for HLS video merging).\n');

      if (process.platform === 'win32') {
        console.log('Windows:');
        console.log('  1. Using winget:  winget install ffmpeg');
        console.log('  2. Using scoop:   scoop install ffmpeg');
        console.log('  3. Using choco:   choco install ffmpeg\n');
      } else if (process.platform === 'darwin') {
        console.log('macOS:');
        console.log('  brew install ffmpeg\n');
      } else {
        console.log('Linux:');
        console.log('  sudo apt install ffmpeg\n');
      }
    } else {
      console.log('✅ ffmpeg is installed');
    }
  });
}

setup();
