
// ---------------------------------------------------------------------
//  SETTINGS
// ---------------------------------------------------------------------
const GOLDEN_ANGLE = 137.507764;   // degrees
const SPLASH_LIFE  = 5000;         // how long a splash stays on screen (ms)
const GRAVITY      = 0.45;         // px / frame^2
const MAX_THROW    = 42;           // max throw speed (px / frame)
const ML_PER_PX    = 1 / 220;      // ml of tea lost per pixel of splash area
const FLOOR_H      = 40;           // height of the table at the bottom

// The three cup sizes the player can choose from
const CUPS = {
  500:  { label: '500 ml', w: 105, h: 150, speed: 2.6 },
  700:  { label: '700 ml', w: 125, h: 178, speed: 3.0 },
  1000: { label: '1 L',    w: 150, h: 210, speed: 3.4 },
};

// Colors
const TEA       = [214, 172, 124];
const TEA_DARK  = [128, 84, 48];
const TEA_LIGHT = [236, 207, 168];
const PEARL     = [52, 30, 18];

// ---------------------------------------------------------------------
//  GAME STATE
// ---------------------------------------------------------------------
let state = 'menu';       // 'menu' | 'play' | 'over'
let cup = null;           // the moving cup (see newCup)
let ball = null;          // the current Phyllotaxis (see spawnBall)
let splashes = [];        // splashes currently on screen
let floaters = [];        // "-xx ml" text that floats up after a hit
let stats = null;         // hits, total area, biggest splash...
let spin = 0;             // shared rotation angle for the spinning Phyllotaxis
let menuButtons = [];     // clickable cup-size buttons on the menu
let overReason = '';      // 'empty' or 'miss'
let overAt = 0;           // time to show the game-over screen (after the cup empties)
let respawnAt = 0;        // time to spawn the next Phyllotaxis
let mouseHist = [];       // recent mouse positions, used to measure throw speed

// ---------------------------------------------------------------------
function setup() {
  createCanvas(windowWidth, windowHeight);
  angleMode(DEGREES);
  textFont('Arial');
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}

// =====================================================================
//  TURTLE  —  a tiny turtle-graphics helper.
//  The turtle has a position and a heading. It can turn (right), move
//  forward along its heading, jump back to its starting point (home),
//  and stamp a dot where it stands.
// =====================================================================
class Turtle {
  constructor(x, y) {
    this.ox = x;          // home position
    this.oy = y;
    this.x = x;           // current position
    this.y = y;
    this.heading = 0;     // direction the turtle faces, in degrees
  }
  home()     { this.x = this.ox; this.y = this.oy; }
  right(a)   { this.heading += a; }
  forward(d) { this.x += d * cos(this.heading); this.y += d * sin(this.heading); }
  dot(s)     { circle(this.x, this.y, s); }
}

// PHYLLOTAXIS  —  the turtle starts at the center. At each step it draws
// a small dot, moves outward by a slowly increasing amount (c * sqrt(i)),
// then turns by the Golden Angle. `rot` spins the whole pattern.
function drawPhyllotaxis(cx, cy, scl, rot, col, n = 160) {
  const t = new Turtle(cx, cy);
  t.right(rot);
  noStroke();
  fill(col);
  const c = 2.5 * scl;
  for (let i = 0; i < n; i++) {
    t.home();
    t.forward(c * sqrt(i));
    t.dot(map(i, 0, n, 1.8, 5.4) * scl);   // outer dots are a bit bigger
    t.right(GOLDEN_ANGLE);
  }
}

// =====================================================================
//  CUP  —  the milk tea cup that slides across the floor.
//  Fields: cap (starting ml), vol (ml left), w/h (size), speed, x, dir.
// =====================================================================
function newCup(cap) {
  const c = CUPS[cap];
  const pearls = [];   // random boba pearl positions at the bottom of the cup
  for (let i = 0; i < 22; i++) pearls.push({ u: random(0.1, 0.9), v: random(0.0, 0.28), s: random(0.85, 1.15) });
  return {
    cap, vol: cap, w: c.w, h: c.h, speed: c.speed,
    x: width / 2, dir: random([-1, 1]), t: random(1000), pearls,
  };
}

// y position of the cup's opening (rim)
function cupTop() { return height - FLOOR_H - cup.h; }

