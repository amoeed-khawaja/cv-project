let video;
let poseNet;
let poses = [];

const MIN_CONFIDENCE = 0.25;
const DRAW_MIN_CONFIDENCE = 0.18;
const SMOOTH_ALPHA = 0.28;
const KEYPOINT_MAX_STALE_FRAMES = 12;

const smoothCache = {};

const EXERCISE_HINTS = {
  "Hammer Curl": "Keep shoulder, elbow, and wrist visible. Curl wrist toward chest.",
  "Shoulder Press":
    "Both arms tracked (cyan/green). Bent range ~50°–130°, press toward ~135°+, return bent for one rep.",
  Pushups:
    "Floor camera. Orange line: head to shoulders. Rep when head comes near shoulder level (forgiving alignment).",
  Squats:
    "Floor camera, side view. Rep when thigh is almost horizontal (deep squat), then stand back up."
};

const repState = {
  phase: "down",
  peakCompletion: 0,
  peakAngleQuality: 0
};

const sessionState = {
  reps: [],
  repCount: 0,
  currentCompletion: 0
};

const elements = {
  status: document.getElementById("status"),
  repCount: document.getElementById("repCount"),
  currentCompletion: document.getElementById("currentCompletion"),
  completeBtn: document.getElementById("completeBtn"),
  muscleSelect: document.getElementById("muscleSelect"),
  exerciseSelect: document.getElementById("exerciseSelect"),
  exerciseHint: document.getElementById("exerciseHint"),
  weightInput: document.getElementById("weightInput"),
  submitStatus: document.getElementById("submitStatus"),
  repStatsPanel: document.getElementById("repStatsPanel"),
  impactResults: document.getElementById("impactResults")
};

const ICONS = {
  reps: "&#128170;",
  full: "&#9989;",
  partial: "&#9888;",
  average: "&#9646;",
  short: "&#9193;",
  completion: "&#127919;",
  form: "&#129504;",
  effective: "&#9889;",
  calories: "&#128293;",
  muscle: "&#128170;",
  fat: "&#9878;",
  volume: "&#127947;",
  intensity: "&#128640;",
  strength: "&#128200;",
  work: "&#9881;",
  time: "&#9201;",
  focus: "&#127919;"
};

function getSelectedExercise() {
  return elements.exerciseSelect.value;
}

function getSessionMeta() {
  const exercise = elements.exerciseSelect.value;
  const selected = elements.exerciseSelect.selectedOptions[0];
  const muscle = selected?.dataset?.muscle || elements.muscleSelect.value;
  const weight = Number(elements.weightInput.value);
  return {
    muscle,
    exercise,
    weight: Number.isFinite(weight) && weight >= 0 ? weight : 0
  };
}

function buildVerifiedSummary(reps) {
  if (window.WorkoutStats) {
    return window.WorkoutStats.buildSummaryFromReps(reps);
  }
  return buildClientSummary(reps);
}

function buildWorkoutStats(meta, summary) {
  if (!window.WorkoutStats) {
    return null;
  }
  return window.WorkoutStats.computeSessionStats(meta, summary);
}

function resetTrackingState() {
  Object.keys(smoothCache).forEach((key) => delete smoothCache[key]);
  repState.phase = "down";
  repState.peakCompletion = 0;
  repState.peakAngleQuality = 0;
  sessionState.reps = [];
  sessionState.repCount = 0;
  sessionState.currentCompletion = 0;
  elements.repCount.textContent = "0";
  elements.currentCompletion.textContent = "0";
  elements.submitStatus.textContent = "";
  updateLiveRepPanel();
  renderImpactPanel(null, false);
}

function getLiveRepBreakdown() {
  const reps = sessionState.reps;
  const totalReps = reps.length;
  const fullReps = reps.filter((rep) => rep.completionPct >= 95).length;
  const averageReps = reps.filter((rep) => rep.completionPct >= 65 && rep.completionPct < 95).length;
  const littleReps = reps.filter((rep) => rep.completionPct < 65).length;
  const nonFullReps = totalReps - fullReps;
  const completionTotal = reps.reduce((sum, rep) => sum + rep.completionPct, 0);
  const angleTotal = reps.reduce((sum, rep) => sum + rep.angleQualityPct, 0);

  return {
    totalReps,
    fullReps,
    nonFullReps,
    averageReps,
    littleReps,
    avgCompletionPct: totalReps ? Number((completionTotal / totalReps).toFixed(1)) : 0,
    avgAngleQualityPct: totalReps ? Number((angleTotal / totalReps).toFixed(1)) : 0
  };
}

