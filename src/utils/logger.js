/**
 * Terminal logging utilities with pretty formatting
 */

import chalk from 'chalk';

/**
 * Print the application header
 */
export function printHeader() {
  console.log('');
  console.log(chalk.magenta.bold('🎬 Instagram Reel Downloader'));
  console.log(chalk.gray('─'.repeat(40)));
  console.log('');
}

/**
 * Print URL being processed
 * @param {string} url
 */
export function printUrl(url) {
  console.log(chalk.gray('📎 URL:'), chalk.cyan(url));
}

/**
 * Print reel details
 * @param {object} metadata
 */
export function printReelDetails(metadata) {
  console.log('');
  console.log(chalk.white.bold('📊 Reel Details:'));

  if (metadata.author?.username) {
    console.log(chalk.gray('   Author:'), chalk.white(`@${metadata.author.username}`));
  }

  if (metadata.caption) {
    const caption = metadata.caption.length > 50
      ? metadata.caption.substring(0, 50) + '...'
      : metadata.caption;
    console.log(chalk.gray('   Caption:'), chalk.white(`"${caption}"`));
  }

  if (metadata.duration_seconds) {
    console.log(chalk.gray('   Duration:'), chalk.white(`${metadata.duration_seconds}s`));
  }

  if (metadata.view_count) {
    console.log(chalk.gray('   Views:'), chalk.white(formatNumber(metadata.view_count)));
  }

  if (metadata.like_count) {
    console.log(chalk.gray('   Likes:'), chalk.white(formatNumber(metadata.like_count)));
  }

  console.log('');
}

/**
 * Print success message with file paths
 * @param {string} videoPath
 * @param {string} metadataPath
 */
export function printSuccess(videoPath, metadataPath) {
  console.log('');
  console.log(chalk.green.bold('✅ Success!'));
  console.log(chalk.gray('   📁 Video:'), chalk.white(videoPath));
  console.log(chalk.gray('   📄 Metadata:'), chalk.white(metadataPath));
  console.log('');
}

/**
 * Print error message
 * @param {string} message
 * @param {string} [hint] - Optional hint for fixing the error
 */
export function printError(message, hint) {
  console.log('');
  console.log(chalk.red.bold('❌ Error:'), chalk.red(message));
  if (hint) {
    console.log(chalk.yellow('   💡 Hint:'), chalk.yellow(hint));
  }
  console.log('');
}

/**
 * Print warning message
 * @param {string} message
 */
export function printWarning(message) {
  console.log(chalk.yellow('⚠️  Warning:'), chalk.yellow(message));
}

/**
 * Print info message
 * @param {string} message
 */
export function printInfo(message) {
  console.log(chalk.blue('ℹ️  Info:'), chalk.white(message));
}

/**
 * Format large numbers with K, M, B suffixes
 * @param {number} num
 * @returns {string}
 */
function formatNumber(num) {
  if (num >= 1_000_000_000) {
    return (num / 1_000_000_000).toFixed(1) + 'B';
  }
  if (num >= 1_000_000) {
    return (num / 1_000_000).toFixed(1) + 'M';
  }
  if (num >= 1_000) {
    return (num / 1_000).toFixed(1) + 'K';
  }
  return num.toString();
}
