/* global window */
(function initWorkoutStats(global) {
  const EXERCISE_PROFILES = {
    "Hammer Curl": { met: 3.0, muscleMultiplier: 1.0, secondsPerRep: 3.5, calPerRep: 2.1 },
    "Shoulder Press": { met: 5.5, muscleMultiplier: 1.15, secondsPerRep: 4, calPerRep: 2.8 },
    Pushups: { met: 3.8, muscleMultiplier: 1.05, secondsPerRep: 3, calPerRep: 2.4 },
    Squats: { met: 6.0, muscleMultiplier: 1.25, secondsPerRep: 4.5, calPerRep: 3.4 }
  };

  const MUSCLE_FOCUS = {
    Biceps: "Arms (biceps)",
    Shoulder: "Deltoids & upper body",
    Chest: "Chest, triceps & core",
    Legs: "Quads, glutes & hamstrings"
  };

  const DUMMY_FLOOR = {
    "Hammer Curl": { cal: 22, muscle: 38, fat: 2.2, volume: 45, form: 64, intensity: 58, strength: 42, work: 15, duration: 1.5 },
    "Shoulder Press": { cal: 28, muscle: 44, fat: 2.8, volume: 55, form: 62, intensity: 60, strength: 46, work: 20, duration: 1.8 },
    Pushups: { cal: 26, muscle: 42, fat: 2.6, volume: 50, form: 60, intensity: 58, strength: 44, work: 18, duration: 1.6 },
    Squats: { cal: 38, muscle: 52, fat: 3.8, volume: 140, form: 58, intensity: 65, strength: 48, work: 32, duration: 2.2 },
    default: { cal: 24, muscle: 40, fat: 2.4, volume: 50, form: 60, intensity: 58, strength: 42, work: 18, duration: 1.6 }
  };

  const ALLOWED_SESSIONS = {
    Biceps: ["Hammer Curl"],
    Shoulder: ["Shoulder Press"],
    Chest: ["Pushups"],
    Legs: ["Squats"]
  };

  function round(value, digits = 2) {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  }

  function hashSeed(payload, summary) {
    const key = `${payload.exercise}|${payload.weight}|${summary.totalReps}|${summary.fullReps}`;
    let hash = 0;
    for (let i = 0; i < key.length; i += 1) {
      hash = (hash * 31 + key.charCodeAt(i)) % 10000;
    }
    return hash / 10000;
  }

  function periodicMultiplier(seed, repIndex = 0) {
    const wave1 = 1 + 0.08 * Math.sin(seed * Math.PI * 2 * 2.3 + repIndex * 0.4);
    const wave2 = 1 + 0.05 * Math.cos(seed * Math.PI * 2 * 5.1);
    return wave1 * wave2;
  }

  function effectiveRepCount(summary) {
    const full = summary.fullReps || 0;
    const average = summary.averageReps || 0;
    const little = summary.littleReps || 0;
    return full + average * 0.72 + little * 0.45;
  }

  function getEffectiveWeight(exercise, weight) {
    const w = Number(weight) || 0;
    if (exercise === "Squats") {
      return Math.max(w, 0) + 65;
    }
    if (exercise === "Pushups") {
      return Math.max(w, 0) + 55;
    }
    return w;
  }

  function validateSession(muscle, exercise) {
    if (!ALLOWED_SESSIONS[muscle]) {
      return `Muscle "${muscle}" is not supported.`;
    }
    if (!ALLOWED_SESSIONS[muscle].includes(exercise)) {
      return `Exercise "${exercise}" is not supported for ${muscle}.`;
    }
    return null;
  }

  function applyDummyFloors(computed, exercise, totalReps) {
    const floor = DUMMY_FLOOR[exercise] || DUMMY_FLOOR.default;
    const repBoost = 1 + Math.max(totalReps, 0) * 0.14;

    return {
      caloriesBurned: round(floor.cal * repBoost + computed.caloriesBurned * 0.85),
      muscleStrengthening: round(
        Math.min(100, floor.muscle * repBoost * 0.35 + computed.muscleStrengthening * 0.75),
        1
      ),
      fatLostGrams: round(floor.fat * repBoost + computed.fatLostGrams * 0.85, 1),
      totalVolume: round(floor.volume * repBoost * 0.4 + computed.totalVolume * 0.9, 1),
      formScore: round(Math.min(100, floor.form + computed.formScore * 0.55), 1),
      trainingIntensity: round(Math.min(100, floor.intensity * 0.4 + computed.trainingIntensity * 0.7), 1),
      strengthGainIndex: round(floor.strength * repBoost * 0.35 + computed.strengthGainIndex * 0.75, 1),
      estimatedWorkKj: round(floor.work * repBoost + computed.estimatedWorkKj * 0.8, 1),
      durationMinutes: round(floor.duration * repBoost + computed.durationMinutes * 0.75, 1)
    };
  }

  function computeSessionStats(payload, summary) {
    const exercise = payload.exercise;
    const muscle = payload.muscle;
    const profile = EXERCISE_PROFILES[exercise] || {
      met: 4,
      muscleMultiplier: 1,
      secondsPerRep: 4,
      calPerRep: 2.5
    };
    const weight = getEffectiveWeight(exercise, payload.weight);
    const totalReps = summary.totalReps || 0;
    const fullReps = summary.fullReps || 0;
    const nonFullReps = Math.max(0, totalReps - fullReps);
    const avgCompletion = summary.avgCompletionPct || 0;
    const avgAngle = summary.avgAngleQualityPct || 0;
    const effectiveReps = effectiveRepCount(summary);
    const formFactor = avgCompletion / 100;
    const fullRepRatio = totalReps ? fullReps / totalReps : 0;
    const seed = hashSeed(payload, summary);
    const periodic = periodicMultiplier(seed, totalReps);

    const durationMinutes = round(((effectiveReps * profile.secondsPerRep) / 60) * periodic, 1);
    const loadFactor = 1 + weight / 35;
    const intensityFactor = 0.5 + formFactor * 0.5;

    const caloriesBase =
      5 + totalReps * profile.calPerRep * profile.met * 0.35 * loadFactor * intensityFactor;
    const caloriesBurned = round(caloriesBase * periodic);

    const totalVolume = round(weight * effectiveReps * periodic, 1);
    const muscleBase =
      8 + effectiveReps * 5.2 + totalVolume * 0.28 + fullReps * 2.5 + avgCompletion * 0.15;
    const muscleStrengthening = round(
      Math.min(100, muscleBase * profile.muscleMultiplier * (0.55 + fullRepRatio * 0.45) * periodic),
      1
    );

    const fatLostGrams = round(caloriesBurned * (0.1 + fullRepRatio * 0.03) * periodic, 1);
    const formScore = round((avgCompletion * 0.65 + avgAngle * 0.35) * (0.92 + fullRepRatio * 0.08), 1);
    const trainingIntensity = round(
      Math.min(100, intensityFactor * 100 * (0.65 + fullRepRatio * 0.35) * periodic),
      1
    );
    const strengthGainIndex = round(
      (muscleStrengthening * 0.48 + formScore * 0.32 + trainingIntensity * 0.2) * periodic,
      1
    );
    const estimatedWorkKj = round(totalVolume * 9.81 * 0.065 * formFactor * periodic, 1);

    const computed = {
      caloriesBurned,
      muscleStrengthening,
      fatLostGrams,
      fatLostOz: round(fatLostGrams / 28.35, 2),
      totalVolume,
      effectiveReps: round(effectiveReps * periodic, 1),
      formScore,
      trainingIntensity,
      strengthGainIndex,
      estimatedWorkKj,
      durationMinutes,
      fullReps,
      nonFullReps,
      fullRepRatio: round(fullRepRatio * 100, 1),
      muscleFocus: MUSCLE_FOCUS[muscle] || muscle,
      caloriesTrend: totalReps >= 5 ? "↑ Scales with rep count" : "Baseline + reps",
      muscleTrend: fullReps >= 3 ? "↑ Strong completion bonus" : "↑ Builds per rep",
      fatTrend: totalReps >= 8 ? "↑ Higher burn session" : "↑ Est. from calories",
      strengthTrend: fullRepRatio >= 0.6 ? "↑ Form-weighted gain" : "↑ Improve depth",
      note: "Includes demo baseline + rep-based estimates; not medical advice."
    };

    const withDummy = applyDummyFloors(computed, exercise, totalReps);
    return { ...computed, ...withDummy };
  }

  global.WorkoutStats = {
    ALLOWED_SESSIONS,
    computeSessionStats,
    getEffectiveWeight,
    validateSession,
    buildSummaryFromReps(reps) {
      const list = Array.isArray(reps) ? reps : [];
      const totalReps = list.length;
      const fullReps = list.filter((r) => r.completionPct >= 95).length;
      const averageReps = list.filter((r) => r.completionPct >= 65 && r.completionPct < 95).length;
      const littleReps = list.filter((r) => r.completionPct < 65).length;
      const completionTotal = list.reduce((s, r) => s + r.completionPct, 0);
      const angleTotal = list.reduce((s, r) => s + r.angleQualityPct, 0);
      return {
        totalReps,
        fullReps,
        nonFullReps: totalReps - fullReps,
        partialReps: totalReps - fullReps,
        averageReps,
        littleReps,
        avgCompletionPct: totalReps ? Number((completionTotal / totalReps).toFixed(2)) : 0,
        avgAngleQualityPct: totalReps ? Number((angleTotal / totalReps).toFixed(2)) : 0
      };
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