// Move the cup sideways and bounce at the screen edges.
function updateCup() {
  cup.t += 1;
  // speed wobbles a little so the movement is harder to predict
  const v = cup.speed * (1 + 0.35 * sin(cup.t * 1.3));
  cup.x += cup.dir * v;
  const m = cup.w / 2 + 10;
  if (cup.x < m)         { cup.x = m;         cup.dir = 1; }
  if (cup.x > width - m) { cup.x = width - m; cup.dir = -1; }
}

// Draw the cup: straw, tea (its level drops as `vol` drops), pearls,
// the clear plastic body, the rim, and a label with the ml left.
function drawCup() {
  const top = cupTop();
  const bot = height - FLOOR_H;
  const wt = cup.w, wb = cup.w * 0.76;   // top and bottom widths
  const x = cup.x;

  // shadow
  noStroke();
  fill(0, 0, 0, 25);
  ellipse(x, bot + 4, wb * 1.25, 14);

  // straw (behind the cup)
  stroke(232, 90, 110);
  strokeWeight(11);
  strokeCap(ROUND);
  line(x + wt * 0.12, bot - 18, x + wt * 0.3, top - 55);

  // milk tea inside
  const frac = cup.vol / cup.cap;
  const inner = cup.h - 12;
  const lvlY = bot - 6 - inner * frac;
  const widthAt = (y) => lerp(wb, wt, (bot - y) / cup.h) - 10;
  if (frac > 0) {
    noStroke();
    fill(TEA);
    beginShape();
    vertex(x - widthAt(lvlY) / 2, lvlY);
    vertex(x + widthAt(lvlY) / 2, lvlY);
    vertex(x + widthAt(bot - 6) / 2, bot - 6);
    vertex(x - widthAt(bot - 6) / 2, bot - 6);
    endShape(CLOSE);
    // tea surface
    fill(TEA_LIGHT);
    ellipse(x, lvlY, widthAt(lvlY), 7);
  }

  // boba pearls
  noStroke();
  fill(PEARL);
  for (const p of cup.pearls) {
    const py = bot - 12 - p.v * cup.h;
    if (py < lvlY + 6) continue;
    const ww = widthAt(py) - 14;
    circle(x - ww / 2 + p.u * ww, py, 13 * p.s);
  }

  // clear plastic body
  stroke(120, 100, 85);
  strokeWeight(3);
  fill(255, 255, 255, 55);
  beginShape();
  vertex(x - wt / 2, top);
  vertex(x + wt / 2, top);
  vertex(x + wb / 2, bot);
  vertex(x - wb / 2, bot);
  endShape(CLOSE);

  // rim
  noStroke();
  fill(120, 100, 85);
  rect(x - wt / 2 - 6, top - 6, wt + 12, 9, 5);

  // label: only the amount of tea left
  noStroke();
  fill(255, 255, 255, 215);
  rectMode(CENTER);
  rect(x, top + cup.h * 0.38, wt * 0.66, 28, 8);
  rectMode(CORNER);
  fill(TEA_DARK);
  textAlign(CENTER, CENTER);
  textStyle(BOLD);
  textSize(14);
  text(max(0, round(cup.vol)) + ' ml', x, top + cup.h * 0.38);
  textStyle(NORMAL);
}

// =====================================================================
//  BALL  —  the Phyllotaxis the player drags and drops.
//  mode: 'idle' (waiting at the top) → 'drag' (held by the mouse)
//        → 'fall' (released, falling under gravity) → hit, or 'miss'.
// =====================================================================
function spawnBall() {
  ball = { x: width / 2, y: 78, vx: 0, vy: 0, r: 36, mode: 'idle', born: millis(), ox: 0, oy: 0 };
}

// Move the ball for this frame and check for a hit or a miss.
function updateBall() {
  if (!ball) return;

  if (ball.mode === 'idle') {
    ball.x = width / 2;
    ball.y = 78;
  }

  if (ball.mode === 'drag') {
    ball.x = constrain(mouseX + ball.ox, ball.r, width - ball.r);
    // can't drag it past the cup's rim: it has to be dropped in
    ball.y = constrain(mouseY + ball.oy, ball.r, cupTop() - ball.r - 6);
    mouseHist.push({ x: mouseX, y: mouseY, t: millis() });
    while (mouseHist.length > 12) mouseHist.shift();
  }

  if (ball.mode === 'fall' || ball.mode === 'miss') {
    const prevX = ball.x, prevY = ball.y;
    ball.vy += GRAVITY;
    ball.x += ball.vx;
    ball.y += ball.vy;

    // Did it cross the rim line this frame?
    const top = cupTop();
    if (ball.mode === 'fall' && prevY < top && ball.y >= top && ball.vy > 0) {
      // find the exact x where it crossed the rim
      const f = (top - prevY) / (ball.y - prevY);
      const xc = lerp(prevX, ball.x, f);
      if (abs(xc - cup.x) < cup.w / 2 + ball.r * 0.5) {
        const force = sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
        onHit(xc, force);
        return;
      } else {
        ball.mode = 'miss';   // missed: let it keep falling, then end the game
      }
    }

    const off = ball.y - ball.r > height || ball.x < -ball.r * 2 || ball.x > width + ball.r * 2;
    if (off) {
      ball = null;
      endGame('miss');
    }
  }
}

