/* =========================================================
   BLUE MOUNTAINS BUSHLAND — Generative Landscape
   Interactive Media · Assignment 2
   ---------------------------------------------------------
   Concept: the climate shapes the forest by day, and decides
   whether it glows by night.

   A 2.5D side-scrolling eucalypt forest in the Blue Mountains.
   Every forest grows from a seed. Humidity and rain set the soil
   moisture, which drives plant health; the time of day drives
   the sky and the animals. At night, ghost fungi glow — but only
   when the ground is damp enough.

   Controls
     Sliders        humidity, rainfall, time of day
     Drag / ← →     explore the forest
     N              grow a new forest (new seed)
     T              pause / resume the day-night cycle
     Click once to enable sound
   ========================================================= */

// ---------------------------------------------------------
// CONFIG — the rules of the ecosystem, gathered in one place
// ---------------------------------------------------------
const CONFIG = {
  worldWidth: 4000,          // px; about 3–4 screens wide
  dayLengthSeconds: 120,     // one full day-night cycle
  startHour: 10,
  heavyRain: 60,             // rain (0–100) above which animals shelter
  frogHumidity: [65, 55],    // humidity frogs need: [day, night]
  frogMoisture: [0.6, 0.5],  // soil moisture frogs need: [day, night]
  fungiMoisture: [0.3, 0.6], // ghost fungi appear / reach full glow at these soil moistures
  wombatSleep: [8.5, 17.5],  // hours wombats spend asleep in the burrow
  treeGap: [70, 150],        // px between gum trees: [in a dense grove, in an open clearing]
  treeScale: [0.6, 1.15],    // tree size range (smaller trees fill the gaps between big ones)
  nearTreeGap: [380, 700],   // px between the bigger gums standing on the near meadow
  nearTreeScale: [1.15, 1.45],
  nearTreeDepth: [70, 150],  // how far down the meadow (towards the viewer) they stand
  leavesPerClump: [32, 42],  // canopy density
  joeyChance: 0.2,           // share of forests with a joey (rare feature)
  // how many animals each forest gets ([min, max]); kangaroos come in several mobs
  counts: { kangarooMobs: [2, 4], kangarooPerMob: [3, 6], wombat: [3, 6], koala: [4, 8], glider: [4, 8] },
  puddles: 10,               // each puddle has one frog living by it
};

const WORLD_W = CONFIG.worldWidth;

const SPECIES = {
  kangaroo: { speed: 2.4, range: 500, head: 92 },
  wombat:   { speed: 0.9, range: 350, head: 40 },
  koala:    { speed: 0,   range: 0,   head: 66 },
  frog:     { speed: 1.5, range: 60,  head: 24 },
  glider:   { speed: 3.2, range: 0,   head: 26 },
};

const BARK = {
  ghost:    [[236, 232, 222], [200, 194, 182]],
  scribbly: [[226, 216, 192], [190, 178, 150]],
  stringy:  [[140, 110, 84],  [105, 80, 60]],
};

// world
let seed, camX = 0, camVel = 0, dragging = false;
let trees = [], nearTrees = [], bgLayers = [], fgPlants = [], flowers = [], puddles = [], clouds = [], litter = [], specks = [], fungi = [];
let animals = [], drops = [], messages = [], bubbleQueue = [];
let burrows = [], sistersX;
// climate and time
let env = { humidity: 55, rain: 0 };
let moisture = 0.6, health = 0.85;
let timeOfDay = CONFIG.startHour, prevTime = CONFIG.startHour, dayCycle = true;
let sky = { sunE: 1, daylight: 1, night: 0, twilight: 0 };
let prevFlags = null;
// drawing
let ui = {};
let skyG, skyTop, skyBot, stars = [], milky = { dust: [], glow: [] };
let leafBack, leafFront, grassCol, groundCol, leafTones = [], grassTones = [];

// ---------------------------------------------------------
// SETUP & MAIN LOOP
// ---------------------------------------------------------
function setup() {
  createCanvas(windowWidth, windowHeight);
  textFont('Nunito');
  ensureSkyLayer();
  buildUI();
  generateWorld();
}

function draw() {
  updateTime();
  updateEnvironment();
  updateCamera();
  computePalette();
  computeSky();
  if (frameCount % 6 === 0) Sfx.update();
  for (const a of animals) a.update();

  // 1. The landscape is drawn onto a cleared canvas, back to front (parallax layers)
  clear();
  drawRidges();
  drawMist(0.6, 1);
  drawMidForest(bgLayers[0]);
  drawMist(0.66, 0.55);
  drawMidForest(bgLayers[1]);
  drawMist(0.72, 0.35);

  push();
  translate(-camX, 0);
  drawGround();
  drawPuddles();
  drawBurrows();
  for (const t of trees) if (onScreen(t.x, 260)) t.draw();
  drawFungi();
  drawGrass();
  drawFlowers();
  for (const a of animals) a.draw();
  for (const t of nearTrees) if (onScreen(t.x, 300)) t.draw(); // near row, in front of the animals
  pop();
  drawForeground();

  // 2. Night darkens only the landscape; the sky (stars, moon) is then slid in behind it
  drawNightTint();
  ensureSkyLayer();
  paintSky(skyG);
  drawingContext.globalCompositeOperation = 'destination-over';
  image(skyG, 0, 0, width, height);
  drawingContext.globalCompositeOperation = 'source-over';

  // 3. Glowing things sit on top of the darkness, then weather and interface
  drawGlows();
  drawBubbles();
  drawRain();
  drawHUD();
  drawMessages();
  drawHint();
}

// ---------------------------------------------------------
// WORLD GENERATION (seeded: the same seed grows the same forest)
// ---------------------------------------------------------
function generateWorld(s) {
  seed = s ?? Math.floor(Math.random() * 100000);
  randomSeed(seed);
  noiseSeed(seed);
  trees = []; fgPlants = []; flowers = []; puddles = []; clouds = [];
  litter = []; specks = []; fungi = []; animals = [];
  const pick = ([lo, hi]) => floor(random(lo, hi));

  // Macro-scale: Perlin noise sets the gap between trees, giving dense groves and open clearings
    let x = random(-40, 60);              // start at (or just past) the left edge
  while (x < WORLD_W + 80) {            // keep planting past the right edge 
    trees.push(new GumTree(x, random(CONFIG.treeScale[0], CONFIG.treeScale[1])));
    x += map(noise(x * 0.0012, 99), 0, 1, CONFIG.treeGap[1], CONFIG.treeGap[0]) + random(-30, 30);
  }

  // A sparse row of bigger gums on the near meadow, standing in front of the animals
  nearTrees = [];
  for (let nx = random(-40, 200); nx < WORLD_W + 80; nx += random(CONFIG.nearTreeGap[0], CONFIG.nearTreeGap[1])) {
    const t = new GumTree(nx, random(CONFIG.nearTreeScale[0], CONFIG.nearTreeScale[1]));
    t.depth = random(CONFIG.nearTreeDepth[0], CONFIG.nearTreeDepth[1]);
    nearTrees.push(t);
  }

  // Two mid-ground forest layers (far + near) for deeper motion parallax
  bgLayers = [makeBgLayer(0, 0.42, 16, 40, 55, 105), makeBgLayer(1, 0.62, 26, 60, 85, 160)];

  // Foreground (parallax 1.4): tree ferns and lomandra tussocks
  const fgSpan = (WORLD_W - width) * 1.4 + width + 300;
  for (let fx = random(0, 120); fx < fgSpan; fx += random(110, 230)) {
    if (random() < 0.45) fgPlants.push({ kind: 'fern', x: fx, h: random(40, 140), len: random(90, 140), fronds: floor(random(9, 13)), tw: random(9, 13) });
    else fgPlants.push({ kind: 'tussock', x: fx, blades: floor(random(18, 30)), len: random(45, 105), seed: random(1000) });
  }

  // Micro-scale: soil specks, leaf litter and wildflowers
  for (let i = 0; i < 900; i++) specks.push({ x: random(WORLD_W), d: random(10, 260), w: random(2.5, 8), tone: floor(random(3)) });
  for (let i = 0; i < 70; i++) litter.push({ x: random(WORLD_W), kind: random(['rock', 'stick', 'stick']), w: random(8, 22), a: random(-0.4, 0.4) });
  for (let i = 0; i < 45; i++) {
    const dots = [];
    for (let k = 0; k < 7; k++) dots.push({ x: random(-7, 7), y: random(-7, 5) });
    flowers.push({ x: random(60, WORLD_W - 60), kind: random(['wattle', 'wattle', 'waratah', 'flannel']), h: random(22, 38), s: random(0.85, 1.2), dots });
  }

  // Ghost fungi grow at the base of trees and on fallen wood
  for (const t of trees) if (random() < 0.6) fungi.push(makeFungus(t.x + random(-1, 1) * 14 * t.s));
  for (const l of litter) if (l.kind === 'stick' && random() < 0.3) fungi.push(makeFungus(l.x));

  for (let i = 0; i < CONFIG.puddles; i++) puddles.push({ x: random(200, WORLD_W - 200), w: random(60, 120) });
  for (let i = 0; i < 14; i++) {
    const puffs = [];
    for (let k = 0; k < 5; k++) puffs.push({ x: map(k, 0, 4, -50, 50) + random(-8, 8), y: random(-14, 6), r: random(22, 36) });
    clouds.push({ x: random(3000), y: random(height * 0.04, height * 0.3), s: random(0.8, 1.8), puffs });
  }
  sistersX = random(200, (WORLD_W - width) * 0.28 + width - 200);

  // --- Animals ---
  for (const p of puddles) animals.push(new Animal('frog', p.x + random(-30, 30)));
  // kangaroo mobs spread across the forest; each mob shares one home range
  const mobs = [];
  const nMobs = pick(CONFIG.counts.kangarooMobs);
  for (let m = 0; m < nMobs; m++) {
    const mob = map(m + random(0.2, 0.8), 0, nMobs, 300, WORLD_W - 300);
    mobs.push(mob);
    for (let i = 0; i < pick(CONFIG.counts.kangarooPerMob); i++) {
      const r = new Animal('kangaroo', mob + random(-200, 200));
      r.home = mob;
      animals.push(r);
    }
  }
  const rare = random() < CONFIG.joeyChance;
  if (rare) animals.find((a) => a.type === 'kangaroo').joey = true;
  // every wombat digs its own burrow somewhere in the forest
  burrows = [];
  for (let i = 0; i < pick(CONFIG.counts.wombat); i++) {
    const b = random(WORLD_W * 0.05, WORLD_W * 0.95);
    burrows.push(b);
    const w = new Animal('wombat', b + random(-120, 120));
    w.home = w.burrow = b;
    animals.push(w);
  }
  const mob = mobs[0];
  const treePool = shuffle(trees.slice());
  const nKoala = pick(CONFIG.counts.koala), nGlider = pick(CONFIG.counts.glider);
  for (let i = 0; i < nKoala; i++) animals.push(new Animal('koala', 0, treePool[i]));
  for (let i = 0; i < nGlider; i++) {
    const t = treePool[(nKoala + i) % treePool.length];
    t.hollowY = -t.h * 0.3; // the glider sleeps in a hollow of this tree by day
    animals.push(new Animal('glider', 0, t));
  }

  camX = constrain(mob - width / 2, 0, WORLD_W - width);
  messages = [];
  notify('🌏 A new forest has grown');
  if (rare) notify('✨ Rare sighting: a mother kangaroo is carrying a joey!');
}

