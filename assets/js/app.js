
'use strict';
const $ = (id) => document.getElementById(id),
  W = 280,
  H = 140,
  N = W * H,
  U = 0.058,
  EX = [0, 1, 0, -1, 0, 1, -1, -1, 1],
  EY = [0, 0, 1, 0, -1, 1, 1, -1, -1],
  OP = [0, 3, 4, 1, 2, 7, 8, 5, 6],
  WT = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36],
  rhoAir = 1.225;
let f = new Float32Array(N * 9),
  g = new Float32Array(N * 9),
  rho = new Float32Array(N),
  ux = new Float32Array(N),
  uy = new Float32Array(N),
  solid = new Uint8Array(N),
  neighbors = new Int32Array(N * 9),
  poly = [],
  custom = [
    [-0.5, 0],
    [0.2, -0.2],
    [0.5, 0],
    [0.2, 0.2],
  ],
  cx = 86,
  cy = 70,
  steps = 0,
  tau = 0.56,
  omega = 1 / tau,
  fx = 0,
  fy = 0,
  avgX = 0,
  avgY = 0,
  history = [],
  running = true,
  mode = 'velocity',
  drawing = false,
  vertices = [],
  dragStart = null,
  failed = false,
  stats = { lo: 1, hi: 1, mach: 0 },
  lastRender = 0;
const canvas = $('flow'),
  ctx = canvas.getContext('2d'),
  raster = document.createElement('canvas');
raster.width = W;
raster.height = H;
const rc = raster.getContext('2d'),
  im = rc.createImageData(W, H);
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++)
    for (let k = 0; k < 9; k++) {
      let xx = x + EX[k],
        yy = y + EY[k];
      neighbors[(y * W + x) * 9 + k] = xx >= 0 && xx < W && yy >= 0 && yy < H ? yy * W + xx : -1;
    }
