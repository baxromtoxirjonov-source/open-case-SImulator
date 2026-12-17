# CS2 Case Opening Simulator (School Demo)

A browser-only CS2 Case & Sticker/Patch Capsule opening simulator built with **Next.js (App Router)** and **Framer Motion**, using real CS2 drop odds and open item data from [ByMykel/CSGO-API](https://github.com/ByMykel/CSGO-API).

## Project Structure

- `scripts/build-data.mjs` — fetches `crates.json` & `skins.json` and writes compact `public/data/cases.json` and `public/data/capsules.json`
- `components/CaseOpening.jsx` — single `"use client"` simulator component with WebAudio tick sound, Framer Motion roulette, spring result reveal, last-10 drop history, and odds breakdown
- `app/page.jsx` & `app/layout.jsx` — Next.js App Router entry point

## Local Setup

```bash
npm install
npm run build:data
npm run dev
```

Open `http://localhost:3000`.

## Deploy to Vercel

1. Make sure `public/data/cases.json` and `public/data/capsules.json` are generated (`npm run build:data`) and committed to your repository (or deploy directly with Vercel CLI).
2. **Option A — GitHub + Vercel Dashboard:**
   - Push this folder to a GitHub repository.
   - Go to [vercel.com/new](https://vercel.com/new), import the repository, keep the default **Next.js** preset, and click **Deploy**.
3. **Option B — Vercel CLI (fastest for a temporary demo):**
   ```bash
   npx vercel --prod
   ```
   Follow the prompts to link your Vercel account and get a live `.vercel.app` URL.
