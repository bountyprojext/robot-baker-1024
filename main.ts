// Robot baker, drawn from scratch with plain geometry.
// Internal canvas is 2x and box-downsampled, which gives soft edges
// without any graphics library. Only Node built-ins are used.
import { deflateSync } from "node:zlib";
import { writeFileSync, existsSync, statSync } from "node:fs";

const OUT = 1024;
const SS = 2;                 // supersampling factor
const W = OUT * SS;
const H = OUT * SS;
const px = new Uint8Array(W * H * 3);

type RGB = [number, number, number];
const C = {
  ink:      [58, 40, 34] as RGB,     // warm near-black for outlines
  wallTop:  [252, 231, 199] as RGB,
  wallBot:  [246, 205, 158] as RGB,
  floor:    [176, 116, 78] as RGB,
  floorDk:  [150, 94, 60] as RGB,
  wood:     [140, 88, 52] as RGB,
  woodLt:   [178, 120, 74] as RGB,
  sky:      [168, 216, 238] as RGB,
  sun:      [255, 205, 84] as RGB,
  ovenBody: [96, 84, 92] as RGB,
  ovenDk:   [52, 44, 54] as RGB,
  ovenGlow: [255, 150, 64] as RGB,
  teal:     [64, 168, 158] as RGB,
  tealDk:   [38, 122, 116] as RGB,
  tealLt:   [140, 214, 200] as RGB,
  cream:    [255, 248, 232] as RGB,
  face:     [255, 240, 214] as RGB,
  cheek:    [250, 150, 138] as RGB,
  crust:    [198, 124, 52] as RGB,
  crustDk:  [158, 88, 34] as RGB,
  crumb:    [244, 205, 140] as RGB,
  flour:    [255, 255, 250] as RGB,
  red:      [214, 84, 72] as RGB,
  yellow:   [255, 196, 64] as RGB,
  steam:    [255, 255, 255] as RGB,
};

function blend(x: number, y: number, col: RGB, a: number) {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const i = (y * W + x) * 3;
  px[i]     = px[i]     + (col[0] - px[i])     * a;
  px[i + 1] = px[i + 1] + (col[1] - px[i + 1]) * a;
  px[i + 2] = px[i + 2] + (col[2] - px[i + 2]) * a;
}

// Fill every internal pixel whose centre (in 1024-space) passes `inside`.
function fill(x0: number, y0: number, x1: number, y1: number,
              inside: (x: number, y: number) => boolean,
              col: RGB, alpha = 1) {
  const ix0 = Math.max(0, Math.floor(x0 * SS)), ix1 = Math.min(W - 1, Math.ceil(x1 * SS));
  const iy0 = Math.max(0, Math.floor(y0 * SS)), iy1 = Math.min(H - 1, Math.ceil(y1 * SS));
  for (let y = iy0; y <= iy1; y++) {
    const cy = (y + 0.5) / SS;
    for (let x = ix0; x <= ix1; x++) {
      if (inside((x + 0.5) / SS, cy)) blend(x, y, col, alpha);
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number,
                 col: RGB, alpha = 1, rot = 0) {
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const ext = Math.max(rx, ry) + 2;
  fill(cx - ext, cy - ext, cx + ext, cy + ext, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cs + dy * sn) / rx, v = (-dx * sn + dy * cs) / ry;
    return u * u + v * v <= 1;
  }, col, alpha);
}
const circle = (cx: number, cy: number, r: number, col: RGB, a = 1) =>
  ellipse(cx, cy, r, r, col, a);

// Rounded rectangle via signed distance.
function rrect(cx: number, cy: number, w: number, h: number, r: number,
               col: RGB, alpha = 1) {
  fill(cx - w / 2 - 2, cy - h / 2 - 2, cx + w / 2 + 2, cy + h / 2 + 2, (x, y) => {
    const qx = Math.abs(x - cx) - (w / 2 - r);
    const qy = Math.abs(y - cy) - (h / 2 - r);
    const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
    return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) <= r;
  }, col, alpha);
}