function equilibrium(k, r, u, v) {
  let eu = EX[k] * u + EY[k] * v;
  return WT[k] * r * (1 + 3 * eu + 4.5 * eu * eu - 1.5 * (u * u + v * v));
}
function airfoil(code) {
  let m = +code[0] / 100,
    p = +code[1] / 10,
    t = +code.slice(2) / 100,
    upper = [],
    lower = [];
  for (let j = 0; j <= 100; j++) {
    let x = 0.5 * (1 - Math.cos((Math.PI * j) / 100)),
      yt = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4),
      yc = 0,
      dy = 0;
    if (m && p) {
      if (x < p) {
        yc = (m / p ** 2) * (2 * p * x - x * x);
        dy = ((2 * m) / p ** 2) * (p - x);
      } else {
        yc = (m / (1 - p) ** 2) * (1 - 2 * p + 2 * p * x - x * x);
        dy = ((2 * m) / (1 - p) ** 2) * (p - x);
      }
    }
    let a = Math.atan(dy);
    upper.push([x - yt * Math.sin(a) - 0.5, -yc - yt * Math.cos(a)]);
    lower.push([x + yt * Math.sin(a) - 0.5, -yc + yt * Math.cos(a)]);
  }
  return upper.concat(lower.reverse());
}
function shapePoints() {
  let s = $('shape').value;
  if (/^\d{4}$/.test(s)) return airfoil(s);
  if (s === 'empty') return [];
  if (s === 'circle')
    return Array.from({ length: 100 }, (_, i) => [
      0.5 * Math.cos((i * Math.PI) / 50),
      0.5 * Math.sin((i * Math.PI) / 50),
    ]);
  if (s === 'car')
    return [
      [-0.5, 0.09],
      [-0.5, -0.025],
      [-0.42, -0.075],
      [-0.23, -0.085],
      [-0.12, -0.22],
      [0.08, -0.24],
      [0.26, -0.17],
      [0.45, -0.07],
      [0.5, 0.005],
      [0.48, 0.1],
      [-0.47, 0.1],
    ];
  if (s === 'truck')
    return [
      [-0.5, 0.16],
      [-0.5, -0.15],
      [-0.44, -0.28],
      [0.46, -0.28],
      [0.5, -0.25],
      [0.5, 0.16],
    ];
  return custom;
}
function inside(x, y, p) {
  let z = false;
  for (let a = 0, b = p.length - 1; a < p.length; b = a++) {
    let A = p[a],
      B = p[b];
    if (A[1] > y != B[1] > y && x < ((B[0] - A[0]) * (y - A[1])) / (B[1] - A[1]) + A[0]) z = !z;
  }
  return z;
}
function originalGeom() {
  let size = +$('size').value,
    a = (+$('alpha').value * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  poly = shapePoints().map(([x, y]) => [cx + size * (x * c - y * s), cy + size * (x * s + y * c)]);
  solid.fill(0);
  if (poly.length) {
    let minX = Math.max(2, Math.floor(Math.min(...poly.map((p) => p[0])))),
      maxX = Math.min(W - 3, Math.ceil(Math.max(...poly.map((p) => p[0])))),
      minY = Math.max(2, Math.floor(Math.min(...poly.map((p) => p[1])))),
      maxY = Math.min(H - 3, Math.ceil(Math.max(...poly.map((p) => p[1]))));
    for (let y = minY; y <= maxY; y++)
      for (let x = minX; x <= maxX; x++) if (inside(x + 0.5, y + 0.5, poly)) solid[y * W + x] = 1;
  }
}
function geom() {
  if ($('shape').value !== 'mesh') {
    worldSegments = [];
    originalGeom();
    return;
  }
  poly = [];
  solid.fill(0);
  let scale = +$('size').value,
    a = (+$('alpha').value * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  let transform = ([x, y]) => [cx + scale * (x * c - y * s), cy + scale * (x * s + y * c)];
  worldSegments = activeSegments.map(([a, b]) => [transform(a), transform(b)]);
  if (activeTriangles.length) {
    for (let tri of activeTriangles) {
      let t = tri.map(transform);
      let yl = Math.max(2, Math.floor(Math.min(...t.map((p) => p[1])))),
        yh = Math.min(H - 3, Math.ceil(Math.max(...t.map((p) => p[1]))));
      for (let y = yl; y <= yh; y++) {
        let xs = [];
        for (let j = 0; j < 3; j++) {
          let a = t[j],
            b = t[(j + 1) % 3];
          if (a[1] > y + 0.5 !== b[1] > y + 0.5)
            xs.push(a[0] + ((b[0] - a[0]) * (y + 0.5 - a[1])) / (b[1] - a[1]));
        }
        if (xs.length >= 2) {
          let l = Math.max(2, Math.ceil(Math.min(...xs) - 0.5)),
            r = Math.min(W - 3, Math.floor(Math.max(...xs) - 0.5));
          for (let x = l; x <= r; x++) solid[y * W + x] = 1;
        }
      }
    }
    return;
  }
  for (let y = 2; y < H - 2; y++) {
    let xs = [];
    for (let [a, b] of worldSegments) {
      if (a[1] > y + 0.5 !== b[1] > y + 0.5) xs.push(a[0] + ((b[0] - a[0]) * (y + 0.5 - a[1])) / (b[1] - a[1]));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      let x0 = Math.max(2, Math.ceil(xs[i] - 0.5)),
        x1 = Math.min(W - 3, Math.floor(xs[i + 1] - 0.5));
      for (let x = x0; x <= x1; x++) solid[y * W + x] = 1;
    }
  }
}
function init() {
  geom();
  $('warning').hidden = true;
  if ($('shape').value !== 'empty' && !solid.some(Boolean)) {
    $('warning').hidden = false;
    $('warning').textContent = 'No resolved solid cells. Try another plane or a larger scale.';
    running = false;
  }
  tau = 0.5 + (3 * U * +$('size').value) / +$('re').value;
  omega = 1 / tau;
  steps = 0;
  fx = fy = avgX = avgY = 0;
  history = [];
  failed = false;
  for (let i = 0; i < N; i++) {
    rho[i] = 1;
    ux[i] = solid[i] ? 0 : U;
    uy[i] = 0;
    for (let k = 0; k < 9; k++) f[i * 9 + k] = equilibrium(k, 1, U, 0);
  }
  g.fill(0);
  stats = { lo: 1, hi: 1, mach: U * Math.sqrt(3) };
  labels();
  render();
}
function boundary(i) {
  let o = i * 9;
  for (let k = 0; k < 9; k++) g[o + k] = equilibrium(k, 1, U, 0);
}
function step() {
  let sx = 0,
    sy = 0,
    lo = 10,
    hi = 0,
    maxV = 0;
  for (let i = 0; i < N; i++) {
    if (solid[i]) continue;
    let o = i * 9,
      r = 0,
      jx = 0,
      jy = 0;
    for (let k = 0; k < 9; k++) {
      let q = f[o + k];
      r += q;
      jx += q * EX[k];
      jy += q * EY[k];
    }
    if (!Number.isFinite(r) || r < 0.2 || r > 3) {
      failed = true;
      running = false;
      return;
    }
    let u = jx / r,
      v = jy / r,
      uu = u * u + v * v;
    rho[i] = r;
    ux[i] = u;
    uy[i] = v;
    if (r < lo) lo = r;
    if (r > hi) hi = r;
    if (uu > maxV) maxV = uu;
    let common = 1 - 1.5 * uu;
    for (let k = 0; k < 9; k++) {
      let eu = EX[k] * u + EY[k] * v,
        eq = WT[k] * r * (common + 3 * eu + 4.5 * eu * eu),
        post = f[o + k] + omega * (eq - f[o + k]),
        j = neighbors[o + k];
      if (j < 0) continue;
      if (solid[j]) {
        g[o + OP[k]] = post;
        sx += 2 * post * EX[k];
        sy += 2 * post * EY[k];
      } else g[j * 9 + k] = post;
    }
  }
  for (let x = 0; x < W; x++) {
    boundary(x);
    boundary((H - 1) * W + x);
  }
  for (let y = 1; y < H - 1; y++) {
    boundary(y * W);
    let b = (y * W + W - 1) * 9;
    for (let k = 0; k < 9; k++) g[b + k] = g[b - 9 + k];
  }
  let tmp = f;
  f = g;
  g = tmp;
  steps++;
  fx = sx;
  fy = sy;
  let a = steps === 1 ? 1 : 0.018;
  avgX += (fx - avgX) * a;
  avgY += (fy - avgY) * a;
  stats = { lo, hi, mach: Math.sqrt(maxV * 3) };
  if (steps % 25 === 0) {
    let q = coeff();
    history.push([steps, q.cl, q.cd]);
    if (history.length > 240) history.shift();
  }
}
function coeff() {
  let denom = 0.5 * U * U * +$('size').value;
  return { cd: avgX / denom, cl: -avgY / denom };
}
function labels() {
  let wind = +$('wind').value,
    l = +$('length').value;
  $('windV').textContent = wind + ' m/s';
  $('alphaV').textContent = $('alpha').value + '°';
  $('lengthV').textContent = l.toFixed(1) + ' m';
  $('reV').textContent = $('re').value;
  $('sizeV').textContent = $('size').value + ' cells';
  $('realRe').textContent = ((rhoAir * wind * l) / 1.81e-5).toExponential(2);
  $('tau').textContent = tau.toFixed(4);
}
const pal = [
    [19, 41, 83],
    [20, 110, 170],
    [34, 198, 202],
    [229, 223, 101],
    [240, 106, 75],
  ],
  div = [
    [30, 91, 169],
    [66, 169, 209],
    [218, 227, 224],
    [243, 164, 96],
    [183, 48, 55],
  ];
function color(t, p) {
  t = Math.max(0, Math.min(1, t));
  let n = t * (p.length - 1),
    a = Math.min(p.length - 2, Math.floor(n)),
    z = n - a;
  return p[a].map((v, k) => Math.round(v + (p[a + 1][k] - v) * z));
}
const palLut = Array.from({ length: 256 }, (_, i) => color(i / 255, pal)),
  divLut = Array.from({ length: 256 }, (_, i) => color(i / 255, div));
function velocity(x, y) {
  let a = Math.max(0, Math.min(W - 2, Math.floor(x))),
    b = Math.max(0, Math.min(H - 2, Math.floor(y))),
    i = b * W + a,
    tx = x - a,
    ty = y - b;
  if (solid[i]) return null;
  return [
    (1 - ty) * ((1 - tx) * ux[i] + tx * ux[i + 1]) + ty * ((1 - tx) * ux[i + W] + tx * ux[i + W + 1]),
    (1 - ty) * ((1 - tx) * uy[i] + tx * uy[i + 1]) + ty * ((1 - tx) * uy[i + W] + tx * uy[i + W + 1]),
  ];
}
function fit(c) {
  let d = Math.min(2, devicePixelRatio || 1),
    w = Math.max(1, Math.round(c.clientWidth * d)),
    h = Math.max(1, Math.round(c.clientHeight * d));
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
}
function render() {
  if (volume) return;
  fit(canvas);
  let w = canvas.width,
    h = canvas.height,
    sx = w / W,
    sy = h / H,
    buf = im.data;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let i = y * W + x,
        j = i * 4,
        z;
      if (solid[i]) z = [20, 28, 37];
      else {
        let t;
        if (mode === 'velocity') t = Math.hypot(ux[i], uy[i]) / U / 1.8;
        else if (mode === 'pressure') t = 0.5 + (rho[i] - 1) / (3 * 0.5 * U * U) / 5;
        else {
          let left = i - (x > 0 ? 1 : 0),
            right = i + (x < W - 1 ? 1 : 0),
            top = i - (y > 0 ? W : 0),
            bottom = i + (y < H - 1 ? W : 0);
          t = 0.5 + ((uy[right] - uy[left] - (ux[bottom] - ux[top])) / (U * 1.6)) * 0.5;
        }
        let ix = Math.max(0, Math.min(255, Math.round(t * 255)));
        z = (mode === 'velocity' ? palLut : divLut)[ix] || [0, 0, 0];
      }
      buf[j] = z[0];
      buf[j + 1] = z[1];
      buf[j + 2] = z[2];
      buf[j + 3] = 255;
    }
  rc.putImageData(im, 0, 0);
  ctx.setTransform(sx, 0, 0, sy, 0, 0);
  ctx.drawImage(raster, 0, 0);
  if ($('stream').checked) {
    ctx.lineWidth = 0.47;
    ctx.strokeStyle = '#f6fcffab';
    for (let seed = 5; seed < H - 4; seed += 6) {
      let x = 1,
        y = seed;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 430; k++) {
        let v = velocity(x, y);
        if (!v) break;
        let mag = Math.hypot(...v);
        if (mag < 0.0001) break;
        x += (v[0] / mag) * 0.8;
        y += (v[1] / mag) * 0.8;
        if (x < 1 || x > W - 2 || y < 1 || y > H - 2) break;
        ctx.lineTo(x, y);
        if (k % 58 === 35) {
          let a = Math.atan2(v[1], v[0]);
          ctx.moveTo(x - 2 * Math.cos(a - 0.45), y - 2 * Math.sin(a - 0.45));
          ctx.lineTo(x, y);
          ctx.lineTo(x - 2 * Math.cos(a + 0.45), y - 2 * Math.sin(a + 0.45));
          ctx.moveTo(x, y);
        }
      }
      ctx.stroke();
    }
  }
  if (worldSegments.length) {
    ctx.strokeStyle = '#f0f5f2';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    for (let [a, b] of worldSegments) {
      ctx.moveTo(...a);
      ctx.lineTo(...b);
    }
    ctx.stroke();
  }
  if (poly.length) {
    ctx.strokeStyle = '#f0f5f2';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    poly.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    ctx.closePath();
    ctx.stroke();
  }
  if (drawing && vertices.length) {
    ctx.strokeStyle = '#ffda82';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    vertices.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    ctx.stroke();
    for (let p of vertices) {
      ctx.beginPath();
      ctx.arc(...p, 1.6, 0, Math.PI * 2);
      ctx.fillStyle = '#ffda82';
      ctx.fill();
    }
  }
  let q = coeff(),
    wind = +$('wind').value,
    L = +$('length').value,
    scale = 0.5 * rhoAir * wind ** 2 * L;
  $('cl').textContent = steps ? q.cl.toFixed(3) : '—';
  $('cd').textContent = steps ? q.cd.toFixed(3) : '—';
  $('lift').textContent = steps ? (q.cl * scale).toFixed(1) : '—';
  $('drag').textContent = steps ? (q.cd * scale).toFixed(1) : '—';
  $('iters').textContent = steps.toLocaleString();
  $('density').textContent = stats.lo.toFixed(3) + ' / ' + stats.hi.toFixed(3);
  $('mach').textContent = stats.mach.toFixed(3);
  let ok = !failed && stats.mach < 0.3 && stats.lo > 0.85 && stats.hi < 1.15;
  $('health').textContent = failed ? 'Diverged' : ok ? 'Within limits' : 'Check stability';
  $('health').className = ok ? 'good' : 'warn';
  $('phase').textContent = steps < 1000 ? 'Startup transient' : 'Time evolving';
  $('status').textContent = failed ? 'Solver stopped' : running ? 'Solver running' : 'Paused';
  $('dot').style.background = failed ? '#f87d66' : running ? '#6be3a8' : '#b1b9c6';
  $('run').textContent = running ? 'Pause' : 'Run';
  $('viewTag').textContent =
    showMesh && mesh
      ? mesh.name + ' · 3D TUNNEL / 2D CFD PLANE'
      : ($('shape').value === 'mesh' && activeName ? activeName + ' · ' + activeMode + ' · ' : '') +
        W +
        ' × ' +
        H +
        ' · ' +
        steps.toLocaleString() +
        ' STEPS';
  drawChart();
}
function drawChart() {
  updateAnalysis();
  let c = $('chart');
  fit(c);
  let z = c.getContext('2d'),
    w = c.width,
    h = c.height;
  z.setTransform(1, 0, 0, 1, 0, 0);
  z.clearRect(0, 0, w, h);
  let visible =
    history.length > 15 ? history.filter((p) => p[0] >= Math.min(volume ? 120 : 350, steps * 0.35)) : history;
  let vals = visible.flatMap((p) => [p[1], p[2]]),
    lo = Math.min(-0.2, ...vals),
    hi = Math.max(0.2, ...vals),
    left = 35,
    top = 8,
    bottom = h - 15;
  let ratio = c.width / c.clientWidth;
  z.setTransform(ratio, 0, 0, ratio, 0, 0);
  w /= ratio;
  h /= ratio;
  bottom = h - 15;
  z.font = '11px monospace';
  for (let i = 0; i < 5; i++) {
    let y = top + ((bottom - top) * i) / 4;
    z.strokeStyle = '#2a3944';
    z.beginPath();
    z.moveTo(left, y);
    z.lineTo(w - 4, y);
    z.stroke();
    z.fillStyle = '#93a6b5';
    z.fillText((hi - ((hi - lo) * i) / 4).toFixed(1), 2, y + 3);
  }
  for (let n = 1; n <= 2; n++) {
    z.strokeStyle = n === 1 ? '#65d4e8' : '#f3b96c';
    z.lineWidth = 1.5;
    z.beginPath();
    visible.forEach((p, i) => {
      let x = left + ((w - left - 5) * i) / Math.max(1, visible.length - 1),
        y = top + ((bottom - top) * (hi - p[n])) / (hi - lo);
      i ? z.lineTo(x, y) : z.moveTo(x, y);
    });
    z.stroke();
  }
  z.fillStyle = '#93a6b5';
  z.fillText(visible.length ? visible[0][0] : '0', left, h - 2);
  z.fillText(String(steps), Math.max(left, w - 45), h - 2);
}
function legend() {
  let v = +$('wind').value;
  $('legendTitle').textContent =
    mode === 'velocity'
      ? 'Velocity magnitude'
      : mode === 'pressure'
        ? 'Pressure coefficient Cₚ'
        : 'Normalized vorticity';
  $('legendSub').textContent =
    mode === 'velocity' ? 'm/s' : mode === 'pressure' ? 'Relative to inlet density' : 'ω Δx / U∞';
  $('gradient').style.background =
    mode === 'velocity'
      ? 'linear-gradient(to right,#132953,#146eaa,#22c6ca,#e5df65,#f06a4b)'
      : 'linear-gradient(to right,#1e5ba9,#42a9d1,#dae3e0,#f3a460,#b73037)';
  let a = mode === 'velocity' ? [0, 0.9 * v, 1.8 * v] : mode === 'pressure' ? [-2.5, 0, 2.5] : [-0.8, 0, 0.8];
  if (volume && mode === 'vorticity') {
    a = [0, 0.4, 0.8];
    $('legendTitle').textContent = 'Vorticity magnitude';
    $('gradient').style.background = 'linear-gradient(to right,#132953,#146eaa,#22c6ca,#e5df65,#f06a4b)';
  }
  ['min', 'mid', 'max'].forEach((id, i) => ($(id).textContent = Number(a[i].toFixed(1))));
}
function point(e) {
  let r = canvas.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
}
function drawState(on) {
  drawing = on;
  vertices = [];
  $('draw').textContent = on ? 'Cancel drawing' : 'Draw polygon';
  $('drawHelp').classList.toggle('show', on);
  $('apply').disabled = true;
  $('undo').disabled = true;
  render();
}
$('draw').onclick = () => drawState(!drawing);
$('undo').onclick = () => {
  vertices.pop();
  $('apply').disabled = vertices.length < 3;
  $('undo').disabled = !vertices.length;
  render();
};
function crossing(a, b, c, d) {
  const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
}
$('apply').onclick = () => {
  let a = vertices;
  for (let i = 0; i < a.length; i++)
    for (let j = i + 2; j < a.length; j++) {
      if (i === 0 && j === a.length - 1) continue;
      if (crossing(a[i], a[(i + 1) % a.length], a[j], a[(j + 1) % a.length])) {
        alert('Polygon edges cross. Undo or redraw.');
        return;
      }
    }
  let minX = Math.min(...a.map((p) => p[0])),
    maxX = Math.max(...a.map((p) => p[0])),
    minY = Math.min(...a.map((p) => p[1])),
    maxY = Math.max(...a.map((p) => p[1])),
    span = Math.max(maxX - minX, maxY - minY);
  let area =
    Math.abs(a.reduce((s, p, i) => s + p[0] * a[(i + 1) % a.length][1] - p[1] * a[(i + 1) % a.length][0], 0)) /
    2;
  if (span < 8 || area < 30) {
    alert('Draw a larger polygon.');
    return;
  }
  cx = 86;
  cy = 70;
  custom = a.map((p) => [(p[0] - (minX + maxX) / 2) / span, (p[1] - (minY + maxY) / 2) / span]);
  $('shape').value = 'custom';
  $('alpha').value = 0;
  drawState(false);
  init();
};
canvas.onpointerdown = (e) => {
  let p = point(e);
  if (drawing) {
    if (vertices.length >= 300) return;
    vertices.push(p);
    $('apply').disabled = vertices.length < 3;
    $('undo').disabled = false;
    render();
    return;
  }
  if (
    (poly.length && inside(...p, poly)) ||
    ($('shape').value === 'mesh' &&
      solid[
        Math.min(H - 1, Math.max(0, Math.floor(p[1]))) * W + Math.min(W - 1, Math.max(0, Math.floor(p[0])))
      ])
  ) {
    dragStart = { p, cx, cy };
    canvas.setPointerCapture(e.pointerId);
  }
};
canvas.onpointermove = (e) => {
  if (!dragStart) return;
  let p = point(e);
  cx = Math.max(50, Math.min(W - 60, dragStart.cx + p[0] - dragStart.p[0]));
  cy = Math.max(50, Math.min(H - 50, dragStart.cy + p[1] - dragStart.p[1]));
  geom();
  render();
};
canvas.onpointerup = canvas.onpointercancel = () => {
  if (dragStart) {
    dragStart = null;
    init();
  }
};
let activeFrame = null,
  candidateFrame = null,
  mesh = null,
  rawSlice = [],
  candidateSegments = [],
  activeSegments = [],
  worldSegments = [],
  activeTriangles = [],
  candidateTriangles = [],
  activeName = '',
  activeMode = '',
  showMesh = false,
  importSequence = 0,
  yaw = 0.43,
  pitch = -0.32,
  previewDrag = null;
const preview = $('meshPreview'),
  mainMesh = $('mainMesh');
const MAX_TRIANGLES = 2000000,
  MAX_FILE = 100 * 1024 * 1024;