function statRow(icon, label, value, accent) {
  return `
    <div class="rep-stat-row ${accent || ""}">
      <span class="stat-icon" aria-hidden="true">${icon}</span>
      <div class="stat-copy">
        <span class="stat-label">${label}</span>
        <span class="stat-value">${value}</span>
      </div>
    </div>
  `;
}

function updateLiveRepPanel() {
  const breakdown = getLiveRepBreakdown();
  const meta = getSessionMeta();
  elements.repStatsPanel.classList.remove("hidden");
  elements.repStatsPanel.innerHTML = `
    <h3 class="panel-title">Set progress</h3>
    <p class="panel-sub">${meta.exercise}</p>
    ${statRow(ICONS.reps, "Total reps", breakdown.totalReps, "accent-blue")}
    ${statRow(ICONS.full, "100% reps", breakdown.fullReps, "accent-green")}
    ${statRow(ICONS.partial, "Below 100%", breakdown.nonFullReps, "accent-amber")}
    ${statRow(ICONS.short, "Short reps", breakdown.littleReps)}
    ${statRow(ICONS.completion, "Avg completion", `${breakdown.avgCompletionPct}%`)}
    ${statRow(ICONS.form, "Avg form", `${breakdown.avgAngleQualityPct}%`)}
    <div class="live-meter">
      <span>Live depth</span>
      <div class="meter-track"><div class="meter-fill" style="width:${sessionState.currentCompletion}%"></div></div>
      <span>${Math.round(sessionState.currentCompletion)}%</span>
    </div>
  `;
  renderImpactPanel(null, false);
}

function syncExerciseOptions() {
  const muscle = elements.muscleSelect.value;
  const options = Array.from(elements.exerciseSelect.options);
  let firstVisible = null;

  options.forEach((option) => {
    const matches = option.dataset.muscle === muscle;
    option.hidden = !matches;
    option.disabled = !matches;
    if (matches && !firstVisible) {
      firstVisible = option;
    }
  });

  if (firstVisible) {
    elements.exerciseSelect.value = firstVisible.value;
    elements.muscleSelect.value = firstVisible.dataset.muscle;
  }
  updateExerciseHint();
  resetTrackingState();
}

function updateExerciseHint() {
  const exercise = getSelectedExercise();
  elements.exerciseHint.textContent = EXERCISE_HINTS[exercise] || "";
}

function getCanvasSize() {
  const wrap = document.getElementById("canvasWrap");
  const panel = wrap?.closest(".camera-main");
  const maxWidth = panel ? panel.clientWidth - 4 : window.innerWidth - 32;
  const w = Math.min(Math.max(maxWidth, 280), 640);
  const h = Math.round(w * 0.75);
  return { w, h: Math.max(h, 210) };
}

function setup() {
  const { w, h } = getCanvasSize();
  const canvas = createCanvas(w, h);
  canvas.parent("canvasWrap");
  video = createCapture(VIDEO);
  video.size(w, h);

  poseNet = ml5.poseNet(video, modelReady);
  poseNet.on("pose", (results) => {
    poses = results;
  });
  video.hide();
}

function windowResized() {
  if (!video) {
    return;
  }
  const { w, h } = getCanvasSize();
  resizeCanvas(w, h);
  video.size(w, h);
}

function modelReady() {
  elements.status.textContent = "Model loaded. Select an exercise and start your set.";
  syncExerciseOptions();
  updateLiveRepPanel();
  renderImpactPanel(null, false);
}

function draw() {
  image(video, 0, 0, width, height);
  if (poses.length) {
    refreshSmoothedPose(poses[0].pose);
  }
  drawKeypoints();
  const exercise = getSelectedExercise();
  if (exercise === "Shoulder Press") {
    drawArmSegments();
  } else if (exercise === "Pushups") {
    drawPushupGuideLine();
    drawSkeleton();
  } else if (exercise === "Squats") {
    drawSquatGuideLines();
    drawSkeleton();
  } else {
    drawSkeleton();
  }
  processRepTracking();
}

function drawKeypoints() {
  for (let i = 0; i < poses.length; i += 1) {
    for (let j = 0; j < poses[i].pose.keypoints.length; j += 1) {
      const keypoint = poses[i].pose.keypoints[j];
      if (keypoint.score > 0.2) {
        fill(255, 0, 0);
        noStroke();
        ellipse(keypoint.position.x, keypoint.position.y, 8, 8);
      }
    }
  }
}

