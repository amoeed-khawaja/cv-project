# Gym Rep Counter V1

A webcam-based gym rep counter built with p5.js + ml5 PoseNet on the frontend and Node/Express on the backend.

## What It Does

- Tracks body posture from the camera feed.
- Supports v1 exercise flow:
  - Muscle: `Biceps`
  - Exercise: `Hammer Curl`
- Counts reps in real time.
- Computes movement completion percentage (for example, chest reach ~= 100%, belly reach ~= 65%).
- Captures session stats and saves them to backend storage.

## Tech Stack

- Frontend: Vanilla HTML/CSS/JavaScript
- Pose Tracking: `p5.js`, `ml5.js` (PoseNet)
- Backend: `Node.js`, `Express`
- Storage: local JSON file (`data/sessions.json`)

## Project Structure

- `public/index.html` - UI layout (sidebar, HUD, results area, canvas host)
- `public/styles.css` - styling and layout
- `public/app.js` - pose tracking, rep counting, scoring, API submit
- `server.js` - Express server, static hosting, API routes
- `server/metrics.js` - rep/summary verification logic
- `server/storage.js` - session file read/write helpers
- `data/sessions.json` - persisted workout sessions

## Requirements

- Node.js 18+ recommended
- Webcam access in browser

## Run Locally

From project root:

```bash
npm install
npm start
```

Open:

- [http://localhost:3000](http://localhost:3000)

## How to Use

1. Select muscle (`Biceps`) and exercise (`Hammer Curl`).
2. Enter the weight.
3. Stand in front of the camera.
4. Perform hammer curls.
5. Watch live:
   - Rep count
   - Current completion percentage
6. Click `Exercise Completed` to submit and view summary stats.

## API Endpoints

- `GET /api/health`
  - Returns basic health status.

- `POST /api/sessions`
  - Accepts workout session payload.
  - Validates fields.
  - Recomputes verified summary server-side.
  - Persists session to `data/sessions.json`.
  - Returns saved session metadata + verified stats.

Example payload:

```json
{
  "muscle": "Biceps",
  "exercise": "Hammer Curl",
  "weight": 12.5,
  "reps": [
    { "repNumber": 1, "completionPct": 100, "angleQualityPct": 92, "qualityLabel": "full" },
    { "repNumber": 2, "completionPct": 65, "angleQualityPct": 70, "qualityLabel": "average" }
  ],
  "clientSummary": {
    "totalReps": 2,
    "fullReps": 1,
    "partialReps": 1,
    "avgCompletionPct": 82.5,
    "avgAngleQualityPct": 81
  }
}
```

## Deploy to Vercel

This project is configured for [Vercel](https://vercel.com) with:

- **Static frontend** — served from `public/`
- **API** — Express app at `api/index.js` (rewrites `/api/*`)

### Quick deploy

1. Push the repo to GitHub (or GitLab / Bitbucket).
2. Import the project in the [Vercel dashboard](https://vercel.com/new).
3. Use these settings (auto-detected from `vercel.json`):
   - **Framework Preset:** Other
   - **Build Command:** (leave empty)
   - **Output Directory:** (leave empty)
   - **Install Command:** `npm install`
4. Deploy.

Or from the CLI:

```bash
npm i -g vercel
vercel
```

### Local vs Vercel

| | Local (`npm start`) | Vercel |
|---|---|---|
| Frontend | Express serves `public/` | Vercel CDN serves `public/` |
| API | `server.js` | Serverless `api/index.js` |
| Sessions file | `data/sessions.json` | `/tmp/gym-sessions.json` (ephemeral) |

On Vercel, saved sessions use `/tmp` and may not persist across cold starts. For production persistence, plug in [Vercel KV](https://vercel.com/docs/storage/vercel-kv), Postgres, or Blob storage and set `SESSIONS_DATA_PATH` if you add that integration later.

### Environment variables (optional)

| Variable | Description |
|---|---|
| `SESSIONS_DATA_PATH` | Custom path for `sessions.json` (e.g. mounted volume) |

### Health check

After deploy: `https://your-app.vercel.app/api/health`

## Notes

- Supports multiple exercises (Biceps, Shoulder, Chest, Legs) with pose-based rep counting.
- Session impact stats are computed client-side and verified server-side.