function makeFungus(x) {
  const caps = [];
  const n = floor(random(3, 7));
  for (let i = 0; i < n; i++) caps.push({ dx: random(-12, 12), dy: random(-12, 0), w: random(8, 16), a: random(-0.35, 0.35) });
  caps.sort((p, q) => p.dy - q.dy);
  return { x, caps, phase: random(TWO_PI) };
}

// ---------------------------------------------------------
// TIME OF DAY
// ---------------------------------------------------------
function updateTime() {
  if (dayCycle) timeOfDay = (timeOfDay + 24 / (CONFIG.dayLengthSeconds * 60)) % 24;
  const e = sin(((timeOfDay - 6) / 12) * PI); // sun elevation: 0 at 6:00 and 18:00, 1 at noon
  sky.sunE = e;
  sky.daylight = constrain(map(e, -0.12, 0.3, 0, 1), 0, 1);
  sky.night = 1 - sky.daylight;
  sky.twilight = constrain(1 - abs(e) / 0.28, 0, 1); // strongest when the sun is on the horizon
  if (dayCycle && frameCount % 10 === 0) {
    ui.time.s.value(timeOfDay);
    ui.time.v.html(timeLabel(timeOfDay));
  }
}

function phaseName(t) { return t < 5 || t >= 20 ? 'Night' : t < 7 ? 'Dawn' : t < 17.5 ? 'Day' : 'Dusk'; }

function timeLabel(t) {
  const h = floor(t), m = floor((t - h) * 60);
  return `${nf(h, 2)}:${nf(m, 2)} · ${phaseName(t)}`;
}

function toggleCycle() {
  dayCycle = !dayCycle;
  ui.cycleBtn.html(dayCycle ? '🌗 Day cycle: on' : '⏸️ Day cycle: off');
}

// ---------------------------------------------------------
// CLIMATE MODEL: humidity + rain → soil moisture → plant health
// ---------------------------------------------------------
function updateEnvironment() {
  // ease toward the sliders so weather "rolls in" instead of snapping
  env.humidity = lerp(env.humidity, ui.humidity.s.value(), 0.04);
  env.rain = lerp(env.rain, ui.rain.s.value(), 0.03);

  const wet = env.rain / 100, hum = env.humidity / 100;
  const targetMoist = constrain(0.42 + wet * 1.0 + (hum - 0.5) * 0.9, 0, 1);
  moisture = lerp(moisture, targetMoist, targetMoist > moisture ? 0.004 + wet * 0.01 : 0.003);
  health = lerp(health, constrain(map(moisture, 0.1, 0.5, 0, 1), 0, 1), 0.004);
  checkEvents();
}

// short messages when the ecosystem crosses a threshold
function checkEvents() {
  const f = {
    storm: env.rain > CONFIG.heavyRain,
    night: sky.night > 0.6,
    frogs: frogsActive(),
    drought: health < 0.35,
  };
  if (prevFlags) {
    if (f.storm && !prevFlags.storm) notify('🌧️ Heavy rain — wombats head home, kangaroos shelter under the gums');
    if (!f.storm && prevFlags.storm) notify('🌤️ The rain eases — animals come back out');
    if (f.frogs && !prevFlags.frogs) notify('🐸 Damp and humid — frogs emerge around the puddles');
    if (f.drought && !prevFlags.drought) notify('🍂 Dry spell — grass browns and the gum canopy thins');
    if (!f.drought && prevFlags.drought) notify('🌱 The bush is recovering');
    if (f.night && !prevFlags.night) {
      notify(fungiBloom() > 0.3
        ? '🌙 Night falls — ghost fungi glow on the damp forest floor'
        : '🌙 Night falls — too dry tonight for the ghost fungi to glow');
    }
    if (!f.night && prevFlags.night) notify('☀️ Morning — koalas settle in to sleep, gliders return to their hollows');
  }
  // the moment wombats wake (only when the clock moves forward, not on a slider jump)
  const dt = timeOfDay - prevTime;
  if (dt > 0 && dt < 1 && prevTime < CONFIG.wombatSleep[1] && timeOfDay >= CONFIG.wombatSleep[1]) {
    notify('🌇 Evening — wombats leave their burrows to graze');
  }
  prevTime = timeOfDay;
  prevFlags = f;
}

function frogsActive() {
  const n = sky.night > 0.5 ? 1 : 0; // frogs come out more readily at night
  return env.humidity > CONFIG.frogHumidity[n] && moisture > CONFIG.frogMoisture[n];
}
// ghost fungi fruit on damp ground: no moisture, no glow
function fungiBloom() { return constrain(map(moisture, CONFIG.fungiMoisture[0], CONFIG.fungiMoisture[1], 0, 1), 0, 1); }
function windStrength() { return 0.25 + (env.rain / 100) * 1.1 + max(0, 50 - env.humidity) / 100 * 0.4; }
function cloudCover() { return constrain((env.rain / 100) * 0.9 + max(0, env.humidity - 50) / 100 * 0.5, 0, 1); }
function hazeAmount() { return 0.3 + (env.humidity / 100) * 0.5; }
function temperature() { return 10 + max(0, sky.sunE) * 14 - env.rain * 0.06 + (env.humidity - 50) * 0.03; }

// plant colours follow plant health (green ↔ dry yellow)
function computePalette() {
  leafFront = lerpColor(color(170, 152, 86), color(104, 146, 108), health);
  leafBack = lerpColor(color(138, 118, 64), color(66, 104, 82), health);
  grassCol = lerpColor(color(198, 172, 100), color(100, 150, 68), health);
  groundCol = lerpColor(color(196, 170, 114), color(116, 158, 80), health);
  // 4 canopy tones, dark (inside/shadow) → light (sun-facing), drawn back to front
  leafTones = [
    lerpColor(leafBack, color(18, 32, 28), 0.3),
    leafBack,
    lerpColor(leafBack, leafFront, 0.6),
    lerpColor(leafFront, color(232, 236, 200), 0.25),
  ].map((c) => cssColor(c));
  grassTones = [
    lerpColor(grassCol, color(20, 40, 20), 0.3),
    grassCol,
    lerpColor(grassCol, color(230, 232, 170), 0.22),
  ].map((c) => cssColor(c));
}

// ---------------------------------------------------------
// HELPERS: terrain, colour, trees
// ---------------------------------------------------------
function groundY(x) { return height * 0.76 + (noise(x * 0.0016, 50) - 0.5) * 110; }
function midY(wx, k) { return height * (k === 0 ? 0.64 : 0.7) + (noise(wx * 0.003, 200 + k * 50) - 0.5) * 70; }
function fgY(fx) { return height - 34 + (noise(fx * 0.004, 400) - 0.5) * 44; }

// cheap deterministic pseudo-random in [0,1): details like grass blades stay the same every frame
function hash(a, b) { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); }

// far ridge = soft hills; near ridge = sandstone escarpment (flat tops, steep cliffs)
function ridgeY(wx, k) {
  if (k === 0) return height * 0.5 - noise(wx * 0.0018, 10) * height * 0.18;
  // sandstone escarpment: flattened plateau tops with steep cliffs
  let n = noise(wx * 0.0025, 20);
  n = constrain((n - 0.35) * 2.6, 0, 1);
  n = n * n * (3 - 2 * n);
  return height * 0.6 - n * height * 0.14 - noise(wx * 0.02, 30) * 6;
}

// CSS colour string that works in both p5 1.x and 2.x
function cssColor(c) { return `rgba(${red(c)}, ${green(c)}, ${blue(c)}, ${alpha(c) / 255})`; }

// smooth closed shape through points (Catmull-Rom); plain vertex() works in p5 1.x and 2.x
function smoothShape(pts, steps = 8) {
  beginShape();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let k = 0; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      const x = 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y = 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      vertex(x, y);
    }
  }
  endShape(CLOSE);
}

function onScreen(x, m) { return x > camX - m && x < camX + width + m; }

function nearestTree(x) {
  let best = trees[0];
  for (const t of trees) if (abs(t.x - x) < abs(best.x - x)) best = t;
  return best;
}

// a point on a tree (offset from its base) as world x + height above the ground there
function treePoint(tree, ox, oy) {
  const x = tree.x + ox;
  return { x, lift: groundY(x) - (groundY(tree.x) + oy) };
}

// trees and anything sitting in them sway with the wind
function swayOffset(tree, y) {
  return sin(frameCount * 0.025 + tree.x * 0.01) * windStrength() * (-y / tree.h) * 10;
}

// ---------------------------------------------------------
// SKY — painted into its own layer each frame, then placed behind the landscape
// ---------------------------------------------------------
function ensureSkyLayer() {
  const w = max(1, width), h = max(1, height);
  if (skyG && skyG.width === w && skyG.height === h) return;
  if (skyG) skyG.remove();
  skyG = createGraphics(w, h);
  makeStars();
}