function drawSkeleton() {
  for (let i = 0; i < poses.length; i += 1) {
    for (let j = 0; j < poses[i].skeleton.length; j += 1) {
      const partA = poses[i].skeleton[j][0];
      const partB = poses[i].skeleton[j][1];
      stroke(255, 0, 0);
      line(partA.position.x, partA.position.y, partB.position.x, partB.position.y);
    }
  }
}

function updateSmoothedKeypoint(part, raw) {
  if (!raw) {
    if (smoothCache[part]) {
      smoothCache[part].stale += 1;
    }
    return getSmoothedKeypoint(part);
  }

  if (raw.score < 0.12) {
    if (smoothCache[part]) {
      smoothCache[part].stale += 1;
    }
    return getSmoothedKeypoint(part);
  }

  const prev = smoothCache[part];
  if (!prev) {
    smoothCache[part] = {
      x: raw.position.x,
      y: raw.position.y,
      score: raw.score,
      stale: 0
    };
    return getSmoothedKeypoint(part);
  }

  prev.x = prev.x * (1 - SMOOTH_ALPHA) + raw.position.x * SMOOTH_ALPHA;
  prev.y = prev.y * (1 - SMOOTH_ALPHA) + raw.position.y * SMOOTH_ALPHA;
  prev.score = Math.max(prev.score * 0.92, raw.score);
  prev.stale = 0;
  return getSmoothedKeypoint(part);
}

function getSmoothedKeypoint(part) {
  const cached = smoothCache[part];
  if (!cached || cached.stale > KEYPOINT_MAX_STALE_FRAMES) {
    return null;
  }
  return {
    part,
    position: { x: cached.x, y: cached.y },
    score: cached.score
  };
}

function refreshSmoothedPose(pose) {
  const parts = [
    "nose",
    "leftEye",
    "rightEye",
    "leftShoulder",
    "rightShoulder",
    "leftElbow",
    "rightElbow",
    "leftWrist",
    "rightWrist",
    "leftHip",
    "rightHip",
    "leftKnee",
    "rightKnee",
    "leftAnkle",
    "rightAnkle"
  ];
  parts.forEach((part) => updateSmoothedKeypoint(part, getKeypoint(pose, part)));
}

function getArmPointsForDraw(pose, side) {
  const shoulder = getSmoothedKeypoint(`${side}Shoulder`);
  const elbow = getSmoothedKeypoint(`${side}Elbow`);
  const wrist = getSmoothedKeypoint(`${side}Wrist`);

  if (!shoulder || !elbow || !wrist) {
    return null;
  }

  if (
    shoulder.score < DRAW_MIN_CONFIDENCE ||
    elbow.score < DRAW_MIN_CONFIDENCE ||
    wrist.score < DRAW_MIN_CONFIDENCE
  ) {
    return null;
  }

  return { shoulder, elbow, wrist, side };
}

function drawArmSegmentPair(points, color) {
  stroke(color[0], color[1], color[2]);
  strokeWeight(4);
  line(
    points.shoulder.position.x,
    points.shoulder.position.y,
    points.elbow.position.x,
    points.elbow.position.y
  );
  line(
    points.elbow.position.x,
    points.elbow.position.y,
    points.wrist.position.x,
    points.wrist.position.y
  );
}

function drawArmSegments() {
  if (!poses.length) {
    return;
  }
  const pose = poses[0].pose;
  const left = getArmPointsForDraw(pose, "left");
  const right = getArmPointsForDraw(pose, "right");

  if (left) {
    drawArmSegmentPair(left, [0, 200, 255]);
  }
  if (right) {
    drawArmSegmentPair(right, [0, 255, 160]);
  }
  strokeWeight(1);
}

function drawPushupGuideLine() {
  if (!poses.length) {
    return;
  }
  const pose = poses[0].pose;
  const head = getSmoothedHeadPoint();
  const leftShoulder = getSmoothedKeypoint("leftShoulder");
  const rightShoulder = getSmoothedKeypoint("rightShoulder");

  if (!head || !leftShoulder || !rightShoulder) {
    return;
  }

  const midX = (leftShoulder.position.x + rightShoulder.position.x) / 2;
  const midY = (leftShoulder.position.y + rightShoulder.position.y) / 2;

  stroke(255, 180, 0);
  strokeWeight(4);
  line(head.position.x, head.position.y, midX, midY);
  stroke(255, 180, 0);
  strokeWeight(2);
  line(leftShoulder.position.x, leftShoulder.position.y, rightShoulder.position.x, rightShoulder.position.y);
  strokeWeight(1);
}

