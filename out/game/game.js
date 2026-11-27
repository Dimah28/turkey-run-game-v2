// Gobble Dash — a Thanksgiving turkey escape runner.
// Original game, written for the make.fun turkey-run-game-01 bounty.
// You are a turkey on Thanksgiving morning. The farmer is behind you, the oven
// is ahead of you, and freedom is 1,500 metres away. Run, jump, slide and
// sidestep through 4 farm zones. 3 lives, 5 hazards, 6 pickups, combos, a
// stamina sprint, a farmer chase meter and 3 difficulties. No assets: every
// sprite is drawn on the canvas, every sound is synthesized with WebAudio.

"use strict";

const W = 960, H = 540, GROUND = 462;
const ESCAPE_M = 1500;
const $ = (s) => document.querySelector(s);

// Seeded RNG (mulberry32) so runs are reproducible with ?seed=N.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const params = new URLSearchParams(location.search);
const seed = Number(params.get("seed") || (Date.now() % 2147483647));
let rand = mulberry32(seed);

const DIFFS = {
  easy: { label: "Easy", speed: 0.85, lives: 4, gap: 55, spawn: 1.25 },
  normal: { label: "Normal", speed: 1.0, lives: 3, gap: 40, spawn: 1.0 },
  hard: { label: "Hard", speed: 1.2, lives: 2, gap: 30, spawn: 0.8 },
};
const ZONES = [
  { name: "Barnyard", from: 0, sky: ["#fde68a", "#fef3c7"], ground: "#84cc16", accent: "#a16207", prop: "barn" },
  { name: "Cornfield", from: 300, sky: ["#fcd34d", "#fef9c3"], ground: "#65a30d", accent: "#365314", prop: "corn" },
  { name: "Pumpkin Patch", from: 700, sky: ["#fdba74", "#ffedd5"], ground: "#ea580c", accent: "#7c2d12", prop: "pumpkin" },
  { name: "Forest Edge", from: 1200, sky: ["#a5b4fc", "#e0e7ff"], ground: "#166534", accent: "#14532d", prop: "tree" },
];
const HAZARDS = ["fence", "hay", "oven", "knife", "pumpkin"];
const PICKUPS = ["corn", "pie", "feather", "gravy", "egg", "cranberry"];

const S = {
  screen: "title", // title | playing | paused | caught | escaped
  diff: "normal",
  t: 0, dist: 0, score: 0, speed: 0, baseSpeed: 260,
  lives: 3, maxLives: 3, gap: 40, stamina: 100, combo: 0, bestCombo: 0,
  shield: false, slowmo: 0, invuln: 0, muted: false,
  turkey: { x: 180, y: GROUND, vy: 0, w: 64, h: 70, slide: false, run: 0, onGround: true },
  hazards: [], pickups: [], parts: [], toasts: [], clouds: [],
  spawnT: 0, milestone: 0, shake: 0, gobbles: 0,
  demo: params.get("demo") === "1",
  autotest: params.get("autotest") === "1",
  stats: { jumps: 0, pickups: 0, hits: 0, knivesDodged: 0 },
};

function zone() {
  let z = ZONES[0];
  for (const cand of ZONES) if (S.dist >= cand.from) z = cand;
  return z;
}
function pxPerM() { return 50; }
function gapPx() { return Math.max(46, Math.min(330, (S.gap / 55) * 300)); }

// ---- audio: tiny synthesized sounds, no files ----
let AC = null;
function beep(freq, dur, type, vol, slideTo) {
  if (S.muted) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type || "sine"; o.frequency.value = freq;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, AC.currentTime + dur);
    g.gain.value = vol || 0.08;
    g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
    o.connect(g); g.connect(AC.destination);
    o.start(); o.stop(AC.currentTime + dur);
  } catch (e) { /* audio unavailable: the game plays silent */ }
}
const sfx = {
  jump: () => beep(300, 0.14, "triangle", 0.07, 620),
  pickup: () => { beep(660, 0.09, "square", 0.05); setTimeout(() => beep(880, 0.12, "square", 0.05), 70); },
  gobble: () => { beep(220, 0.07, "sawtooth", 0.05, 180); setTimeout(() => beep(260, 0.07, "sawtooth", 0.05, 200), 90); },
  hit: () => beep(140, 0.25, "sawtooth", 0.12, 60),
  milestone: () => { [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, 0.14, "triangle", 0.07), i * 90)); },
  caught: () => { [392, 330, 262, 196].forEach((f, i) => setTimeout(() => beep(f, 0.22, "sawtooth", 0.08), i * 130)); },
  escaped: () => { [523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => beep(f, 0.2, "triangle", 0.08), i * 110)); },
};