// stars and the Milky Way live in screen space (they barely move with the camera)
function makeStars() {
  const R = (a, b) => a + Math.random() * (b - a);
  stars = [];
  for (let i = 0; i < 260; i++) stars.push({ x: R(0, width * 1.5), y: R(0, height * 0.62), r: R(0.5, 1.6), tw: R(0, TWO_PI) });
  // the band runs diagonally across the sky; points scatter around its centre line
  milky = { dust: [], glow: [], angle: Math.atan2(-height * 0.6, width * 1.4) };
  for (let i = 0; i < 700; i++) {
    const t = Math.random(), off = (Math.random() + Math.random() + Math.random() - 1.5) * 70;
    const bx = -0.1 * width + t * 1.4 * width, by = 0.55 * height - t * 0.6 * height;
    milky.dust.push({ x: bx + off * 0.4, y: by + off, r: R(0.4, 1.2), a: R(0.3, 1) });
  }
  for (let i = 0; i < 18; i++) {
    const t = i / 17;
    milky.glow.push({ x: -0.1 * width + t * 1.4 * width, y: 0.55 * height - t * 0.6 * height, w: R(160, 260), h: R(60, 110) });
  }
}

// sky colours for this moment: night, twilight glow, daylight, dimmed by cloud cover
function computeSky() {
  const cover = cloudCover();
  const d = sky.daylight, tw = sky.twilight * (1 - cover * 0.6);
  let top = lerpColor(color(10, 14, 34), color(70, 140, 215), d);
  let bot = lerpColor(color(26, 36, 70), color(192, 226, 245), d);
  top = lerpColor(top, color(78, 84, 140), tw * 0.6);
  bot = lerpColor(bot, color(250, 160, 110), tw * 0.85);
  top = lerpColor(top, lerpColor(color(22, 25, 32), color(92, 102, 114), d), cover);
  bot = lerpColor(bot, lerpColor(color(34, 38, 46), color(165, 172, 180), d), cover * 0.9);
  skyTop = top;
  skyBot = bot;
}

// back to front: gradient, stars, sun/moon, clouds
function paintSky(g) {
  const ctx = g.drawingContext;
  const grad = ctx.createLinearGradient(0, 0, 0, height * 0.75);
  grad.addColorStop(0, cssColor(skyTop));
  grad.addColorStop(1, cssColor(skyBot));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  drawStars(g);
  drawSunMoon(g);
  drawClouds(g);
}

function drawStars(g) {
  const v = sky.night * (1 - cloudCover() * 0.95);
  if (v < 0.02) return;
  const span = width * 1.5, px = camX * 0.03;
  const wrap = (x) => (((x - px) % span) + span) % span - width * 0.25;
  g.noStroke();
  // soft glow of the Milky Way, then its dust, then the bright stars
  for (const b of milky.glow) {
    g.push();
    g.translate(wrap(b.x), b.y);
    g.rotate(milky.angle);
    g.fill(170, 180, 235, 9 * v);
    g.ellipse(0, 0, b.w, b.h);
    g.pop();
  }
  for (const s of milky.dust) {
    g.fill(225, 228, 255, 150 * v * s.a);
    g.circle(wrap(s.x), s.y, s.r * 2);
  }
  for (const s of stars) {
    const tw = 0.6 + 0.4 * sin(frameCount * 0.05 + s.tw);
    g.fill(255, 252, 240, 255 * v * tw);
    g.circle(wrap(s.x), s.y, s.r * 2);
  }
}

// the sun crosses the sky from 6:00 to 18:00; the moon does the same twelve hours later
function drawSunMoon(g) {
  const vis = 1 - cloudCover() * 0.85;
  const arcPos = (t, e) => [lerp(width * 0.05, width * 0.95, (t - 6) / 12) - camX * 0.02, height * 0.62 - e * height * 0.5];
  g.noStroke();
  if (sky.sunE > -0.1) {
    const [sx, sy] = arcPos(timeOfDay, sky.sunE);
    const w = sky.twilight; // low sun = warmer, redder
    for (let i = 6; i > 0; i--) {
      g.fill(255, lerp(240, 170, w), lerp(180, 110, w), 18 * vis);
      g.circle(sx, sy, 70 + i * 26);
    }
    g.fill(255, lerp(246, 196, w), lerp(205, 140, w), 255 * vis);
    g.circle(sx, sy, 62);
  }
  const mt = (timeOfDay + 12) % 24, me = sin(((mt - 6) / 12) * PI);
  if (me > -0.1 && sky.night > 0.05) {
    const [mx, my] = arcPos(mt, me);
    const mv = vis * sky.night;
    for (let i = 5; i > 0; i--) {
      g.fill(200, 215, 255, 10 * mv);
      g.circle(mx, my, 50 + i * 22);
    }
    g.fill(236, 238, 226, 255 * mv);
    g.circle(mx, my, 44);
    g.fill(206, 208, 196, 255 * mv);
    g.circle(mx - 8, my - 6, 9);
    g.circle(mx + 7, my + 5, 12);
    g.circle(mx + 9, my - 10, 5);
  }
}

function drawClouds(g) {
  const cover = cloudCover();
  const n = 3 + round(cover * (clouds.length - 3));
  const span = width + 500;
  // white by day, grey in rain, blue-black at night, pink at dawn and dusk
  let c = lerpColor(color(255), color(118, 126, 138), constrain(env.rain / 100, 0, 1));
  c = lerpColor(color(42, 48, 66), c, sky.daylight);
  c = lerpColor(c, color(255, 176, 150), sky.twilight * 0.45 * (1 - cover));
  const shade = lerpColor(c, color(60, 70, 100), 0.35);
  g.noStroke();
  for (let i = 0; i < n; i++) {
    const cl = clouds[i];
    cl.x += 0.15 + windStrength() * 0.3;
    const sx = (((cl.x - camX * 0.1) % span) + span) % span - 250;
    // shaded underside first, then the lit body
    g.fill(red(shade), green(shade), blue(shade), 170 + cover * 60);
    for (const p of cl.puffs) g.ellipse(sx + p.x * cl.s, cl.y + (p.y + p.r * 0.2) * cl.s, p.r * cl.s * 2, p.r * cl.s * 1.3);
    g.fill(red(c), green(c), blue(c), 190 + cover * 50);
    for (const p of cl.puffs) g.ellipse(sx + p.x * cl.s, cl.y + (p.y - p.r * 0.08) * cl.s, p.r * cl.s * 1.85, p.r * cl.s * 1.2);
  }
}

// Darkens (night) or warms (dawn, dusk) only what is already drawn: the landscape.
// 'source-atop' paints only over existing pixels, so the empty sky area stays clear.
function drawNightTint() {
  const ctx = drawingContext;
  const dark = sky.night * 0.6;
  const warm = sky.twilight * 0.14 * (1 - cloudCover() * 0.7);
  ctx.globalCompositeOperation = 'source-atop';
  if (dark > 0.01) { ctx.fillStyle = `rgba(8, 14, 40, ${dark})`; ctx.fillRect(0, 0, width, height); }
  if (warm > 0.01) { ctx.fillStyle = `rgba(255, 130, 60, ${warm})`; ctx.fillRect(0, 0, width, height); }
  ctx.globalCompositeOperation = 'source-over';
}

// ---------------------------------------------------------
// BACKGROUND LAYERS: ridges, mist, mid-ground forest
// ---------------------------------------------------------
function drawRidge(f, k, col) {
  fill(col);
  noStroke();
  beginShape();
  vertex(0, height);
  for (let x = 0; x <= width + 8; x += 8) vertex(x, ridgeY(x + camX * f, k));
  vertex(width, height);
  endShape(CLOSE);
}

// the Blue Mountains haze: distant ridges fade into the sky colour; plus the Three Sisters
function drawRidges() {
  const haze = hazeAmount();
  // the famous Blue Mountains haze: distant ridges fade into the sky colour
  const far = lerpColor(color(128, 158, 200), skyBot, haze * 0.7);
  const near = lerpColor(color(84, 118, 158), skyBot, haze * 0.5);
  drawRidge(0.12, 0, far);
  drawRidge(0.28, 1, near);

  // Three Sisters landmark
  const sx = sistersX - camX * 0.28;
  if (sx > -100 && sx < width + 100) {
    const base = ridgeY(sistersX, 1) + 30;
    fill(lerpColor(color(196, 142, 98), near, 0.55));
    noStroke();
    for (const [dx, h, w] of [[-28, 72, 22], [0, 92, 26], [28, 62, 20]]) {
      rect(sx + dx - w / 2, base - h, w, h + 40, w / 2, w / 2, 0, 0);
    }
  }
}

// mist bands thicken with humidity and drift slowly
function drawMist(yf, k) {
  const a = (constrain(map(env.humidity, 40, 100, 0, 200), 0, 200) + env.rain * 0.4) * k;
  if (a < 2) return;
  const y = height * yf;
  const g = drawingContext.createLinearGradient(0, y - 90, 0, y + 60);
  g.addColorStop(0, 'rgba(232,238,245,0)');
  g.addColorStop(0.55, `rgba(232,238,245,${a / 255})`);
  g.addColorStop(1, 'rgba(232,238,245,0)');
  drawingContext.fillStyle = g;
  drawingContext.fillRect(0, y - 90, width, 150);
  noStroke();
  fill(240, 244, 248, a * 0.35);
  const span = width + 600;
  for (let i = 0; i < 6; i++) {
    const wx = (((i * 380 + frameCount * 0.3 - camX * 0.4) % span) + span) % span - 300;
    ellipse(wx, y - 20 + sin(i * 2.1) * 25, 360, 50);
  }
}

// a distant forest layer: each tree = trunk + forks, each fork a loose cluster of blobs
function makeBgLayer(k, f, gapMin, gapMax, hMin, hMax) {
  const span = (WORLD_W - width) * f + width + 120;
  const list = [];
  for (let x = random(0, 30); x < span; x += random(gapMin, gapMax)) {
    const h = random(hMin, hMax);
    const forks = [], blobs = [];
    const nC = floor(random(2, 5));
    for (let c = 0; c < nC; c++) {
      const cx = map(c, 0, max(nC - 1, 1), -0.22, 0.22) * h + random(-0.06, 0.06) * h;
      const cy = -h * random(0.82, 1.0);
      const cr = h * random(0.11, 0.17);
      forks.push([cx, cy]);
      for (let i = 0; i < 11; i++) {
        const t = random(TWO_PI), d = sqrt(random());
        const by = cy + sin(t) * d * cr * 0.65;
        blobs.push({ x: cx + cos(t) * d * cr * 1.3, y: by, r: random(0.4, 0.7) * cr, lit: by < cy - cr * 0.15 });
      }
    }
    list.push({ x, h, forks, blobs, phase: random(TWO_PI) });
  }
  return { k, f, trees: list };
}