class TriangleList {
  constructor(data, dim = 3) {
    this.data = data;
    this.dim = dim;
    this.length = data.length / (3 * dim);
  }
  at(i) {
    let d = this.dim,
      o = i * d * 3;
    return [
      Array.from(this.data.subarray(o, o + d)),
      Array.from(this.data.subarray(o + d, o + 2 * d)),
      Array.from(this.data.subarray(o + 2 * d, o + 3 * d)),
    ];
  }
  *[Symbol.iterator]() {
    for (let i = 0; i < this.length; i++) yield this.at(i);
  }
  map(fn) {
    return Array.from(this, (t, i) => fn(t, i));
  }
  forEach(fn) {
    for (let i = 0; i < this.length; i++) fn(this.at(i), i);
  }
}
function parseMesh(buffer, name) {
  let lower = name.toLowerCase(),
    dv = new DataView(buffer),
    n = buffer.byteLength >= 84 ? dv.getUint32(80, true) : 0,
    data,
    used = 0;
  if (lower.endsWith('.stl') && n > 0 && 84 + 50 * n === buffer.byteLength) {
    if (n > MAX_TRIANGLES) throw Error('Mesh exceeds 2 million triangles.');
    data = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) {
      let o = 84 + i * 50 + 12;
      for (let k = 0; k < 9; k++) data[i * 9 + k] = dv.getFloat32(o + 4 * k, true);
    }
    used = data.length;
  } else {
    let str = new TextDecoder().decode(buffer);
    data = new Float32Array(9000);
    function append(x) {
      if (used >= MAX_TRIANGLES * 9) throw Error('Mesh exceeds 2 million triangles.');
      if (used === data.length) {
        let a = new Float32Array(Math.min(MAX_TRIANGLES * 9, data.length * 2));
        a.set(data);
        data = a;
      }
      data[used++] = x;
    }
    if (lower.endsWith('.stl')) {
      let re = /\bvertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi,
        m;
      while ((m = re.exec(str))) {
        append(Number(m[1]));
        append(Number(m[2]));
        append(Number(m[3]));
      }
      if (used % 9) throw Error('Malformed ASCII STL.');
    } else if (lower.endsWith('.obj')) {
      let vs = new Float32Array(9000),
        count = 0;
      function add(v) {
        if (count + 3 > vs.length) {
          let a = new Float32Array(vs.length * 2);
          a.set(vs);
          vs = a;
        }
        vs.set(v, count);
        count += 3;
      }
      for (let start = 0; start < str.length;) {
        let end = str.indexOf('\n', start);
        if (end < 0) end = str.length;
        let line = str.slice(start, end).split('#')[0].trim();
        start = end + 1;
        if (!line) continue;
        let p = line.split(/\s+/);
        if (p[0] === 'v' && p.length >= 4) add(p.slice(1, 4).map(Number));
        if (p[0] === 'f') {
          let ids = p.slice(1).map((x) => {
            let v = Number(x.split('/')[0]);
            return v < 0 ? count / 3 + v : v - 1;
          });
          if (ids.some((i) => !Number.isInteger(i) || i < 0 || i >= count / 3))
            throw Error('Invalid OBJ face index.');
          for (let j = 1; j + 1 < ids.length; j++)
            for (let i of [ids[0], ids[j], ids[j + 1]]) for (let k = 0; k < 3; k++) append(vs[i * 3 + k]);
        }
      }
    } else throw Error('Only STL and OBJ are supported.');
    data = data.slice(0, used);
  }
  if (!used) throw Error('No valid triangles found.');
  let lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < used; i++) {
    let x = data[i],
      k = i % 3;
    if (!Number.isFinite(x)) throw Error('Invalid vertex coordinate.');
    lo[k] = Math.min(lo[k], x);
    hi[k] = Math.max(hi[k], x);
  }
  let spans = hi.map((x, k) => x - lo[k]),
    max = Math.max(...spans);
  if (!(max > 0) || !Number.isFinite(max)) throw Error('Invalid model bounds.');
  let mid = hi.map((x, k) => (x + lo[k]) / 2);
  for (let i = 0; i < used; i++) data[i] = (data[i] - mid[i % 3]) / max;
  return {
    tris: new TriangleList(data),
    lo: lo.map((x, k) => (x - mid[k]) / max),
    hi: hi.map((x, k) => (x - mid[k]) / max),
    name,
    spans,
  };
}
function intersection(m, plane, depth) {
  let axes = plane === 'XY' ? [0, 1, 2] : plane === 'YZ' ? [1, 2, 0] : [0, 2, 1],
    n = axes[2],
    delta = m.hi[n] - m.lo[n];
  if (delta < 1e-8) return { raw: [], segments: [], open: 1 };
  let cut = m.lo[n] + (delta * depth) / 100 + delta * 1.37e-5,
    raw = [];
  for (let q = 0; q < m.tris.data.length; q += 9) {
    let data = m.tris.data;
    if (data[q + n] > cut === data[q + 3 + n] > cut && data[q + n] > cut === data[q + 6 + n] > cut) continue;
    if (raw.length > 25000) return { raw: [], segments: [], open: 1 };
    let tri = m.tris.at(q / 9),
      pts = [];
    for (let j = 0; j < 3; j++) {
      let a = tri[j],
        b = tri[(j + 1) % 3],
        da = a[n] - cut,
        db = b[n] - cut;
      if (da > 0 !== db > 0) {
        let t = da / (da - db);
        pts.push(a.map((x, k) => x + t * (b[k] - x)));
      }
    }
    if (pts.length === 2 && Math.hypot(...pts[0].map((x, k) => x - pts[1][k])) > 1e-9) raw.push(pts);
  }
  if (!raw.length) return { raw, segments: [], open: 0 };
  let flat = raw.map((seg) => seg.map((p) => [p[axes[0]], -p[axes[1]]])),
    bounds = [Infinity, Infinity, -Infinity, -Infinity],
    ends = new Map();
  for (let seg of flat)
    for (let [x, y] of seg) {
      bounds[0] = Math.min(bounds[0], x);
      bounds[1] = Math.min(bounds[1], y);
      bounds[2] = Math.max(bounds[2], x);
      bounds[3] = Math.max(bounds[3], y);
      let key = Math.round(x * 1e9) + ',' + Math.round(y * 1e9);
      ends.set(key, (ends.get(key) || 0) + 1);
    }
  let open = [...ends.values()].filter((x) => x !== 2).length,
    span = Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]);
  if (span < 1e-8) return { raw, segments: [], open: 1 };
  let center = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2],
    segments = flat.map((seg) => seg.map(([x, y]) => [(x - center[0]) / span, (y - center[1]) / span]));
  return { raw, segments, open, center, span, cut };
}
function drawPreview() {
  if (volume || !mesh || $('meshControls').hidden) return;
  renderMesh(preview);
}
function renderMesh(target) {
  fit(target);
  let pc = target.getContext('2d'),
    w = target.width,
    h = target.height,
    scale = Math.min(w, h) * 0.73 * (target === $('meshFallback') ? zoom : 1);
  pc.clearRect(0, 0, w, h);
  let project = ([x, y, z]) => {
    let a = x * Math.cos(yaw) + z * Math.sin(yaw),
      b = -x * Math.sin(yaw) + z * Math.cos(yaw),
      c = y * Math.cos(pitch) - b * Math.sin(pitch),
      d = y * Math.sin(pitch) + b * Math.cos(pitch);
    return [w / 2 + a * scale, h / 2 - c * scale, d];
  };
  let stride = Math.max(1, Math.ceil(mesh.tris.length / 4500)),
    faces = [];
  for (let i = 0; i < mesh.tris.length; i += stride) {
    let p = mesh.tris.at(i).map(project);
    faces.push({ p, z: (p[0][2] + p[1][2] + p[2][2]) / 3 });
  }
  faces.sort((a, b) => a.z - b.z);
  for (let { p } of faces) {
    let cross = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]);
    pc.fillStyle = cross > 0 ? '#47758b' : '#294653';
    pc.strokeStyle = '#81a0ae70';
    pc.lineWidth = 0.55;
    pc.beginPath();
    pc.moveTo(p[0][0], p[0][1]);
    pc.lineTo(p[1][0], p[1][1]);
    pc.lineTo(p[2][0], p[2][1]);
    pc.closePath();
    pc.fill();
    pc.stroke();
  }
  pc.beginPath();
  for (let seg of $('meshMode').value === 'section' ? rawSlice : []) {
    let [a, b] = seg.map(project);
    pc.moveTo(a[0], a[1]);
    pc.lineTo(b[0], b[1]);
  }
  pc.lineWidth = 1.6;
  pc.strokeStyle = '#74f9f3';
  pc.stroke();
}