// Thick line segment with round caps.
function capsule(x1: number, y1: number, x2: number, y2: number,
                 halfW: number, col: RGB, alpha = 1) {
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
  fill(Math.min(x1, x2) - halfW - 2, Math.min(y1, y2) - halfW - 2,
       Math.max(x1, x2) + halfW + 2, Math.max(y1, y2) + halfW + 2, (x, y) => {
    let t = ((x - x1) * dx + (y - y1) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) <= halfW;
  }, col, alpha);
}

function polygon(pts: [number, number][], col: RGB, alpha = 1) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  fill(Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2,
    (x, y) => {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
          inside = !inside;
      }
      return inside;
    }, col, alpha);
}

// Four-point sparkle star.
function sparkle(cx: number, cy: number, r: number, col: RGB) {
  const t = r * 0.22;
  polygon([[cx, cy - r], [cx + t, cy - t], [cx + r, cy], [cx + t, cy + t],
           [cx, cy + r], [cx - t, cy + t], [cx - r, cy], [cx - t, cy - t]], col);
}

// Outlined ellipse: ink shell first, colour on top.
function oEllipse(cx: number, cy: number, rx: number, ry: number,
                  col: RGB, rot = 0, shell = 7) {
  ellipse(cx, cy, rx + shell, ry + shell, C.ink, 1, rot);
  ellipse(cx, cy, rx, ry, col, 1, rot);
}
function oRrect(cx: number, cy: number, w: number, h: number, r: number,
                col: RGB, shell = 7) {
  rrect(cx, cy, w + shell * 2, h + shell * 2, r + shell, C.ink);
  rrect(cx, cy, w, h, r, col);
}
function oCapsule(x1: number, y1: number, x2: number, y2: number,
                  halfW: number, col: RGB, shell = 6) {
  capsule(x1, y1, x2, y2, halfW + shell, C.ink);
  capsule(x1, y1, x2, y2, halfW, col);
}

// ---------------------------------------------------------------- scene ---
function backdrop() {
  // warm wall, gentle vertical gradient
  for (let y = 0; y < H; y++) {
    const t = y / H;
    const col: RGB = [
      C.wallTop[0] + (C.wallBot[0] - C.wallTop[0]) * t,
      C.wallTop[1] + (C.wallBot[1] - C.wallTop[1]) * t,
      C.wallTop[2] + (C.wallBot[2] - C.wallTop[2]) * t,
    ];
    for (let x = 0; x < W; x++) blend(x, y, col, 1);
  }
  // faint wall tiles
  for (let gx = 64; gx < 1024; gx += 128) capsule(gx, 0, gx, 742, 1.6, C.woodLt, 0.16);
  for (let gy = 96; gy < 742; gy += 128) capsule(0, gy, 1024, gy, 1.6, C.woodLt, 0.16);

  // window, upper left: sky, sun, one cloud, wooden frame
  oRrect(158, 208, 236, 300, 26, C.sky);
  circle(104, 132, 40, C.sun);
  ellipse(196, 176, 58, 26, C.flour, 0.95);
  ellipse(160, 190, 44, 20, C.flour, 0.95);
  capsule(158, 62, 158, 354, 7, C.wood);
  capsule(46, 208, 270, 208, 7, C.wood);
  rrect(158, 372, 272, 26, 10, C.wood);            // sill
  // little plant on the sill
  polygon([[222, 372], [268, 372], [258, 326], [232, 326]], C.red);
  circle(245, 306, 20, C.tealDk);
  circle(226, 320, 15, C.teal);
  circle(264, 320, 15, C.teal);

  // oven, right side: body, glowing window, dial, handle
  oRrect(864, 540, 252, 420, 30, C.ovenBody);
  rrect(864, 408, 252, 64, 20, C.ovenDk);          // control strip
  circle(798, 408, 21, C.cream);                   // timer dial
  capsule(798, 408, 798, 392, 4, C.red);           // needle at twelve: done!
  capsule(798, 408, 810, 414, 4, C.ink);
  circle(872, 408, 13, C.cream);
  circle(922, 408, 13, C.cream);
  capsule(770, 462, 958, 462, 9, C.cream);         // handle
  oRrect(864, 596, 196, 208, 24, C.ovenDk);
  rrect(864, 596, 168, 180, 18, C.ovenGlow);
  ellipse(864, 640, 66, 34, C.crustDk, 0.55);      // next loaf silhouette
  capsule(800, 528, 880, 560, 7, C.flour, 0.35);   // glass glint

  // counter band behind the robot + floor
  rrect(512, 762, 1060, 44, 8, C.woodLt);
  rrect(512, 786, 1060, 14, 6, C.wood);
  fill(0, 792, 1024, 1024, () => true, C.floor);
  for (let fx = -200; fx < 1100; fx += 170)
    capsule(fx, 1024, fx + 130, 792, 3, C.floorDk, 0.5);
  capsule(0, 792, 1024, 792, 4, C.floorDk);

  // flour spill and dusty footprints on the floor
  ellipse(512, 946, 300, 52, C.flour, 0.5);
  ellipse(350, 922, 90, 24, C.flour, 0.55);
  ellipse(690, 930, 110, 26, C.flour, 0.55);
  ellipse(300, 968, 34, 14, C.flour, 0.8, 0.4);
  ellipse(726, 972, 34, 14, C.flour, 0.8, -0.4);
}