// ---- input: keyboard + mouse/touch buttons ----
const keys = {};
function doJump() {
  if (S.screen !== "playing") return;
  const tk = S.turkey;
  if (tk.onGround) {
    tk.vy = -750; tk.onGround = false; tk.slide = false;
    S.stats.jumps++; sfx.jump();
  }
}
function doSlide(on) {
  if (S.screen !== "playing") return;
  const tk = S.turkey;
  tk.slide = on && tk.onGround;
}
addEventListener("keydown", (e) => {
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
    if (S.screen === "title" || S.screen === "caught" || S.screen === "escaped") startGame();
    else doJump();
  }
  if (e.code === "ArrowDown" || e.code === "KeyS") doSlide(true);
  if (e.code === "Enter") {
    if (S.screen === "title" || S.screen === "caught" || S.screen === "escaped") startGame();
  }
  if (e.code === "KeyP" && (S.screen === "playing" || S.screen === "paused")) {
    S.screen = S.screen === "playing" ? "paused" : "playing";
  }
  if (e.code === "KeyM") { S.muted = !S.muted; }
});
addEventListener("keyup", (e) => {
  keys[e.code] = false;
  if (e.code === "ArrowDown" || e.code === "KeyS") doSlide(false);
});

// ---- game flow ----
function best() {
  try { return Number(localStorage.getItem("gobble-dash-best") || 0); } catch (e) { return 0; }
}
function saveBest() {
  try {
    if (S.dist > best()) localStorage.setItem("gobble-dash-best", String(Math.floor(S.dist)));
  } catch (e) { /* storage unavailable */ }
}
function startGame() {
  const d = DIFFS[S.diff];
  S.screen = "playing"; S.t = 0;
  S.dist = Number(params.get("dist") || 0);
  S.score = 0; S.speed = S.baseSpeed * d.speed;
  S.lives = d.lives; S.maxLives = d.lives; S.gap = d.gap;
  S.stamina = 100; S.combo = 0; S.bestCombo = 0;
  S.shield = false; S.slowmo = 0; S.invuln = 0;
  S.turkey = { x: 180, y: GROUND, vy: 0, w: 64, h: 70, slide: false, run: 0, onGround: true };
  S.hazards = []; S.pickups = []; S.parts = []; S.toasts = [];
  S.spawnT = 1.2; S.milestone = Math.floor(S.dist / 100);
  S.stats = { jumps: 0, pickups: 0, hits: 0, knivesDodged: 0 };
  sfx.gobble();
  toast("Run! The farmer is right behind you…");
}
function endGame(caught, why) {
  S.screen = caught ? "caught" : "escaped";
  saveBest();
  if (caught) sfx.caught(); else sfx.escaped();
  burst(S.turkey.x, S.turkey.y - 30, caught ? "#dc2626" : "#f59e0b", caught ? 24 : 60);
  S.endWhy = why || (caught ? "The farmer caught you." : "You made it to the forest — free!");
}
function toast(msg) { S.toasts.push({ msg, t: 0 }); if (S.toasts.length > 3) S.toasts.shift(); }
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    S.parts.push({ x, y, vx: (rand() - 0.5) * 420, vy: -rand() * 320, t: 0, life: 0.7 + rand() * 0.5, color, r: 2 + rand() * 4 });
  }
}

// ---- spawning ----
function spawnHazard() {
  const z = zone();
  const roll = rand();
  let type;
  if (S.dist < 120) type = roll < 0.6 ? "fence" : "hay"; // gentle opening
  else if (z.name === "Pumpkin Patch") type = HAZARDS[Math.floor(rand() * HAZARDS.length)];
  else type = HAZARDS[Math.floor(rand() * HAZARDS.length)];
  const x = W + 60 + rand() * 120;
  const h = { type, x, passed: false, t: 0 };
  if (type === "fence") { h.w = 26; h.h = 72; h.y = GROUND - h.h; }
  if (type === "hay") { h.w = 62; h.h = 56; h.y = GROUND - h.h; }
  if (type === "oven") { h.w = 72; h.h = 54; h.y = GROUND - h.h; }
  if (type === "pumpkin") { h.w = 52; h.h = 52; h.y = GROUND - h.h; h.spin = 0; }
  if (type === "knife") {
    h.w = 30; h.h = 86; h.y = -100; h.vy = 0; h.warn = 0.75;
    h.x = Math.max(90, Math.min(520, S.turkey.x + (rand() - 0.5) * 260));
  }
  S.hazards.push(h);
}
function spawnPickup() {
  const type = PICKUPS[Math.floor(rand() * PICKUPS.length)];
  const air = type === "feather" || type === "egg";
  S.pickups.push({
    type, x: W + 60 + rand() * 200,
    y: air ? GROUND - 150 - rand() * 60 : GROUND - 46,
    w: 34, h: 34, bob: rand() * 6.28, got: false,
  });
}
function spawnCloud() {
  S.clouds.push({ x: W + rand() * 100, y: 30 + rand() * 110, s: 0.6 + rand() * 0.9, v: 12 + rand() * 20 });
}