function projectedTriangles(m, plane) {
  let axes = plane === 'XY' ? [0, 1] : plane === 'YZ' ? [1, 2] : [0, 2],
    a = axes[0],
    b = axes[1],
    span = Math.max(m.hi[a] - m.lo[a], m.hi[b] - m.lo[b]);
  if (span < 1e-8 || Math.min(m.hi[a] - m.lo[a], m.hi[b] - m.lo[b]) < 1e-8) return [];
  let x = (m.hi[a] + m.lo[a]) / 2,
    y = (m.hi[b] + m.lo[b]) / 2,
    src = m.tris.data,
    dst = new Float32Array((src.length / 3) * 2);
  for (let i = 0, j = 0; i < src.length; i += 3, j += 2) {
    dst[j] = (src[i + a] - x) / span;
    dst[j + 1] = -(src[i + b] - y) / span;
  }
  return new TriangleList(dst, 2);
}
function updateSlice() {
  if (!mesh) return;
  let d = +$('depth').value,
    projection = $('meshMode').value === 'projection';
  $('depthV').textContent = d + '%';
  $('depth').disabled = projection;
  let r = projection ? { raw: [], segments: [] } : intersection(mesh, $('plane').value, d);
  rawSlice = r.raw;
  candidateFrame = {
    depth: d,
    plane: $('plane').value,
    projection,
    center: r.center,
    span: r.span,
    cut: r.cut,
  };
  candidateSegments = r.segments;
  candidateTriangles = projection ? projectedTriangles(mesh, $('plane').value) : [];
  $('applyMesh').disabled = projection ? !candidateTriangles.length : !candidateSegments.length || r.open > 0;
  $('sliceInfo').textContent = projection
    ? 'Full projected silhouette · ' + candidateTriangles.length.toLocaleString() + ' triangles'
    : !r.raw.length
      ? 'No intersection at this depth.'
      : r.open
        ? 'Open or non-manifold section (' + r.open + ' junctions). Try a different depth or silhouette.'
        : r.raw.length + ' edges · closed section ready';
  drawPreview();
}
function applyImport() {
  if ($('applyMesh').disabled || !mesh) {
    if (activeName) $('sliceInfo').textContent += ' · current CFD geometry retained: ' + activeName;
    return false;
  }
  let projection = $('meshMode').value === 'projection';
  activeSegments = projection ? [] : candidateSegments.map((s) => s.map((p) => p.slice()));
  activeTriangles = projection ? candidateTriangles : [];
  activeFrame = candidateFrame;
  activeName = mesh.name;
  activeMode = $('plane').value + (projection ? ' silhouette' : ' ' + $('depth').value + '% section');
  let opt = $('shape').querySelector('[value="mesh"]');
  opt.disabled = false;
  opt.textContent = mesh.name + ' (' + activeMode + ')';
  $('shape').value = 'mesh';
  cx = 86;
  cy = 70;
  init();
  $('sliceInfo').textContent += ' · applied';
  return true;
}
function applyOrProjection() {
  updateSlice();
  if (!applyImport()) {
    $('meshMode').value = 'projection';
    updateSlice();
    if (applyImport()) $('sliceInfo').textContent += ' · section unavailable, using projection';
    else $('sliceInfo').textContent += ' · no usable geometry';
  }
}
$('plane').onchange = () => {
  updateSlice();
  applyImport();
};
$('meshMode').onchange = () => {
  updateSlice();
  applyImport();
};
$('depth').oninput = updateSlice;
$('depth').onchange = () => {
  updateSlice();
  applyImport();
};
$('applyMesh').onclick = applyImport;
const trials = [];
function saveBlob(data, filename, type) {
  let a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function updateAnalysis() {
  let d = volume ? output : coeff(),
    q = 0.5 * rhoAir * val('wind') ** 2,
    ok = !!d && steps > 0 && !(volume ? jobError : failed);
  $('export').disabled = $('pin').disabled = !ok;
  $('vtk').disabled = !ok || !volume;
  $('vtk').hidden = !volume;
  $('dynamic').textContent = q.toFixed(1) + ' Pa';
  $('physicalMach').textContent = (val('wind') / 340.3).toFixed(3);
  $('ratio').textContent = ok && d.cd > 0.0001 ? (d.cl / d.cd).toFixed(2) : '—';
  $('flight').textContent =
    volume && val('mass') > 0 && refArea > 0 ? ((9.80665 * val('mass')) / (q * refArea)).toFixed(3) : '—';
  $('weight').hidden = $('target').hidden = !volume;
  $('solverRe').textContent =
    val('re') + ' / ' + ((rhoAir * val('wind') * val('length')) / 1.81e-5).toExponential(2);
}
$('mass').oninput = updateAnalysis;
function trialView() {
  $('pins').replaceChildren();
  $('savePins').disabled = $('clearPins').disabled = !trials.length;
  $('emptyPins').hidden = !!trials.length;
  $('trialTable').hidden = !trials.length;
  for (let row of trials) {
    let tr = document.createElement('tr');
    for (let item of row) {
      let td = document.createElement('td');
      td.textContent = item;
      tr.append(td);
    }
    $('pins').append(tr);
  }
}
$('pin').onclick = () => {
  let d = volume ? output : coeff();
  if (!d || !steps) return;
  let avg = history.slice(-10),
    mean = (k) => (avg.length ? avg.reduce((a, p) => a + p[k], 0) / avg.length : k === 1 ? d.cl : d.cd),
    cl = mean(1),
    cd = mean(2);
  let name = $('shape').selectedOptions[0].textContent;
  trials.unshift([
    name,
    volume ? '3D' : '2D',
    steps,
    volume ? gridInfo.nx + '×' + gridInfo.ny + '×' + gridInfo.nz : '280×140',
    val('re'),
    val('alpha'),
    volume ? val('beta') : '—',
    volume ? val('roll') : '—',
    val('wind'),
    val('length'),
    volume ? +refArea.toFixed(5) : '—',
    cl.toFixed(4),
    cd.toFixed(4),
    cd > 0.0001 ? (cl / cd).toFixed(2) : '—',
    volume ? (val('span3') && $('shape').value !== 'mesh' ? val('span3') : '—') : '—',
    volume && foil() ? val('sweep') : '—',
    volume && foil() ? val('taper') : '—',
    volume && $('shape').value === 'mesh' ? $('axes3').value : '—',
    volume ? $('warning').textContent : $('health').textContent,
  ]);
  trialView();
};
$('clearPins').onclick = () => {
  trials.length = 0;
  trialView();
};
$('savePins').onclick = () => {
  let rows = [Array.from($('trialHead').children, (c) => c.textContent), ...trials];
  saveBlob(
    rows
      .map((row) =>
        row
          .map(
            (x, i) =>
              '"' + (i === 0 && /^[\s=+@-]/.test(String(x)) ? "'" : '') + String(x).replaceAll('"', '""') + '"',
          )
          .join(','),
      )
      .join('\r\n'),
    'AeroLab-comparison.csv',
    'text/csv',
  );
};
$('vtk').onclick = () => {
  if (volume && job && steps)
    job.postMessage({ type: 'vtk', wind: val('wind'), dx: val('length') / gridInfo.C });
};
function foil() {
  return /^\d{4}$/.test($('shape').value);
}
function autoArea() {
  return (
    val('length') ** 2 *
    ($('shape').value === 'mesh' ? 1 : val('span3') * (foil() ? (1 + val('taper')) * 0.5 : 1))
  );
}

function volumeWorker() {
  'use strict';
  const U = 0.065,
    X = [0, 1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0],
    Y = [0, 0, 0, 1, -1, 0, 0, 1, -1, -1, 1, 0, 0, 0, 0, 1, -1, 1, -1],
    Z = [0, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, 1, -1, -1, 1, 1, -1, -1, 1];
  const wt = (k) => (k === 0 ? 1 / 3 : k < 7 ? 1 / 18 : 1 / 36);
  let nx,
    ny,
    nz,
    N,
    g,
    f,
    mask,
    velX,
    velY,
    velZ,
    rho,
    run = false,
    timer,
    iter = 0,
    off,
    om,
    A,
    C,
    M,
    mode = 'velocity',
    slice = 0,
    rows = 7,
    fx = 0,
    fy = 0,
    fz = 0,
    lo = 1,
    hi = 1,
    mach = 0,
    solids = 0,
    block = 0,
    last = 0,
    error = '',
    tau,
    span,
    history = [],
    tick = 0;
  function exportVolume(d) {
    // Legacy VTK binary uses big-endian tuples. Reverse rows for positive Y up.
    let parts = [],
      str = (s) => parts.push(s + '\n');
    str('# vtk DataFile Version 3.0');
    str('AeroLab D3Q19 step ' + iter + ' | coordinates m | velocity m/s | gauge pressure Pa');
    str('BINARY');
    str('DATASET STRUCTURED_POINTS');
    str('DIMENSIONS ' + [nx, ny, nz].join(' '));
    str('ORIGIN ' + [nx, ny, nz].map((n) => (1 - n) * d.dx * 0.5).join(' '));
    str('SPACING ' + [d.dx, d.dx, d.dx].join(' '));
    str('POINT_DATA ' + N);
    let v = new DataView(new ArrayBuffer(N * 12)),
      p = new DataView(new ArrayBuffer(N * 4)),
      s = new Uint8Array(N);
    for (let j = 0; j < N; j++) {
      let y = Math.floor(j / nx) % ny,
        i = j + (ny - 1 - 2 * y) * nx;
      s[j] = mask[i];
      v.setFloat32(j * 12, (velX[i] * d.wind) / U);
      v.setFloat32(j * 12 + 4, (-velY[i] * d.wind) / U);
      v.setFloat32(j * 12 + 8, (velZ[i] * d.wind) / U);
      p.setFloat32(j * 4, ((rho[i] - 1) * 1.225 * d.wind * d.wind) / (3 * U * U));
    }
    str('VECTORS velocity float');
    parts.push(v.buffer);
    str('\nSCALARS gauge_pressure float 1');
    str('LOOKUP_TABLE default');
    parts.push(p.buffer);
    str('\nSCALARS solid unsigned_char 1');
    str('LOOKUP_TABLE default');
    parts.push(s.buffer);
    str('');
    postMessage({ type: 'vtk', file: new Blob(parts, { type: 'application/octet-stream' }), iter });
  }

  function voxelize(data) {
    // Intersect y-directed rays with projected triangle interiors. A half-open
    // coverage test assigns a shared edge to one face only.
    let hits = new Array(nx * nz),
      gaps = 0;
    for (let i = 0; i < data.length; i += 9) {
      let ax = data[i] * M + nx / 2,
        ay = ny / 2 - data[i + 1] * M,
        az = data[i + 2] * M + nz / 2,
        bx = data[i + 3] * M + nx / 2,
        by = ny / 2 - data[i + 4] * M,
        bz = data[i + 5] * M + nz / 2,
        cx = data[i + 6] * M + nx / 2,
        cy = ny / 2 - data[i + 7] * M,
        cz = data[i + 8] * M + nz / 2;
      let det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(det) < 1e-11) continue;
      let x0 = Math.max(1, Math.floor(Math.min(ax, bx, cx))),
        x1 = Math.min(nx - 2, Math.floor(Math.max(ax, bx, cx))),
        z0 = Math.max(1, Math.floor(Math.min(az, bz, cz))),
        z1 = Math.min(nz - 2, Math.floor(Math.max(az, bz, cz)));
      for (let z = z0; z <= z1; z++)
        for (let x = x0; x <= x1; x++) {
          let dx = x + 0.5000013 - ax,
            dz = z + 0.5000037 - az,
            b = (dx * (cz - az) - dz * (cx - ax)) / det,
            c = (dz * (bx - ax) - dx * (bz - az)) / det;
          if (b >= 0 && c >= 0 && b + c < 1) {
            let index = z * nx + x;
            (hits[index] ??= []).push(ay + b * (by - ay) + c * (cy - ay));
          }
        }
    }
    let front = new Uint8Array(ny * nz),
      minT = Infinity,
      maxT = 0;
    for (let id = 0; id < hits.length; id++) {
      let a = hits[id];
      if (!a) continue;
      a.sort((a, b) => a - b);
      let x = id % nx,
        z = Math.floor(id / nx);
      if (a.length % 2) {
        gaps++;
        continue;
      }
      for (let k = 0; k < a.length; k += 2) {
        let start = Math.max(1, Math.ceil(a[k] - 0.5)),
          end = Math.min(ny - 2, Math.floor(a[k + 1] - 0.5));
        maxT = Math.max(maxT, end - start + 1);
        for (let y = start; y <= end; y++) {
          mask[x + nx * (y + ny * z)] = 1;
          front[y + ny * z] = 1;
        }
      }
    }
    solids = mask.reduce((s, v) => s + v, 0);
    block = front.reduce((s, v) => s + v, 0) / (ny * nz);
    if (!solids) throw Error('No solid cells. Try a closed solid, finer grid or different orientation.');
    if (gaps > Math.max(2, solids * 0.01))
      throw Error('Open or inconsistent mesh. Repair it or use 2D silhouette.');
    return { gaps, maxT };
  }
  function init(d) {
    M = d.grid;
    nx = 3 * M;
    ny = 1.5 * M;
    nz = 2 * M;
    N = nx * ny * nz;
    C = d.length * M;
    A = d.area * M * M;
    span = d.span;
    tau = 0.5 + (3 * U * C) / d.re;
    om = 1 / tau;
    mask = new Uint8Array(N);
    let check = voxelize(d.data);
    f = new Float32Array(19 * N);
    g = new Float32Array(f.length);
    velX = new Float32Array(N);
    velY = new Float32Array(N);
    velZ = new Float32Array(N);
    rho = new Float32Array(N);
    rho.fill(1);
    off = X.map((v, k) => v + Y[k] * nx + Z[k] * nx * ny);
    for (let k = 0; k < 19; k++) {
      let eu = U * X[k],
        v = wt(k) * (1 + 3 * eu + 4.5 * eu * eu - 1.5 * U * U);
      f.fill(v, k * N, (k + 1) * N);
      g.fill(v, k * N, (k + 1) * N);
    }
    for (let i = 0; i < N; i++) if (!mask[i]) velX[i] = U;
    postMessage({ type: 'grid', nx, ny, nz, solids, block, tau, C, mask, ...check });
    report();
  }
  const local = new Float64Array(19);
  function step() {
    let sx = 0,
      sy = 0,
      sz = 0,
      low = 100,
      high = 0,
      mx = 0;
    for (let z = 1; z < nz - 1; z++)
      for (let y = 1; y < ny - 1; y++) {
        let end = nx * (1 + y + ny * z) - 1;
        for (let i = end - nx + 2; i < end; i++) {
          if (mask[i]) continue;
          let r = f[i],
            x = 0,
            v = 0,
            w = 0;
          local[0] = r;
          for (let k = 1; k < 19; k++) {
            let j = i - off[k],
              a;
            if (mask[j]) {
              a = f[(k % 2 ? k + 1 : k - 1) * N + i];
              sx -= 2 * a * X[k];
              sy -= 2 * a * Y[k];
              sz -= 2 * a * Z[k];
            } else a = f[k * N + j];
            local[k] = a;
            r += a;
            x += a * X[k];
            v += a * Y[k];
            w += a * Z[k];
          }
          if (!(r > 0.6 && r < 1.4)) {
            error = 'Unstable density. Reduce Re or use a finer grid.';
            run = false;
            return;
          }
          x /= r;
          v /= r;
          w /= r;
          let u2 = x * x + v * v + w * w;
          low = Math.min(low, r);
          high = Math.max(high, r);
          mx = Math.max(mx, u2);
          velX[i] = x;
          velY[i] = v;
          velZ[i] = w;
          rho[i] = r;
          let c = 1 - 1.5 * u2;
          for (let k = 0; k < 19; k++) {
            let eu = x * X[k] + v * Y[k] + w * Z[k];
            let eq = wt(k) * r * (c + 3 * eu + 4.5 * eu * eu);
            g[k * N + i] = local[k] + om * (eq - local[k]);
          }
        }
        for (let k = 0; k < 19; k++) g[k * N + end] = g[k * N + end - 1];
      }
    let tmp = f;
    f = g;
    g = tmp;
    iter++;
    let a = iter === 1 ? 1 : 0.035;
    fx += (sx - fx) * a;
    fy += (sy - fy) * a;
    fz += (sz - fz) * a;
    lo = low;
    hi = high;
    mach = Math.sqrt(3 * mx);
    if (iter % 10 === 0) {
      history.push([iter, -fy / (0.5 * U * U * A), fx / (0.5 * U * U * A), fz / (0.5 * U * U * A)]);
      if (history.length > 400) history.shift();
    }
  }
  function sample(x, y, z) {
    let ix = Math.floor(x),
      iy = Math.floor(y),
      iz = Math.floor(z);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= nx - 1 || iy >= ny - 1 || iz >= nz - 1) return;
    let base = ix + nx * (iy + ny * iz);
    if (mask[Math.round(x) + nx * (Math.round(y) + ny * Math.round(z))]) return;
    let u = 0,
      v = 0,
      w = 0,
      d = 0;
    for (let k = 0; k < 8; k++) {
      let j = base + (k & 1) + (k & 2 ? nx : 0) + (k & 4 ? nx * ny : 0),
        a = (k & 1 ? x - ix : 1 - x + ix) * (k & 2 ? y - iy : 1 - y + iy) * (k & 4 ? z - iz : 1 - z + iz);
      u += a * velX[j];
      v += a * velY[j];
      w += a * velZ[j];
      d += a * rho[j];
    }
    return [u, v, w, d, base];
  }
  function value(u, v, w, r, i) {
    if (mode === 'velocity') return Math.hypot(u, v, w) / U;
    if (mode === 'pressure') return (r - 1) / (1.5 * U * U);
    let q = nx * ny;
    if (i < q || i >= N - q) return 0;
    return (
      Math.hypot(
        velZ[i + nx] - velZ[i - nx] - velY[i + q] + velY[i - q],
        velX[i + q] - velX[i - q] - velZ[i + 1] + velZ[i - 1],
        velY[i + 1] - velY[i - 1] - velX[i + nx] + velX[i - nx],
      ) /
      (2 * U)
    );
  }
  function report() {
    let lines = [],
      plane = [],
      cross = 0;
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < 9; col++) {
        let x = 1,
          y = (0.5 + 0.345 * ((row * 2) / (rows - 1) - 1)) * ny - 0.5,
          z = (0.5 + 0.39 * (col / 4 - 1)) * nz - 0.5,
          prev,
          travel = row * 0.23 + col * 0.37;
        for (let k = 0; k < nx * 2; k++) {
          let a = sample(x, y, z);
          if (!a) break;
          let [u, v, w, r, i] = a,
            speed = Math.hypot(u, v, w);
          if (speed < 0.00025) break;
          let p = [
            (x + 0.5 - nx / 2) / M,
            (ny / 2 - y - 0.5) / M,
            (z + 0.5 - nz / 2) / M,
            value(u, v, w, r, i),
            travel,
          ];
          if (prev) lines.push(...prev, ...p);
          prev = p;
          cross = Math.max(cross, Math.abs(w / U));
          let dt = 0.87 / speed;
          let mid = sample(x + u * dt * 0.5, y + v * dt * 0.5, z + w * dt * 0.5);
          if (!mid) break;
          travel += Math.min(0.12, (0.87 * U) / (M * speed));
          x += mid[0] * dt;
          y += mid[1] * dt;
          z += mid[2] * dt;
        }
      }
    let az = Math.max(1, Math.min(nz - 2, Math.round(nz / 2 - 0.5 + slice * M)));
    for (let j = 0; j < ny * nx; j++) {
      let i = az * nx * ny + j;
      plane.push(mask[i] ? -1e5 : value(velX[i], velY[i], velZ[i], rho[i], i));
    }
    let l = new Float32Array(lines),
      p = new Float32Array(plane),
      q = 0.5 * U * U * A;
    postMessage(
      {
        type: 'flow',
        lines: l,
        plane: p,
        iter,
        cl: -fy / q,
        cd: fx / q,
        cs: fz / q,
        lo,
        hi,
        mach,
        history,
        error,
        mode,
        az,
        cross,
      },
      [l.buffer, p.buffer],
    );
  }
  function loop() {
    timer = null;
    if (!run) return;
    let t = performance.now();
    do {
      step();
    } while (run && performance.now() - t < 24);
    if (!run || performance.now() - last > 85) {
      report();
      last = performance.now();
    }
    if (run) timer = setTimeout(loop, 0);
  }
  onmessage = (e) => {
    let d = e.data;
    try {
      if (d.type === 'vtk') {
        exportVolume(d);
        return;
      }
      if (d.type === 'init') {
        mode = d.mode;
        slice = d.slice;
        rows = d.rows;
        init(d);
        run = d.run;
      }
      if (d.type === 'view') {
        mode = d.mode;
        slice = d.slice;
        rows = d.rows;
        report();
      }
      if (d.type === 'run') {
        run = d.run && !error;
        if (!run) report();
      }
      if (d.type === 'advance') {
        run = false;
        for (let i = 0; i < d.count && !error; i++) step();
        report();
      }
      if (run && !timer) timer = setTimeout(loop, 0);
    } catch (e) {
      run = false;
      postMessage({ type: 'error', error: e.message });
    }
  };
}
let volume = true,
  job = null,
  gridInfo = null,
  output = null,
  body = null,
  jobURL = '',
  modelName = '',
  refArea = 1,
  bodyScale = 1,
  jobError = '',
  draft = false,
  animTime = 0,
  frameStamp = 0,
  pending = false,
  fieldDirty = true,
  loading = false;