function getLegPoints(pose, side) {
  const hip = getSmoothedKeypoint(`${side}Hip`);
  const knee = getSmoothedKeypoint(`${side}Knee`);
  const ankle = getSmoothedKeypoint(`${side}Ankle`);

  if (!hip || !knee || !ankle) {
    return null;
  }

  if (
    hip.score < MIN_CONFIDENCE ||
    knee.score < MIN_CONFIDENCE ||
    ankle.score < MIN_CONFIDENCE
  ) {
    return null;
  }

  return { hip, knee, ankle, side };
}

function getLegPointsForDraw(pose, side) {
  const hip = getSmoothedKeypoint(`${side}Hip`);
  const knee = getSmoothedKeypoint(`${side}Knee`);
  const ankle = getSmoothedKeypoint(`${side}Ankle`);

  if (!hip || !knee || !ankle) {
    return null;
  }

  if (
    hip.score < DRAW_MIN_CONFIDENCE ||
    knee.score < DRAW_MIN_CONFIDENCE ||
    ankle.score < DRAW_MIN_CONFIDENCE
  ) {
    return null;
  }

  return { hip, knee, ankle, side };
}

function computeThighHorizontalityPct(leg) {
  const dx = leg.knee.position.x - leg.hip.position.x;
  const dy = leg.knee.position.y - leg.hip.position.y;
  const thighAngleFromHorizontal =
    Math.abs(Math.atan2(Math.abs(dy), Math.abs(dx) + 0.001) * 180) / Math.PI;

  const deepAngle = 52;
  const standingAngle = 78;

  if (thighAngleFromHorizontal <= deepAngle) {
    return 100;
  }
  if (thighAngleFromHorizontal >= standingAngle) {
    return 0;
  }
  const t = (thighAngleFromHorizontal - deepAngle) / (standingAngle - deepAngle);
  return 100 - t * 100;
}

function computeKneeHipProximityPct(leg) {
  const dy = Math.abs(leg.knee.position.y - leg.hip.position.y);
  const dx = Math.abs(leg.knee.position.x - leg.hip.position.x);
  const thighLen = Math.max(Math.hypot(dx, dy), 30);
  const verticalRatio = dy / thighLen;

  if (verticalRatio <= 0.42) {
    return 100;
  }
  if (verticalRatio >= 0.88) {
    return 0;
  }
  const t = (verticalRatio - 0.42) / (0.88 - 0.42);
  return 100 - t * 100;
}

function computeSquatLegDepth(leg) {
  return Math.max(computeThighHorizontalityPct(leg), computeKneeHipProximityPct(leg));
}

function getSquatDepthMetric(pose) {
  const depths = [];
  ["left", "right"].forEach((side) => {
    const leg = getLegPoints(pose, side);
    if (leg) {
      depths.push(computeSquatLegDepth(leg));
    }
  });
  if (!depths.length) {
    return null;
  }
  return Math.max(...depths);
}

function drawLegGuidePair(leg, hipKneeColor, kneeAnkleColor) {
  stroke(hipKneeColor[0], hipKneeColor[1], hipKneeColor[2]);
  strokeWeight(4);
  line(
    leg.hip.position.x,
    leg.hip.position.y,
    leg.knee.position.x,
    leg.knee.position.y
  );
  stroke(kneeAnkleColor[0], kneeAnkleColor[1], kneeAnkleColor[2]);
  line(
    leg.knee.position.x,
    leg.knee.position.y,
    leg.ankle.position.x,
    leg.ankle.position.y
  );
}

function drawSquatGuideLines() {
  if (!poses.length) {
    return;
  }
  const pose = poses[0].pose;
  const left = getLegPointsForDraw(pose, "left");
  const right = getLegPointsForDraw(pose, "right");

  if (left) {
    drawLegGuidePair(left, [180, 100, 255], [255, 140, 60]);
  }
  if (right) {
    drawLegGuidePair(right, [140, 80, 255], [255, 180, 80]);
  }
  strokeWeight(1);
}

function getKeypoint(pose, partName) {
  return pose.keypoints.find((k) => k.part === partName);
}

function getArmPoints(pose, side, requireHip = true) {
  const shoulder = getSmoothedKeypoint(`${side}Shoulder`);
  const elbow = getSmoothedKeypoint(`${side}Elbow`);
  const wrist = getSmoothedKeypoint(`${side}Wrist`);
  const hip = requireHip ? getSmoothedKeypoint(`${side}Hip`) : null;

  if (!shoulder || !elbow || !wrist) {
    return null;
  }
  if (requireHip && !hip) {
    return null;
  }

  if (
    shoulder.score < MIN_CONFIDENCE ||
    elbow.score < MIN_CONFIDENCE ||
    wrist.score < MIN_CONFIDENCE ||
    (requireHip && hip.score < MIN_CONFIDENCE)
  ) {
    return null;
  }

  return { shoulder, elbow, wrist, hip, side };
}