// Draw the ball, its glow while idle, and the throw-power ring while dragging.
function drawBall() {
  if (!ball) return;
  const age = millis() - ball.born;
  const grow = min(1, age / 300);
  const scl = easeOutBack(grow);   // pop-in animation when it spawns

  if (ball.mode === 'idle') {
    const hover = dist(mouseX, mouseY, ball.x, ball.y) < ball.r + 10;
    noStroke();
    fill(TEA[0], TEA[1], TEA[2], hover ? 90 : 45 + 25 * sin(millis() * 0.25));
    circle(ball.x, ball.y, (ball.r * 2 + 18) * scl);
    if (stats.hits === 0) {
      fill(TEA_DARK);
      textAlign(CENTER, TOP);
      textSize(14);
      text('Drag this and drop it into the cup ↓', ball.x, ball.y + ball.r + 16);
    }
  }

  if (ball.mode === 'drag') {
    // ring that shows the current throw power
    const v = throwVelocity();
    const p = min(1, sqrt(v.x * v.x + v.y * v.y) / MAX_THROW);
    noFill();
    stroke(TEA_DARK);
    strokeWeight(5);
    arc(ball.x, ball.y, ball.r * 2 + 22, ball.r * 2 + 22, -90, -90 + 360 * p);
  }

  const col = ball.mode === 'miss' ? color(150, 60, 60) : color(PEARL);
  const rotSpeed = ball.mode === 'fall' ? 3 : 1;
  drawPhyllotaxis(ball.x, ball.y, scl, spin * rotSpeed, col);
}

// Throw speed = how far the mouse moved over the last ~90 ms, in px/frame.
function throwVelocity() {
  const now = millis();
  const recent = mouseHist.filter(h => now - h.t < 90);
  if (recent.length < 2) return { x: 0, y: 0 };
  const a = recent[0], b = recent[recent.length - 1];
  const frames = max(1, (b.t - a.t) / 16.67);
  let vx = (b.x - a.x) / frames, vy = (b.y - a.y) / frames;
  const m = sqrt(vx * vx + vy * vy);
  if (m > MAX_THROW) { vx *= MAX_THROW / m; vy *= MAX_THROW / m; }
  return { x: vx, y: vy };
}

// =====================================================================
//  SPLASH  —  "Random Splat" shape + shoelace area
// =====================================================================

// Gauss's area formula ("shoelace algorithm"):
// sum over all points of ((x[i+1] + x[i]) * (y[i+1] - y[i])) / 2
function shoelaceArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    s += ((x1 + x0) * (y1 - y0)) / 2.0;
  }
  return abs(s);
}