function drawMidForest(layer) {
  const { k, f } = layer;
  const ctx = drawingContext;
  const haze = hazeAmount() * (k === 0 ? 0.6 : 0.38);
  const hill = lerpColor(k === 0 ? color(74, 108, 100) : color(54, 86, 72), skyBot, haze);
  noStroke();
  fill(hill);
  beginShape();
  vertex(0, height);
  for (let x = 0; x <= width + 10; x += 10) vertex(x, midY(x + camX * f, k));
  vertex(width, height);
  endShape(CLOSE);

  const crownBase = lerpColor(lerpColor(hill, leafBack, k === 0 ? 0.25 : 0.4), color(30, 55, 45), 0.12);
  const crownLit = lerpColor(crownBase, skyBot, 0.28);
  const trunkCol = lerpColor(hill, color(228, 225, 215), k === 0 ? 0.28 : 0.42);
  const w = windStrength();

  const limbs = new Path2D(), crown = new Path2D(), lit = new Path2D();
  for (const t of layer.trees) {
    const sx = t.x - camX * f;
    if (sx < -80 || sx > width + 80) continue;
    const by = midY(t.x, k) + 10;
    const sw = sin(frameCount * 0.02 + t.phase) * w * 2;
    const forkY = by - t.h * 0.55;
    limbs.moveTo(sx, by);
    limbs.lineTo(sx + sw * 0.4, forkY);
    for (const [fx, fy] of t.forks) {
      limbs.moveTo(sx + sw * 0.4, forkY);
      limbs.lineTo(sx + fx * 0.8 + sw, by + fy * 0.92);
    }
    for (const b of t.blobs) {
      const p = b.lit ? lit : crown;
      const x = sx + b.x + sw, y = by + b.y;
      p.moveTo(x + b.r * 1.2, y);
      p.ellipse(x, y, b.r * 1.2, b.r * 0.85, 0, 0, TWO_PI);
    }
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = cssColor(trunkCol);
  ctx.lineWidth = k === 0 ? 2 : 3;
  ctx.stroke(limbs);
  ctx.fillStyle = cssColor(crownBase);
  ctx.fill(crown);
  ctx.fillStyle = cssColor(crownLit);
  ctx.fill(lit);
}

// ---------------------------------------------------------
// MAIN WORLD LAYER (drawn inside translate(-camX))
// ---------------------------------------------------------
// ground fades from sunlit (back) to shaded (front), with soil specks and litter
function drawGround() {
  const x0 = floor(camX / 6) * 6, x1 = camX + width + 6;
  const ctx = drawingContext;
  // ground fades from sunlit (back) to shaded (front) - avoids a flat cartoon fill
  const g = ctx.createLinearGradient(0, height * 0.66, 0, height);
  g.addColorStop(0, cssColor(lerpColor(groundCol, color(235, 230, 190), 0.12)));
  g.addColorStop(0.45, cssColor(groundCol));
  g.addColorStop(1, cssColor(lerpColor(groundCol, color(25, 40, 25), 0.35)));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x0, height);
  for (let x = x0; x <= x1; x += 6) ctx.lineTo(x, groundY(x));
  ctx.lineTo(x1, height);
  ctx.closePath();
  ctx.fill();

  // micro-scale texture: soil and leaf-litter specks, batched by tone
  const tones = [lerpColor(groundCol, color(60, 50, 35), 0.35), lerpColor(groundCol, color(25, 45, 25), 0.25), lerpColor(groundCol, color(220, 210, 160), 0.25)];
  for (let t = 0; t < 3; t++) {
    const p = new Path2D();
    for (const sp of specks) {
      if (sp.tone !== t || !onScreen(sp.x, 10)) continue;
      const y = groundY(sp.x) + sp.d;
      if (y > height) continue;
      const w = sp.w * (0.6 + sp.d / 260);
      p.moveTo(sp.x + w, y);
      p.ellipse(sp.x, y, w, w * 0.35, 0, 0, TWO_PI);
    }
    ctx.fillStyle = cssColor(tones[t]);
    ctx.fill(p);
  }

  for (const l of litter) {
    if (!onScreen(l.x, 30)) continue;
    const gy = groundY(l.x) + 6;
    if (l.kind === 'rock') {
      noStroke();
      fill(150, 145, 135);
      ellipse(l.x, gy, l.w, l.w * 0.55);
    } else {
      stroke(110, 85, 60);
      strokeWeight(2.5);
      line(l.x - cos(l.a) * l.w, gy - sin(l.a) * l.w * 0.3, l.x + cos(l.a) * l.w, gy + sin(l.a) * l.w * 0.3);
    }
  }
}

function drawPuddles() {
  const s = constrain((moisture - 0.6) / 0.3, 0, 1);
  if (s <= 0) return;
  noStroke();
  for (const p of puddles) {
    if (!onScreen(p.x, 80)) continue;
    const gy = groundY(p.x) + 6, w = p.w * s;
    fill(110, 150, 190, 210);
    ellipse(p.x, gy, w, w * 0.18);
    fill(210, 230, 245, 140);
    ellipse(p.x - w * 0.15, gy - 1, w * 0.3, 3);
    if (env.rain > 20) {
      noFill();
      stroke(220, 235, 250, 150);
      const r = (frameCount * 0.6 + p.x) % 20;
      ellipse(p.x + sin(p.x) * w * 0.2, gy, r * 2, r * 0.4);
      noStroke();
    }
  }
}

function drawBurrows() {
  for (const b of burrows) if (onScreen(b, 80)) drawBurrow(b);
}

function drawBurrow(burrowX) {
  const gy = groundY(burrowX);
  noStroke();
  fill(140, 108, 78);
  ellipse(burrowX, gy + 4, 110, 34);
  fill(50, 38, 30);
  ellipse(burrowX + 6, gy + 2, 40, 22);
}

// grass grows in tufts: a few curved blades fanning out from one point, in 3 tones;
// rows further down are closer to the viewer, so their tufts are bigger
function drawGrass() {
  const ctx = drawingContext;
  const w = windStrength(), t = frameCount * 0.05;
  const paths = [new Path2D(), new Path2D(), new Path2D()];
  // rows further down the screen are closer to the viewer: sparser, bigger tufts
  const rows = [
    { d: 0, step: 9, size: 1, cut: 0.32 },
    { d: 60, step: 17, size: 1.3, cut: 0.42 },
    { d: 130, step: 24, size: 1.6, cut: 0.46 },
  ];
  rows.forEach((row, ri) => {
    const x0 = floor(camX / row.step) * row.step;
    for (let x = x0; x < camX + width + row.step; x += row.step) {
      const n = noise(x * 0.05, 5 + ri * 7);
      if (n < row.cut) continue; // bare patches
      const gx = x + (hash(x, ri + 1) - 0.5) * row.step * 0.8;
      const gy = groundY(gx) + 5 + row.d + (hash(x, ri + 20) - 0.5) * 30 * (ri > 0);
      if (gy > height + 5) continue;
      const blades = 3 + floor(n * 5);
      const H = (8 + n * 24) * row.size * (0.35 + 0.8 * health);
      const sway = sin(t + x * 0.03) * w * 5 * row.size;
      for (let b = 0; b < blades; b++) {
        const r = hash(x, b + 2 + ri * 13);
        const lean = (b / (blades - 1) - 0.5) * 1.3 + (r - 0.5) * 0.5;
        const h = H * (0.55 + r * 0.55);
        const p = paths[floor(hash(x, b + 9 + ri) * 3)];
        p.moveTo(gx + lean * 2 * row.size, gy);
        p.quadraticCurveTo(gx + lean * h * 0.12, gy - h * 0.6, gx + lean * h * 0.55 + sway * (h / H), gy - h);
      }
    }
  });
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.7;
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = grassTones[i];
    ctx.stroke(paths[i]);
  }
}

// native NSW wildflowers; b = bloom amount, driven by plant health
function drawFlowers() {
  const b = constrain((health - 0.5) / 0.3, 0, 1);
  if (b <= 0) return;
  const w = windStrength();
  for (const f of flowers) {
    if (!onScreen(f.x, 30)) continue;
    const gy = groundY(f.x) + 4;
    const h = f.h * (0.6 + 0.4 * b);
    const sway = sin(frameCount * 0.04 + f.x) * w * 3;
    push();
    translate(f.x, gy);
    scale(f.s);
    // curved stem + two slender leaves
    noFill();
    stroke(78, 112, 64);
    strokeWeight(2);
    bezier(0, 0, 0, -h * 0.4, sway * 0.5, -h * 0.7, sway, -h);
    noStroke();
    fill(96, 132, 80);
    push(); translate(sway * 0.2, -h * 0.3); rotate(-0.8); ellipse(6, 0, 14, 4); pop();
    push(); translate(sway * 0.35, -h * 0.5); rotate(0.8 + PI); ellipse(6, 0, 12, 3.5); pop();
    translate(sway, -h);
    if (f.kind === 'wattle') drawWattle(f, b);
    else if (f.kind === 'waratah') drawWaratah(b);
    else drawFlannel(b);
    pop();
  }
}

function drawWattle(f, b) {
  // fluffy golden pom-poms on short twigs
  stroke(110, 120, 60);
  strokeWeight(1.2);
  for (const d of f.dots) line(0, 0, d.x * 1.3, d.y * 1.3);
  noStroke();
  for (const d of f.dots) {
    const x = d.x * 1.3, y = d.y * 1.3, r = 6.5 * b;
    fill(222, 168, 20);
    circle(x + 0.8, y + 0.8, r);
    fill(250, 205, 45);
    circle(x, y, r);
    fill(255, 236, 130);
    circle(x - r * 0.18, y - r * 0.18, r * 0.4);
  }
}

