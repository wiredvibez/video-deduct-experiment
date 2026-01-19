# 🎬 Instagram Reel Downloader

A simple CLI tool to download public Instagram Reels to your desktop.

## Features

- ✅ Download public Instagram Reels
- ✅ Automatic 720p quality selection (or best available)
- ✅ Handles both direct MP4 and HLS streaming
- ✅ Extracts comprehensive metadata (author, caption, likes, views, etc.)
- ✅ Cross-platform support (Windows, macOS, Linux)

## Prerequisites

Before using this tool, you need to install:

### 1. Node.js (v18 or higher)
Download from [nodejs.org](https://nodejs.org/)

### 2. yt-dlp

**Windows:**
```powershell
# Using winget (recommended)
winget install yt-dlp

# Or using Scoop
scoop install yt-dlp

# Or using Chocolatey
choco install yt-dlp
```

**macOS:**
```bash
brew install yt-dlp
```

**Linux:**
```bash
# Ubuntu/Debian
sudo apt install yt-dlp

# Or using pip
pip install yt-dlp
```

### 3. ffmpeg (recommended for HLS videos)

**Windows:**
```powershell
winget install ffmpeg
# or
scoop install ffmpeg
```

**macOS:**
```bash
brew install ffmpeg
```

**Linux:**
```bash
sudo apt install ffmpeg
```

## Installation

1. Clone or download this repository
2. Install dependencies:

```bash
cd instagram-scraper
npm install
```

## Usage

```bash
# Basic usage
node src/index.js <instagram_reel_url>

# Example
node src/index.js https://www.instagram.com/reel/ABC123xyz/
```

### Supported URL Formats

- `https://www.instagram.com/reel/ABC123xyz/`
- `https://www.instagram.com/p/ABC123xyz/`
- `https://instagram.com/reel/ABC123xyz/`

## Output

Files are saved to `Desktop/instagram-reels/`:

```
📁 Desktop/
└── 📁 instagram-reels/
    ├── 📹 ABC123xyz_20260118.mp4
    └── 📄 ABC123xyz_20260118.json
```

### Metadata JSON Structure

```json
{
  "id": "ABC123xyz",
  "url": "https://www.instagram.com/reel/ABC123xyz/",
  "author": {
    "username": "someuser",
    "full_name": "Some User",
    "profile_url": "https://www.instagram.com/someuser"
  },
  "caption": "Check out this amazing reel! 🔥",
  "timestamp": "2026-01-15T10:30:00.000Z",
  "duration_seconds": 15,
  "view_count": 1500000,
  "like_count": 50000,
  "comment_count": 1200,
  "audio": {
    "title": "Trending Song",
    "artist": "Popular Artist"
  },
  "hashtags": ["#viral", "#trending"],
  "mentions": ["@friend1", "@friend2"],
  "video_file": "ABC123xyz_20260118.mp4",
  "downloaded_at": "2026-01-18T12:00:00.000Z"
}
```

## Error Handling

| Error | Meaning | Solution |
|-------|---------|----------|
| Invalid URL | URL format not recognized | Use a valid Instagram reel URL |
| Reel not found | Video doesn't exist or was deleted | Check the URL is correct |
| Private reel | Content requires login | Only public reels are supported |
| Rate limited | Too many requests | Wait a few minutes and try again |

## Limitations

- Only public reels are supported (no login functionality)
- Rate limiting applies - don't download too many reels in quick succession
- Instagram may change their format which could break extraction

## Tech Stack

- **Node.js** - Runtime
- **yt-dlp** - Video extraction and download
- **ffmpeg** - HLS stream merging
- **Commander.js** - CLI framework
- **Chalk** - Terminal styling
- **Ora** - Loading spinners

## License

MIT

## Disclaimer

This tool is for personal/educational use only. Downloading Instagram content may violate their Terms of Service. Use responsibly.