const val = (id) => Number($(id).value);
function axes() {
  return $('axes3').value === 'XY' ? [0, 1, 2] : $('axes3').value === 'YZ' ? [1, 2, 0] : [0, 2, 1];
}
function makeBody() {
  const imported = $('shape').value === 'mesh',
    length = val('length'),
    span = val('span3'),
    a = (val('alpha') * Math.PI) / 180,
    b = (val('beta') * Math.PI) / 180,
    r = (val('roll') * Math.PI) / 180;
  const ca = Math.cos(a),
    sa = Math.sin(a),
    cb = Math.cos(b),
    sb = Math.sin(b),
    cr = Math.cos(r),
    sr = Math.sin(r);
  let src,
    ax = axes(),
    scale = 1;
  if (imported) {
    if (!mesh) throw Error('Choose an STL or OBJ file.');
    src = mesh.tris.data;
    modelName = mesh.name;
    scale = mesh.hi[ax[0]] - mesh.lo[ax[0]];
    if (scale < 1e-6) throw Error('Choose another forward axis.');
  } else {
    let p = shapePoints();
    if (!p.length) throw Error('Empty tunnel is available in 2D.');
    let arr = [];
    modelName = $('shape').selectedOptions[0].textContent;
    const xyz = (v, z) => {
      let u = foil() ? Math.abs(z) : 0,
        t = 1 + u * (val('taper') - 1);
      return [
        (v[0] + 0.5) * t - 0.5 + u * span * 0.5 * Math.tan((val('sweep') * Math.PI) / 180),
        -v[1] * t,
        (z * span) / 2,
      ];
    };
    for (let i = 0; i < p.length; i++) {
      let a = p[i],
        b = p[(i + 1) % p.length];
      for (let side of [-1, 1])
        arr.push(...xyz(a, 0), ...xyz(b, 0), ...xyz(a, side), ...xyz(b, 0), ...xyz(b, side), ...xyz(a, side));
    }
    // Cap non-convex extrusions by decomposing each x interval into trapezoids.
    let xx = [...new Set(p.map((v) => v[0]))].sort((a, b) => a - b);
    for (let j = 1; j < xx.length; j++) {
      let l = xx[j - 1],
        h = xx[j],
        mid = (l + h) / 2,
        edges = [];
      for (let i = 0; i < p.length; i++) {
        let a = p[i],
          b = p[(i + 1) % p.length];
        if (a[0] > mid === b[0] > mid) continue;
        let f = (x) => a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
        edges.push([f(mid), f(l), f(h)]);
      }
      edges.sort((a, b) => a[0] - b[0]);
      for (let k = 1; k < edges.length; k += 2)
        for (let side of [-1, 1]) {
          let m = edges[k - 1],
            n = edges[k],
            v = xyz([l, m[1]], side),
            w = xyz([h, m[2]], side),
            q = xyz([l, n[1]], side),
            s = xyz([h, n[2]], side);
          arr.push(...v, ...w, ...q, ...q, ...w, ...s);
        }
    }
    src = new Float32Array(arr);
    ax = [0, 1, 2];
  }
  let data = new Float32Array(src.length),
    mx = 0,
    my = 0,
    mz = 0;
  for (let i = 0; i < src.length; i += 3) {
    let x = src[i + ax[0]] / scale,
      y = src[i + ax[1]] / scale,
      z = src[i + ax[2]] / scale;
    if (imported && ax[0] === 0 && ax[1] === 2) z = -z;
    let y1 = y * cr - z * sr,
      z1 = z * cr + y * sr,
      x2 = x * ca + y1 * sa,
      yy = y1 * ca - x * sa,
      xx = x2 * cb + z1 * sb,
      zz = z1 * cb - x2 * sb;
    data[i] = xx;
    data[i + 1] = yy;
    data[i + 2] = zz;
    mx = Math.max(mx, Math.abs(xx));
    my = Math.max(my, Math.abs(yy));
    mz = Math.max(mz, Math.abs(zz));
  }
  bodyScale = Math.min(0.92, 0.89 / mx, 0.56 / my, 0.8 / mz);
  if (!Number.isFinite(bodyScale) || bodyScale * val('volGrid') < 2)
    throw Error('Insufficient resolution. Choose another model axis or finer grid.');
  for (let i = 0; i < data.length; i += 3) {
    data[i] = data[i] * bodyScale - 0.4;
    data[i + 1] *= bodyScale;
    data[i + 2] *= bodyScale;
  }
  let auto = autoArea();
  refArea = val('area3') > 0 ? val('area3') : auto;
  if (!Number.isFinite(refArea) || refArea > 1e9 || refArea < 0.000001)
    throw Error('Check the reference area.');
  $('areaInfo').textContent =
    'S = ' +
    Number(refArea.toPrecision(5)) +
    ' m² · ' +
    (val('area3') > 0
      ? 'manual'
      : imported
        ? 'L² default. Set actual S for comparison.'
        : foil()
          ? 'trapezoidal planform'
          : 'L × span');
  return data;
}
function stopJob() {
  if (job) job.terminate();
  job = null;
  if (jobURL) URL.revokeObjectURL(jobURL);
  jobURL = '';
}
function problem(msg) {
  jobError = msg;
  running = false;
  stopJob();
  drawVolume();
  $('warning').textContent = msg;
  $('warning').hidden = false;
  showStats();
}
function startVolume() {
  stopJob();
  gridInfo = null;
  output = null;
  body = null;
  jobError = '';
  failed = false;
  history = [];
  steps = 0;
  fieldDirty = true;
  labels();
  $('spanField').hidden = $('shape').value === 'mesh';
  $('upField').hidden = !$('spanField').hidden;
  try {
    body = makeBody();
    let data = body.slice();
    jobURL = URL.createObjectURL(
      new Blob(['(' + volumeWorker.toString() + ')()'], { type: 'text/javascript' }),
    );
    job = new Worker(jobURL);
    const thisJob = job;
    job.onmessage = (e) => {
      if (job !== thisJob) return;
      let d = e.data;
      if (d.type === 'vtk') {
        saveBlob(d.file, 'AeroLab-' + d.iter + '.vtk', 'application/octet-stream');
        return;
      }
      if (d.type === 'error') return problem(d.error);
      if (d.type === 'grid') {
        gridInfo = d;
        return;
      }
      output = d;
      animTime = (d.iter * 0.065) / val('volGrid');
      steps = d.iter;
      history = d.history;
      fieldDirty = true;
      if (d.error) return problem(d.error);
      showStats();
      drawVolume();
    };
    job.onerror = (e) => {
      if (job === thisJob) problem(e.message || 'Worker unavailable. Open in Chrome or Firefox, or select 2D.');
    };
    job.postMessage(
      {
        type: 'init',
        grid: val('volGrid'),
        length: bodyScale,
        area: (refArea * bodyScale ** 2) / val('length') ** 2,
        re: val('re'),
        data,
        run: running,
        ...viewArgs(),
      },
      [data.buffer],
    );
    showStats();
    drawVolume();
  } catch (e) {
    problem(e.message);
  }
}
function viewArgs() {
  return { mode, slice: val('planeZ') / 100, rows: val('seeds') };
}
function refreshField() {
  if (volume) job?.postMessage({ type: 'view', ...viewArgs() });
  else render();
}
function showStats() {
  if (!volume) return;
  let d = output,
    g = gridInfo,
    S = 0.5 * rhoAir * val('wind') ** 2 * refArea,
    valid = d && steps > 0 && !jobError;
  for (let [id, k, m, n] of [
    ['cl', 'cl', 1, 3],
    ['cd', 'cd', 1, 3],
    ['lift', 'cl', S, 2],
    ['drag', 'cd', S, 2],
    ['side', 'cs', S, 2],
  ])
    $(id).textContent = valid ? (Math.abs(d[k] * m) < 0.5 * 10 ** -n ? 0 : d[k] * m).toFixed(n) : '—';
  $('iters').textContent = steps.toLocaleString();
  $('tau').textContent = g ? g.tau.toFixed(4) : '—';
  $('density').textContent = valid ? d.lo.toFixed(3) + ' / ' + d.hi.toFixed(3) : '—';
  $('mach').textContent = valid ? d.mach.toFixed(3) : '—';
  $('cellInfo').textContent = g
    ? g.solids.toLocaleString() + ' / ' + (g.nx * g.ny * g.nz).toLocaleString()
    : '—';
  $('block').textContent = g ? (g.block * 100).toFixed(1) + '%' : '—';
  let status = jobError ? 'Stopped' : !d ? 'Building grid' : running ? 'Running' : 'Paused';
  $('status').textContent = status;
  $('run').textContent = running ? 'Pause' : 'Run';
  $('dot').style.background = jobError ? '#fc795f' : running ? '#6be3a8' : '#adb6be';
  let age = g ? (steps * 0.065) / g.C : 0;
  $('phase').textContent = age.toFixed(2) + ' L/U';
  $('viewTag').textContent =
    modelName +
    '  /  ' +
    (g ? g.nx + '×' + g.ny + '×' + g.nz + '  /  ' : '') +
    steps.toLocaleString() +
    ' STEPS';
  let warn =
    jobError ||
    (!g
      ? ''
      : g.block > 0.2
        ? 'High blockage. Tunnel boundaries can strongly affect the forces.'
        : d && d.mach > 0.3
          ? 'High lattice Mach. Reduce Re or increase resolution.'
          : g.gaps
            ? 'Mesh has unmatched intersections. Check the geometry.'
            : g.maxT < 3
              ? 'Thin section. Use the fine grid and check resolution sensitivity.'
              : age < 3
                ? 'Startup transient. Let the wake develop before comparing forces.'
                : '');
  if (g && age < 3 && !jobError && !warn.includes('Startup')) warn = 'Startup transient. ' + warn;
  $('warning').hidden = !warn;
  $('warning').textContent = warn;
  $('health').textContent = jobError
    ? 'Stopped'
    : !d
      ? '—'
      : d.mach > 0.3 || d.lo < 0.85 || d.hi > 1.15
        ? 'Check stability'
        : 'Within limits';
  $('health').className = jobError || d?.mach > 0.3 ? 'warn' : 'good';
  drawChart();
}
let gpu = null,
  zoom = 1,
  glFailed = false;
