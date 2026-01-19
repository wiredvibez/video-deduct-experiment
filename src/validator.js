/**
 * Instagram URL validation utilities
 */

// Regex patterns for Instagram URLs
const REEL_PATTERNS = [
  // https://www.instagram.com/reel/ABC123xyz/
  /^https?:\/\/(?:www\.)?instagram\.com\/reel\/([A-Za-z0-9_-]+)\/?/,
  // https://www.instagram.com/p/ABC123xyz/ (posts that might be videos)
  /^https?:\/\/(?:www\.)?instagram\.com\/p\/([A-Za-z0-9_-]+)\/?/,
  // https://www.instagram.com/reels/ABC123xyz/
  /^https?:\/\/(?:www\.)?instagram\.com\/reels\/([A-Za-z0-9_-]+)\/?/,
];

/**
 * Validate and parse an Instagram URL
 * @param {string} url - The URL to validate
 * @returns {{ valid: boolean, shortcode?: string, error?: string }}
 */
export function validateInstagramUrl(url) {
  if (!url || typeof url !== 'string') {
    return {
      valid: false,
      error: 'No URL provided',
    };
  }

  const trimmedUrl = url.trim();

  // Check if it's a valid URL at all
  try {
    new URL(trimmedUrl);
  } catch {
    return {
      valid: false,
      error: 'Invalid URL format',
    };
  }

  // Check if it's an Instagram URL
  if (!trimmedUrl.includes('instagram.com')) {
    return {
      valid: false,
      error: 'Not an Instagram URL',
    };
  }

  // Try to match against our patterns
  for (const pattern of REEL_PATTERNS) {
    const match = trimmedUrl.match(pattern);
    if (match && match[1]) {
      return {
        valid: true,
        shortcode: match[1],
      };
    }
  }

  return {
    valid: false,
    error: 'Not a valid Instagram Reel URL. Expected format: https://www.instagram.com/reel/xxxxx/',
  };
}

/**
 * Normalize an Instagram URL to a consistent format
 * @param {string} url
 * @returns {string}
 */
export function normalizeUrl(url) {
  const { valid, shortcode } = validateInstagramUrl(url);
  if (!valid || !shortcode) {
    return url;
  }
  return `https://www.instagram.com/reel/${shortcode}/`;
}
