# SpotShelf — Your Places from Insta Reels

An installable, local-first PWA that turns a messy folder of 200+ Instagram reel screenshots into an organized, searchable, map-ready bucket list of places around Bengaluru (or any home city), nearby day trips, and faraway getaways.

## Features

- **Bulk Folder & Screenshot Import** — Drop an entire folder of 200+ screenshots at once. Exact duplicates are skipped via SHA-256 hashing, and images are compressed into crisp thumbnails + previews stored privately in IndexedDB.
- **Resumable Gemini Vision Batch Scanner** — Uses Google's Gemini API directly from your browser to read stylized Insta reel text, `@handles`, neighborhoods, dishes/vibes, categories (*Restaurant, Café, Market, Temple, Playzone, Nature & Trip, Nightlife, Shopping*), distance buckets (*In BLR, Nearby, Far Away*), and coordinates when known. Supports pause/resume, rate-limit retries, and live model discovery.
- **Quick Triage Review Queue** — Side-by-side review screen for any uncertain or non-place screenshot with 1-click category/distance chips and keyboard shortcuts (`Enter` to approve & next, `←`/`→` to navigate).
- **Interactive Map (No Google Maps key needed)** — Color-coded Leaflet pins powered by OpenStreetMap, with 1-click **"Find missing pins"** geocoding and Google Maps directions links.
- **Explore, Filter & Randomizer** — Search by place, area, dish, tag, or IG handle; filter by distance, category, neighborhood, and visited/favorite status; or tap **Pick for me** to choose a spot.
- **Backup & Phone Sync** — Export a CSV spreadsheet, lightweight JSON metadata backup, or full JSON backup including compressed screenshots to move your organized list between PC and phone.

## Run Locally

```bash
npm install
npm run dev
```

Open the URL shown in the terminal (e.g., `http://localhost:5173`).

## Setup Gemini AI Sorting

1. Get a free API key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Open **SpotShelf → Settings → Gemini Vision API**.
3. Paste your key, click **Test Connection** (and optionally the refresh button to list available models on your key), and click **Save Settings**.
4. Go to **Import**, drop your screenshot folder, and watch them sort!

## Optional: Connect NeonDB (Cloud Sync across PC & Phone)

SpotShelf works 100% locally out of the box. When you want **live cloud sync** and persistent **short share links**:

1. Create a free Serverless Postgres database at [neon.tech](https://neon.tech).
2. Open the Neon SQL Editor and run [`db/schema.sql`](./db/schema.sql).
3. Deploy this folder to **Vercel** and add `DATABASE_URL` (from `.env.example`) in Project Settings → Environment Variables.
4. *(Optional)* Add `SPOTSHELF_SYNC_TOKEN` to protect write routes if you share the app URL publicly.
5. Open **SpotShelf → Settings → NeonDB Cloud Sync** and click **Sync Now**.

> **Images:** Compressed screenshots stay free and fast in local IndexedDB (no Firebase Blaze billing card needed!). The Postgres table includes an optional `image_url` column if you ever plug in Cloudflare R2 or Cloudinary later.

## Install on Your Phone

- Deploy the built `dist/` folder (`npm run build`) to any free HTTPS static host like **Vercel**, **Netlify**, or **Cloudflare Pages**.
- Open the site on your phone:
  - **Android (Chrome):** Menu (⋮) → **Install app** / **Add to Home screen**
  - **iPhone (Safari):** Share → **Add to Home Screen**
- To bring your sorted 200+ spots from laptop to phone, use **Settings → Full Backup + Screenshots** on your laptop and **Restore Backup File** on your phone.