function graphics() {
  const gl = mainMesh.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) throw Error('WebGL 2 unavailable');
  const program = gl.createProgram();
  for (let [kind, code] of [
    [
      gl.VERTEX_SHADER,
      `#version 300 es
 precision highp float;
 layout(location=0) in vec3 pos;
 layout(location=1) in vec2 attrs;
 uniform vec4 camera;
 out vec3 world;
 out vec2 props;
 void main(){
 float a=cos(camera.x),b=sin(camera.x),c=cos(camera.y),d=sin(camera.y);
 world=pos;props=attrs;
 float x=pos.x*a+pos.z*b,z=pos.z*a-pos.x*b;
 vec3 q=vec3(x,pos.y*c-z*d,pos.y*d+z*c);
 gl_Position=vec4(q.x*camera.z,q.y*camera.z*camera.w,-q.z*.18,1.-q.z*.085);
 }`,
    ],
    [
      gl.FRAGMENT_SHADER,
      `#version 300 es
 precision highp float;
 precision highp int;
 in vec3 world;
 in vec2 props;
 uniform int kind;
 uniform int fieldMode;
 uniform float timer;
 out vec4 result;
 vec3 ramp(float f){
 float t=clamp(f,0.,1.)*4.;
 vec3 a=vec3(.075,.16,.325),b=vec3(.078,.43,.67),c=vec3(.13,.78,.79),d=vec3(.9,.875,.396),e=vec3(.94,.416,.294);
 if(fieldMode==1){a=vec3(.118,.357,.663);b=vec3(.26,.66,.82);c=vec3(.855,.89,.878);d=vec3(.95,.64,.38);e=vec3(.72,.19,.22);}
 if(t<1.)return mix(a,b,t);if(t<2.)return mix(b,c,t-1.);if(t<3.)return mix(c,d,t-2.);return mix(d,e,t-3.);
 }
 void main(){
 if(kind==0){result=vec4(.32,.51,.64,.38);return;}
 if(kind==1){vec3 n=normalize(cross(dFdx(world),dFdy(world)));float l=.35+.56*abs(dot(n,normalize(vec3(-.25,.82,.47))))+.09*abs(n.z);result=vec4(vec3(.79,.87,.98)*l,1.);return;}
 float t=fieldMode==0?props.x/1.8:fieldMode==1?.5+props.x/5.:props.x/.8;
 if(kind==3){if(props.x < -100.)discard;result=vec4(ramp(t),.56);return;}
 float pulse=1.-smoothstep(.0,.11,abs(fract(props.y-timer)-.5));
 result=vec4(mix(ramp(t),vec3(.95,1.,1.),.65*pulse),.68+.32*pulse);
 }`,
    ],
  ]) {
    let sh = gl.createShader(kind);
    gl.shaderSource(sh, code);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(program, sh);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  let buffers = Array.from({ length: 4 }, () => gl.createBuffer()),
    sizes = [0, 0, 0, 0];
  function put(i, data) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[i]);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    sizes[i] = data.length / (i < 2 ? 3 : 5);
  }
  let cage = [],
    edge = (a, b) => cage.push(...a, ...b);
  for (let y of [-0.75, 0.75]) for (let z of [-1, 1]) edge([-1.5, y, z], [1.5, y, z]);
  for (let x of [-1.5, 1.5]) {
    for (let z of [-1, 1]) edge([x, -0.75, z], [x, 0.75, z]);
    for (let y of [-0.75, 0.75]) edge([x, y, -1], [x, y, 1]);
  }
  for (let j = -5; j <= 5; j++) edge([-1.5, -0.75, j / 5], [1.5, -0.75, j / 5]);
  for (let j = -7; j <= 7; j++) edge([j / 5, -0.75, -1], [j / 5, -0.75, 1]);
  put(0, new Float32Array(cage));
  let uniform = (k) => gl.getUniformLocation(program, k);
  return {
    gl,
    buffers,
    sizes,
    put,
    cam: uniform('camera'),
    kind: uniform('kind'),
    field: uniform('fieldMode'),
    time: uniform('timer'),
  };
}
function planeData(d, g) {
  let a = new Float32Array((g.nx - 1) * (g.ny - 1) * 30),
    k = 0;
  for (let j = 0; j < g.ny - 1; j++)
    for (let i = 0; i < g.nx - 1; i++)
      for (let h of [0, 1, 3, 0, 3, 2]) {
        let x = i + (h & 1),
          y = j + (h >> 1);
        a[k++] = ((x + 0.5 - g.nx / 2) * 3) / g.nx;
        a[k++] = ((g.ny / 2 - y - 0.5) * 3) / g.nx;
        a[k++] = ((d.az + 0.5 - g.nz / 2) * 3) / g.nx;
        a[k++] = d.plane[x + g.nx * y];
        a[k++] = 0;
      }
  return a;
}
function voxelSurface(g) {
  if (g.surface) return g.surface;
  const { nx, ny, nz, mask } = g,
    m = nx / 3,
    out = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    let center = [
      (i % nx) + 0.5 - nx / 2,
      ny / 2 - (Math.floor(i / nx) % ny) - 0.5,
      Math.floor(i / (nx * ny)) + 0.5 - nz / 2,
    ];
    for (let k = 0; k < 3; k++)
      for (let dir of [-1, 1]) {
        if (mask[i + dir * [1, -nx, nx * ny][k]]) continue;
        for (let j of [0, 1, 3, 3, 2, 0]) {
          let v = center.slice();
          v[k] += 0.5 * dir;
          v[(k + 1) % 3] += (j & 1) - 0.5;
          v[(k + 2) % 3] += (j >> 1) - 0.5;
          out.push(v[0] / m, v[1] / m, v[2] / m);
        }
      }
  }
  return (g.surface = new Float32Array(out));
}
function drawVolume() {
  if (!volume) return;
  let c = mainMesh;
  fit(c);
  if (!gpu && !glFailed)
    try {
      gpu = graphics();
    } catch (e) {
      glFailed = true;
      console.warn(e);
    }
  if (glFailed) {
    $('meshFallback').hidden = false;
    mainMesh.hidden = true;
    drawSoftware();
    return;
  }
  let { gl, buffers, sizes, put, cam, kind, field, time } = gpu;
  const shown = gridInfo && $('vox').checked ? voxelSurface(gridInfo) : body;
  if (gpu.body !== shown) {
    gpu.body = shown;
    put(1, shown || new Float32Array(0));
  }
  if (fieldDirty) {
    put(2, output?.lines || new Float32Array(0));
    put(3, output && $('cut').checked ? planeData(output, gridInfo) : new Float32Array(0));
    fieldDirty = false;
  }
  gl.viewport(0, 0, c.width, c.height);
  gl.clearColor(0.026, 0.058, 0.088, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  let aspect = c.width / c.height;
  gl.uniform4f(cam, yaw, pitch, zoom * Math.min(0.52, 0.86 / aspect), aspect);
  gl.uniform1f(time, animTime);
  gl.uniform1i(field, ['velocity', 'pressure', 'vorticity'].indexOf(output?.mode || mode));
  for (let i of [1, 0, 3, 2]) {
    if (!sizes[i] || (i === 2 && !$('stream').checked) || (i === 3 && !$('cut').checked)) continue;
    gl.depthMask(i === 1);
    gl.uniform1i(kind, i);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[i]);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, i < 2 ? 12 : 20, 0);
    if (i < 2) {
      gl.disableVertexAttribArray(1);
      gl.vertexAttrib2f(1, 0, 0);
    } else {
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    }
    gl.drawArrays(i === 0 || i === 2 ? gl.LINES : gl.TRIANGLES, 0, sizes[i]);
  }
  gl.depthMask(true);
}
function drawSoftware() {
  const c = $('meshFallback');
  fit(c);
  const p = c.getContext('2d'),
    s = zoom * Math.min(c.width * 0.255, c.height * 0.43);
  function point(x, y, z) {
    let a = x * Math.cos(yaw) + z * Math.sin(yaw),
      b = z * Math.cos(yaw) - x * Math.sin(yaw);
    return [
      c.width / 2 + s * a,
      c.height / 2 - s * (y * Math.cos(pitch) - b * Math.sin(pitch)),
      y * Math.sin(pitch) + b * Math.cos(pitch),
    ];
  }
  p.clearRect(0, 0, c.width, c.height);
  let lines = output?.lines;
  if (lines && $('stream').checked) {
    for (let j = 0; j < lines.length; j += 10) {
      let a = point(lines[j], lines[j + 1], lines[j + 2]),
        b = point(lines[j + 5], lines[j + 6], lines[j + 7]);
      p.beginPath();
      p.moveTo(...a);
      p.lineTo(...b);
      let v = lines[j + 3];
      p.strokeStyle =
        'rgb(' +
        color(
          mode === 'pressure' ? 0.5 + v / 5 : mode === 'velocity' ? v / 1.8 : v / 0.8,
          mode === 'pressure' ? div : pal,
        ).join(',') +
        ')';
      p.stroke();
    }
  }
  let shown = gridInfo && $('vox').checked ? voxelSurface(gridInfo) : body;
  if (shown) {
    let faces = [];
    for (let i = 0; i < shown.length; i += 9 * Math.ceil(shown.length / 45000)) {
      let a = point(...shown.subarray(i, i + 3)),
        b = point(...shown.subarray(i + 3, i + 6)),
        d = point(...shown.subarray(i + 6, i + 9));
      faces.push([a, b, d, a[2] + b[2] + d[2]]);
    }
    faces.sort((a, b) => a[3] - b[3]);
    for (let [a, b, d] of faces) {
      p.beginPath();
      p.moveTo(...a);
      p.lineTo(...b);
      p.lineTo(...d);
      p.closePath();
      p.fillStyle = '#98bace';
      p.fill();
    }
  }
  $('flowTitle').textContent = '3D · software preview';
  $('cut').disabled = true;
  $('cut').checked = false;
  $('planeZ').disabled = true;
}
function volumeLabels() {
  $('sweepV').textContent = val('sweep') + '°';
  $('taperV').textContent = val('taper').toFixed(2);
  $('sweepField').hidden = $('taperField').hidden = !foil();
  for (let k of ['beta', 'roll', 'span3'])
    $(k === 'span3' ? 'spanV' : k + 'V').textContent = $(k).value + (k === 'span3' ? '' : '°');
  $('reV').textContent = $('re').value;
  $('realRe').textContent = ((rhoAir * val('wind') * val('length')) / 1.81e-5).toExponential(2);
}
function switchView(v) {
  if (v && $('shape').value === 'empty') $('shape').value = '2412';
  volume = v;
  jobError = '';
  stopJob();
  drawing = false;
  vertices = [];
  $('draw').textContent = 'Draw polygon';
  $('drawHelp').classList.toggle('show', false);
  $('apply').disabled = $('undo').disabled = true;
  $('mainMesh').hidden = !v;
  $('meshFallback').hidden = true;
  canvas.hidden = v;
  $('resetCamera').hidden = !v;
  $('planar').classList.toggle('active', !v);
  $('spatial').classList.toggle('active', v);
  $('flowTitle').textContent = v ? '3D wind tunnel' : '2D flow field';
  $('method').textContent = v ? 'D3Q19 · volume solver' : 'D2Q9 · section solver';
  for (let k of ['settings3', 'volView', 'sideRow', 'blockRow', 'cellRow']) $(k).hidden = !v;
  for (let k of ['grid2', 'speed2', 'sliceTools']) $(k).hidden = v;
  $('meshControls').hidden = !mesh;
  $('warning').hidden = true;
  $('axisHelp').textContent = v ? 'Drag to orbit · wheel to zoom' : 'Drag the body to move it';
  $('force1').textContent = v ? 'Lift' : 'Lift / span';
  $('force2').textContent = v ? 'Drag' : 'Drag / span';
  $('unit1').textContent = $('unit2').textContent = v ? 'N' : 'N/m';
  $('re').max = v ? 200 : 400;
  if (v && val('re') > 200) $('re').value = 200;
  legend();
  volumeLabels();
  if (v) startVolume();
  else {
    cx = 86;
    cy = 70;
    if ($('shape').value === 'mesh' && mesh) {
      applyOrProjection();
      if (!activeSegments.length && !activeTriangles.length) {
        for (let k of ['XY', 'YZ', 'XZ']) {
          $('plane').value = k;
          updateSlice();
          if (applyImport()) break;
        }
        if (!activeSegments.length && !activeTriangles.length) {
          $('shape').value = 'empty';
          init();
          $('sliceInfo').textContent = 'No resolved section. Choose a different mesh.';
        }
      }
    } else init();
  }
}
function restart() {
  if (volume) startVolume();
  else init();
}
$('spatial').onclick = () => {
  if (!volume) switchView(true);
};
$('planar').onclick = () => {
  if (volume) switchView(false);
};
$('shape').onchange = () => {
  if ($('shape').value === 'empty') switchView(false);
  else switchView(volume);
};
$('draw').onclick = () => {
  if (volume) switchView(false);
  drawState(!drawing);
  canvas.scrollIntoView({ block: 'center' });
};
$('reset').onclick = restart;
$('run').onclick = () => {
  if (volume && jobError) {
    running = true;
    startVolume();
    return;
  }
  if (!volume && failed) init();
  running = !running;
  if (volume) {
    job?.postMessage({ type: 'run', run: running });
    showStats();
  } else render();
};
$('resetCamera').onclick = () => {
  yaw = 0.43;
  pitch = -0.32;
  zoom = 1;
  drawVolume();
};
$('zoomIn').onclick = () => {
  zoom = Math.min(4, zoom * 1.18);
  drawVolume();
};
$('zoomOut').onclick = () => {
  zoom = Math.max(0.35, zoom / 1.18);
  drawVolume();
};
$('level').onclick = () => {
  for (let k of ['beta', 'roll', 'alpha']) $(k).value = 0;
  volumeLabels();
  restart();
};
$('uploadBtn').onclick = () => $('meshFile').click();
for (let k of ['alpha', 'size', 're', 'span3', 'beta', 'roll', 'volGrid', 'area3', 'axes3', 'sweep', 'taper']) {
  $(k).oninput = () => {
    labels();
    volumeLabels();
  };
  $(k).onchange = () => {
    if (k === 'area3' && $('area3').value && val('area3') <= 0) $('area3').value = '';
    restart();
  };
}
for (let k of ['wind', 'length'])
  $(k).oninput = () => {
    labels();
    legend();
    if (volume) {
      if (!val('area3')) {
        refArea = autoArea();
        $('areaInfo').textContent = 'S = ' + Number(refArea.toPrecision(5)) + ' m² · auto';
      }
      showStats();
    } else render();
  };
