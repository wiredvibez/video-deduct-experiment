/**
 * Cross-platform path utilities
 */

import { homedir } from 'os';
import { join } from 'path';
import { existsSync, mkdirSync } from 'fs';

/**
 * Get the user's desktop path
 * @returns {string} Path to user's desktop
 */
export function getDesktopPath() {
  const home = homedir();

  if (process.platform === 'win32') {
    // Windows: Check common locations
    const desktopPath = join(home, 'Desktop');
    if (existsSync(desktopPath)) {
      return desktopPath;
    }
    // Fallback for OneDrive users
    const oneDriveDesktop = join(home, 'OneDrive', 'Desktop');
    if (existsSync(oneDriveDesktop)) {
      return oneDriveDesktop;
    }
    return desktopPath; // Return default even if doesn't exist
  }

  if (process.platform === 'darwin') {
    return join(home, 'Desktop');
  }

  // Linux: Check XDG user dirs first
  const xdgDesktop = process.env.XDG_DESKTOP_DIR;
  if (xdgDesktop && existsSync(xdgDesktop)) {
    return xdgDesktop;
  }

  return join(home, 'Desktop');
}

/**
 * Get the output directory for downloaded reels
 * Creates it if it doesn't exist
 * @returns {string} Path to output directory
 */
export function getOutputDirectory() {
  const desktop = getDesktopPath();
  const outputDir = join(desktop, 'instagram-reels');

  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }

  return outputDir;
}

/**
 * Generate output file paths for a reel
 * @param {string} shortcode - Instagram reel shortcode
 * @returns {{ videoPath: string, metadataPath: string }}
 */
export function getOutputPaths(shortcode) {
  const outputDir = getOutputDirectory();
  const timestamp = new Date().toISOString().split('T')[0].replace(/-/g, '');
  const baseName = `${shortcode}_${timestamp}`;

  return {
    videoPath: join(outputDir, `${baseName}.mp4`),
    metadataPath: join(outputDir, `${baseName}.json`),
  };
}