function drawWaratah(b) {
  // ring of red bracts
  fill(170, 25, 40);
  for (let i = 0; i < 7; i++) {
    const a = map(i, 0, 6, PI * 0.05, PI * 0.95);
    push();
    rotate(a + HALF_PI);
    ellipse(0, -8 * b, 5 * b, 15 * b);
    pop();
  }
  // domed head made of rows of tiny florets
  for (let row = 0; row < 4; row++) {
    const rw = (11 - row * 2.4) * b, yy = (-row * 4 - 2) * b;
    fill(205 + row * 10, 40 + row * 8, 50 + row * 6);
    for (let k = -2; k <= 2; k++) circle(k * rw * 0.42, yy, 5.5 * b);
  }
}

function drawFlannel(b) {
  // pointed cream petals with green-tipped ends + fuzzy centre
  const n = 9;
  for (let i = 0; i < n; i++) {
    push();
    rotate((i / n) * TWO_PI + 0.2);
    scale(b);
    fill(248, 246, 236);
    // pointed petal: width follows sin() along its length
    beginShape();
    for (let k = 0; k <= 10; k++) vertex(sin((k / 10) * PI) * 3.6, -k * 1.3);
    for (let k = 10; k >= 0; k--) vertex(-sin((k / 10) * PI) * 3.6, -k * 1.3);
    endShape(CLOSE);
    fill(170, 196, 140);
    ellipse(0, -11.5, 2.2, 3);
    pop();
  }
  fill(150, 178, 112);
  circle(0, 0, 7 * b);
  fill(196, 214, 160);
  circle(-1, -1, 3 * b);
}

// ---------------------------------------------------------
// EUCALYPTUS (gum) TREE — recursive branching, built once per forest
// ---------------------------------------------------------
class GumTree {
  constructor(x, s) {
    this.x = x;
    this.s = s;
    this.depth = 0; // px below the main ground line (> 0 = closer to the viewer)
    this.h = max(height, 500) * 0.5 * s;
    this.bark = random(['ghost', 'ghost', 'scribbly', 'stringy']);
    this.segs = [];
    this.clumps = [];
    this.grow(0, 0, -HALF_PI + random(-0.06, 0.06), this.h * random(0.45, 0.55), 17 * s, 0);
    this.scribbles = [];
    if (this.bark === 'scribbly') {
      for (let i = 0; i < 3; i++) {
        const pts = [];
        let y = -random(20, this.h * 0.4);
        for (let k = 0; k < 5; k++) { pts.push([random(-2.5, 2.5) * s, y]); y -= random(3, 6); }
        this.scribbles.push(pts);
      }
    }
  }

  // Each limb is two slightly bent pieces that taper toward the tip,
  // so branches look organic rather than ruler-straight.
  grow(x, y, a, len, w, d) {
    const tip = d >= 3 || len < 18;
    const endW = w * (tip ? 0.4 : 0.62);
    const bend = d === 0 ? 0 : random(-0.25, 0.25); // trunk stays straight for the koala
    const mx = x + cos(a) * len * 0.5, my = y + sin(a) * len * 0.5;
    const x2 = mx + cos(a + bend) * len * 0.5, y2 = my + sin(a + bend) * len * 0.5;
    const midW = (w + endW) / 2;
    this.segs.push({ x1: x, y1: y, x2: mx, y2: my, w1: d === 0 ? w * 1.25 : w, w2: midW, d });
    this.segs.push({ x1: mx, y1: my, x2, y2, w1: midW, w2: endW, d });
    if (tip) {
      this.addClump(x2, y2);
      this.addClump(x2 + random(-1, 1) * 30 * this.s, y2 + random(6, 18) * this.s);
      return;
    }
    // extra foliage at inner forks so the crown fills in between the tips
    if (d === 2 && random() < 0.6) this.addClump(x2, y2 - 6 * this.s, 0.75);
    const kids = d === 0 ? 3 : floor(random(2, 4));
    for (let i = 0; i < kids; i++) {
      const na = a + map(i, 0, kids - 1, -0.7, 0.7) + random(-0.2, 0.2);
      this.grow(x2, y2, na, len * random(0.55, 0.75), endW, d + 1);
    }
  }

  // A clump = a cloud of small drooping eucalyptus leaves around a branch tip.
  // Leaves facing the sun (upper right) get lighter tones.
  addClump(cx, cy, k = 1) {
    const s = this.s, r = random(30, 44) * s * k;
    const leaves = [];
    const n = floor(random(CONFIG.leavesPerClump[0], CONFIG.leavesPerClump[1]) * k);
    for (let i = 0; i < n; i++) {
      const t = random(TWO_PI), d = sqrt(random());
      const dx = cos(t) * d * r * 1.3, dy = sin(t) * d * r * 0.85 - r * 0.15;
      const lit = (-dy / r) * 0.9 + (dx / r) * 0.35 + random(-0.55, 0.55);
      leaves.push({
        dx, dy,
        a: HALF_PI + random(-0.75, 0.75) + (dx / r) * 0.35, // hanging, splaying outward
        len: random(7, 11.5) * s,
        wid: random(1.9, 2.9) * s,
        tone: constrain(floor(map(lit, -1.1, 1.1, 0, 4)), 0, 3),
      });
    }
    this.clumps.push({ x: cx + random(-6, 6) * s, y: cy - random(4, 10) * s, r, leaves, phase: random(TWO_PI) });
  }

  limb(ctx, sg, sw, shade) {
    const x1 = sg.x1 + sw(sg.y1), x2 = sg.x2 + sw(sg.y2);
    const dx = x2 - x1, dy = sg.y2 - sg.y1, L = Math.hypot(dx, dy) || 1;
    let nx = -dy / L, ny = dx / L;
    if (-nx + ny < 0) { nx = -nx; ny = -ny; } // n points to the lower-left (shadow) side
    const a1 = sg.w1 / 2, a2 = sg.w2 / 2;
    ctx.beginPath();
    if (shade) {
      ctx.moveTo(x1 + nx * a1 * 0.1, sg.y1 + ny * a1 * 0.1);
      ctx.lineTo(x2 + nx * a2 * 0.1, sg.y2 + ny * a2 * 0.1);
      ctx.lineTo(x2 + nx * a2, sg.y2 + ny * a2);
      ctx.lineTo(x1 + nx * a1, sg.y1 + ny * a1);
    } else {
      ctx.moveTo(x1 + nx * a1, sg.y1 + ny * a1);
      ctx.lineTo(x2 + nx * a2, sg.y2 + ny * a2);
      ctx.lineTo(x2 - nx * a2, sg.y2 - ny * a2);
      ctx.lineTo(x1 - nx * a1, sg.y1 - ny * a1);
      ctx.closePath();
      ctx.moveTo(x2 + a2, sg.y2);
      ctx.arc(x2, sg.y2, a2, 0, TWO_PI); // rounded joint
    }
    ctx.fill();
  }

  draw() {
    const gy = groundY(this.x) + this.depth;
    const ctx = drawingContext;
    const w = windStrength();
    push();
    translate(this.x, gy);
    const sw = (y) => swayOffset(this, y);
    const [bc, bs] = BARK[this.bark];

    noStroke();
    fill(0, 0, 0, 28);
    ellipse(0, 6, 100 * this.s, 14);

    // tapered limbs, then a shaded strip on each limb's shadow side
    ctx.fillStyle = `rgb(${bc})`;
    for (const sg of this.segs) this.limb(ctx, sg, sw, false);
    ctx.fillStyle = `rgba(${bs}, 0.85)`;
    for (const sg of this.segs) if (sg.w1 > 3) this.limb(ctx, sg, sw, true);

    if (this.bark === 'scribbly') {
      stroke(150, 130, 105, 110);
      strokeWeight(0.8);
      noFill();
      for (const pts of this.scribbles) {
        beginShape();
        for (const p of pts) vertex(p[0] + sw(p[1]), p[1]);
        endShape();
      }
      noStroke();
    }

    // tree hollow where a possum or sugar glider sleeps during the day
    if (this.hollowY) {
      const hy = this.hollowY;
      fill(70, 52, 40);
      ellipse(sw(hy), hy, 11 * this.s, 15 * this.s);
      fill(28, 20, 16);
      ellipse(sw(hy), hy + 1, 7 * this.s, 11 * this.s);
    }

    // canopy: leaves drawn per tone in one batched path each (fast: ~1000 leaves/tree)
    const keep = 0.22 + 0.78 * health; // drought thins every clump
    const offs = this.clumps.map((c) => sw(c.y) + sin(frameCount * 0.05 + c.phase) * w * 1.5);

    // soft core so each clump reads as one bunch, with leafy (not round) edges
    const core = new Path2D();
    this.clumps.forEach((c, i) => {
      const cx = c.x + offs[i];
      core.moveTo(cx + c.r * 1.1, c.y);
      core.ellipse(cx, c.y, c.r * 1.1, c.r * 0.62, 0, 0, TWO_PI);
    });
    ctx.globalAlpha = 0.35 + 0.6 * health;
    ctx.fillStyle = leafTones[0];
    ctx.fill(core);
    ctx.globalAlpha = 1;

    const paths = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    const flutterT = frameCount * 0.08;
    this.clumps.forEach((c, ci) => {
      const n = ceil(c.leaves.length * keep);
      for (let i = 0; i < n; i++) {
        const l = c.leaves[i];
        const ang = l.a + sin(flutterT + i + c.phase) * w * 0.15;
        const ca = Math.cos(ang), sa = Math.sin(ang), hl = l.len * 0.5;
        const px = c.x + offs[ci] + l.dx + ca * hl, py = c.y + l.dy + sa * hl;
        const p = paths[l.tone];
        p.moveTo(px + ca * hl, py + sa * hl);
        p.ellipse(px, py, hl, l.wid * 0.5, ang, 0, TWO_PI);
      }
    });
    for (let t = 0; t < 4; t++) {
      ctx.fillStyle = leafTones[t];
      ctx.fill(paths[t]);
    }
    pop();
  }
}

// ---------------------------------------------------------
// GHOST FUNGI (Omphalotus nidiformis): pale caps on damp wood that glow green at night
// ---------------------------------------------------------
function drawFungi() {
  const b = fungiBloom();
  if (b <= 0) return;
  noStroke();
  for (const f of fungi) {
    if (!onScreen(f.x, 40)) continue;
    const gy = groundY(f.x) + 4;
    for (const c of f.caps) {
      push();
      translate(f.x + c.dx, gy + c.dy);
      rotate(c.a);
      scale(b);
      fill(200, 192, 166);
      rect(-1.2, 0, 2.4, 5);
      fill(234, 230, 210);
      arc(0, 0, c.w, c.w * 0.6, PI, TWO_PI);
      pop();
    }
  }
}