function getArmAngles(pose, requireHip = false) {
  const angles = [];
  ["left", "right"].forEach((side) => {
    const points = getArmPoints(pose, side, requireHip);
    if (points) {
      angles.push(computeAngleDeg(points.shoulder, points.elbow, points.wrist));
    }
  });
  return angles;
}

function getAverageArmAngle(pose, requireHip = false) {
  const angles = getArmAngles(pose, requireHip);
  if (!angles.length) {
    return null;
  }
  return angles.reduce((sum, angle) => sum + angle, 0) / angles.length;
}

function chooseBestArm(pose) {
  const left = getArmPoints(pose, "left");
  const right = getArmPoints(pose, "right");
  if (!left) {
    return right;
  }
  if (!right) {
    return left;
  }

  const leftScore = left.shoulder.score + left.elbow.score + left.wrist.score;
  const rightScore = right.shoulder.score + right.elbow.score + right.wrist.score;
  return leftScore >= rightScore ? left : right;
}

function computeAngleDeg(shoulder, elbow, wrist) {
  const v1x = shoulder.position.x - elbow.position.x;
  const v1y = shoulder.position.y - elbow.position.y;
  const v2x = wrist.position.x - elbow.position.x;
  const v2y = wrist.position.y - elbow.position.y;

  const dot = v1x * v2x + v1y * v2y;
  const mag1 = Math.hypot(v1x, v1y);
  const mag2 = Math.hypot(v2x, v2y);
  if (!mag1 || !mag2) {
    return 180;
  }
  const cosine = Math.max(-1, Math.min(1, dot / (mag1 * mag2)));
  return (Math.acos(cosine) * 180) / Math.PI;
}

function computeCompletionPct(points) {
  const torsoLen = Math.abs(points.hip.position.y - points.shoulder.position.y);
  const shoulderY = points.shoulder.position.y;
  const wristY = points.wrist.position.y;

  const chestY = shoulderY + torsoLen * 0.22;
  const bellyY = shoulderY + torsoLen * 0.72;
  const downY = shoulderY + torsoLen * 1.05;

  if (wristY <= chestY) {
    return 100;
  }
  if (wristY <= bellyY) {
    const t = (wristY - chestY) / (bellyY - chestY);
    return 100 - t * 35;
  }
  if (wristY <= downY) {
    const t = (wristY - bellyY) / (downY - bellyY);
    return 65 - t * 65;
  }
  return 0;
}

function computeAngleQuality(angle) {
  const maxAngle = 160;
  const minAngle = 45;
  const normalized = (maxAngle - angle) / (maxAngle - minAngle);
  const pct = Math.max(0, Math.min(1, normalized)) * 100;
  return pct;
}

function computeShoulderPressExtensionPct(angleDeg) {
  const bentAngle = 65;
  const straightAngle = 150;
  const normalized = (angleDeg - bentAngle) / (straightAngle - bentAngle);
  return Math.max(0, Math.min(100, normalized * 100));
}

function computeShoulderPressAngleQuality(angleDeg) {
  const bentTarget = 90;
  const straightTarget = 150;
  const bentQuality = 100 - Math.min(70, Math.abs(angleDeg - bentTarget)) * (100 / 70);
  const straightQuality = 100 - Math.min(40, Math.abs(angleDeg - straightTarget)) * 2.5;
  return Math.max(0, Math.min(100, Math.max(bentQuality, straightQuality)));
}

function getSmoothedHeadPoint() {
  const nose = getSmoothedKeypoint("nose");
  const leftEye = getSmoothedKeypoint("leftEye");
  const rightEye = getSmoothedKeypoint("rightEye");

  const candidates = [nose, leftEye, rightEye].filter(
    (point) => point && point.score >= DRAW_MIN_CONFIDENCE
  );
  if (!candidates.length) {
    return null;
  }

  const x =
    candidates.reduce((sum, point) => sum + point.position.x, 0) / candidates.length;
  const y =
    candidates.reduce((sum, point) => sum + point.position.y, 0) / candidates.length;
  const score = Math.max(...candidates.map((point) => point.score));

  return {
    part: "head",
    position: { x, y },
    score
  };
}

function getHeadShoulderPoints(pose) {
  const head = getSmoothedHeadPoint();
  const leftShoulder = getSmoothedKeypoint("leftShoulder");
  const rightShoulder = getSmoothedKeypoint("rightShoulder");

  if (!head || !leftShoulder || !rightShoulder) {
    return null;
  }

  if (
    head.score < MIN_CONFIDENCE ||
    leftShoulder.score < MIN_CONFIDENCE ||
    rightShoulder.score < MIN_CONFIDENCE
  ) {
    return null;
  }

  return { head, leftShoulder, rightShoulder };
}

