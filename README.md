# MINDIVO

Website for **MINDIVO** — a Bangla channel of cinematic animated book summaries.
পড়ুন। ভাবুন। বিকশিত হোন। · Read. Think. Evolve.

Static site (no build step): `index.html`, images in `img/`, videos in `v/`.

Current series: *Atomic Habits — 10 lessons* (YouTube Shorts, 9:16).

## Dynamic video list

The page reads its video list from data and re-checks it every 20 seconds (no full reload, so a playing video is never interrupted).

- Default: `videos.json` in this repo. Edit it and push; open pages update within 20 s.
- Database: create the `videos` table with `supabase/schema.sql`, then put the project URL and publishable key in `config.js`.
