/**
 * Metadata extraction and parsing for Instagram Reels
 */

/**
 * Parse yt-dlp info output into our metadata schema
 * @param {object} ytdlpInfo - Raw info from yt-dlp
 * @param {string} originalUrl - Original Instagram URL
 * @param {string} videoFilename - Name of the downloaded video file
 * @returns {object} Parsed metadata
 */
export function parseMetadata(ytdlpInfo, originalUrl, videoFilename) {
  const metadata = {
    id: ytdlpInfo.id || extractShortcode(originalUrl),
    url: originalUrl,
    author: {
      username: ytdlpInfo.uploader_id || ytdlpInfo.channel_id || null,
      full_name: ytdlpInfo.uploader || ytdlpInfo.channel || null,
      profile_url: ytdlpInfo.uploader_url || ytdlpInfo.channel_url || null,
    },
    caption: ytdlpInfo.description || ytdlpInfo.title || null,
    timestamp: ytdlpInfo.timestamp
      ? new Date(ytdlpInfo.timestamp * 1000).toISOString()
      : ytdlpInfo.upload_date
        ? formatUploadDate(ytdlpInfo.upload_date)
        : null,
    duration_seconds: ytdlpInfo.duration || null,
    view_count: ytdlpInfo.view_count || null,
    like_count: ytdlpInfo.like_count || null,
    comment_count: ytdlpInfo.comment_count || null,
    audio: {
      title: ytdlpInfo.track || null,
      artist: ytdlpInfo.artist || ytdlpInfo.creator || null,
    },
    hashtags: extractHashtags(ytdlpInfo.description || ''),
    mentions: extractMentions(ytdlpInfo.description || ''),
    video_file: videoFilename,
    downloaded_at: new Date().toISOString(),

    // Additional raw data that might be useful
    _raw: {
      format: ytdlpInfo.format || null,
      format_id: ytdlpInfo.format_id || null,
      width: ytdlpInfo.width || null,
      height: ytdlpInfo.height || null,
      fps: ytdlpInfo.fps || null,
      vcodec: ytdlpInfo.vcodec || null,
      acodec: ytdlpInfo.acodec || null,
      filesize: ytdlpInfo.filesize || ytdlpInfo.filesize_approx || null,
    },
  };

  // Clean up null audio object if both fields are null
  if (!metadata.audio.title && !metadata.audio.artist) {
    metadata.audio = null;
  }

  return metadata;
}

/**
 * Extract shortcode from Instagram URL
 * @param {string} url
 * @returns {string|null}
 */
function extractShortcode(url) {
  const match = url.match(/(?:reel|p|reels)\/([A-Za-z0-9_-]+)/);
  return match ? match[1] : null;
}

/**
 * Convert yt-dlp upload_date (YYYYMMDD) to ISO format
 * @param {string} uploadDate
 * @returns {string}
 */
function formatUploadDate(uploadDate) {
  if (!uploadDate || uploadDate.length !== 8) return null;
  const year = uploadDate.substring(0, 4);
  const month = uploadDate.substring(4, 6);
  const day = uploadDate.substring(6, 8);
  return `${year}-${month}-${day}T00:00:00.000Z`;
}

/**
 * Extract hashtags from caption
 * @param {string} text
 * @returns {string[]}
 */
function extractHashtags(text) {
  if (!text) return [];
  const matches = text.match(/#[\w\u0080-\uFFFF]+/g);
  return matches ? [...new Set(matches.map(h => h.toLowerCase()))] : [];
}

/**
 * Extract @mentions from caption
 * @param {string} text
 * @returns {string[]}
 */
function extractMentions(text) {
  if (!text) return [];
  const matches = text.match(/@[\w.]+/g);
  return matches ? [...new Set(matches.map(m => m.toLowerCase()))] : [];
}