function computePushupAlignmentPct(points) {
  const shoulderMidX =
    (points.leftShoulder.position.x + points.rightShoulder.position.x) / 2;
  const shoulderMidY =
    (points.leftShoulder.position.y + points.rightShoulder.position.y) / 2;
  const shoulderWidth = Math.hypot(
    points.leftShoulder.position.x - points.rightShoulder.position.x,
    points.leftShoulder.position.y - points.rightShoulder.position.y
  );
  const scale = Math.max(shoulderWidth, 40);

  const deltaY = Math.abs(points.head.position.y - shoulderMidY);
  const deltaX = Math.abs(points.head.position.x - shoulderMidX);
  const combined = Math.hypot(deltaX, deltaY);

  const alignedDist = scale * 0.42;
  const farDist = scale * 1.15;

  if (combined <= alignedDist) {
    return 100;
  }
  if (combined >= farDist) {
    return 0;
  }
  const t = (combined - alignedDist) / (farDist - alignedDist);
  return 100 - t * 100;
}

function classifyRep(completionPct) {
  if (completionPct >= 95) {
    return "full";
  }
  if (completionPct >= 65) {
    return "average";
  }
  return "little";
}

function finishRep() {
  sessionState.repCount += 1;
  const completion = Number(repState.peakCompletion.toFixed(2));
  const angleQuality = Number(repState.peakAngleQuality.toFixed(2));
  const rep = {
    repNumber: sessionState.repCount,
    completionPct: completion,
    angleQualityPct: angleQuality,
    qualityLabel: classifyRep(completion)
  };
  sessionState.reps.push(rep);
  elements.repCount.textContent = String(sessionState.repCount);
  repState.phase = "down";
  repState.peakCompletion = 0;
  repState.peakAngleQuality = 0;
}

function updateLiveMetrics(completionPct, angleQualityPct) {
  sessionState.currentCompletion = completionPct;
  elements.currentCompletion.textContent = Math.round(completionPct);
  repState.peakCompletion = Math.max(repState.peakCompletion, completionPct);
  repState.peakAngleQuality = Math.max(repState.peakAngleQuality, angleQualityPct);
  updateLiveRepPanel();
}

function processHammerCurlRep(pose) {
  const points = chooseBestArm(pose);
  if (!points) {
    return;
  }

  const completionPct = computeCompletionPct(points);
  const angleDeg = computeAngleDeg(points.shoulder, points.elbow, points.wrist);
  const angleQualityPct = computeAngleQuality(angleDeg);
  updateLiveMetrics(completionPct, angleQualityPct);

  const startLiftThreshold = 20;
  const topThreshold = 95;
  const leaveTopThreshold = 85;
  const downThreshold = 20;

  if (repState.phase === "down" && completionPct > startLiftThreshold) {
    repState.phase = "lifting";
    repState.peakCompletion = completionPct;
    repState.peakAngleQuality = angleQualityPct;
  } else if (repState.phase === "lifting" && completionPct >= topThreshold) {
    repState.phase = "topReached";
  } else if (repState.phase === "topReached" && completionPct < leaveTopThreshold) {
    repState.phase = "lowering";
  } else if (repState.phase === "lowering" && completionPct <= downThreshold) {
    finishRep();
  }
}

function processShoulderPressRep(pose) {
  const angleDeg = getAverageArmAngle(pose, false);
  if (angleDeg === null) {
    return;
  }

  const completionPct = computeShoulderPressExtensionPct(angleDeg);
  const angleQualityPct = computeShoulderPressAngleQuality(angleDeg);
  updateLiveMetrics(completionPct, angleQualityPct);

  const bentMin = 50;
  const bentMax = 130;
  const leaveBentThreshold = 125;
  const straightThreshold = 135;
  const returnFromStraightThreshold = 128;

  const isBent = angleDeg >= bentMin && angleDeg <= bentMax;

  if (repState.phase === "down") {
    if (!isBent && angleDeg > leaveBentThreshold) {
      repState.phase = "pressing";
    }
  } else if (repState.phase === "pressing" && angleDeg >= straightThreshold) {
    repState.phase = "topReached";
  } else if (repState.phase === "topReached" && angleDeg <= returnFromStraightThreshold) {
    repState.phase = "lowering";
  } else if (repState.phase === "lowering" && isBent) {
    finishRep();
  }
}