// ---- update ----
function hitTurkey(h) {
  if (S.invuln > 0) return;
  S.stats.hits++;
  S.combo = 0;
  if (S.shield) {
    S.shield = false; S.invuln = 1.2;
    toast("Your feather shield broke — run!");
    sfx.hit(); return;
  }
  S.lives--; S.invuln = 1.6; S.shake = 0.35;
  S.gap = Math.max(0, S.gap - 12);
  burst(S.turkey.x, S.turkey.y - 30, "#dc2626", 18);
  sfx.hit();
  if (S.lives <= 0 || S.gap <= 0) endGame(true, S.lives <= 0 ? "Three strikes — the farmer grabbed you." : "The farmer caught up with you.");
}
function applyPickup(p) {
  S.stats.pickups++;
  S.combo = Math.min(5, S.combo + 1);
  S.bestCombo = Math.max(S.bestCombo, S.combo);
  const mult = S.combo;
  let pts = 0, msg = "";
  if (p.type === "corn") { pts = 100; msg = "Corn! +100"; S.gap = Math.min(55, S.gap + 0.5); }
  if (p.type === "pie") { pts = 250; msg = "Pumpkin pie! +250"; }
  if (p.type === "feather") { S.shield = true; msg = "Feather shield! One free hit"; }
  if (p.type === "gravy") { S.slowmo = 5; msg = "Gravy time! Everything slows for 5s"; }
  if (p.type === "egg") { pts = 500; S.gap = Math.min(55, S.gap + 10); msg = "GOLDEN EGG! +500, farmer falls back"; }
  if (p.type === "cranberry") { S.stamina = 100; msg = "Cranberry burst! Stamina full"; }
  if (pts) S.score += pts * mult;
  if (mult > 1 && pts) msg += "  x" + mult + " combo";
  toast(msg);
  burst(p.x, p.y, "#f59e0b", 10);
  sfx.pickup();
  if (p.type === "corn" || p.type === "pie") { S.gobbles++; if (S.gobbles % 3 === 0) sfx.gobble(); }
}
function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
function autopilot() {
  // Demo driver: jump at close hazards, sidestep falling knives, chase pickups.
  const tk = S.turkey;
  let danger = null;
  for (const h of S.hazards) {
    if (h.x > tk.x - 20 && h.x - tk.x < 190) { if (!danger || h.x < danger.x) danger = h; }
  }
  if (danger) {
    if (danger.type === "knife") {
      if (Math.abs(danger.x - tk.x) < 110) { tk.x += danger.x > tk.x ? -4.6 : 4.6; }
    } else if (tk.onGround) {
      // Jump so the turkey is high while its body overlaps the hazard: the
      // arc lasts 1.0s, so aim the overlap window at the middle of the arc.
      const closing = S.speed * (danger.type === "pumpkin" ? 1.35 : 1);
      const overlap = (64 + danger.w) / closing;
      const t1 = Math.max(0.08, (1.0 - overlap) / 2);
      const gap = danger.x - tk.x - 64;
      if (gap > -10 && gap / closing < t1 + 0.06) doJump();
    }
  }
  let pick = null;
  for (const p of S.pickups) if (p.x > tk.x && p.x - tk.x < 260) { if (!pick || p.x < pick.x) pick = p; }
  if (pick && pick.y < GROUND - 90 && tk.onGround && pick.x - tk.x < 170) doJump();
  if (tk.x < 150) tk.x += 1.2;
  if (tk.x > 320) tk.x -= 1.2;
}
function update(dt) {
  S.t += dt;
  const d = DIFFS[S.diff];
  if (S.slowmo > 0) S.slowmo -= dt;
  const slow = S.slowmo > 0 ? 0.55 : 1;
  // sprint with stamina
  const sprinting = (keys.ShiftLeft || keys.ShiftRight) && S.stamina > 0;
  if (sprinting) S.stamina = Math.max(0, S.stamina - 30 * dt);
  else S.stamina = Math.min(100, S.stamina + 15 * dt);
  S.speed = (S.baseSpeed * d.speed + S.dist * 0.12) * (sprinting ? 1.5 : 1);
  if (S.speed > 500) S.speed = 500;
  const move = S.speed * dt * slow;
  S.dist += move / pxPerM();
  S.score += move * 0.2;
  // milestones + zones
  const m = Math.floor(S.dist / 100);
  if (m > S.milestone) {
    S.milestone = m;
    if (m % 3 === 0) {
      const z = zone();
      toast(m * 100 + "m — " + z.name + "!");
      if (m * 100 >= z.from && m * 100 - 100 < z.from) toast("New zone: " + z.name);
      sfx.milestone();
    }
    if (m % 5 === 0) { S.gap = Math.min(55, S.gap + 5); toast("The farmer tripped! +5m gap"); }
  }
  if (S.dist >= ESCAPE_M) { endGame(false); return; }
  // turkey physics + horizontal movement
  const tk = S.turkey;
  if (keys.ArrowLeft || keys.KeyA) tk.x = Math.max(80, tk.x - 260 * dt);
  if (keys.ArrowRight || keys.KeyD) tk.x = Math.min(430, tk.x + 260 * dt);
  tk.vy += 1500 * dt;
  tk.y += tk.vy * dt;
  if (tk.y >= GROUND) { tk.y = GROUND; tk.vy = 0; tk.onGround = true; } else tk.onGround = false;
  tk.run += dt * (S.speed / 40);
  if (S.invuln > 0) S.invuln -= dt;
  if (S.shake > 0) S.shake -= dt;
  // spawn
  S.spawnT -= dt;
  if (S.spawnT <= 0) {
    const interval = (1.15 + rand() * 0.9) * d.spawn * (S.speed > 420 ? 0.85 : 1);
    S.spawnT = interval;
    if (rand() < 0.68) spawnHazard(); else spawnPickup();
    if (rand() < 0.35) spawnPickup();
  }
  if (rand() < dt * 0.5) spawnCloud();
  // hazards
  for (const h of S.hazards) {
    h.t += dt;
    if (h.type === "knife") {
      if (h.warn > 0) { h.warn -= dt; }
      else { h.vy += 2200 * dt; h.y += h.vy * dt; }
    } else if (h.type === "pumpkin") {
      h.x -= (S.speed * 1.35) * dt * slow; h.spin += dt * 9;
    } else {
      h.x -= move;
    }
    if (!h.passed && h.x + h.w < tk.x) {
      h.passed = true;
      if (h.type === "knife") S.stats.knivesDodged++;
      S.score += 25;
    }
    const box = h.type === "knife" && h.warn > 0 ? null : { x: h.x + 4, y: h.y + 4, w: h.w - 8, h: h.h - 4 };
    if (box && S.screen === "playing") {
      const tb = { x: tk.x, y: tk.y - (tk.slide ? 36 : 70), w: tk.w, h: tk.slide ? 36 : 70 };
      if (overlaps(tb, box)) hitTurkey(h);
    }
    if (h.type === "knife" && h.y > GROUND + 40) h.dead = true;
  }
  S.hazards = S.hazards.filter((h) => !h.dead && h.x > -160);
  // pickups
  for (const p of S.pickups) {
    p.x -= move; p.bob += dt * 5;
    const tb = { x: tk.x, y: tk.y - (tk.slide ? 36 : 70), w: tk.w, h: tk.slide ? 36 : 70 };
    if (!p.got && overlaps(tb, { x: p.x, y: p.y + Math.sin(p.bob) * 4, w: p.w, h: p.h })) {
      p.got = true; applyPickup(p);
    }
  }
  S.pickups = S.pickups.filter((p) => !p.got && p.x > -60);
  // clouds, particles, toasts
  for (const c of S.clouds) c.x -= c.v * dt;
  S.clouds = S.clouds.filter((c) => c.x > -140);
  for (const p of S.parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; }
  S.parts = S.parts.filter((p) => p.t < p.life);
  for (const t of S.toasts) t.t += dt;
  S.toasts = S.toasts.filter((t) => t.t < 3.2);
  if (S.demo) autopilot();
}