// Build one splash centered at (cx, cy) with base radius R.
// Returns its shapes (main blob, droplets, pearls) and total area in pixels.
// All points are stored relative to the center so the splash can be scaled.
function makeSplash(cx, cy, R) {
  const seed = random(1000);
  const lobes = floor(random(5, 9));
  const ph = random(360);

  // Main blob: a many-sided polygon made with sin()/cos() like a circle,
  // but each point's radius is randomized (rounded lobes + Perlin noise).
  const main = [];
  const N = 200;
  let ks = [];
  for (let i = 0; i < N; i++) {
    const a = (i * 360) / N;
    const nz = noise(seed + 1.2 * cos(a) + 2, seed + 1.2 * sin(a) + 2);
    const lobe = sin(lobes * a + ph);
    ks.push(0.84 + 0.16 * lobe + 0.3 * (nz - 0.5) + 0.12 * pow(max(0, lobe), 3));
  }
  // smooth the radii (circular moving average) so the edge looks liquid
  for (let pass = 0; pass < 2; pass++) {
    ks = ks.map((_, i) => {
      let sum = 0;
      for (let d = -4; d <= 4; d++) sum += ks[(i + d + N) % N];
      return sum / 9;
    });
  }
  for (let i = 0; i < N; i++) {
    const a = (i * 360) / N;
    main.push([R * ks[i] * cos(a), R * ks[i] * sin(a)]);
  }

  // Droplets flying out around the blob
  const drops = [];
  const nd = floor(random(6, 12));
  for (let j = 0; j < nd; j++) {
    const a = random(360);
    const d = R * random(1.18, 1.65);
    const r = R * random(0.05, 0.15);
    const dcx = d * cos(a), dcy = d * sin(a);
    const pts = [];
    const dseed = random(1000);
    for (let i = 0; i < 28; i++) {
      const t = (i * 360) / 28;
      const wob = 1 + 0.18 * (noise(dseed + cos(t), dseed + sin(t)) - 0.5);
      // each droplet is stretched a bit along the direction it flies
      const lx = r * 1.35 * wob * cos(t), ly = r * wob * sin(t);
      pts.push([dcx + lx * cos(a) - ly * sin(a), dcy + lx * sin(a) + ly * cos(a)]);
    }
    drops.push(pts);
  }

  // A few boba pearls thrown out with the tea
  const pearls = [];
  const np = floor(random(2, 6));
  for (let j = 0; j < np; j++) {
    const a = random(360), d = R * random(0.1, 0.55);
    pearls.push([d * cos(a), d * sin(a), R * random(0.07, 0.1)]);
  }

  // Total area = main blob + all droplets
  let area = shoelaceArea(main);
  for (const d of drops) area += shoelaceArea(d);
  area = round(area);

  return { cx, cy, R, main, drops, pearls, area, born: millis() };
}

// Draw a splash: pop in, stay, fade out at the end of SPLASH_LIFE.
function drawSplash(s) {
  const age = millis() - s.born;
  const grow = easeOutBack(min(1, age / 260));
  const fade = age > SPLASH_LIFE - 900 ? map(age, SPLASH_LIFE - 900, SPLASH_LIFE, 1, 0) : 1;
  const A = 255 * fade;

  push();
  translate(s.cx, s.cy);
  scale(grow);

  stroke(TEA_DARK[0], TEA_DARK[1], TEA_DARK[2], A);
  strokeWeight(3 / max(grow, 0.2));
  strokeJoin(ROUND);
  fill(TEA[0], TEA[1], TEA[2], A);
  poly(s.main);
  for (const d of s.drops) poly(d);

  // lighter creamy layer
  noStroke();
  fill(TEA_LIGHT[0], TEA_LIGHT[1], TEA_LIGHT[2], A * 0.7);
  push();
  translate(-s.R * 0.08, -s.R * 0.08);
  scale(0.62);
  poly(s.main);
  pop();

  // pearls with a small highlight
  fill(PEARL[0], PEARL[1], PEARL[2], A);
  for (const [px, py, pr] of s.pearls) {
    circle(px, py, pr * 2);
    fill(255, 255, 255, A * 0.5);
    circle(px - pr * 0.35, py - pr * 0.35, pr * 0.5);
    fill(PEARL[0], PEARL[1], PEARL[2], A);
  }
  pop();

  // area in pixels
  const label = 'Area = ' + s.area.toLocaleString('en-US') + ' pixels';
  textAlign(CENTER, CENTER);
  textStyle(BOLD);
  textSize(constrain(s.R * 0.2, 15, 30));
  stroke(255, 255, 255, A * 0.9);
  strokeWeight(5);
  fill(60, 36, 20, A);
  text(label, s.cx, s.cy);
  textStyle(NORMAL);
  noStroke();
}

// Draw a closed polygon from an array of [x, y] points.
function poly(pts) {
  beginShape();
  for (const [x, y] of pts) vertex(x, y);
  endShape(CLOSE);
}

// =====================================================================
//  GAME FLOW
// =====================================================================

// Start a new round with the chosen cup size.
function startGame(cap) {
  cup = newCup(cap);
  splashes = [];
  floaters = [];
  stats = { hits: 0, totalArea: 0, maxArea: 0, mlOut: 0 };
  respawnAt = 0;
  spawnBall();
  state = 'play';
}

