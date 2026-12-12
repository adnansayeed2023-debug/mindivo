# MINDIVO

Website for **MINDIVO** — a Bangla channel of cinematic animated book summaries.
পড়ুন। ভাবুন। বিকশিত হোন। · Read. Think. Evolve.

Static site (no build step): `index.html`, images in `img/`, videos in `v/`.

Current series: *Atomic Habits — 10 lessons* (YouTube Shorts, 9:16).

## Dynamic video list

The page asks `/api/videos` for the video list every 20 seconds (no full reload, so a playing video is never interrupted).

- `/api/videos` (Vercel function, `api/videos.js`) reads the `mindivo_videos` table in the Neon Postgres database linked in Vercel → Storage. On first run it creates the table and fills it from `videos.json`.
- To add or change a video, edit the `mindivo_videos` table in Neon (Vercel → Storage → mindivo-db → Open in Neon → Tables). Open pages update within ~20 s.
- If the API can't be reached, the page falls back to `videos.json`.