// drawn after the night tint so these stay bright in the dark
function drawGlows() {
  const ctx = drawingContext;
  const glow = sky.night * fungiBloom();
  push();
  translate(-camX, 0);
  ctx.globalCompositeOperation = 'lighter'; // light adds up, like real glow
  noStroke();
  if (glow > 0.02) {
    for (const f of fungi) {
      if (!onScreen(f.x, 60)) continue;
      const gy = groundY(f.x) - 2, pulse = 0.85 + 0.15 * sin(frameCount * 0.03 + f.phase);
      const halo = ctx.createRadialGradient(f.x, gy, 0, f.x, gy, 48);
      halo.addColorStop(0, `rgba(110, 255, 170, ${0.32 * glow * pulse})`);
      halo.addColorStop(1, 'rgba(110, 255, 170, 0)');
      ctx.fillStyle = halo;
      ctx.fillRect(f.x - 48, gy - 48, 96, 96);
      for (const c of f.caps) {
        push();
        translate(f.x + c.dx, gy + 6 + c.dy);
        rotate(c.a);
        fill(150, 255, 190, 170 * glow * pulse);
        arc(0, 0, c.w, c.w * 0.6, PI, TWO_PI);
        pop();
      }
    }
  }
  // eye-shine of the sugar gliders
  for (const a of animals) {
    if (a.type !== 'glider' || a.alpha < 30 || !onScreen(a.x, 20)) continue;
    const [ex, ey] = a.flying ? [16, -6] : [9, -13];
    const x = a.x + a.dir * ex, y = groundY(a.x) - a.lift + ey;
    const k = (a.alpha / 255) * sky.night;
    fill(255, 210, 120, 60 * k);
    circle(x, y, 12);
    fill(255, 236, 170, 230 * k);
    circle(x, y, 4);
  }
  ctx.globalCompositeOperation = 'source-over';
  pop();
}

// ---------------------------------------------------------
// FOREGROUND (parallax 1.4): tree ferns and lomandra tussocks
// ---------------------------------------------------------
function drawForeground() {
  const f = 1.4, ctx = drawingContext, w = windStrength();
  // the closest layer sits in shade: darker than the main layer
  const plant = lerpColor(lerpColor(color(150, 138, 70), color(52, 102, 56), health), color(16, 34, 26), 0.28);
  ctx.fillStyle = cssColor(lerpColor(groundCol, color(18, 32, 22), 0.5));
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let x = 0; x <= width + 10; x += 10) ctx.lineTo(x, fgY(x + camX * f));
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fill();

  const leaves = new Path2D(), trunks = [];
  for (const p of fgPlants) {
    const sx = p.x - camX * f;
    if (sx < -200 || sx > width + 200) continue;
    const base = fgY(p.x);
    if (p.kind === 'tussock') {
      // lomandra: long blades radiating from one point and arching outward
      for (let i = 0; i < p.blades; i++) {
        const r = hash(p.seed, i);
        const a = map(i, 0, p.blades - 1, -PI + 0.25, -0.25) + (r - 0.5) * 0.25;
        const L = p.len * (0.6 + r * 0.5) * (0.5 + 0.5 * health);
        const sway = sin(frameCount * 0.04 + p.seed + i * 0.3) * w * 4;
        leaves.moveTo(sx, base);
        leaves.quadraticCurveTo(sx + cos(a) * L * 0.45, base + sin(a) * L * 0.95, sx + cos(a) * L + sway, base + sin(a) * L * 0.85 + abs(cos(a)) * L * 0.35);
      }
      continue;
    }
    // tree fern: a trunk and drooping fronds with paired leaflets
    const top = base - p.h;
    trunks.push([sx, base, top, p.tw]);
    for (let i = 0; i < p.fronds; i++) {
      const a = map(i, 0, p.fronds - 1, -PI + 0.2, -0.2) + sin(frameCount * 0.03 + i + p.x) * 0.05 * w;
      const L = p.len * (0.85 + hash(p.x, i) * 0.3) * (0.6 + 0.4 * health);
      let px0 = sx, py0 = top;
      for (let k = 1; k <= 14; k++) {
        const t = k / 14;
        const px = sx + cos(a) * L * t, py = top + sin(a) * L * t + t * t * L * 0.55; // droops toward the tip
        leaves.moveTo(px0, py0);
        leaves.lineTo(px, py);
        const ra = atan2(py - py0, px - px0), ll = sin(t * PI) * 13 * (1 - t * 0.3) + 2;
        for (const side of [-1, 1]) {
          leaves.moveTo(px, py);
          leaves.lineTo(px + cos(ra + side * (HALF_PI - 0.45)) * ll, py + sin(ra + side * (HALF_PI - 0.45)) * ll);
        }
        px0 = px; py0 = py;
      }
    }
  }
  ctx.fillStyle = 'rgb(56, 42, 32)';
  for (const [x, b, t, tw] of trunks) {
    ctx.beginPath();
    ctx.moveTo(x - tw * 0.6, b);
    ctx.lineTo(x - tw * 0.45, t);
    ctx.lineTo(x + tw * 0.45, t);
    ctx.lineTo(x + tw * 0.6, b);
    ctx.fill();
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = cssColor(plant);
  ctx.lineWidth = 2;
  ctx.stroke(leaves);
}

// rain falls in screen space; drops splash where they meet the ground
function newDrop(top) {
  return { x: random(-150, width), y: top ? random(-80, -10) : random(-height, height * 0.5), sp: random(9, 15), len: random(8, 16), depth: random(0, 80) };
}

function drawRain() {
  noStroke();
  if (env.rain > 1) { fill(35, 45, 65, env.rain * 0.8); rect(0, 0, width, height); } // darker under rain clouds
  const target = floor(env.rain * 5);
  while (drops.length < target) drops.push(newDrop(false));
  if (drops.length > target) drops.length = target;
  const w = 1 + windStrength() * 2.5;
  stroke(215, 225, 240, 160 * (0.45 + 0.55 * sky.daylight));
  strokeWeight(1.2);
  for (const d of drops) {
    d.x += w;
    d.y += d.sp;
    line(d.x, d.y, d.x - w * 1.6, d.y - d.len);
    if (d.y > groundY(d.x + camX) + d.depth) Object.assign(d, newDrop(true));
  }
}

// ---------------------------------------------------------
// ANIMALS — each one is a small autonomous agent
//   ground animals: shelter (heavy rain) > sleep (time of day) > wander
//   koala and glider live in the trees and follow the day-night rhythm
// ---------------------------------------------------------
class Animal {
  constructor(type, x, tree = null) {
    this.type = type;
    this.sp = SPECIES[type];
    this.x = this.home = this.targetX = x;
    this.dir = random() < 0.5 ? -1 : 1;
    this.lift = 0;                 // height above the ground (in a tree / gliding)
    this.state = 'idle';
    this.timer = floor(random(30, 200));
    this.phase = random(TWO_PI);   // animation rhythm (hops, waddles)
    this.offset = random(-35, 35); // so animals don't all stand on the same spot
    this.pose = 'normal';
    this.bubble = null;
    this.alpha = 0;                // fade in/out for frogs and gliders
    this.moving = this.flying = this.hidden = this.grazing = this.joey = false;
    this.hopT = this.croakT = 0;
    this.tree = this.homeTree = tree;
    if (type === 'koala') { this.x = tree.x; this.lift = tree.h * 0.42; }
    if (type === 'glider') {
      const h = treePoint(tree, 0, tree.hollowY);
      this.x = h.x;
      this.lift = h.lift;
      this.state = 'climb';
    }
  }

  update() {
    this.bubble = null;
    this.pose = 'normal';
    this.hidden = this.moving = this.flying = false;
    this.phase += this.type === 'kangaroo' ? 0.16 : 0.12;
    if (this.type === 'koala') this.updateKoala();
    else if (this.type === 'frog') this.updateFrog();
    else if (this.type === 'glider') this.updateGlider();
    else this.updateGround();
  }

  // walk one step toward tx along the ground; returns true on arrival
  goTo(tx) {
    const d = tx - this.x;
    if (abs(d) < 3) return true;
    this.dir = d > 0 ? 1 : -1;
    this.x += this.dir * min(abs(d), this.sp.speed);
    this.moving = true;
    return false;
  }

  // straight-line step in two dimensions (x and height above ground)
  moveTo2D(tx, tl, sp) {
    const dx = tx - this.x, dl = tl - this.lift, len = sqrt(dx * dx + dl * dl);
    if (len < 1.5) { this.x = tx; this.lift = tl; return true; }
    const s = min(len, sp);
    this.x += (dx / len) * s;
    this.lift += (dl / len) * s;
    if (abs(dx) > 0.5) this.dir = dx > 0 ? 1 : -1;
    this.moving = true;
    return false;
  }

  // idle (often grazing) for a while, then walk to a random spot near home
  wander() {
    if (this.state === 'walk') {
      if (this.goTo(this.targetX)) {
        this.state = 'idle';
        this.timer = floor(random(90, 360));
        this.grazing = random() < (sky.night > 0.5 ? 0.85 : 0.6); // they graze mostly at night
      }
    } else {
      if (--this.timer <= 0) {
        this.state = 'walk';
        this.targetX = constrain(this.home + random(-this.sp.range, this.sp.range), 60, WORLD_W - 60);
      }
      if (this.grazing && health > 0.3) this.pose = 'eat'; // nothing to graze in a drought
    }
  }

  // kangaroos and wombats
  updateGround() {
    const storm = env.rain > CONFIG.heavyRain;
    const asleep = timeOfDay >= CONFIG.wombatSleep[0] && timeOfDay < CONFIG.wombatSleep[1];
    if (this.type === 'wombat' && (storm || asleep)) {
      // wombats are nocturnal, and they retreat underground in heavy rain
      this.state = 'idle';
      if (this.goTo(this.burrow)) this.hidden = true;
      else this.bubble = storm ? '💧' : '😴';
      return;
    }
    if (storm) {
      this.state = 'idle';
      this.bubble = '💧';
      this.goTo(nearestTree(this.x).x + this.offset); // shelter under the nearest gum
      return;
    }
    this.wander();
  }