function processSquatsRep(pose) {
  const depthPct = getSquatDepthMetric(pose);
  if (depthPct === null) {
    return;
  }

  const angleQualityPct = depthPct;
  updateLiveMetrics(depthPct, angleQualityPct);

  const standingThreshold = 18;
  const bottomThreshold = 42;
  const leaveBottomThreshold = 32;

  if (repState.phase === "down" && depthPct > standingThreshold) {
    repState.phase = "lowering";
    repState.peakCompletion = depthPct;
    repState.peakAngleQuality = angleQualityPct;
  } else if (repState.phase === "lowering" && depthPct >= bottomThreshold) {
    repState.phase = "bottomReached";
  } else if (repState.phase === "bottomReached" && depthPct < leaveBottomThreshold) {
    repState.phase = "rising";
  } else if (repState.phase === "rising" && depthPct <= standingThreshold) {
    finishRep();
  }
}

function processPushupsRep(pose) {
  const points = getHeadShoulderPoints(pose);
  if (!points) {
    return;
  }

  const completionPct = computePushupAlignmentPct(points);
  const angleQualityPct = completionPct;
  updateLiveMetrics(completionPct, angleQualityPct);

  const upThreshold = 35;
  const downThreshold = 65;
  const leaveDownThreshold = 55;

  if (repState.phase === "down" && completionPct > upThreshold) {
    repState.phase = "lowering";
    repState.peakCompletion = completionPct;
    repState.peakAngleQuality = angleQualityPct;
  } else if (repState.phase === "lowering" && completionPct >= downThreshold) {
    repState.phase = "bottomReached";
  } else if (repState.phase === "bottomReached" && completionPct < leaveDownThreshold) {
    repState.phase = "rising";
  } else if (repState.phase === "rising" && completionPct <= upThreshold) {
    finishRep();
  }
}

function processRepTracking() {
  if (!poses.length) {
    return;
  }

  const pose = poses[0].pose;
  const exercise = getSelectedExercise();

  if (exercise === "Hammer Curl") {
    processHammerCurlRep(pose);
  } else if (exercise === "Shoulder Press") {
    processShoulderPressRep(pose);
  } else if (exercise === "Pushups") {
    processPushupsRep(pose);
  } else if (exercise === "Squats") {
    processSquatsRep(pose);
  }
}

function buildClientSummary(reps) {
  const totalReps = reps.length;
  const fullReps = reps.filter((rep) => rep.completionPct >= 95).length;
  const completionTotal = reps.reduce((sum, rep) => sum + rep.completionPct, 0);
  const angleTotal = reps.reduce((sum, rep) => sum + rep.angleQualityPct, 0);

  return {
    totalReps,
    fullReps,
    partialReps: totalReps - fullReps,
    avgCompletionPct: totalReps ? Number((completionTotal / totalReps).toFixed(2)) : 0,
    avgAngleQualityPct: totalReps ? Number((angleTotal / totalReps).toFixed(2)) : 0
  };
}

function impactCard(icon, label, value, sub) {
  return `
    <article class="impact-card">
      <div class="impact-icon">${icon}</div>
      <div class="impact-body">
        <span class="impact-label">${label}</span>
        <span class="impact-value">${value}</span>
        ${sub ? `<span class="impact-sub">${sub}</span>` : ""}
      </div>
    </article>
  `;
}

function renderImpactPanel(workoutStats, isFinal) {
  const meta = getSessionMeta();
  const summary = buildVerifiedSummary(sessionState.reps);
  const stats = workoutStats || buildWorkoutStats(meta, summary);
  if (!stats) {
    return;
  }

  const loadLabel =
    meta.exercise === "Squats" || meta.exercise === "Pushups"
      ? `${meta.weight} added (bodyweight included in calc)`
      : `${meta.weight} load`;

  elements.impactResults.classList.remove("hidden");
  elements.impactResults.innerHTML = `
    <header class="impact-header">
      <h2>Session impact</h2>
      <p class="muted">${meta.muscle} · ${stats.muscleFocus || meta.muscle} · ${loadLabel}</p>
      ${isFinal ? '<span class="impact-badge">Session complete</span>' : '<span class="impact-badge live">Live estimate</span>'}
    </header>
    <div class="impact-grid">
      ${impactCard(ICONS.calories, "Calories burned", `${stats.caloriesBurned} <small>kcal</small>`, stats.caloriesTrend || "")}
      ${impactCard(ICONS.muscle, "Muscle strengthening", `${stats.muscleStrengthening}<small>/100</small>`, stats.muscleTrend || "")}
      ${impactCard(ICONS.fat, "Fat lost (est.)", `${stats.fatLostGrams} <small>g</small>`, stats.fatTrend || "")}
      ${impactCard(ICONS.volume, "Total volume", stats.totalVolume, "load × effective reps")}
      ${impactCard(ICONS.form, "Form score", `${stats.formScore}<small>/100</small>`, "")}
      ${impactCard(ICONS.intensity, "Training intensity", `${stats.trainingIntensity}<small>%</small>`, "")}
      ${impactCard(ICONS.strength, "Strength index", stats.strengthGainIndex, stats.strengthTrend || "")}
      ${impactCard(ICONS.work, "Work output", `${stats.estimatedWorkKj} <small>kJ</small>`, "")}
      ${impactCard(ICONS.time, "Duration", `${stats.durationMinutes} <small>min</small>`, "")}
    </div>
    <p class="muted results-note">${stats.note || "Demo baseline + rep-based estimates; not medical advice."}</p>
  `;
}

