const fs = require("fs/promises");
const path = require("path");
const { randomUUID } = require("crypto");

function getDataFile() {
  if (process.env.SESSIONS_DATA_PATH) {
    return process.env.SESSIONS_DATA_PATH;
  }
  if (process.env.VERCEL) {
    return path.join("/tmp", "gym-sessions.json");
  }
  return path.join(__dirname, "..", "data", "sessions.json");
}

async function readSessions() {
  const dataFile = getDataFile();
  try {
    const content = await fs.readFile(dataFile, "utf8");
    const parsed = JSON.parse(content);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error.code === "ENOENT") {
      await fs.mkdir(path.dirname(dataFile), { recursive: true }).catch(() => {});
      await fs.writeFile(dataFile, "[]", "utf8");
      return [];
    }
    throw error;
  }
}

async function writeSessions(sessions) {
  const dataFile = getDataFile();
  await fs.mkdir(path.dirname(dataFile), { recursive: true }).catch(() => {});
  const data = JSON.stringify(sessions, null, 2);
  await fs.writeFile(dataFile, data, "utf8");
}

function createSessionRecord(payload, verifiedSummary, reps) {
  const { workoutStats, ...repSummary } = verifiedSummary;
  return {
    sessionId: randomUUID(),
    createdAt: new Date().toISOString(),
    muscle: payload.muscle,
    exercise: payload.exercise,
    weight: payload.weight,
    reps,
    verifiedSummary: repSummary,
    workoutStats: workoutStats || null
  };
}

module.exports = {
  readSessions,
  writeSessions,
  createSessionRecord
};