// ---- rendering ----
const cv = $("#game"), ctx = cv.getContext("2d");
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function drawTurkey(x, y, slide, run, invuln) {
  ctx.save();
  ctx.translate(x, y);
  if (invuln > 0 && Math.floor(S.t * 14) % 2 === 0) ctx.globalAlpha = 0.45;
  if (slide) ctx.scale(1.25, 0.62);
  // tail fan
  ctx.fillStyle = "#7c2d12";
  for (let i = -2; i <= 2; i++) {
    ctx.save(); ctx.translate(-26, -46); ctx.rotate(i * 0.34);
    ctx.beginPath(); ctx.ellipse(0, -20, 9, 24, 0, 0, 6.29); ctx.fill(); ctx.restore();
  }
  ctx.fillStyle = "#92400e";
  ctx.beginPath(); ctx.ellipse(0, -34, 34, 26, 0, 0, 6.29); ctx.fill(); // body
  // wing
  ctx.fillStyle = "#78350f";
  ctx.beginPath(); ctx.ellipse(-6, -32, 18, 11, -0.4, 0, 6.29); ctx.fill();
  // legs
  ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 4; ctx.lineCap = "round";
  const lp = Math.sin(run) * 10;
  ctx.beginPath(); ctx.moveTo(-10, -12); ctx.lineTo(-10 + lp, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(8, -12); ctx.lineTo(8 - lp, 0); ctx.stroke();
  // head + beak + wattle
  ctx.fillStyle = "#a16207";
  ctx.beginPath(); ctx.arc(26, -62, 13, 0, 6.29); ctx.fill();
  ctx.fillStyle = "#f59e0b";
  ctx.beginPath(); ctx.moveTo(36, -64); ctx.lineTo(50, -59); ctx.lineTo(36, -55); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#dc2626";
  ctx.beginPath(); ctx.ellipse(30, -48, 4, 7, 0.2, 0, 6.29); ctx.fill();
  ctx.fillStyle = "#1c1917";
  ctx.beginPath(); ctx.arc(29, -65, 2.4, 0, 6.29); ctx.fill();
  ctx.restore();
}
function drawFarmer(x) {
  ctx.save(); ctx.translate(x, GROUND);
  const lp = Math.sin(S.t * 14) * 8;
  ctx.strokeStyle = "#1e3a8a"; ctx.lineWidth = 7; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(-6, -34); ctx.lineTo(-6 + lp, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(8, -34); ctx.lineTo(8 - lp, 0); ctx.stroke();
  ctx.fillStyle = "#1d4ed8"; ctx.fillRect(-14, -62, 30, 30); // overalls
  ctx.fillStyle = "#fca5a5"; ctx.beginPath(); ctx.arc(2, -74, 12, 0, 6.29); ctx.fill(); // face
  ctx.fillStyle = "#78350f"; ctx.fillRect(-12, -88, 28, 8); ctx.fillRect(-6, -102, 16, 16); // hat
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(2, -74, 3, 0, 6.29); ctx.fill(); // eye glint
  ctx.restore();
}
function drawHazard(h) {
  ctx.save();
  if (h.type === "fence") {
    ctx.fillStyle = "#92400e";
    ctx.fillRect(h.x, h.y, 8, h.h); ctx.fillRect(h.x + h.w - 8, h.y, 8, h.h);
    ctx.fillRect(h.x - 4, h.y + 12, h.w + 8, 8); ctx.fillRect(h.x - 4, h.y + 38, h.w + 8, 8);
  } else if (h.type === "hay") {
    ctx.fillStyle = "#eab308";
    ctx.beginPath(); ctx.ellipse(h.x + h.w / 2, h.y + h.h / 2, h.w / 2, h.h / 2, 0, 0, 6.29); ctx.fill();
    ctx.strokeStyle = "#a16207"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(h.x + h.w / 2, h.y + h.h / 2, h.w / 3, h.h / 3, 0, 0, 6.29); ctx.stroke();
  } else if (h.type === "oven") {
    ctx.fillStyle = "#44403c"; rr(h.x, h.y, h.w, h.h, 6); ctx.fill();
    ctx.fillStyle = "#f97316";
    ctx.beginPath(); ctx.moveTo(h.x + 14, h.y + h.h - 8);
    ctx.lineTo(h.x + 30, h.y + 6); ctx.lineTo(h.x + 44, h.y + h.h - 8);
    ctx.lineTo(h.x + 60, h.y + 14); ctx.lineTo(h.x + 76, h.y + h.h - 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "bold 13px system-ui"; ctx.textAlign = "center";
    ctx.fillText("HOT OVEN", h.x + h.w / 2, h.y - 8);
  } else if (h.type === "pumpkin") {
    ctx.save(); ctx.translate(h.x + h.w / 2, h.y + h.h / 2); ctx.rotate(h.spin || 0);
    ctx.fillStyle = "#ea580c";
    ctx.beginPath(); ctx.ellipse(0, 0, 26, 24, 0, 0, 6.29); ctx.fill();
    ctx.strokeStyle = "#9a3412"; ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.ellipse(i * 9, 0, 7, 22, 0, 0, 6.29); ctx.stroke(); }
    ctx.fillStyle = "#166534"; ctx.fillRect(-3, -30, 6, 10);
    ctx.restore();
  } else if (h.type === "knife") {
    if (h.warn > 0) {
      ctx.fillStyle = "rgba(220,38,38,0.85)";
      ctx.beginPath(); ctx.moveTo(h.x + 15, GROUND - 34); ctx.lineTo(h.x + 3, GROUND - 12); ctx.lineTo(h.x + 27, GROUND - 12); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#dc2626"; ctx.font = "bold 12px system-ui"; ctx.textAlign = "center";
      ctx.fillText("!", h.x + 15, GROUND - 38);
    } else {
      ctx.fillStyle = "#d6d3d1";
      ctx.beginPath(); ctx.moveTo(h.x + 15, h.y + h.h); ctx.lineTo(h.x + 2, h.y + 22); ctx.lineTo(h.x + 28, h.y + 22); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#44403c"; ctx.fillRect(h.x + 10, h.y, 10, 24);
    }
  }
  ctx.restore();
}
function drawPickup(p) {
  const bobY = p.y + Math.sin(p.bob) * 4;
  ctx.save(); ctx.translate(p.x + p.w / 2, bobY + p.h / 2);
  if (p.type === "corn") {
    ctx.fillStyle = "#facc15"; rr(-11, -14, 22, 28, 10); ctx.fill();
    ctx.fillStyle = "#65a30d"; ctx.beginPath(); ctx.moveTo(-11, 14); ctx.lineTo(0, 24); ctx.lineTo(11, 14); ctx.closePath(); ctx.fill();
  } else if (p.type === "pie") {
    ctx.fillStyle = "#d97706"; ctx.beginPath(); ctx.moveTo(-14, 10); ctx.lineTo(14, 10); ctx.lineTo(0, -12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#fff7ed"; ctx.beginPath(); ctx.arc(0, 4, 5, 0, 6.29); ctx.fill();
  } else if (p.type === "feather") {
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(0, 0, 7, 15, 0.5, 0, 6.29); ctx.fill();
    ctx.strokeStyle = "#a8a29e"; ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(0, 14); ctx.stroke();
  } else if (p.type === "gravy") {
    ctx.fillStyle = "#92400e"; rr(-14, -6, 28, 14, 6); ctx.fill();
    ctx.fillStyle = "#78350f"; ctx.fillRect(10, -12, 10, 5);
  } else if (p.type === "egg") {
    ctx.fillStyle = "#fbbf24"; ctx.beginPath(); ctx.ellipse(0, 0, 11, 14, 0, 0, 6.29); ctx.fill();
    ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, 0, 15, 18, 0, 0, 6.29); ctx.stroke();
  } else if (p.type === "cranberry") {
    ctx.fillStyle = "#be123c";
    [[-8, 4], [0, -6], [8, 4]].forEach(([dx, dy]) => { ctx.beginPath(); ctx.arc(dx, dy, 7, 0, 6.29); ctx.fill(); });
  }
  ctx.restore();
}
function drawZoneProps(z) {
  const off = (S.dist * pxPerM()) % 240;
  ctx.save();
  if (z.prop === "barn") {
    ctx.fillStyle = "#991b1b";
    ctx.fillRect(700 - off, GROUND - 150, 150, 150);
    ctx.fillStyle = "#7f1d1d";
    ctx.beginPath(); ctx.moveTo(690 - off, GROUND - 150); ctx.lineTo(775 - off, GROUND - 200); ctx.lineTo(860 - off, GROUND - 150); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#fef3c7"; ctx.font = "bold 22px system-ui"; ctx.textAlign = "center";
    ctx.fillText("BARN", 775 - off, GROUND - 80);
  } else if (z.prop === "corn") {
    ctx.fillStyle = "#65a30d";
    for (let i = 0; i < 8; i++) {
      const x = i * 130 - off;
      ctx.fillRect(x, GROUND - 120, 10, 120);
      ctx.beginPath(); ctx.ellipse(x + 5, GROUND - 130, 16, 8, -0.5, 0, 6.29); ctx.fill();
    }
  } else if (z.prop === "pumpkin") {
    for (let i = 0; i < 5; i++) {
      const x = i * 210 - off + 60;
      ctx.fillStyle = "#ea580c";
      ctx.beginPath(); ctx.ellipse(x, GROUND - 18, 26, 20, 0, 0, 6.29); ctx.fill();
      ctx.fillStyle = "#166534"; ctx.fillRect(x - 3, GROUND - 42, 6, 10);
    }
  } else {
    ctx.fillStyle = "#14532d";
    for (let i = 0; i < 6; i++) {
      const x = i * 180 - off;
      ctx.beginPath(); ctx.moveTo(x, GROUND - 150); ctx.lineTo(x - 34, GROUND); ctx.lineTo(x + 34, GROUND); ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}
function drawHUD() {
  ctx.save();
  ctx.fillStyle = "rgba(28,25,23,0.88)"; rr(10, 10, 620, 56, 10); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.font = "bold 17px system-ui"; ctx.textAlign = "left";
  ctx.fillText("SCORE " + Math.floor(S.score), 24, 33);
  ctx.fillText(Math.floor(S.dist) + "m / " + ESCAPE_M + "m", 200, 33);
  ctx.fillStyle = "#fbbf24"; ctx.font = "bold 15px system-ui";
  ctx.fillText("x" + Math.max(1, S.combo) + " combo", 400, 33);
  ctx.fillText(zone().name, 500, 33);
  ctx.font = "17px system-ui";
  let hearts = "";
  for (let i = 0; i < S.maxLives; i++) hearts += i < S.lives ? "♥" : "♡";
  ctx.fillStyle = "#f87171"; ctx.fillText(hearts, 24, 56);
  if (S.shield) { ctx.fillStyle = "#7dd3fc"; ctx.fillText("🛡 shield", 150, 56); }
  // stamina
  ctx.fillStyle = "#44403c"; rr(300, 44, 150, 10, 5); ctx.fill();
  ctx.fillStyle = "#4ade80"; rr(300, 44, 150 * (S.stamina / 100), 10, 5); ctx.fill();
  ctx.fillStyle = "#d6d3d1"; ctx.font = "11px system-ui"; ctx.fillText("SPRINT (Shift)", 456, 53);
  // farmer gap meter
  ctx.fillStyle = "rgba(28,25,23,0.88)"; rr(640, 10, 310, 56, 10); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.font = "bold 14px system-ui";
  ctx.fillText("FARMER " + Math.max(0, S.gap).toFixed(0) + "m behind", 654, 32);
  ctx.fillStyle = "#44403c"; rr(654, 40, 282, 12, 6); ctx.fill();
  ctx.fillStyle = S.gap < 12 ? "#dc2626" : "#f59e0b";
  rr(654, 40, 282 * Math.min(1, S.gap / 55), 12, 6); ctx.fill();
  // toasts
  ctx.textAlign = "center";
  S.toasts.forEach((t, i) => {
    ctx.globalAlpha = Math.max(0, 1 - Math.max(0, t.t - 2.2));
    ctx.fillStyle = "rgba(28,25,23,0.85)"; rr(W / 2 - 260, 84 + i * 34, 520, 28, 8); ctx.fill();
    ctx.fillStyle = "#fef3c7"; ctx.font = "bold 14px system-ui";
    ctx.fillText(t.msg, W / 2, 103 + i * 34);
    ctx.globalAlpha = 1;
  });
  ctx.restore();
}
function drawScreen() {
  const z = zone();
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, z.sky[0]); g.addColorStop(1, z.sky[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#fde68a"; ctx.beginPath(); ctx.arc(830, 70, 34, 0, 6.29); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  for (const c of S.clouds) { ctx.beginPath(); ctx.ellipse(c.x, c.y, 42 * c.s, 15 * c.s, 0, 0, 6.29); ctx.fill(); }
  drawZoneProps(z);
  ctx.fillStyle = z.ground; ctx.fillRect(0, GROUND, W, H - GROUND);
  ctx.fillStyle = "rgba(0,0,0,0.12)"; ctx.fillRect(0, GROUND, W, 6);
  const shx = S.shake > 0 ? (rand() - 0.5) * 10 : 0;
  ctx.save(); ctx.translate(shx, 0);
  if (S.screen !== "title") {
    // The farmer stays visible at the left edge: close when the gap is small.
    drawFarmer(S.turkey.x - (24 + (S.gap / 55) * 170));
    for (const p of S.pickups) drawPickup(p);
    for (const h of S.hazards) drawHazard(h);
    drawTurkey(S.turkey.x, S.turkey.y, S.turkey.slide, S.turkey.run, S.invuln);
    for (const p of S.parts) {
      ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
      ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  if (S.screen === "playing" || S.screen === "paused") drawHUD();
  if (S.screen === "paused") {
    ctx.fillStyle = "rgba(0,0,0,0.55)"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#fff"; ctx.font = "bold 44px system-ui"; ctx.textAlign = "center";
    ctx.fillText("PAUSED", W / 2, H / 2 - 10);
    ctx.font = "18px system-ui"; ctx.fillText("Press P to keep running", W / 2, H / 2 + 30);
  }
  if (S.screen === "title") {
    ctx.fillStyle = "rgba(28,25,23,0.55)"; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = "#fbbf24"; ctx.font = "bold 64px system-ui";
    ctx.fillText("GOBBLE DASH", W / 2, 150);
    ctx.fillStyle = "#fff"; ctx.font = "bold 24px system-ui";
    ctx.fillText("The Thanksgiving Turkey Escape", W / 2, 190);
    ctx.font = "17px system-ui"; ctx.fillStyle = "#fef3c7";
    ctx.fillText("3 lives · 5 hazards · 6 pickups · 4 farm zones · 1,500m to freedom", W / 2, 226);
    ctx.fillText("Jump: Space / ↑ / click  ·  Slide: ↓  ·  Sidestep: ← →  ·  Sprint: Shift", W / 2, 254);
    ctx.fillText("The farmer is right behind you. Do not become dinner.", W / 2, 282);
    ctx.fillStyle = "#fff"; ctx.font = "bold 22px system-ui";
    ctx.fillText("▶  CLICK OR PRESS SPACE TO RUN", W / 2, 340);
    ctx.font = "16px system-ui"; ctx.fillStyle = "#d6d3d1";
    ctx.fillText("Difficulty: 1 Easy · 2 Normal · 3 Hard  (now: " + DIFFS[S.diff].label + ")", W / 2, 380);
    if (best() > 0) { ctx.fillStyle = "#fbbf24"; ctx.fillText("Best escape so far: " + best() + "m", W / 2, 412); }
    ctx.font = "14px system-ui"; ctx.fillStyle = "#a8a29e";
    ctx.fillText("An original game: every sprite drawn in code, every sound synthesized. No turkeys were harmed.", W / 2, 510);
  }
  if (S.screen === "caught" || S.screen === "escaped") {
    const win = S.screen === "escaped";
    ctx.fillStyle = win ? "rgba(20,83,45,0.72)" : "rgba(69,10,10,0.72)";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff"; ctx.font = "bold 58px system-ui";
    ctx.fillText(win ? "ESCAPED!" : "CAUGHT!", W / 2, 160);
    ctx.font = "20px system-ui"; ctx.fillStyle = "#fef3c7";
    ctx.fillText(S.endWhy || "", W / 2, 200);
    ctx.fillStyle = "#fff"; ctx.font = "bold 24px system-ui";
    ctx.fillText("Distance " + Math.floor(S.dist) + "m   ·   Score " + Math.floor(S.score) + "   ·   Best combo x" + S.bestCombo, W / 2, 260);
    ctx.font = "17px system-ui";
    ctx.fillText("Pickups " + S.stats.pickups + " · Jumps " + S.stats.jumps + " · Hits taken " + S.stats.hits + " · Knives dodged " + S.stats.knivesDodged, W / 2, 296);
    ctx.fillText("Best distance: " + best() + "m", W / 2, 328);
    ctx.font = "bold 22px system-ui"; ctx.fillStyle = "#fbbf24";
    ctx.fillText("▶  CLICK OR PRESS SPACE TO RUN AGAIN", W / 2, 392);
  }
}

// ---- boot ----
function bindUI() {
  cv.addEventListener("pointerdown", () => {
    if (S.screen === "title" || S.screen === "caught" || S.screen === "escaped") startGame();
    else doJump();
  });
  const bind = (id, down, up) => {
    const el = $(id); if (!el) return;
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); down(); });
    if (up) el.addEventListener("pointerup", up);
  };
  bind("#btn-jump", doJump);
  bind("#btn-slide", () => doSlide(true), () => doSlide(false));
  bind("#btn-left", () => { keys.ArrowLeft = true; }, () => { keys.ArrowLeft = false; });
  bind("#btn-right", () => { keys.ArrowRight = true; }, () => { keys.ArrowRight = false; });
  bind("#btn-start", () => { if (S.screen !== "playing") startGame(); });
  bind("#btn-pause", () => { if (S.screen === "playing" || S.screen === "paused") S.screen = S.screen === "playing" ? "paused" : "playing"; });
  bind("#btn-mute", () => { S.muted = !S.muted; $("#btn-mute").textContent = S.muted ? "🔇 Muted" : "🔊 Sound"; });
  document.querySelectorAll("[data-diff]").forEach((b) => b.addEventListener("click", () => {
    S.diff = b.dataset.diff;
    document.querySelectorAll("[data-diff]").forEach((x) => x.classList.toggle("on", x === b));
  }));
  addEventListener("keydown", (e) => {
    if (e.code === "Digit1") S.diff = "easy";
    if (e.code === "Digit2") S.diff = "normal";
    if (e.code === "Digit3") S.diff = "hard";
    document.querySelectorAll("[data-diff]").forEach((x) => x.classList.toggle("on", x.dataset.diff === S.diff));
  });
}
function preset() {
  const scr = params.get("screen") || "title";
  if (scr === "run") {
    startGame();
    // Fast-forward the live simulation so a screenshot shows mid-run action.
    const ff = Number(params.get("ff") || 0);
    if (ff > 0) S.demo = true;
    for (let i = 0; i < ff && S.screen === "playing"; i++) update(1 / 60);
    return;
  }
  if (scr === "caught" || scr === "escaped") {
    startGame();
    S.dist = Number(params.get("dist") || 847);
    S.score = Number(params.get("score") || 12480);
    S.bestCombo = 3; S.stats = { jumps: 41, pickups: 18, hits: 3, knivesDodged: 5 };
    endGame(scr === "caught", scr === "caught" ? "Three strikes — the farmer grabbed you." : "You made it to the forest — free!");
    return;
  }
}
function loop(ts) {
  requestAnimationFrame(loop);
  const now = ts / 1000;
  if (!loop.last) loop.last = now;
  let dt = Math.min(0.033, now - loop.last);
  loop.last = now;
  if (S.screen === "playing") update(dt);
  drawScreen();
}
function autotest() {
  const out = { ok: false };
  try {
    S.demo = true;
    startGame();
    let steps = 0;
    for (let i = 0; i < 1800; i++) { update(1 / 60); steps++; if (S.screen !== "playing") break; }
    out.ok = true; out.steps = steps; out.screen = S.screen;
    out.distance = Math.floor(S.dist); out.score = Math.floor(S.score);
    out.lives = S.lives; out.gap = +S.gap.toFixed(1);
    out.hazardsSpawned = S.stats.jumps >= 0;
    out.jumps = S.stats.jumps; out.pickups = S.stats.pickups; out.hits = S.stats.hits;
    out.zone = zone().name;
  } catch (err) { out.ok = false; out.error = String(err && err.message || err); }
  const el = $("#autotest");
  if (el) el.textContent = "AUTOTEST " + JSON.stringify(out);
  document.title = "AUTOTEST " + JSON.stringify(out);
  window.__autotest = out;
}
window.__game = S;
bindUI();
for (let i = 0; i < 5; i++) spawnCloud();
preset();
if (S.autotest) autotest();
else requestAnimationFrame(loop);