// Called when the Phyllotaxis lands in the cup.
// Splash size depends on impact speed; the cup loses ml based on the area.
function onHit(x, force) {
  ball = null;
  const R = constrain(map(force, 4, 40, 38, 180), 34, 200);
  const cx = constrain(x, R * 1.2, width - R * 1.2);
  const cy = constrain(cupTop() - R * 0.9 - random(10, 70), R * 1.1, height - R);
  const s = makeSplash(cx, cy, R);
  splashes.push(s);

  const ml = max(15, round(s.area * ML_PER_PX));
  const actual = min(ml, cup.vol);
  cup.vol -= actual;
  stats.hits++;
  stats.totalArea += s.area;
  stats.maxArea = max(stats.maxArea, s.area);
  stats.mlOut += actual;
  floaters.push({ x: cup.x, y: cupTop() - 20, txt: '-' + round(actual) + ' ml', born: millis() });

  cup.speed *= 1.07;   // the cup gets faster after every hit

  if (cup.vol <= 0) {
    cup.vol = 0;
    overReason = 'empty';
    overAt = millis() + 1400;   // let the last splash show before game over
  } else {
    respawnAt = millis() + 650; // next Phyllotaxis shortly after
  }
}

function endGame(reason) {
  overReason = reason;
  state = 'over';
}

// =====================================================================
//  DRAW LOOP
// =====================================================================
function draw() {
  spin += 1.6;
  drawBackground();

  if (state === 'menu') { drawMenu(); return; }

  if (state === 'play') {
    updateCup();
    updateBall();
    if (!ball && respawnAt && millis() > respawnAt) { respawnAt = 0; spawnBall(); }
    if (overAt && millis() > overAt) { overAt = 0; endGame('empty'); }
  }

  // remove splashes older than SPLASH_LIFE, draw the rest
  splashes = splashes.filter(s => millis() - s.born < SPLASH_LIFE);
  for (const s of splashes) drawSplash(s);

  drawCup();
  drawBall();
  drawFloaters();
  drawHUD();

  if (state === 'over') drawGameOver();
}

function drawBackground() {
  background(251, 243, 230);
  noStroke();
  fill(226, 205, 178);
  rect(0, height - FLOOR_H, width, FLOOR_H);
  fill(205, 180, 150);
  rect(0, height - FLOOR_H, width, 3);
}

// "-xx ml" text that floats up and fades after each hit
function drawFloaters() {
  floaters = floaters.filter(f => millis() - f.born < 1400);
  for (const f of floaters) {
    const t = (millis() - f.born) / 1400;
    fill(TEA_DARK[0], TEA_DARK[1], TEA_DARK[2], 255 * (1 - t));
    textAlign(CENTER, CENTER);
    textStyle(BOLD);
    textSize(18);
    text(f.txt, f.x, f.y - 50 * t);
    textStyle(NORMAL);
  }
}

// Info panel in the top-left corner
function drawHUD() {
  const pad = 16;
  noStroke();
  fill(255, 255, 255, 200);
  rect(pad, pad, 236, 112, 12);

  fill(60, 36, 20);
  textAlign(LEFT, TOP);
  textStyle(BOLD);
  textSize(15);
  text(CUPS[cup.cap].label + ' cup', pad + 14, pad + 12);
  textStyle(NORMAL);
  textSize(13);
  text('Left: ' + round(cup.vol) + ' / ' + cup.cap + ' ml', pad + 14, pad + 34);

  // tea level bar
  fill(235, 222, 205);
  rect(pad + 14, pad + 54, 208, 10, 5);
  fill(TEA);
  rect(pad + 14, pad + 54, 208 * (cup.vol / cup.cap), 10, 5);

  fill(60, 36, 20);
  text('Hits: ' + stats.hits, pad + 14, pad + 72);
  text('Total splash: ' + stats.totalArea.toLocaleString('en-US') + ' px', pad + 14, pad + 90);
}

