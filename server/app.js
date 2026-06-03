const express = require("express");
const path = require("path");
const { summarizeReps } = require("./metrics");
const { computeSessionStats, ALLOWED_SESSIONS } = require("./sessionStats");
const { readSessions, writeSessions, createSessionRecord } = require("./storage");

const app = express();
const publicDir = path.join(__dirname, "..", "public");

app.use(express.json({ limit: "1mb" }));
app.use(express.static(publicDir));

app.get("/", (_req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

function validateSessionPayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== "object") {
    return ["Payload must be an object."];
  }

  const muscle = payload.muscle;
  const exercise = payload.exercise;
  if (!ALLOWED_SESSIONS[muscle]) {
    errors.push(`Muscle "${muscle}" is not supported.`);
  } else if (!ALLOWED_SESSIONS[muscle].includes(exercise)) {
    errors.push(`Exercise "${exercise}" is not supported for ${muscle}.`);
  }

  const weight = Number(payload.weight);
  const bodyweightExercises = ["Squats", "Pushups"];
  if (!Number.isFinite(weight) || weight < 0) {
    errors.push("weight must be zero or a positive number.");
  } else if (!bodyweightExercises.includes(exercise) && weight <= 0) {
    errors.push("weight must be greater than zero for this exercise (use 0 for bodyweight squats/pushups).");
  }

  if (!Array.isArray(payload.reps)) {
    errors.push("reps must be an array.");
  }

  if (!payload.clientSummary || typeof payload.clientSummary !== "object") {
    errors.push("clientSummary is required.");
  }

  return errors;
}

app.post("/api/sessions", async (req, res) => {
  try {
    const errors = validateSessionPayload(req.body);
    if (errors.length) {
      return res.status(400).json({ errors });
    }

    const payload = {
      muscle: req.body.muscle,
      exercise: req.body.exercise,
      weight: Number(req.body.weight)
    };

    const { reps, summary } = summarizeReps(req.body.reps);
    const workoutStats = computeSessionStats(payload, summary);
    const verifiedSummary = { ...summary, workoutStats };
    const session = createSessionRecord(payload, verifiedSummary, reps);

    const sessions = await readSessions();
    sessions.push(session);
    await writeSessions(sessions);

    return res.status(201).json({
      message: "Session recorded.",
      sessionId: session.sessionId,
      createdAt: session.createdAt,
      verifiedSummary: session.verifiedSummary,
      workoutStats: session.workoutStats,
      repBreakdown: session.reps
    });
  } catch (error) {
    return res.status(500).json({
      error: "Failed to save workout session.",
      details: error.message
    });
  }
});

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    runtime: process.env.VERCEL ? "vercel" : "local"
  });
});

module.exports = app;