function robotBody() {
  // soft ground shadow
  ellipse(512, 952, 250, 40, C.ink, 0.22);
  // stubby legs and big shoes
  oCapsule(446, 838, 438, 906, 30, C.tealDk);
  oCapsule(578, 838, 586, 906, 30, C.tealDk);
  oEllipse(428, 926, 66, 30, C.red);
  oEllipse(596, 926, 66, 30, C.red);
  ellipse(404, 914, 26, 11, C.flour, 0.75);        // flour on the shoes
  ellipse(620, 912, 22, 10, C.flour, 0.75);

  // round torso
  oRrect(512, 690, 356, 330, 120, C.teal);
  ellipse(512, 600, 150, 60, C.tealLt, 0.5);       // top light
  // apron with a pocket
  polygon([[420, 616], [604, 616], [636, 838], [388, 838]], C.cream);
  capsule(420, 616, 388, 838, 4, C.ink, 0.55);
  capsule(604, 616, 636, 838, 4, C.ink, 0.55);
  capsule(420, 616, 604, 616, 4, C.ink, 0.55);
  rrect(512, 778, 120, 76, 14, C.face);
  capsule(452, 748, 572, 748, 4, C.ink, 0.5);
  // flour handprint smeared low on the apron, below the loaf
  ellipse(438, 798, 26, 30, C.flour, 0.9, 0.3);
  for (const [fx, fy] of [[416, 762], [436, 754], [456, 758], [470, 770]] as const)
    ellipse(fx, fy, 8, 15, C.flour, 0.9, 0.2);
  ellipse(596, 806, 36, 18, C.flour, 0.65, -0.4);
}