  // koalas stay on their tree: asleep by day, awake and feeding at night
  updateKoala() {
    const blink = (frameCount + floor(this.offset * 10)) % 200 < 110;
    if (env.rain > CONFIG.heavyRain) { this.pose = 'hunch'; this.bubble = '💧'; }
    else if (sky.night > 0.5) { this.pose = 'awake'; if (blink) this.bubble = '🌿'; }
    else { this.pose = 'sleep'; if (blink) this.bubble = '💤'; }
  }

  // frogs fade in around their puddle when it is damp enough, hop about and croak
  updateFrog() {
    const active = frogsActive();
    this.alpha = lerp(this.alpha, active ? 255 : 0, 0.03);
    if (this.alpha < 5) return;
    if (this.hopT > 0) {
      this.hopT--;
      this.x += this.dir * 1.8;
      this.lift = sin((this.hopT / 20) * PI) * 14; // arc up and down
    } else {
      this.lift = 0;
      if (random() < 0.01) {
        this.hopT = 20;
        this.dir = abs(this.x - this.home) > 50 ? (this.home > this.x ? 1 : -1) : (random() < 0.5 ? -1 : 1);
      }
      const croakChance = sky.night > 0.5 ? 0.008 : 0.003; // frogs call more at night
      if (active && random() < croakChance && onScreen(this.x, 0)) { Sfx.croak(); this.croakT = 40; }
    }
    if (this.croakT > 0) { this.croakT--; this.bubble = '🎶'; }
  }

  // sugar glider: at night it climbs a trunk, then glides down to another tree
  updateGlider() {
    const awake = sky.night > 0.5;
    this.alpha = lerp(this.alpha, awake ? 255 : 0, 0.04);
    if (!awake && this.alpha < 5) {
      // asleep: back in the home hollow, ready for the next night
      this.tree = this.homeTree;
      const h = treePoint(this.tree, 0, this.tree.hollowY);
      this.x = h.x;
      this.lift = h.lift;
      this.state = 'climb';
      return;
    }
    if (this.state === 'climb') {
      const top = treePoint(this.tree, 0, -this.tree.h * 0.48);
      if (this.moveTo2D(top.x, top.lift, 0.9) && --this.timer <= 0) {
        const near = trees.filter((o) => abs(o.x - this.tree.x) > 150 && abs(o.x - this.tree.x) < 650);
        if (near.length) { this.next = random(near); this.state = 'glide'; }
        this.timer = floor(random(60, 200));
      }
    } else {
      // glide: steady forward speed, losing height evenly until the landing point
      const land = treePoint(this.next, 0, -this.next.h * 0.3);
      const dx = land.x - this.x, steps = max(abs(dx) / this.sp.speed, 1);
      this.x += Math.sign(dx) * min(abs(dx), this.sp.speed);
      this.lift += (land.lift - this.lift) / steps;
      this.dir = dx > 0 ? 1 : -1;
      this.flying = true;
      if (abs(land.x - this.x) < 1) { this.tree = this.next; this.state = 'climb'; this.flying = false; }
    }
  }

  draw() {
    if (this.hidden || !onScreen(this.x, 120)) return;
    const fades = this.type === 'frog' || this.type === 'glider';
    if (fades && this.alpha < 5) return;
    const gy = groundY(this.x);
    let hop = 0, tilt = 0, sx = 0;
    if (this.type === 'kangaroo' && this.moving) hop = abs(sin(this.phase)) * 24; // bounding hops
    if (this.type === 'wombat' && this.moving) tilt = sin(this.phase * 2) * 0.06;  // waddle
    if (this.type === 'koala') sx = swayOffset(this.tree, -this.lift);            // sways with its tree

    if (this.type === 'kangaroo' || this.type === 'wombat' || this.type === 'frog') {
      const sw = { kangaroo: 50, wombat: 50, frog: 16 }[this.type];
      const k = constrain(1 - (this.lift + hop) / 220, 0.3, 1); // shadow shrinks as it leaves the ground
      noStroke();
      fill(0, 0, 0, 35 * k * (this.type === 'frog' ? this.alpha / 255 : 1));
      ellipse(this.x, gy + 2, sw * k, 7 * k);
    }

    const y = gy - this.lift - hop;
    push();
    translate(this.x + sx, y);
    rotate(tilt);
    scale(this.dir, 1); // flip to face left
    if (this.type === 'glider') drawingContext.globalAlpha = this.alpha / 255;
    DRAWERS[this.type](this);
    drawingContext.globalAlpha = 1;
    pop();

    if (this.bubble) bubbleQueue.push([this.x + sx, y - this.sp.head, this.bubble]);
  }
}

// emotion bubbles are drawn last so they stay readable at night
function drawBubbles() {
  push();
  translate(-camX, 0);
  for (const [x, y, e] of bubbleQueue) drawBubble(x, y, e);
  pop();
  bubbleQueue = [];
}

function drawBubble(x, y, emoji) {
  y += sin(frameCount * 0.1 + x) * 2;
  noStroke();
  fill(255, 255, 255, 235);
  ellipse(x, y - 14, 32, 28);
  triangle(x - 5, y - 2, x + 5, y - 2, x, y + 5);
  textAlign(CENTER, CENTER);
  textSize(16);
  text(emoji, x, y - 13);
}

// ---------------------------------------------------------
// ANIMAL ARTWORK (flat, rounded shapes; origin = feet, facing right)
// ---------------------------------------------------------
const DRAWERS = {
  kangaroo(a) {
    const fur = color(181, 118, 74), dark = color(140, 86, 52), belly = color(232, 200, 160);
    noStroke();
    if (a.pose === 'eat') {
      // grazing: leaning forward onto forepaws and tail (the "pentapedal" posture)
      const chew = sin(frameCount * 0.3) * 1.2;
      stroke(dark); strokeWeight(9); noFill();
      bezier(-18, -12, -30, -6, -42, -3, -58, -2);
      noStroke();
      fill(fur);
      smoothShape([[-26, -12], [-20, -27], [-2, -33], [14, -28], [24, -19], [20, -10], [0, -9]]);
      push(); translate(20, -20); rotate(0.7); ellipse(4, 0, 18, 12); pop();
      push();
      translate(26, -14);
      rotate(0.95);
      push(); translate(-3, -5); rotate(-0.5); fill(fur); ellipse(0, -6, 6, 14); fill(dark); ellipse(0, -6, 2.5, 9); pop();
      push(); translate(1, -6); rotate(-0.2); fill(fur); ellipse(0, -6, 6, 14); fill(dark); ellipse(0, -6, 2.5, 9); pop();
      fill(fur); ellipse(0, 0, 15, 13); ellipse(8 + chew * 0.4, 1, 14, 9);
      fill(45); circle(14.5 + chew * 0.4, 1, 3);
      fill(30); circle(1, -2, 2.6);
      pop();
      fill(lerpColor(fur, dark, 0.35)); ellipse(-14, -17, 30, 24);
      fill(dark); ellipse(-6, -3, 34, 8);
      stroke(dark); strokeWeight(4.5); line(15, -16, 19, -2); noStroke();
      fill(dark); ellipse(20, -1.5, 7, 3.5);
      return;
    }
    // standing upright
    stroke(dark); strokeWeight(8); noFill();
    bezier(-8, -18, -25, -12, -35, -4, -52, -2);
    noStroke();
    fill(dark); ellipse(-2, -5, 34, 11);
    fill(fur); ellipse(-4, -20, 30, 26);
    push(); translate(2, -42); rotate(0.25); fill(fur); ellipse(0, 0, 28, 46); fill(belly); ellipse(5, 4, 14, 30); pop();
    if (a.joey) {
      // a joey peeking out of the pouch (the pouch rim is drawn last so it covers the chin)
      fill(196, 136, 92); ellipse(9, -38, 12, 11); ellipse(14, -37, 8, 6);
      ellipse(6, -44, 4, 8); ellipse(9, -45, 4, 8);
      fill(30); circle(11, -39, 2.2);
      fill(belly); ellipse(5, -32, 16, 7);
    }
    stroke(dark); strokeWeight(4); line(12, -48, 18, -38); noStroke();
    fill(fur); ellipse(12, -70, 18, 16); ellipse(20, -68, 14, 10);
    ellipse(7, -81, 6, 14); ellipse(12, -82, 6, 14);
    fill(dark); ellipse(7, -80, 3, 9);
    fill(30); circle(15, -71, 3); circle(26, -68, 3);
  },

  // koala hugging its trunk
  koala(a) {
    const fur = color(150, 150, 160), light = color(226, 226, 232), dark = color(105, 105, 115);
    noStroke();
    fill(fur); ellipse(0, -22, 30, 38);
    fill(light); ellipse(0, -18, 16, 22);
    fill(dark);
    ellipse(-13, -30, 11, 9); ellipse(13, -30, 11, 9);
    ellipse(-12, -8, 11, 8); ellipse(12, -8, 11, 8);
    koalaHead(0, -46 + (a.pose === 'hunch' ? 5 : 0), a.pose === 'sleep', fur, light);
  },

  // wombat: barrel body, no neck or tail, short legs, broad square nose
  wombat(a) {
    const fur = color(132, 116, 100), dark = color(98, 85, 72), nose = color(48, 42, 38);
    const hb = a.pose === 'eat' ? 3 + sin(frameCount * 0.3) * 1.2 : 0;
    noStroke();
    fill(dark); rect(-20, -9, 10, 9, 4); rect(8, -9, 10, 9, 4);
    fill(fur); rect(-30, -32, 52, 28, 16, 18, 10, 10);
    fill(255, 255, 255, 18); ellipse(-6, -26, 34, 10);
    fill(dark); rect(-24, -10, 11, 10, 4); rect(4, -10, 11, 10, 4);
    fill(225, 215, 195); circle(-14, -1, 3); circle(14, -1, 3);
    push();
    translate(18, -20 + hb);
    rotate(a.pose === 'eat' ? 0.25 : 0);
    fill(fur); rect(-6, -12, 24, 22, 10, 9, 8, 10);
    fill(dark); ellipse(0, -12, 7, 8); ellipse(7, -13, 7, 8);
    fill(nose); rect(13, -6, 9, 10, 3, 4, 4, 3);
    fill(90, 80, 72); circle(19, -3, 2);
    fill(20); circle(9, -4, 3);
    pop();
  },

  frog(a) {
    const al = a.alpha;
    noStroke();
    fill(95, 170, 85, al); ellipse(0, -5, 18, 11);
    fill(80, 150, 70, al); ellipse(-6, -2, 8, 5);
    fill(95, 170, 85, al); circle(3, -10, 7); circle(8, -10, 7);
    fill(20, al); circle(3.5, -10.5, 3); circle(8.5, -10.5, 3);
  },

  // sugar glider: small, grey, dark face stripe; spreads its gliding membrane in flight
  glider(a) {
    const fur = color(186, 186, 198), dark = color(84, 82, 92), belly = color(240, 236, 228);
    noStroke();
    if (a.flying) {
      fill(dark); ellipse(-24, -4, 18, 5);
      fill(fur); quad(-14, -9, 12, -9, 17, 1, -17, 1);
      fill(belly); ellipse(0, -4, 16, 7);
      fill(fur); ellipse(15, -5, 9, 8);
      fill(25); circle(16, -6, 3.5);
      return;
    }
    noFill(); stroke(dark); strokeWeight(4); bezier(-5, -6, -12, -2, -12, 10, -8, 16); noStroke();
    fill(fur); ellipse(0, -7, 14, 12); ellipse(6, -12, 10, 9);
    triangle(3, -15, 4, -21, 7, -15); triangle(7, -15, 9, -21, 10, -15);
    fill(dark); rect(5.2, -17, 1.6, 6);
    fill(25); circle(9, -13, 3.5);
  },
};