function renderResults(verifiedSummary, workoutStats, sessionMeta) {
  const missingPerfect =
    verifiedSummary.nonFullReps ??
    Math.max(0, verifiedSummary.totalReps - verifiedSummary.fullReps);
  const stats =
    workoutStats ||
    buildWorkoutStats(sessionMeta, verifiedSummary) ||
    buildWorkoutStats(sessionMeta, buildVerifiedSummary(sessionState.reps));

  elements.repStatsPanel.classList.remove("hidden");
  elements.repStatsPanel.innerHTML = `
    <h3 class="panel-title">Exercise stats</h3>
    <p class="panel-sub">${sessionMeta.exercise} · ${sessionMeta.weight} load</p>
    ${statRow(ICONS.reps, "Total reps", verifiedSummary.totalReps, "accent-blue")}
    ${statRow(ICONS.full, "100% completed", verifiedSummary.fullReps, "accent-green")}
    ${statRow(ICONS.partial, "Not 100%", missingPerfect, "accent-amber")}
    ${statRow(ICONS.average, "Partial reps", verifiedSummary.averageReps)}
    ${statRow(ICONS.short, "Short reps", verifiedSummary.littleReps)}
    ${statRow(ICONS.completion, "Avg completion", `${verifiedSummary.avgCompletionPct}%`)}
    ${statRow(ICONS.form, "Avg form", `${verifiedSummary.avgAngleQualityPct}%`)}
    ${statRow(ICONS.effective, "Effective reps", stats?.effectiveReps ?? "—", "accent-blue")}
  `;

  renderImpactPanel(stats, true);
}

elements.muscleSelect.addEventListener("change", syncExerciseOptions);
elements.exerciseSelect.addEventListener("change", () => {
  const selected = elements.exerciseSelect.selectedOptions[0];
  if (selected?.dataset?.muscle) {
    elements.muscleSelect.value = selected.dataset.muscle;
  }
  updateExerciseHint();
  resetTrackingState();
});

elements.completeBtn.addEventListener("click", async () => {
  const meta = getSessionMeta();
  const weight = meta.weight;
  const bodyweightOk = meta.exercise === "Squats" || meta.exercise === "Pushups";

  if (!Number.isFinite(weight) || weight < 0) {
    elements.submitStatus.textContent = "Please enter a valid weight (0 allowed for squats/pushups).";
    return;
  }
  if (!bodyweightOk && weight <= 0) {
    elements.submitStatus.textContent = "Please enter added weight greater than zero.";
    return;
  }
  if (!sessionState.reps.length) {
    elements.submitStatus.textContent = "Complete at least one rep first.";
    return;
  }

  if (window.WorkoutStats) {
    const validationError = window.WorkoutStats.validateSession(meta.muscle, meta.exercise);
    if (validationError) {
      elements.submitStatus.textContent = validationError;
      return;
    }
  }

  const verifiedSummary = buildVerifiedSummary(sessionState.reps);
  const localStats = buildWorkoutStats(meta, verifiedSummary);

  elements.submitStatus.textContent = "Saving session...";
  const payload = {
    muscle: meta.muscle,
    exercise: meta.exercise,
    weight,
    reps: sessionState.reps,
    clientSummary: buildClientSummary(sessionState.reps)
  };

  try {
    const response = await fetch("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error((data.errors && data.errors.join(", ")) || data.error || "Request failed");
    }
    elements.submitStatus.textContent = "Session saved.";
    renderResults(data.verifiedSummary, data.workoutStats || localStats, meta);
  } catch (error) {
    elements.submitStatus.textContent = `Showing local stats (save failed: ${error.message})`;
    renderResults(verifiedSummary, localStats, meta);
  }
});
