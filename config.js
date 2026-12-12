// Backend settings. The site reads the video list from API (the Neon database on Vercel);
// if that fails (for example on the claude.ai preview) it falls back to videos.json.
window.MINDIVO_CONFIG={ API:"/api/videos", REFRESH_SECONDS:20 };