$('length').onchange = () => {
  if (volume && val('area3')) restart();
};
$('stream').onchange = () => (volume ? drawVolume() : render());
$('vox').onchange = drawVolume;
$('seeds').onchange = refreshField;
$('planeZ').oninput = () => {
  $('cut').checked = true;
  refreshField();
};
$('cut').onchange = () => {
  fieldDirty = true;
  drawVolume();
};
document.querySelectorAll('[data-mode]').forEach(
  (b) =>
    (b.onclick = () => {
      mode = b.dataset.mode;
      document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('active', x === b));
      legend();
      refreshField();
    }),
);
for (let target of [preview, mainMesh, $('meshFallback')]) {
  target.onpointerdown = (e) => {
    previewDrag = [e.clientX, e.clientY];
    target.setPointerCapture(e.pointerId);
  };
  target.onpointermove = (e) => {
    if (!previewDrag) return;
    yaw += (e.clientX - previewDrag[0]) * 0.009;
    pitch = Math.max(-1.55, Math.min(1.55, pitch + (e.clientY - previewDrag[1]) * 0.009));
    previewDrag = [e.clientX, e.clientY];
    if (volume) drawVolume();
    else drawPreview();
  };
  target.onpointerup = target.onpointercancel = () => (previewDrag = null);
  target.onwheel = (e) => {
    if (!volume) return;
    e.preventDefault();
    zoom = Math.min(4, Math.max(0.35, zoom * Math.exp(-e.deltaY * 0.001)));
    drawVolume();
  };
}
function uploadStatus(msg) {
  $('fileState').hidden = false;
  $('fileState').textContent = msg;
  $('meshInfo').textContent = msg;
}
$('meshFile').onchange = async () => {
  let file = $('meshFile').files[0];
  if (!file) return;
  let seq = ++importSequence;
  $('meshFile').value = '';
  if (file.size > MAX_FILE) {
    uploadStatus('Over 100 MiB. Previous geometry retained.');
    return;
  }
  uploadStatus('Reading ' + file.name + '…');
  try {
    let next = parseMesh(await file.arrayBuffer(), file.name);
    if (seq !== importSequence) return;
    mesh = next;
    activeFrame = null;
    activeTriangles = [];
    activeSegments = [];
    rawSlice = [];
    candidateTriangles = [];
    candidateSegments = [];
    activeName = '';
    uploadStatus(file.name + ' · ' + mesh.tris.length.toLocaleString() + ' triangles');
    let opt = $('shape').querySelector('[value="mesh"]');
    opt.disabled = false;
    opt.textContent = file.name;
    $('shape').value = 'mesh';
    $('depth').value = 50;
    $('alpha').value = $('beta').value = $('roll').value = 0;
    $('area3').value = '';
    $('meshMode').value = 'section';
    $('axes3').value = 'XZ';
    yaw = 0.43;
    pitch = -0.32;
    zoom = 1;
    switchView(true);
    $('flowTitle').scrollIntoView({ block: 'nearest' });
  } catch (e) {
    if (seq === importSequence) uploadStatus(e.message + ' Previous geometry retained.');
  }
};
$('export').onclick = () => {
  let d = volume ? output : coeff();
  if (!d || !steps || (jobError && volume)) return;
  let rows = history.slice();
  if (rows.at(-1)?.[0] !== steps) rows.push([steps, d.cl, d.cd, d.cs]);
  let m = volume ? 0.5 * rhoAir * val('wind') ** 2 * refArea : 0.5 * rhoAir * val('wind') ** 2 * val('length');
  let text =
    'step,CL,CD,CS,lift_N' +
    (volume ? '' : '_per_m') +
    ',drag_N' +
    (volume ? '' : '_per_m') +
    ',side_N,mode,shape,wind_m_s,alpha_deg,yaw_deg,roll_deg,reference_length_m,reference_area_m2,Re,grid,span_ratio,axes,section_depth_pct,section_mode,LE_sweep_deg,taper,grid_length_2D\n';
  for (let [step, lift, drag, side] of rows)
    text +=
      [
        step,
        lift,
        drag,
        side,
        lift * m,
        drag * m,
        volume ? side * m : '',
        volume ? '3D' : '2D',
        $('shape').value,
        val('wind'),
        val('alpha'),
        volume ? val('beta') : '',
        volume ? val('roll') : '',
        val('length'),
        volume ? refArea : '',
        val('re'),
        volume ? gridInfo.nx + 'x' + gridInfo.ny + 'x' + gridInfo.nz : '280x140',
        volume && $('shape').value !== 'mesh' ? val('span3') : '',
        $('shape').value === 'mesh' ? (volume ? $('axes3').value : activeFrame?.plane) : '',
        $('shape').value === 'mesh' && !volume ? activeFrame?.depth : '',
        $('shape').value === 'mesh' && !volume ? (activeFrame?.projection ? 'projection' : 'section') : '',
        volume && foil() ? val('sweep') : '',
        volume && foil() ? val('taper') : '',
        volume ? '' : val('size'),
      ].join(',') + '\n';
  let a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  a.download = 'AeroLab-' + (volume ? '3D' : '2D') + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};
