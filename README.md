# CryPattern (Private, Offline Baby Cry Tracker)

CryPattern is a zero-server, offline-capable Progressive Web App (PWA) that learns each baby's cry patterns locally inside your browser using IndexedDB (`crypattern_db` v1). No cloud server, no paid services, and no mock data.

## Files (Flat Structure for Easy GitHub Upload)
All files sit directly in the root directory so you can upload them to GitHub Pages in one step (no `npm install`, no build tools required):
- `index.html`, `styles.css`, `app.js` — App interface and workflows
- `db.js` — IndexedDB schema `crypattern_db` v1 (`profiles`, `samples`, `models`, `settings`)
- `audio-features.js` — Local Web Audio DSP Stage 1 cry gate + 35-feature MFCC/pitch/prosody extractor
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
- **Stage 1 (Cry Activity Gate):** Local offline acoustic gate checking newborn cry band energy (300–3200 Hz), harmonic periodicity, and voiced duration.
- **Stage 2 (Acoustic Fingerprint):** Extracts 13 MFCC means, 13 MFCC standard deviations, median/std pitch (F0), voiced ratio, spectral centroid/bandwidth/rolloff/flatness, ZCR, and energy modulation.
- **Multi-Infant Isolation:** Every baby gets a unique `profileId`. Logs, centroids, and feedback accuracy stay completely isolated per baby.
- **Cold-Start Safety:** Refuses to guess until at least `N` verified cries exist in at least 2 categories (default: 3 cries each) and top confidence clears your threshold.
- **Context Fusion:** Gently combines acoustic matching with hours since last feed, wake window, wet diaper, and burping status.
- **Backups:** Export portable JSON backups from **Settings** (raw audio blobs are excluded to keep backups small).

## Planned Phase 2 Upgrade
- Optional MediaPipe YAMNet TFLite model integration for stronger background noise rejection (TV/traffic/adult speech).
- Optional TensorFlow.js dense classifier once a baby accumulates 50+ verified cries.

*Note: CryPattern is an observational parenting helper, not a medical device.*