function koalaHead(x, y, sleep, fur, light) {
  fill(fur); circle(x - 12, y - 8, 17); circle(x + 12, y - 8, 17);
  fill(light); circle(x - 12, y - 8, 9); circle(x + 12, y - 8, 9);
  fill(fur); ellipse(x, y, 28, 24);
  fill(45, 40, 45); ellipse(x, y + 3, 8, 11);
  if (sleep) {
    stroke(45); strokeWeight(1.5); noFill();
    arc(x - 6, y - 3, 6, 4, 0, PI); arc(x + 6, y - 3, 6, 4, 0, PI);
    noStroke();
  } else {
    fill(30); circle(x - 6, y - 3, 4); circle(x + 6, y - 3, 4);
  }
}

// ---------------------------------------------------------
// SOUND — synthesised with the Web Audio API (no audio files)
//   noise + filter → rain and wind; oscillators → birds, crickets, frogs
// ---------------------------------------------------------
const Sfx = {
  ctx: null, master: null, on: true,

  // browsers only allow sound after a click or key press, so this runs on the first one
  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.on ? 0.9 : 0;
    this.master.connect(this.ctx.destination);
    // two seconds of white noise, reused by every noise sound
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.rain = this.loop('bandpass', 2000, 0.7); // mid frequencies → patter of rain
    this.wind = this.loop('lowpass', 380, 0.8);   // low frequencies → rumble of wind
  },

  // looping filtered noise with its own volume knob (starts silent)
  loop(type, freq, q) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
    return { f, g };
  },

  ready() { return this.ctx && this.ctx.state === 'running'; },

  // called every few frames: sound follows the weather and the time of day
  update() {
    if (!this.ready()) return;
    const t = this.ctx.currentTime;
    this.rain.g.gain.setTargetAtTime((env.rain / 100) * 0.35, t, 0.4);
    this.rain.f.frequency.setTargetAtTime(1200 + env.rain * 12, t, 0.4);
    this.wind.g.gain.setTargetAtTime((0.03 + windStrength() * 0.06) * 0.5, t, 0.6);
    const calm = 1 - env.rain / 100; // birds and crickets go quiet in heavy rain
    if (random() < 0.07 * calm * sky.daylight) this.chirp();
    if (random() < 0.06 * calm * sky.night) this.cricket();
  },

  // one note: pitch slides f1 → f2, volume has a quick attack and a fade out (envelope)
  tone(f1, f2, dur, type = 'sine', vol = 0.1, delay = 0) {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  },

  chirp() {
    const b = random(2400,4000), n = floor(random(2, 5));
    for (let i = 0; i < n; i++) this.tone(b, b * random(1.15, 1.5), 0.07, 'sine', 0.035, i * 0.13);
  },
  cricket() {
    const f = random(4200, 5200);
    for (let i = 0; i < 3; i++) this.tone(f, f * 0.98, 0.03, 'sine', 0.015, i * 0.06);
  },
  croak() { this.tone(170, 110, 0.12, 'square', 0.025); this.tone(170, 110, 0.12, 'square', 0.025, 0.18); },

  toggle() {
    this.on = !this.on;
    if (this.master) this.master.gain.setTargetAtTime(this.on ? 0.9 : 0, this.ctx.currentTime, 0.1);
    return this.on;
  },
};

// ---------------------------------------------------------
// INTERFACE: control panel (DOM) and HUD (canvas)
// ---------------------------------------------------------
function buildUI() {
  const panel = createDiv().id('panel');
  createElement('h2', '🌏 Blue Mountains Bushland').parent(panel);
  createDiv('A generative eucalyptus forest, NSW').addClass('sub').parent(panel);

  createDiv('Climate').addClass('section').parent(panel);
  ui.humidity = makeSlider(panel, '💦 Humidity', 0, 100, 55, (v) => `${v}%`);
  ui.rain = makeSlider(panel, '🌧️ Rainfall', 0, 100, 0, (v) => (v === 0 ? 'none' : `${round(v * 0.5)} mm/h`));
  ui.time = makeSlider(panel, '🕐 Time of day', 0, 23.75, timeOfDay, timeLabel, 0.25);
  ui.time.s.input(() => {
    timeOfDay = ui.time.s.value();
    prevTime = timeOfDay; // a jump on the slider should not fire dawn/dusk events
    ui.time.v.html(timeLabel(timeOfDay));
  });

  createDiv('World').addClass('section').parent(panel);
  const row = createDiv().addClass('row').parent(panel);
  createButton('🎲 New forest').parent(row).mousePressed(() => generateWorld());
  ui.cycleBtn = createButton('🌗 Day cycle: on').parent(row).mousePressed(toggleCycle);
  ui.soundBtn = createButton('🔊 Sound: on').parent(row).mousePressed(() => {
    Sfx.init();
    ui.soundBtn.html(Sfx.toggle() ? '🔊 Sound: on' : '🔇 Sound: off');
  });
  ui.panel = panel;
}

function makeSlider(parent, label, min, max, val, fmt, step = 1) {
  const wrap = createDiv().addClass('slider').parent(parent);
  createSpan(label).parent(wrap);
  const v = createSpan(fmt(val)).addClass('val').parent(wrap);
  const s = createSlider(min, max, val, step).parent(wrap);
  s.input(() => v.html(fmt(s.value())));
  return { s, v };
}

function drawHUD() {
  const w = 230, x = width - w - 14, y = 14;
  noStroke();
  fill(255, 253, 246, 230);
  rect(x, y, w, 132, 16);
  textAlign(LEFT, CENTER);
  fill(60, 58, 52);
  textSize(13);
  textStyle(BOLD);
  text('Ecosystem', x + 14, y + 18);
  textStyle(NORMAL);
  meter('💧 Soil', moisture, x + 14, y + 44, color(80, 145, 210));
  meter('🌿 Plants', health, x + 14, y + 68, color(100, 165, 80));
  textSize(12);
  fill(90);
  text(`🌡️ ${nf(temperature(), 1, 1)}°C     🕐 ${timeLabel(timeOfDay)}`, x + 14, y + 94);
  text(`🌱 Forest #${seed}`, x + 14, y + 114);
}

function meter(label, v, x, y, c) {
  textSize(12);
  fill(70);
  text(label, x, y);
  fill(230, 225, 212);
  rect(x + 78, y - 5, 124, 10, 5);
  fill(c);
  rect(x + 78, y - 5, 124 * constrain(v, 0, 1), 10, 5);
}

function notify(msg) {
  messages.push({ msg, t: millis() });
  if (messages.length > 4) messages.shift();
}

function drawMessages() {
  textAlign(LEFT, CENTER);
  textSize(14);
  let y = height - 50;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i], age = millis() - m.t;
    if (age > 7000) continue;
    const a = age < 300 ? age / 300 : age > 6000 ? 1 - (age - 6000) / 1000 : 1;
    noStroke();
    fill(25, 30, 25, 160 * a);
    rect(14, y - 15, textWidth(m.msg) + 26, 30, 15);
    fill(255, 255 * a);
    text(m.msg, 27, y);
    y -= 38;
  }
}

function drawHint() {
  let s = 'Drag or ← → to explore · N new forest · T pause time';
  if (!Sfx.ready()) s += ' · Click anywhere to enable sound 🔊';
  textAlign(RIGHT, CENTER);
  textSize(12);
  noStroke();
  fill(255, 255, 255, 200);
  text(s, width - 16, height - 16);
}

// ---------------------------------------------------------
// CAMERA & INPUT
// ---------------------------------------------------------
function updateCamera() {
  if (keyIsDown(LEFT_ARROW)) camVel -= 0.9;
  if (keyIsDown(RIGHT_ARROW)) camVel += 0.9;
  if (!dragging) {
    camX += camVel;
    camVel *= 0.88; // glide to a stop after a drag
  }
  camX = constrain(camX, 0, WORLD_W - width);
}

function overUI() {
  if (!ui.panel) return false;
  const r = ui.panel.elt.getBoundingClientRect();
  return mouseX >= r.left && mouseX <= r.right && mouseY >= r.top && mouseY <= r.bottom;
}

function mousePressed() {
  Sfx.init();
  if (!overUI()) dragging = true;
}

function mouseDragged() {
  if (!dragging) return;
  const dx = mouseX - pmouseX;
  camX = constrain(camX - dx, 0, WORLD_W - width);
  camVel = -dx;
}

function mouseReleased() { dragging = false; }

function keyPressed() {
  Sfx.init();
  if (key === 'n' || key === 'N') generateWorld();
  if (key === 't' || key === 'T') toggleCycle();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  ensureSkyLayer();
  generateWorld(seed);
}