function robotHead() {
  // ear caps and neck
  oEllipse(318, 392, 34, 52, C.red);
  oEllipse(706, 392, 34, 52, C.red);
  rrect(512, 540, 90, 44, 12, C.tealDk);
  // big friendly head
  oRrect(512, 392, 384, 312, 110, C.face);
  // flour dust: forehead smear, cheek patch, chin dab
  ellipse(396, 308, 58, 24, C.flour, 0.95, -0.25);
  ellipse(364, 326, 30, 16, C.flour, 0.9, 0.3);
  ellipse(648, 448, 40, 27, C.flour, 0.85, 0.4);
  ellipse(486, 520, 32, 15, C.flour, 0.8, 0.15);

  // brows arched high: pure pride
  capsule(384, 334, 418, 322, 9, C.ink);
  capsule(418, 322, 452, 334, 9, C.ink);
  capsule(572, 334, 606, 322, 9, C.ink);
  capsule(606, 322, 640, 334, 9, C.ink);
  // eyes glancing up at the loaf, sparkles inside
  oEllipse(418, 392, 34, 46, C.ink, 0, 0);
  oEllipse(606, 392, 34, 46, C.ink, 0, 0);
  circle(430, 372, 13, C.flour);
  circle(618, 372, 13, C.flour);
  circle(408, 404, 6, C.flour);
  circle(596, 404, 6, C.flour);
  // rosy cheeks
  ellipse(372, 462, 38, 22, C.cheek, 0.85);
  ellipse(652, 462, 38, 22, C.cheek, 0.85);
  // open grin with tongue
  ellipse(512, 468, 52, 40, C.ink);
  ellipse(512, 452, 52, 26, C.face);               // carve the top: smile arc
  ellipse(512, 486, 30, 16, C.cheek);
  capsule(464, 456, 560, 456, 5, C.ink);

  // chef hat, knocked charmingly sideways
  const tilt = -0.16, hx = 548, hy = 196;
  const rot = (x: number, y: number): [number, number] => {
    const dx = x - hx, dy = y - hy;
    return [hx + dx * Math.cos(tilt) - dy * Math.sin(tilt),
            hy + dx * Math.sin(tilt) + dy * Math.cos(tilt)];
  };
  for (const [bx, by, br] of [[452, 196, 62], [548, 158, 76], [644, 196, 62],
                              [500, 214, 56], [596, 214, 56]] as const) {
    const [x, y] = rot(bx, by);
    circle(x, y, br + 7, C.ink);
  }
  for (const [bx, by, br] of [[452, 196, 62], [548, 158, 76], [644, 196, 62],
                              [500, 214, 56], [596, 214, 56]] as const) {
    const [x, y] = rot(bx, by);
    circle(x, y, br, C.flour);
  }
  const band = [rot(446, 238), rot(650, 238), rot(650, 288), rot(446, 288)];
  polygon(band.map(([x, y]) => [x, y + 8] as [number, number]), C.ink);
  polygon(band, C.cream);
  const [fx, fy] = rot(600, 210);                  // flour blob on the hat too
  ellipse(fx, fy, 34, 20, C.face, 0.9, tilt);
}

// The star: one gloriously lopsided sourdough, held high and tilted.
// Left side plump and proud, right side drooping like it gave up halfway.
function loaf() {
  const ang = -0.30;                               // whole loaf tips up-left
  // ink shell (union of two ellipses)
  ellipse(470, 674, 248, 144, C.ink, 1, ang);
  ellipse(676, 738, 142, 102, C.ink, 1, ang - 0.25);
  // crust
  ellipse(470, 674, 238, 134, C.crust, 1, ang);
  ellipse(676, 738, 132, 92, C.crust, 1, ang - 0.25);
  // baked shading: darker belly, golden crown
  ellipse(492, 728, 206, 88, C.crustDk, 0.55, ang);
  ellipse(444, 614, 182, 78, [222, 152, 74], 0.8, ang);
  ellipse(688, 766, 96, 56, C.crustDk, 0.5, ang - 0.25);
  // scoring slashes opening pale along the crown
  for (const [sx, sy, sl] of [[336, 622, 36], [450, 582, 40], [560, 572, 36]] as const) {
    const dx = Math.cos(ang + 0.35) * sl, dy = Math.sin(ang + 0.35) * sl;
    capsule(sx - dx, sy - dy, sx + dx, sy + dy, 14, C.crumb);
    capsule(sx - dx, sy - dy, sx + dx, sy + dy, 6, C.cream);
  }
  // a shy slash on the droopy end
  capsule(654, 692, 708, 724, 10, C.crumb);
  // flour dusting still on the crust: pale, thin, broken up
  ellipse(384, 676, 52, 20, C.flour, 0.38, ang);
  ellipse(424, 700, 34, 14, C.flour, 0.32, ang);
  ellipse(588, 656, 38, 16, C.flour, 0.34, ang);
  ellipse(714, 748, 32, 14, C.flour, 0.3, ang);
}

