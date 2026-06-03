function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function parseRep(rep, index) {
  const completionPct = clamp(Number(rep?.completionPct) || 0, 0, 100);
  const angleQualityPct = clamp(Number(rep?.angleQualityPct) || 0, 0, 100);

  let qualityLabel = "little";
  if (completionPct >= 95) {
    qualityLabel = "full";
  } else if (completionPct >= 65) {
    qualityLabel = "average";
  }

  return {
    repNumber: Number(rep?.repNumber) || index + 1,
    completionPct,
    angleQualityPct,
    qualityLabel
  };
}

function summarizeReps(rawReps) {
  const reps = Array.isArray(rawReps) ? rawReps.map(parseRep) : [];
  const totalReps = reps.length;
  const nonFullReps = reps.filter((rep) => rep.completionPct < 95).length;

  const fullReps = reps.filter((rep) => rep.completionPct >= 95).length;
  const averageReps = reps.filter(
    (rep) => rep.completionPct >= 65 && rep.completionPct < 95
  ).length;
  const littleReps = reps.filter((rep) => rep.completionPct < 65).length;

  const completionSum = reps.reduce((sum, rep) => sum + rep.completionPct, 0);
  const angleSum = reps.reduce((sum, rep) => sum + rep.angleQualityPct, 0);

  const avgCompletionPct = totalReps ? completionSum / totalReps : 0;
  const avgAngleQualityPct = totalReps ? angleSum / totalReps : 0;

  return {
    reps,
    summary: {
      totalReps,
      fullReps,
      nonFullReps,
      partialReps: totalReps - fullReps,
      littleReps,
      averageReps,
      avgCompletionPct: Number(avgCompletionPct.toFixed(2)),
      avgAngleQualityPct: Number(avgAngleQualityPct.toFixed(2))
    }
  };
}

module.exports = {
  summarizeReps
};