// ---------------------------------------------------------------------
//  MENU  —  title, instructions and the three cup-size buttons
// ---------------------------------------------------------------------
function drawMenu() {
  // Everything is stacked top-to-bottom and centered vertically, and the
  // decorative Phyllotaxis shrinks on short screens =
  // so nothing overlaps.
  const scl = constrain((height - 300) / 95, 0.6, 2.2);
  const phyR = 2.5 * scl * sqrt(260) + 6 * scl;     // radius of the Phyllotaxis
  const blockH = phyR * 2 + 250;
  let y = max(10, (height - blockH) / 2);

  // decorative Phyllotaxis
  drawPhyllotaxis(width / 2, y + phyR, scl, spin, color(PEARL), 260);
  y += phyR * 2 + 24;

  fill(60, 36, 20);
  textAlign(CENTER, TOP);
  textStyle(BOLD);
  textSize(min(42, width * 0.08));
  text('Milk Tea Splash', width / 2, y);
  y += 54;

  textStyle(NORMAL);
  textSize(min(15, width * 0.032));
  textLeading(22);
  fill(110, 80, 55);
  text('Drag the Phyllotaxis and drop it into the moving milk tea cup.\nThe harder you throw, the bigger the splash. One miss and it\'s over!',
       width / 2, y);
  y += 64;

  textSize(16);
  fill(60, 36, 20);
  text('Choose your cup size:', width / 2, y);
  y += 32;

  textAlign(CENTER, CENTER);
  const caps = [500, 700, 1000];
  const bw = min(170, (width - 80) / 3), bh = 62, gap = 18;
  const total = caps.length * bw + (caps.length - 1) * gap;
  const by = y;
  menuButtons = [];
  caps.forEach((cap, i) => {
    const bx = width / 2 - total / 2 + i * (bw + gap);
    const hover = mouseX > bx && mouseX < bx + bw && mouseY > by && mouseY < by + bh;
    menuButtons.push({ x: bx, y: by, w: bw, h: bh, cap });
    noStroke();
    fill(hover ? color(TEA_DARK) : color(TEA));
    rect(bx, by + (hover ? 0 : 3), bw, bh, 14);
    fill(255);
    textStyle(BOLD);
    textSize(22);
    text(CUPS[cap].label, bx + bw / 2, by + bh / 2 + (hover ? 0 : 3));
    textStyle(NORMAL);
  });
  cursor(menuButtons.some(b => mouseX > b.x && mouseX < b.x + b.w && mouseY > b.y && mouseY < b.y + b.h) ? HAND : ARROW);
}

// ---------------------------------------------------------------------
//  GAME OVER  —  result card with stats and a "Play again" button
// ---------------------------------------------------------------------
function drawGameOver() {
  noStroke();
  fill(40, 25, 15, 120);
  rect(0, 0, width, height);

  const w = min(380, width - 40), h = 250;
  const x = width / 2 - w / 2, y = height / 2 - h / 2;
  fill(255, 250, 242);
  rect(x, y, w, h, 18);

  textAlign(CENTER, CENTER);
  fill(60, 36, 20);
  textStyle(BOLD);
  textSize(26);
  text(overReason === 'empty' ? 'The cup is empty! 🎉' : 'You missed the cup!', width / 2, y + 42);
  textStyle(NORMAL);
  textSize(15);
  fill(90, 62, 40);
  const lines = [
    'Cup: ' + CUPS[cup.cap].label + '   ·   Left: ' + round(cup.vol) + ' ml',
    'Hits: ' + stats.hits,
    'Total splash area: ' + stats.totalArea.toLocaleString('en-US') + ' px',
    'Biggest splash: ' + stats.maxArea.toLocaleString('en-US') + ' px',
  ];
  lines.forEach((l, i) => text(l, width / 2, y + 88 + i * 24));

  fill(TEA_DARK);
  rect(width / 2 - 80, y + h - 56, 160, 40, 12);
  fill(255);
  textStyle(BOLD);
  text('Play again', width / 2, y + h - 36);
  textStyle(NORMAL);
}

// =====================================================================
//  INPUT
// =====================================================================
function mousePressed() {
  // menu: pick a cup size
  if (state === 'menu') {
    for (const b of menuButtons) {
      if (mouseX > b.x && mouseX < b.x + b.w && mouseY > b.y && mouseY < b.y + b.h) {
        cursor(ARROW);
        startGame(b.cap);
        return false;
      }
    }
    return false;
  }

  // game over: click anywhere to go back to the menu
  if (state === 'over') {
    state = 'menu';
    return false;
  }

  // playing: grab the Phyllotaxis if the mouse is on it
  if (state === 'play' && ball && ball.mode === 'idle' &&
      dist(mouseX, mouseY, ball.x, ball.y) < ball.r + 14) {
    ball.mode = 'drag';
    ball.ox = ball.x - mouseX;
    ball.oy = ball.y - mouseY;
    mouseHist = [{ x: mouseX, y: mouseY, t: millis() }];
  }
  return false;
}

// Releasing the mouse throws the Phyllotaxis with the mouse's current speed.
function mouseReleased() {
  if (state === 'play' && ball && ball.mode === 'drag') {
    const v = throwVelocity();
    ball.vx = v.x;
    ball.vy = v.y;
    ball.mode = 'fall';
  }
  return false;
}

// ---------------------------------------------------------------------
// Easing for the "pop" animations (slight overshoot, then settle).
function easeOutBack(t) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * pow(t - 1, 3) + c1 * pow(t - 1, 2);
}