// Shoulders peek beside the loaf; arms swing wide around it (drawn before
// the loaf, so only the parts outside its silhouette stay visible).
function arms() {
  oEllipse(326, 600, 46, 46, C.teal);
  oEllipse(698, 600, 46, 46, C.teal);
  oCapsule(326, 612, 240, 714, 32, C.teal);
  oCapsule(240, 714, 282, 780, 30, C.teal);
  oCapsule(698, 612, 788, 738, 32, C.teal);
  oCapsule(788, 738, 752, 802, 30, C.teal);
  ellipse(252, 700, 22, 12, C.flour, 0.7, 0.9);    // floury forearms
  ellipse(776, 724, 22, 12, C.flour, 0.7, -0.9);
}

// Mitten hands cupping the loaf from underneath, fingertips on the crust.
function hands() {
  oEllipse(290, 792, 52, 38, C.tealLt);
  oEllipse(744, 816, 52, 38, C.tealLt);
  for (const fx of [254, 290, 326])
    oCapsule(fx, 790, fx - 3, 760, 15, C.tealLt, 5);
  for (const fx of [708, 744, 780])
    oCapsule(fx, 814, fx + 3, 784, 15, C.tealLt, 5);
  ellipse(276, 804, 20, 10, C.flour, 0.75, 0.3);    // floury palms
  ellipse(760, 828, 20, 10, C.flour, 0.75, -0.3);
}

function finishingTouches() {
  // flour dusted across the apron strip peeking under the loaf
  ellipse(496, 828, 66, 11, C.flour, 0.8, 0.05);
  ellipse(560, 820, 30, 8, C.flour, 0.7, -0.1);
  // steam curls off the two ends of the crust, clear of the face
  for (const [sx, sy] of [[284, 562], [754, 612]] as const) {
    let x = sx, y = sy;
    for (let i = 1; i <= 10; i++) {
      const nx = sx + Math.sin(i * 0.85) * 14, ny = sy - i * 11;
      capsule(x, y, nx, ny, 7.5 - i * 0.45, [198, 172, 146], 0.45);
      x = nx; y = ny;
    }
  }
  // pride sparkles around the loaf
  sparkle(176, 540, 28, C.yellow);
  sparkle(884, 268, 22, C.yellow);
  sparkle(148, 676, 16, C.yellow);
  // drifting flour motes
  for (const [mx, my, mr] of [[238, 430, 7], [806, 350, 6], [700, 300, 5],
                              [300, 300, 5], [862, 660, 6], [168, 720, 6]] as const)
    circle(mx, my, mr, C.flour, 0.85);
}

// ------------------------------------------------------------- PNG out ----
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(): Buffer {
  // box-downsample the supersampled canvas to 1024x1024
  const raw = Buffer.alloc(OUT * (1 + OUT * 3));
  for (let y = 0; y < OUT; y++) {
    const row = y * (1 + OUT * 3);
    raw[row] = 0;                                  // filter: none
    for (let x = 0; x < OUT; x++) {
      for (let ch = 0; ch < 3; ch++) {
        let sum = 0;
        for (let dy = 0; dy < SS; dy++)
          for (let dx = 0; dx < SS; dx++)
            sum += px[((y * SS + dy) * W + x * SS + dx) * 3 + ch];
        raw[row + 1 + x * 3 + ch] = Math.round(sum / (SS * SS));
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(OUT, 0); ihdr.writeUInt32BE(OUT, 4);
  ihdr[8] = 8; ihdr[9] = 2;                        // 8-bit truecolour RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

backdrop();
robotBody();
arms();
robotHead();
loaf();
hands();
finishingTouches();

const png = encodePng();
const dest = existsSync("/output") ? "/output/entry.png" : "./entry.png";
writeFileSync(dest, png);
const size = statSync(dest).size;
console.log(`wrote ${dest}: ${OUT}x${OUT}, ${size} bytes (${(size / 1024).toFixed(1)} KiB)`);
if (size > 1024 * 1024) throw new Error("entry.png exceeds the 1 MiB gate");