window.addEventListener('resize', () => {
  if (volume) drawVolume();
  else {
    drawPreview();
    render();
  }
});
mainMesh.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  gpu = null;
  glFailed = true;
  drawVolume();
});
mainMesh.addEventListener('webglcontextrestored', () => {
  glFailed = false;
  gpu = null;
  fieldDirty = true;
  if (volume) {
    mainMesh.hidden = false;
    $('meshFallback').hidden = true;
    $('cut').disabled = $('planeZ').disabled = false;
    drawVolume();
  }
});
function frame(t) {
  if (volume) {
    if (t - frameStamp > 40) {
      frameStamp = t;
    }
  } else {
    if (running && !drawing && !dragStart) {
      for (let k = 0; k < val('speed') && !failed; k++) step();
    }
    if (t - lastRender > 60 && (running || failed)) {
      render();
      lastRender = t;
    }
  }
  requestAnimationFrame(frame);
}
window.testSolver = {
  configure(s, alpha, re) {
    running = false;
    if (volume) switchView(false);
    $('shape').value = s;
    $('alpha').value = alpha;
    $('re').value = re;
    cx = 86;
    cy = 70;
    init();
  },
  advance(n) {
    for (let i = 0; i < n && !failed; i++) step();
    render();
    return { steps, failed, ...coeff(), ...stats, tau };
  },
  state() {
    if (volume)
      return {
        steps,
        failed: !!jobError,
        cl: output?.cl,
        cd: output?.cd,
        cs: output?.cs,
        mach: output?.mach,
        solidCells: gridInfo?.solids,
      };
    return { steps, failed, ...coeff(), ...stats, tau, solidCells: solid.reduce((a, b) => a + b, 0) };
  },
  parseMesh,
  intersection,
  importSection(segments) {
    activeTriangles = [];
    activeSegments = segments;
    this.configure('mesh', 0, 180);
    return solid.reduce((a, b) => a + b, 0);
  },
};
switchView(true);
requestAnimationFrame(frame);
;(()=>{
const names=['Wind tunnel','Wing design','Atmosphere','Flight performance','Mass & balance','Orbit planner'];
const notes=['','Size a tapered wing and transfer its geometry to the 3D tunnel.','Calculate air properties from sea level to 20 km.','Compare required thrust and power across airspeeds.','Locate the longitudinal center of gravity along a common datum.','Explore elliptical Earth orbits and ideal two-burn transfers.'];
const titles=['','Wing planform · top view','Density versus altitude','Drag versus true airspeed','Longitudinal mass distribution','Earth orbit · equatorial view'];
const defs={
 span:['Wingspan · m',1.8,.05,100],root:['Root chord · m',.5,.01,20],tap:['Tip / root chord',.6,.1,1],sweep:['Leading-edge sweep · °',15,-20,45],weight:['Aircraft mass · kg',2,.001,1000000],
 h:['Altitude · m',1000,0,20000],v:['True airspeed · m/s',20,.1,350],cd0:['Zero-lift drag coefficient',.03,.001,.5],eff:['Span efficiency',.8,.1,1],clm:['Maximum lift coefficient',1.3,.1,4],prop:['Propeller efficiency',.75,.1,1],
 dry:['Airframe mass · kg',1.2,.001,1000000],xd:['Airframe station · m',.38,-100,100],bat:['Battery / fuel mass · kg',.5,0,1000000],xb:['Battery / fuel station · m',.16,-100,100],pay:['Payload mass · kg',.3,0,1000000],xp:['Payload station · m',.48,-100,100],le:['Root leading edge · m',.15,-100,100],np:['Neutral point · % MAC',40,-100,150],
 per:['Perigee altitude · km',400,160,100000],apo:['Apogee altitude · km',1200,160,100000],phase:['True anomaly · °',55,0,360]
};
const groups=[[],['span','root','tap','sweep','weight'],['h','v','root'],['weight','h','v','clm','cd0','eff','prop','span','root','tap'],['dry','xd','bat','xb','pay','xp','le','np','root','span','tap','sweep'],['per','apo','phase']];
let model=Object.fromEntries(Object.entries(defs).map(([k,v])=>[k,v[1]])),page=0,resume=false,results=[],ok=true;
const pi=Math.PI,G=9.80665,fmt=n=>Math.abs(n)<1e-10?'0':Math.abs(n)<.001||Math.abs(n)>=1e6?n.toExponential(3):String(+n.toFixed(4));
const C=$('plot'),p=C.getContext('2d'),cyan='#59d9e9',gold='#ffbe71',ink='#9fb9cc';
let W,H;
function label(x,y,s,color=ink,align='center'){p.fillStyle=color;p.textAlign=align;p.font='12px system-ui';p.fillText(s,x,y)}
function path(points,color,fill,width=1.7){p.beginPath();points.forEach(([x,y],i)=>i?p.lineTo(x,y):p.moveTo(x,y));if(fill){p.closePath();p.fillStyle=fill;p.fill()}p.strokeStyle=color;p.lineWidth=width;p.stroke()}
function dot(x,y,r,color){p.beginPath();p.arc(x,y,r,0,2*pi);p.fillStyle=color;p.fill()}
function axes(x0,x1,fn,focus,xt,yt){
 let data=Array.from({length:161},(_,i)=>x0+(x1-x0)*i/160),top=Math.max(...data.map(fn),fn(focus))*1.13,X=v=>58+(W-82)*(v-x0)/(x1-x0),Y=y=>H-49-(H-84)*y/top;
 for(let j=0;j<=4;j++){let y=top*j/4;path([[58,Y(y)],[W-24,Y(y)]],'#294253',null,1);label(51,Y(y)+4,Number(y.toPrecision(3)).toString(),ink,'right');let x=x0+(x1-x0)*j/4;label(X(x),H-29,String(+x.toFixed(1)))}
 label(15,20,yt,ink,'left');label(W/2,H-8,xt);path(data.map(x=>[X(x),Y(fn(x))]),cyan,null,2.5);path([[X(focus),Y(0)],[X(focus),Y(fn(focus))]],gold);dot(X(focus),Y(fn(focus)),5,gold)
}
function air(h){
 const R=287.05287,T=288.15-.0065*Math.min(11000,h),P=101325*(T/288.15)**(G/(R*.0065))*Math.exp(-G*Math.max(h-11000,0)/(R*T));
 return {T,P,rho:P/(R*T),a:Math.sqrt(1.4*R*T),mu:1.458e-6*T**1.5/(T+110.4)}
}
function action(title,fn,enabled=true){let b=document.createElement('button');b.textContent=title;b.disabled=!enabled;b.onclick=fn;if(!$('actions').children.length)b.className='primary';$('actions').append(b)}
function calc(){
 W=C.clientWidth;H=C.clientHeight;let d=Math.min(2,devicePixelRatio);C.width=W*d;C.height=H*d;p.setTransform(d,0,0,d,0,0);p.fillStyle='#0a141f';p.fillRect(0,0,W,H);
 for(let x=0;x<W;x+=28)path([[x,0],[x,H]],'#132333',null,1);
 for(let y=0;y<H;y+=28)path([[0,y],[W,y]],'#132333',null,1);
 $('actions').replaceChildren();$('numbers').replaceChildren();$('advice').className='notice';$('methodText').textContent='';$('pictureTag').textContent='';
 let {span:b,root:c,tap:t,sweep,weight:m,v,h,cd0,clm,eff,prop,dry,bat,pay,xd,xb,xp,le,np,per,apo,phase}=model;
 ok=groups[page].every(k=>Number.isFinite(model[k])&&model[k]>=defs[k][2]&&model[k]<=defs[k][3])&&!(page===5&&apo<per);
 $('labCSV').disabled=!ok;
 if(!ok){$('advice').className='notice warn';$('advice').textContent=page===5&&apo<per?'Apogee must be at least as high as perigee.':'Enter a number within the indicated limits.';return}
 let S=b*c*(1+t)/2,ar=b*b/S,mac=2*c*(1+t+t*t)/(3*(1+t)),ym=b*(1+2*t)/(6*(1+t)),offset=Math.tan(sweep*pi/180),A=air(h),q=.5*A.rho*v*v;
 let note='',method='',tag='',warning=false;
 if(page===1){
 let tip=c*t,dx=b/2*offset,low=Math.min(0,dx),high=Math.max(c,dx+tip),s=Math.min((W-65)/b,(H-78)/(high-low)),X=x=>W/2+x*s,Y=y=>H/2+(y-(low+high)/2)*s;
 path([[-b/2,dx],[0,0],[b/2,dx],[b/2,dx+tip],[0,c],[-b/2,dx+tip]].map(([x,y])=>[X(x),Y(y)]),cyan,'#1a485c');
 path([[X(0),Y(0)],[X(0),Y(c)]],ink);path([[X(ym),Y(ym*offset)],[X(ym),Y(ym*offset+mac)]],gold,null,3);
 label(W/2,21,'Span '+fmt(b)+' m');label(W/2,H-11,'Mean aerodynamic chord '+fmt(mac)+' m',gold);
 results=[['Wing area',S,'m²'],['Aspect ratio',ar,''],['Mean chord (MAC)',mac,'m'],['Tip chord',tip,'m'],['Wing loading',m*G/S,'N/m²'],['MAC station from center',ym,'m']];
 let fit=c>=.2&&c<=3&&b/c>=.3&&b/c<=4&&t>=.25;
 note=fit?'Send this planform to the NACA 2412 preset. The tunnel will restart with the selected span, taper, sweep and area.':'For the tunnel, set a root chord of 0.2–3 m, span/root ratio of 0.3–4 and taper of 0.25–1.';warning=!fit;
 method='Symmetric trapezoidal wing. S = b × (root + tip) / 2. Aspect ratio = b² / S. The diagram uses the leading-edge sweep angle. No twist or dihedral.';
 tag='AR '+fmt(ar);
 action('Send to 3D tunnel',()=>{go(0,true);$('shape').value='2412';$('length').value=c;$('span3').value=b/c;$('sweep').value=sweep;$('taper').value=t;$('area3').value=S;$('mass').value=m;$('roll').value=$('beta').value=0;running=true;switchView(true)},fit);action('Analyze flight',()=>go(3))
 }else if(page===2){
 axes(0,20,x=>air(x*1000).rho,h/1000,'Altitude (km)','Density (kg/m³)');tag='ISA · '+fmt(h/1000)+' km';
 results=[['Air density',A.rho,'kg/m³'],['Static pressure',A.P/1000,'kPa'],['Temperature',A.T-273.15,'°C'],['Speed of sound',A.a,'m/s'],['Mach',v/A.a,''],['Reynolds number',A.rho*v*c/A.mu,''],['Dynamic pressure',q,'Pa'],['Dynamic viscosity',A.mu,'Pa·s'],['Equivalent airspeed',v*Math.sqrt(A.rho/1.225),'m/s']];
 note='The flight calculator shares this altitude and true airspeed. The CFD tunnel retains its own sea-level scaling.';method='Dry standard atmosphere with geopotential altitude, a 6.5 K/km lapse rate up to 11 km and an isothermal layer above. Viscosity follows Sutherland’s law. Reynolds number uses root chord.';
 action('Use in flight performance',()=>go(3))
 }else if(page===3){
 let k=1/(pi*ar*eff),cl=m*G/(q*S),stall=Math.sqrt(2*m*G/(A.rho*S*clm)),best=stall*Math.sqrt(clm/Math.sqrt(cd0/k)),D=u=>.5*A.rho*u*u*S*cd0+2*k*(m*G)**2/(A.rho*S*u*u),drag=D(v),can=v>=stall;
 axes(Math.min(stall,v)*.9,Math.max(stall*1.8,best*1.8,v*1.12),D,v,'True airspeed (m/s)','Required drag (N)');tag='S = '+fmt(S)+' m²';
 results=[['Stall speed',stall,'m/s'],['Required CL',cl,''],['Best glide speed',Math.max(stall,best),'m/s'],['Drag',can?drag:null,'N'],['Lift / drag',can?m*G/drag:null,''],['Shaft power',can?drag*v/prop:null,'W'],['Mach',v/A.a,''],['Reynolds number',A.rho*v*c/A.mu,''],['Wing loading',m*G/S,'N/m²']];
 warning=!can||v/A.a>.3;note=!can?'Below stall speed. Level flight would require more lift than the specified CLmax. The curve below stall is extrapolated.':v/A.a>.3?'Compressibility may change drag substantially at this speed.':'The orange marker shows your chosen speed. Best glide corresponds to minimum drag within the lift limit.';
 method='Steady, level flight with CD = CD₀ + CL² / (π AR e). Power = drag × speed / propeller efficiency. Inputs are assumed coefficients independent of the CFD solver. No compressibility, trim or installation losses.';
 action('Edit wing',()=>go(1));action('Edit atmosphere',()=>go(2))
 }else if(page===4){
 let total=dry+bat+pay,cg=(dry*xd+bat*xb+pay*xp)/total,front=le+ym*offset,pct=100*(cg-front)/mac,margin=np-pct,neutral=front+np*mac/100;
 let low=Math.min(0,front,xd,xb,xp,neutral),high=Math.max(front+mac,xd,xb,xp,neutral),X=x=>30+(W-60)*(x-low)/(high-low);
 path([[X(low),H*.52],[X(high),H*.52]],ink);p.fillStyle='#1b4859';p.fillRect(X(front),H*.52-9,X(front+mac)-X(front),18);
 for(let [i,x,kg,n] of [[0,xd,dry,'Frame'],[1,xb,bat,'Battery'],[2,xp,pay,'Payload']]){if(!kg)continue;let y=25+i*30;path([[X(x),y+5],[X(x),H*.52]],ink);dot(X(x),H*.52,4,cyan);label(Math.max(64,Math.min(W-64,X(x))),y,n+' '+fmt(kg)+' kg')}
 for(let [x,n,y,col] of [[cg,'CG',H-55,gold],[neutral,'Neutral point',H-22,cyan]]){path([[X(x),H*.52],[X(x),y-15]],col);label(Math.max(75,Math.min(W-75,X(x))),y,n+' '+fmt(x)+' m',col)}
 results=[['Center of gravity',cg,'m'],['Total mass',total,'kg'],['Static margin',margin,'% MAC'],['CG position',pct,'% MAC'],['MAC leading edge',front,'m'],['Neutral point',neutral,'m']];
 tag='Datum → aft';warning=margin<=0;note=warning?'The assumed neutral point is at or ahead of the CG. Static margin is zero or negative.':'Positive static margin for the specified neutral point. Verify that input independently.';
 method='CG = sum of mass × station / total mass. All stations increase aft from the same datum. The neutral point is a user estimate. Static margin alone does not establish flight stability.';
 action('Use '+fmt(total)+' kg in flight performance',()=>{model.weight=total;go(3)},total<=1e6)
 }else{
 let R=6371,mu=398600.4418,r1=R+per,r2=R+apo,a=(r1+r2)/2,e=(r2-r1)/(r1+r2),nu=phase*pi/180,r=a*(1-e*e)/(1+e*Math.cos(nu)),speed=x=>Math.sqrt(mu*(2/x-1/a)),period=2*pi*Math.sqrt(a**3/mu),burn1=speed(r1)-Math.sqrt(mu/r1),burn2=Math.sqrt(mu/r2)-speed(r2);
 let s=Math.min((W-64)/(2*a),(H-62)/(2*a*Math.sqrt(1-e*e))),cx=W/2+a*e*s,cy=H/2;
 let pts=Array.from({length:241},(_,i)=>[W/2+s*a*Math.cos(i*pi/120),cy-s*a*Math.sqrt(1-e*e)*Math.sin(i*pi/120)]);
 path(pts,cyan);dot(cx,cy,R*s,'#185483');dot(cx+r*s*Math.cos(nu),cy-r*s*Math.sin(nu),5,gold);label(W/2,19,'Apogee '+apo+' km     /     Perigee '+per+' km');label(W/2,H-10,'Altitude '+fmt(r-R)+' km',gold);
 results=[['Orbital speed',speed(r),'km/s'],['Orbital period',period/60,'min'],['Eccentricity',e,''],['Perigee speed',speed(r1),'km/s'],['Apogee speed',speed(r2),'km/s'],['Transfer Δv',(burn1+burn2)*1000,'m/s'],['First burn',burn1*1000,'m/s'],['Second burn',burn2*1000,'m/s'],['Transfer time',r1===r2?0:period/120,'min']];
 tag='ν '+phase+'°';note='The orange marker follows true anomaly. Transfer values assume circular departure and arrival orbits at the two specified altitudes.';method='Two-body Earth model with mean radius 6,371 km and μ = 398,600.4418 km³/s². Coplanar Hohmann transfer with instantaneous burns. No atmospheric drag, perturbations or launch costs.';action('Circular 500 km orbit',()=>{model.per=model.apo=500;go(5)})
 }
 $('pictureTag').textContent=tag;$('methodText').textContent=method;$('advice').textContent=note;$('advice').classList.toggle('warn',warning);
 for(let [n,x,u] of results){let el=document.createElement('div');el.className='panel';let a=document.createElement('small'),b=document.createElement('strong');a.textContent=n;b.textContent=x===null?'—':fmt(x)+' '+u;el.append(a,b);$('numbers').append(el)}
}
function go(i,transfer=false){
 if(!page&&i){resume=running;running=false;job?.postMessage({type:'run',run:false})}
 page=i;document.querySelector('main').hidden=!!i;$('desk').hidden=!i;document.querySelector('header .status').hidden=!!i;
 Array.from($('labs').children).forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
 if(!i){if(!transfer){running=resume&&!jobError&&!failed;if(volume){job?.postMessage({type:'run',run:running});drawVolume();showStats()}else render()}return}
 $('labTitle').textContent=names[i];$('subtitle').textContent=notes[i];$('pictureTitle').textContent=titles[i];$('fields').replaceChildren();
 for(let k of groups[i]){let [name,base,min,max]=defs[k],l=document.createElement('label'),input=document.createElement('input');l.textContent=name;Object.assign(input,{id:'lab_'+k,type:'number',min,max,step:'any',value:model[k]});input.title=min+' to '+max;input.oninput=()=>{if(input.validity.valid&&Number.isFinite(input.valueAsNumber)){model[k]=input.valueAsNumber}if(Array.from($('fields').querySelectorAll('input')).some(x=>!x.validity.valid||!x.value)){ok=false;$('numbers').replaceChildren();$('actions').replaceChildren();$('advice').textContent='Check the numeric range of each input.';$('labCSV').disabled=true;p.clearRect(0,0,W,H);return}calc()};l.append(input);$('fields').append(l)}
 $('shared').textContent=i===5?'Distances are measured from Earth’s mean surface.':'Shared inputs stay in sync across design tools during this session.';calc();window.scrollTo(0,0)
}
names.forEach((n,i)=>{let b=document.createElement('button');b.textContent=n;b.setAttribute('aria-pressed',String(!i));b.onclick=()=>{if(i!==page)go(i)};$('labs').append(b)});
$('defaults').onclick=()=>{for(let k of groups[page])model[k]=defs[k][1];go(page)};
$('labCSV').onclick=()=>{if(ok)saveBlob(['type,parameter,value,unit',...groups[page].map(k=>'input,"'+defs[k][0]+'",'+model[k]+','),...results.map(([n,v,u])=>'result,"'+n+'",'+(v??'')+',"'+u+'"')].join('\r\n'),'AeroLab-'+names[page].replaceAll(' ','-')+'.csv','text/csv')};
window.addEventListener('resize',()=>{if(page&&ok)calc()});
})();
