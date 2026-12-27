# CryPattern (Private, Offline Baby Cry Tracker)

CryPattern is a zero-server, offline-capable Progressive Web App (PWA) that learns each baby's cry patterns locally inside your browser using IndexedDB (`crypattern_db` v1). No cloud server, no paid services, and no mock data.

## Files (Flat Structure for Easy GitHub Upload)
All files sit directly in the root directory so you can upload them to GitHub Pages in one step (no `npm install`, no build tools required):
- `index.html`, `styles.css`, `app.js` — App interface and workflows
- `i18n.js` — English and Roman Urdu texts (switch in **Settings → Language**)
- `cry-replay.js` — Plays a clip back with face lines, sound picture, pitch and measured moments
- `tests/` — Open `tests/index.html` in a browser to run the checks; it uses its own database
- `clues.js` — What parents notice, tips tested on the baby's own record, and age facts
- `cry-pattern.js` — Length and rhythm of the cry sounds
- `soothe.js` — Steps to calm the baby and counts of what worked
- `db.js` — IndexedDB schema `crypattern_db` v1 (`profiles`, `samples`, `models`, `settings`)
- `audio-features.js` — Local Web Audio DSP Stage 1 cry gate + 35-feature MFCC/pitch/prosody extractor
- `cry-detector.js` — "Is this a baby crying?" using YAMNet (on device)
- `face-reader.js` — Optional camera/video reading of lips, eyes and brows (on device)
- `vendor/` — Third-party engines, about 25 MB; see `THIRD_PARTY_NOTICES.md`. **Upload this folder too.**
- `classifier.js` — Per-baby distance-weighted k-NN + centroid matching + care context fusion
- `manifest.json`, `sw.js`, `icon-192.png`, `icon-512.png` — Offline PWA shell and installable icons
- `.nojekyll` — Ensures GitHub Pages serves static files directly

## Deploy Free on GitHub Pages
1. Create a new **Public** GitHub repository (e.g., `crypattern`).
2. Click **Add file → Upload files**, select all files from this extracted folder (`Ctrl + A`), drag them in, and click **Commit changes**.
3. Open **Settings → Pages**.
4. Under **Build and deployment**, set **Source** to **Deploy from a branch**, pick **`main`** and **`/ (root)`**, and click **Save**.
5. Wait 1–2 minutes and open `https://<your-username>.github.io/<repo-name>/` on your Android Chrome browser.
6. Tap browser menu → **Install app / Add to Home screen**. After the first load, it runs offline.

## How It Works
- **Stage 1 (Is it a baby's cry?):** YAMNet, on the device. A simple pitch-based gate takes over if it cannot load.
- **Stage 2 (Acoustic Fingerprint):** Extracts 13 MFCC means, 13 MFCC standard deviations, median/std pitch (F0), voiced ratio, spectral centroid/bandwidth/rolloff/flatness, ZCR, and energy modulation.
- **Multi-Infant Isolation:** Every baby gets a unique `profileId`. Logs, centroids, and feedback accuracy stay completely isolated per baby.
- **Cold-Start Safety:** Refuses to guess until at least `N` verified cries exist in at least 2 categories (default: 3 cries each) and the match is clear enough.
- **Honest Self-Check:** Tests the match on the baby's own saved cries and says so when it is no better than guessing.
- **Context Fusion:** Gently combines acoustic matching with hours since last feed, wake window, wet diaper, and burping status.
- **What Calmed the Baby:** Suggests one thing to try at a time and counts what really worked, from your own records.
- **Tips as Hypotheses:** Popular claims such as the "five baby sounds" are unproven, so they never drive a suggestion. The app counts whether they come true for this baby (Fisher's exact test, 1% level).
- **Backups:** Export portable JSON backups from **Settings** (raw audio blobs are excluded to keep backups small).

## Face Reading
- Turn on **Read the face too** before recording, or upload a video.
- It reports signs (quiet lip movements, yawn-like opening, strong distress face). Babies do not form words, and no face sign proves why a baby is crying.
- Camera frames are measured and discarded. Only numbers are saved.
- The first use downloads the engines from this same site; after that they work offline.
- The face model was made mainly for adults. Tilted, covered or newborn faces may not be found.
- Keep MediaPipe at 0.10.35: versions 1.x send usage metrics to Google.

## Planned Phase 2 Upgrade
- Optional TensorFlow.js dense classifier once a baby accumulates 50+ verified cries.

*Note: CryPattern is an observational parenting helper, not a medical device.*
