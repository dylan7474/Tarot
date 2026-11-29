// The reading table: a candlelit 3D table where the seeker asks, takes cards from a fan,
// hears each card read in turn, then gets the AI reading on a sheet of paper.
// It uses the app's deck, AI providers and saved readings through window.TarotApp (index.html).
import * as THREE from './vendor/three.module.js';

const App = window.TarotApp;
const $ = id => document.getElementById(id);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const SPEED = reduce ? .35 : 1;
let W = innerWidth, H = innerHeight, portrait = W / H < .85;
await Promise.race([
    Promise.all(["500 40px 'Cormorant Garamond'", "italic 500 40px 'Cormorant Garamond'", "600 40px 'Cormorant Garamond'", "500 40px 'Caveat'", "700 40px 'Cinzel'"]
        .map(f => document.fonts.load(f).catch(() => {}))),
    new Promise(r => setTimeout(r, 2500))
]);

/* ---------- helpers ---------- */
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const tex = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = no; i.src = src; });
const sleep = ms => new Promise(r => setTimeout(r, ms * SPEED));
const esc = s => App.escapeHtml(s == null ? '' : s);
// Shuffles use the browser's cryptographic random numbers.
const rand = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; };
const binomialCut = n => { let k = 0; for (let i = 0; i < n; i++) if (rand() < .5) k++; return k; };
function noise(size, cells) {
    const g = []; for (let i = 0; i < cells * cells; i++) g.push(rnd()); const o = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const fx = x / size * cells, fy = y / size * cells, x0 = fx | 0, y0 = fy | 0; let tx = fx - x0, ty = fy - y0; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        const a = g[(y0 % cells) * cells + x0 % cells], b = g[(y0 % cells) * cells + (x0 + 1) % cells], c = g[((y0 + 1) % cells) * cells + x0 % cells], d = g[((y0 + 1) % cells) * cells + (x0 + 1) % cells];
        o[y * size + x] = a + (b - a) * tx + (c - a + (a - b + d - c) * tx) * ty;
    }
    return o;
}
function grainOver(ctx, w, h, amt) { const d = ctx.getImageData(0, 0, w, h), p = d.data; for (let i = 0; i < p.length; i += 4) { const n = (rnd() - .5) * amt; p[i] += n; p[i + 1] += n; p[i + 2] += n; } ctx.putImageData(d, 0, 0); }
function normalFrom(height, size, strength) {
    const [c, x] = cv(size, size), d = x.createImageData(size, size); const at = (i, j) => height[((j + size) % size) * size + (i + size) % size];
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const dx = (at(i - 1, j) - at(i + 1, j)) * strength, dy = (at(i, j + 1) - at(i, j - 1)) * strength, l = Math.hypot(dx, dy, 1), k = (j * size + i) * 4;
        d.data[k] = (dx / l * .5 + .5) * 255; d.data[k + 1] = (dy / l * .5 + .5) * 255; d.data[k + 2] = (1 / l * .5 + .5) * 255; d.data[k + 3] = 255;
    }
    x.putImageData(d, 0, 0); return tex(c, false);
}
{ const [gc, gk] = cv(256, 256); gk.fillStyle = '#808080'; gk.fillRect(0, 0, 256, 256); grainOver(gk, 256, 256, 90); $('t-grain').style.background = `url(${gc.toDataURL()})`; }

/* ---------- renderer & scene ---------- */
const R = new THREE.WebGLRenderer({ canvas: $('t-gl'), antialias: true });
R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.setSize(W, H, false);
R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
const S = new THREE.Scene(); S.background = new THREE.Color(0x050304);
const cam = new THREE.PerspectiveCamera(30, W / H, .1, 400); S.add(cam);
const add = (m, x = 0, y = 0, z = 0, cast = true, rec = true, parent = S) => { m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = rec; parent.add(m); return m; };

/* velvet cloth */
{
    const N = 1024, [c, x] = cv(N, N); const a = noise(N, 6), b = noise(N, 40), f = noise(N, 256); const d = x.createImageData(N, N); const base = [38, 13, 40];
    for (let i = 0; i < N * N; i++) { const v = .72 + a[i] * .38 + b[i] * .14 + (f[i] - .5) * .2; d.data[i * 4] = base[0] * v; d.data[i * 4 + 1] = base[1] * v; d.data[i * 4 + 2] = base[2] * v; d.data[i * 4 + 3] = 255; }
    x.putImageData(d, 0, 0); const t = tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
    const h = new Float32Array(f.length); for (let i = 0; i < h.length; i++) h[i] = f[i] + b[i] * 1.6;
    const n = normalFrom(h, 1024, .38); n.wrapS = n.wrapT = THREE.RepeatWrapping; n.repeat.set(3, 3);
    const g = new THREE.PlaneGeometry(130, 130, 120, 120), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const X = p.getX(i), Y = p.getY(i), r = Math.hypot(X, Y); const k = Math.max(0, (r - 20) / 9); p.setZ(i, Math.min(1, k) * (Math.sin(X * .55 + Math.sin(Y * .3) * 2) * .5 + Math.sin(Y * .7 + X * .2) * .35)); }
    g.computeVertexNormals();
    const cl = add(new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ map: t, normalMap: n, roughness: .95, sheen: 1, sheenRoughness: .45, sheenColor: new THREE.Color(0x4c2560) })), 0, -.02, 0, false); cl.rotation.x = -Math.PI / 2;
}
function decal(w, h, x, z, draw, px = 110, y = .005, parent = S) {
    const [c, k] = cv(w * px | 0, h * px | 0); draw(k, c.width, c.height);
    const m = add(new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex(c), transparent: true, roughness: .6, depthWrite: false })), x, y, z, false, true, parent);
    m.rotation.x = -Math.PI / 2; return m;
}
const INK = '#d9ae63';

/* ---------- cards ---------- */
const CW = 3.5, CH = 6, CT = .035, CR = .2;
function rr(w, h, r) { const s = new THREE.Shape(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; }
function flat(w, h, r) { const g = new THREE.ShapeGeometry(rr(w, h, r), 6), p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / w + .5, p.getY(i) / h + .5); return g; }
const bodyG = new THREE.ExtrudeGeometry(rr(CW, CH, CR), { depth: CT, bevelEnabled: false, curveSegments: 6 }); bodyG.translate(0, 0, -CT / 2);
const faceG = flat(CW, CH, CR);
function wear(k, w, h) {
    for (let i = 0; i < 2600; i++) { k.fillStyle = `rgba(${rnd() < .6 ? '80,50,20' : '255,250,230'},${rnd() * .09})`; k.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.4, 1 + rnd() * 2.4); }
    for (let i = 0; i < 22; i++) { k.lineWidth = i * 1.6; k.strokeStyle = 'rgba(105,65,25,.013)'; k.strokeRect(0, 0, w, h); }
}
// The card back: navy and gold, the same either way up, so it never shows which cards are reversed.
function cardBack() {
    const w = 700, h = 1200, [c, k] = cv(w, h); const gg = k.createLinearGradient(0, 0, w, h);
    for (const [o, col] of [[0, '#8d6c3c'], [.3, '#e6cb94'], [.55, '#a98348'], [.8, '#efd8a6'], [1, '#8a6838']]) gg.addColorStop(o, col);
    k.fillStyle = '#cdb083'; k.fillRect(0, 0, w, h); const bg = k.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, 700); bg.addColorStop(0, '#27345c'); bg.addColorStop(1, '#121a33'); k.fillStyle = bg; k.beginPath(); k.roundRect(28, 28, w - 56, h - 56, 22); k.fill();
    k.strokeStyle = gg; k.fillStyle = gg; const ln = q => k.lineWidth = q; const circ = (x, y, q, f) => { k.beginPath(); k.arc(x, y, q, 0, 7); f ? k.fill() : k.stroke(); };
    const st = (x, y, q, n = 4) => { k.beginPath(); for (let i = 0; i < n * 2; i++) { const a = i * Math.PI / n, v = i % 2 ? q * .24 : q; k.lineTo(x + Math.sin(a) * v, y - Math.cos(a) * v); } k.fill(); };
    ln(5); k.strokeRect(44, 44, w - 88, h - 88); ln(2); k.strokeRect(58, 58, w - 116, h - 116); k.strokeRect(74, 74, w - 148, h - 148);
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        k.save(); k.translate(w / 2, h / 2); k.scale(sx, sy); k.translate(-w / 2, -h / 2);
        ln(3); for (const q of [185, 165, 100]) { k.beginPath(); k.arc(74, 74, q, 0, 1.5708); k.stroke(); }
        for (let i = 1; i < 12; i++) { const a = i / 12 * 1.5708; circ(74 + Math.cos(a) * 175, 74 + Math.sin(a) * 175, 6, true); ln(1.5); k.beginPath(); k.moveTo(74 + Math.cos(a) * 100, 74 + Math.sin(a) * 100); k.quadraticCurveTo(74 + Math.cos(a + .2) * 135, 74 + Math.sin(a + .2) * 135, 74 + Math.cos(a) * 163, 74 + Math.sin(a) * 163); k.stroke(); }
        ln(3); circ(130, 130, 34); circ(130, 130, 25); st(130, 130, 22, 8);
        for (const [x0, y0, d] of [[270, 110, 1], [110, 300, -1], [200, 230, 1]]) { ln(2.2); k.beginPath(); for (let t = 0; t < 11; t += .25) { const q = 44 * (1 - t / 12), X = x0 + Math.cos(t * d) * q, Y = y0 + Math.sin(t * d) * q; t ? k.lineTo(X, Y) : k.moveTo(X, Y); } k.stroke(); }
        ln(1.5); k.beginPath(); k.moveTo(90, 380); k.bezierCurveTo(150, 470, 80, 520, 92, 590); k.stroke(); for (let i = 0; i < 6; i++) circ(105 + (i % 2) * 14, 395 + i * 34, 4, true);
        k.restore();
    }
    for (let i = 0; i < 150; i++) { k.globalAlpha = .35 + rnd() * .6; st(90 + rnd() * 520, 90 + rnd() * 1020, 2 + rnd() * 7); } k.globalAlpha = 1;
    const cx = w / 2, cy = h / 2; k.fillStyle = '#17213f'; circ(cx, cy, 248, true); k.fillStyle = gg;
    for (const [q, l] of [[248, 3], [232, 1.5], [190, 2], [142, 1.5], [128, 3]]) { ln(l); circ(cx, cy, q); }
    ln(1.6); for (let i = 0; i < 48; i++) { const a = i / 48 * 6.2832; k.beginPath(); k.moveTo(cx + Math.cos(a) * 128, cy + Math.sin(a) * 128); const q = i % 12 ? (i % 4 ? (i % 2 ? 190 : 210) : 232) : 285; k.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); k.stroke(); if (i % 4 === 2) circ(cx + Math.cos(a) * 210, cy + Math.sin(a) * 210, 7, true); }
    k.beginPath(); k.arc(cx, cy, 82, 0, 7); k.fill(); k.fillStyle = '#17213f'; circ(cx + 34, cy - 20, 68, true); k.fillStyle = gg; st(cx + 34, cy - 6, 17);
    for (const s of [-1, 1]) { const y = cy + s * 350; ln(3); circ(cx, y, 48); k.beginPath(); k.arc(cx, y, 30, 0, 7); k.fill(); k.fillStyle = '#1a2446'; circ(cx, y - s * 13, 28, true); k.fillStyle = gg; st(cx, cy + s * 442, 34, 8); ln(2); k.beginPath(); k.moveTo(cx, cy + s * 250); k.lineTo(cx, y - s * 52); k.stroke(); }
    wear(k, w, h); return tex(c);
}
const cardMat = m => new THREE.MeshPhysicalMaterial({ map: m, roughness: .55, clearcoat: .18, clearcoatRoughness: .45, emissive: 0xffffff, emissiveMap: m, emissiveIntensity: .06 });
const backM = cardMat(cardBack());
const blankM = new THREE.MeshStandardMaterial({ color: 0xefe3c6, roughness: .7 });
const edgeM = new THREE.MeshStandardMaterial({ color: 0xcbb98f, roughness: .75 });
const faceCache = new Map();
function faceMat(card) {
    const src = App.imageBaseUrl + card.img;
    if (faceCache.has(src)) return faceCache.get(src);
    const p = loadImg(src).then(im => {
        const [c, k] = cv(700, 1200); k.fillStyle = '#efe3c6'; k.fillRect(0, 0, 700, 1200); k.drawImage(im, 20, 20, 660, 1160);
        k.globalCompositeOperation = 'multiply'; k.fillStyle = '#f4e6c6'; k.fillRect(0, 0, 700, 1200); k.globalCompositeOperation = 'source-over'; wear(k, 700, 1200);
        const m = cardMat(tex(c)); m.emissiveIntensity = .13; return m;
    }).catch(() => blankM);
    faceCache.set(src, p); return p;
}

const cards = [];
for (let k = 0; k < 78; k++) {
    const turn = new THREE.Group(), g = new THREE.Group(), inner = new THREE.Group();
    const body = new THREE.Mesh(bodyG, edgeM); body.castShadow = true; body.receiveShadow = true;
    const top = new THREE.Mesh(faceG, backM); top.position.z = CT / 2 + .003; top.receiveShadow = true;
    const bot = new THREE.Mesh(faceG, blankM); bot.position.z = -CT / 2 - .003; bot.rotation.y = Math.PI; bot.receiveShadow = true;
    inner.add(body, top, bot); inner.rotation.x = -Math.PI / 2; g.add(inner); turn.add(g); S.add(turn);
    cards.push({ turn, g, body, bot, p: { x: 0, y: 0, z: 0, spin: 0, flip: 0, pitch: 0, s: 1 }, tw: null, target: null, draw: null, jit: [(rnd() - .5) * .07, (rnd() - .5) * .07, (rnd() - .5) * .03] });
}
function applyPose(c) { const p = c.p; c.turn.position.set(p.x, p.y, p.z); c.turn.rotation.set(p.pitch, p.spin, 0, 'YXZ'); c.g.rotation.z = p.flip; c.turn.scale.setScalar(p.s); }

/* the dark veil behind a card that is held up, so the card fills the view */
// It sits just behind the card, in front of everything on the table, so the table cannot hide it.
const veil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false }));
veil.renderOrder = 5; veil.visible = false; cam.add(veil);
let veilTarget = 0;

/* ---------- props & light ---------- */
function glow(color, size, x, y, z, op, stretch, parent) {
    const [c, k] = cv(128, 128), g = k.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)'); k.fillStyle = g; k.fillRect(0, 0, 128, 128);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex(c), blending: THREE.AdditiveBlending, depthWrite: false, opacity: op, toneMapped: false })); s.position.set(x, y, z); s.scale.set(size, size * stretch, 1); parent.add(s); return s;
}
const brass = new THREE.MeshStandardMaterial({ color: 0xb08a48, metalness: .75, roughness: .34, side: THREE.DoubleSide });
const lathe = (pts, m) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), 48), m);
const flames = []; let slotMeshes = [];
const showSlots = on => slotMeshes.forEach(m => m.visible = on);
function candle(P, x, z, h, power) {
    add(lathe([[0, 0], [1.45, 0], [1.6, .12], [1.7, .34], [1.55, .34], [1.4, .16], [0, .14]], brass), x, 0, z, true, true, P);
    const [c, k] = cv(8, 128), g = k.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, '#ffb860'); g.addColorStop(.28, '#7a4a22'); g.addColorStop(1, '#120a05'); k.fillStyle = g; k.fillRect(0, 0, 8, 128);
    const wax = new THREE.MeshStandardMaterial({ color: 0xe9dbb8, roughness: .55, emissive: 0xffffff, emissiveMap: tex(c), emissiveIntensity: .62 });
    add(new THREE.Mesh(new THREE.CylinderGeometry(.78, .82, h, 40, 1, true), wax), x, h / 2 + .14, z, false, true, P);
    add(lathe([[0, -.14], [.55, -.08], [.7, .07], [.79, 0]], new THREE.MeshStandardMaterial({ color: 0xf0dcae, emissive: 0xc07828, emissiveIntensity: .55, roughness: .35 })), x, h + .14, z, false, true, P);
    for (let i = 0; i < 6; i++) { const a = rnd() * 7, l = .25 + rnd() * .8; add(new THREE.Mesh(new THREE.CapsuleGeometry(.05 + rnd() * .04, l, 4, 8), wax), x + Math.cos(a) * .78, h + .04 - l / 2, z + Math.sin(a) * .78, false, true, P); }
    add(new THREE.Mesh(new THREE.CylinderGeometry(.025, .03, .35, 8), new THREE.MeshBasicMaterial({ color: 0x140a04 })), x, h + .2, z, false, true, P);
    const fy = h + .66;
    const fl = add(lathe([[0, -.34], [.15, -.24], [.19, -.08], [.12, .16], [.04, .36], [0, .52]], new THREE.MeshBasicMaterial({ color: 0xfff0c0, toneMapped: false })), x, fy, z, false, false, P);
    const g1 = glow('rgba(255,200,90,.95)', 1.7, x, fy + .05, z, .9, 1.45, P); glow('rgba(255,140,40,.5)', 7.5, x, fy, z, .55, 1, P);
    const L = new THREE.PointLight(0xffa24e, power, 60, 1.8); L.position.set(x, fy + .5, z); P.add(L);
    flames.push({ fl, g1, L, power, ph: rnd() * 99 });
}
function crystal(P, x, z, s, rot, col) {
    const m = new THREE.MeshPhysicalMaterial({ color: col, roughness: .12, metalness: .05, clearcoat: 1, transparent: true, opacity: .82, flatShading: true, emissive: col, emissiveIntensity: .06 });
    const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.CylinderGeometry(.55, .62, 2.2, 6), m), t = new THREE.Mesh(new THREE.ConeGeometry(.55, .8, 6), m); t.position.y = 1.5; b.castShadow = t.castShadow = true; g.add(b, t);
    const o = new THREE.Group(); o.add(g); g.rotation.z = Math.PI / 2 * .96; o.rotation.y = rot; o.scale.setScalar(s); o.position.set(x, .55 * s, z); P.add(o);
}
S.add(new THREE.HemisphereLight(0x6a5a9a, 0x1a0a10, .5));
const spot = new THREE.SpotLight(0xffe2bb, 1500, 90, .62, 1, 1.7); spot.position.set(-4, 24, 3); spot.target.position.set(0, 0, -2); spot.castShadow = true;
spot.shadow.mapSize.set(2048, 2048); spot.shadow.radius = 6; spot.shadow.bias = -.001; S.add(spot, spot.target);
const rim = new THREE.DirectionalLight(0x7788ff, .35); rim.position.set(10, 8, -14); S.add(rim);

/* ---------- the deck: one real deck of 78 cards that is kept between readings ----------
   deckState.cards lists the deck from the top card down, each card with its way up. Shuffles are
   real riffles (the Gilbert-Shannon-Reeds model of a hand riffle) and cuts, done to the saved deck,
   so every reading's shuffle adds to the last. A packet is sometimes turned round before a riffle,
   which is how cards come to be reversed. The deck is saved through the app, on the server. */
const TURN_CHANCE = .35;                     // how often one packet is turned round before a riffle
let deckState = null;
const newDeckState = () => ({ cards: App.deck.map(card => ({ card, isReversed: false })), readings: 0, riffles: 0, turns: 0, cuts: 0, newAt: new Date().toISOString(),
    ref: App.deck.map(c => c.name), sinceRef: { riffles: 0, cuts: 0 } });
// ref is the deck's order when the cards were last gathered up, for counting the shuffles since then.
function setRef() { deckState.ref = deckState.cards.map(d => d.card.name); deckState.sinceRef = { riffles: 0, cuts: 0 }; }
// The mix gauge compares the whole deck with a new pack in box order, so it shows all the shuffling
// the deck has had, over every reading. It counts rising sequences (Bayer and Diaconis): runs of cards
// still in their box order. A new pack has 1; each riffle can at most double it; a deck shuffled at
// random has about 40 (29 to 47).
const RANDOM_RS = 39.5;
function mixOf() {
    const at = new Map(deckState.cards.map((d, i) => [d.card.name, i])), box = App.deck; let rs = 1;
    for (let i = 0; i < box.length - 1; i++) if (at.get(box[i + 1].name) < at.get(box[i].name)) rs++;
    const word = rs <= 1 ? 'not mixed' : rs < 8 ? 'barely mixed' : rs < 20 ? 'partly mixed' : rs < 30 ? 'mostly mixed' : 'well mixed';
    return { rs, word, fill: Math.min(1, (rs - 1) / (RANDOM_RS - 1)) };
}
function loadDeckState() {
    const st = App.loadDeck(), byName = new Map(App.deck.map(c => [c.name, c]));
    const list = st && Array.isArray(st.cards) ? st.cards.map(x => x && byName.has(x.name) ? { card: byName.get(x.name), isReversed: Boolean(x.isReversed) } : null) : null;
    const ok = list && list.length === App.deck.length && App.deck.length === cards.length && !list.includes(null) && new Set(list.map(x => x.card.name)).size === list.length;
    deckState = ok ? { readings: 0, riffles: 0, turns: 0, cuts: 0, newAt: st.newAt || st.updatedAt || new Date().toISOString(), ...st, cards: list } : newDeckState();
    const refOk = Array.isArray(deckState.ref) && deckState.ref.length === list?.length && deckState.ref.every(n => byName.has(n)) && new Set(deckState.ref).size === deckState.ref.length;
    if (!refOk) setRef();
    if (!deckState.sinceRef) deckState.sinceRef = { riffles: 0, cuts: 0 };
    if (!ok || !refOk) saveDeckState();
}
function saveDeckState() { App.saveDeck({ ...deckState, cards: deckState.cards.map(d => ({ name: d.card.name, isReversed: d.isReversed })), updatedAt: new Date().toISOString() }); }
const meshMap = () => new Map(cards.map(c => [c.draw, c]));
// Puts the card objects on the table in the deck's order: cards[0] is the bottom card, cards[77] the top.
function orderMeshes() { const m = meshMap(); cards.splice(0, cards.length, ...deckState.cards.slice().reverse().map(e => m.get(e))); }
function dressMeshes() { cards.forEach((c, i) => { c.draw = deckState.cards[cards.length - 1 - i]; c.bot.material = blankM; c.p = deckPose(i); applyPose(c); }); }
// One riffle: cut near the middle (binomially), maybe turn the top packet round, then drop the cards
// one at a time from the bottom of either packet, each packet in proportion to the cards it has left.
async function riffleOnce(my) {
    const before = deckState.cards, k = binomialCut(before.length), turn = rand() < TURN_CHANCE;
    const top = before.slice(0, k), bot = before.slice(k);
    if (turn) top.forEach(d => d.isReversed = !d.isReversed);
    const out = []; let a = top.length, b = bot.length;
    while (a || b) out.push(rand() * (a + b) < a ? top[--a] : bot[--b]);
    deckState.cards = out.reverse(); deckState.riffles++; deckState.sinceRef.riffles++; if (turn) deckState.turns++;
    const m = meshMap();
    if (!reduce) {
        [[top, -2.4], [bot, 2.4]].forEach(([pk, dx]) => pk.slice().reverse().forEach((e, i) => {
            const c = m.get(e); tween(c, { x: DECK.x + dx + c.jit[0], y: CT + i * .02, z: DECK.z + .3 + c.jit[1], spin: c.jit[2] + (e.isReversed ? Math.PI : 0) + (dx < 0 ? -.12 : .12), flip: 0, pitch: 0, s: 1 }, turn && dx < 0 ? 460 : 280, { arc: .4, delay: i * 2 });
        }));
        await sleep(turn ? 560 : 380); if (my !== run) return;
    }
    orderMeshes();
    cards.forEach((c, i) => { if (reduce) { c.p = deckPose(i); applyPose(c); } else tween(c, deckPose(i), 240, { delay: i * 3 }); });
    if (!reduce) await sleep(500);
}
// A cut: lift off the top part of the deck and put it underneath.
async function cutOnce(my) {
    const n = deckState.cards.length, k = Math.max(8, Math.min(n - 8, binomialCut(n)));
    const lifted = deckState.cards.slice(0, k), m = meshMap();
    if (!reduce) { lifted.slice().reverse().forEach((e, i) => { const c = m.get(e); tween(c, { ...c.p, x: DECK.x - 3.6 + c.jit[0], y: CT + i * .02 }, 300, { arc: .5 }); }); await sleep(380); if (my !== run) return; }
    deckState.cards = deckState.cards.slice(k).concat(lifted); deckState.cuts++; deckState.sinceRef.cuts++;
    orderMeshes();
    cards.forEach((c, i) => { if (reduce) { c.p = deckPose(i); applyPose(c); } else tween(c, deckPose(i), 320, { arc: lifted.includes(c.draw) ? .9 : 0, delay: i * 2 }); });
    if (!reduce) await sleep(560);
}

/* ---------- layout (depends on the screen's shape and the spread) ---------- */
const spreadKey = () => nSlots === 1 ? 'single' : 'three';
const positions = () => App.SPREADS[spreadKey()];
let nSlots = 3, L = null, layoutGroup = null;
const DECK = { x: 0, z: -1 };
function makeLayout() {
    const one = nSlots === 1;
    const s = portrait ? (one ? 1.1 : .9) : (one ? 1.05 : .92), gap = portrait ? 3.45 : 4.6, sz = portrait ? -6.8 : -5.8;
    const xs = one ? [0] : [-gap, 0, gap];
    const fs = portrait ? 1 : .86, rad = portrait ? 9.5 : 22, span = portrait ? 1.55 : 1.02;
    const cz = sz + CH * s / 2 + .4 + rad + CH * fs / 2;
    const pile = portrait ? { x: -6.2, z: sz + CH * s / 2 + 9, spin: .5 } : { x: -(xs.at(-1) + CW * s / 2) - (one ? 8.5 : 5.2), z: sz + 3.2, spin: .3 };
    const candles = portrait ? [[-3.9, sz - CH * s / 2 - 4.3, 1.6, 150], [4.1, sz - CH * s / 2 - 4, 1.2, 110]] : [[-12.4, sz - 1.2, 2.8, 170], [12.6, sz + .6, 1.9, 130]];
    return { s, gap, sz, xs, fs, rad, span, cz, pile, candles, crystal: portrait ? null : [12.8, sz + 10] };
}
function buildLayout() {
    if (layoutGroup) { S.remove(layoutGroup); layoutGroup.traverse(o => { o.geometry?.dispose?.(); o.material?.map?.dispose?.(); o.material?.dispose?.(); }); }
    flames.length = 0; L = makeLayout(); const P = layoutGroup = new THREE.Group(); S.add(P); slotMeshes = [];
    decal(22, 22, 0, L.sz + 5, (k, w) => {
        const c = w / 2; k.strokeStyle = 'rgba(205,160,80,.42)'; k.fillStyle = 'rgba(205,160,80,.5)';
        for (const [r, l] of [[.485, 3], [.462, 1.5], [.34, 1.5], [.325, 3]]) { k.lineWidth = l; k.beginPath(); k.arc(c, c, w * r, 0, 7); k.stroke(); }
        const zz = '♈♉♊♋♌♍♎♏♐♑♒♓';
        for (let i = 0; i < 12; i++) {
            const a = i / 12 * Math.PI * 2; k.save(); k.translate(c + Math.cos(a) * w * .4, c + Math.sin(a) * w * .4); k.rotate(a + Math.PI / 2); k.font = `${w * .034}px serif`; k.textAlign = 'center'; k.fillText(zz[i] + '︎', 0, w * .012); k.restore();
            k.beginPath(); k.moveTo(c + Math.cos(a + .262) * w * .34, c + Math.sin(a + .262) * w * .34); k.lineTo(c + Math.cos(a + .262) * w * .462, c + Math.sin(a + .262) * w * .462); k.stroke();
        }
        for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2; k.beginPath(); k.moveTo(c + Math.cos(a) * w * .462, c + Math.sin(a) * w * .462); k.lineTo(c + Math.cos(a) * w * (i % 6 ? .473 : .485), c + Math.sin(a) * w * (i % 6 ? .473 : .485)); k.stroke(); }
    }, 70, .004, P);
    L.xs.forEach((x, i) => {
        slotMeshes.push(decal(CW * L.s + .5, CH * L.s + .5, x, L.sz, (k, w, h) => { k.strokeStyle = 'rgba(217,174,99,.75)'; k.lineWidth = 4; k.setLineDash([16, 11]); k.beginPath(); k.roundRect(10, 10, w - 20, h - 20, 26); k.stroke(); }, 90, .008, P));
        const t = positions()[i].short.toUpperCase(), fsz = portrait ? .5 : .6;
        slotMeshes.push(decal(Math.max(3.4, t.length * fsz * .9), fsz * 1.8, x, L.sz - CH * L.s / 2 - .75, (k, w, h) => { k.fillStyle = INK; k.textAlign = 'center'; k.textBaseline = 'middle'; k.font = `700 ${h * .52}px 'Cinzel'`; k.fillText(t, w / 2, h / 2); }, 110, .02, P));
    });
    showSlots(phase !== 'ask' && phase !== 'intro');
    for (const [x, z, h, pw] of L.candles) candle(P, x, z, h, pw);
    if (L.crystal) { crystal(P, L.crystal[0], L.crystal[1], .95, .7, 0x8a62c8); crystal(P, L.crystal[0] + .9, L.crystal[1] + 1.5, .55, -.5, 0xb9a6e0); }
}

/* ---------- camera ---------- */
const fitCam = new THREE.PerspectiveCamera(30, 1, .1, 400);
function fit(points, elDeg, topPx, botPx) {
    fitCam.aspect = W / H; fitCam.updateProjectionMatrix();
    const el = THREE.MathUtils.degToRad(elDeg), dir = new THREE.Vector3(0, Math.sin(el), Math.cos(el));
    const tm = 1 - 2 * topPx / H, bm = -1 + 2 * botPx / H;
    const mid = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3());
    let dist = 40, tz = mid.z; const t = new THREE.Vector3(), q = new THREE.Vector3();
    for (let it = 0; it < 50; it++) {
        t.set(0, 0, tz); fitCam.position.copy(t).addScaledVector(dir, dist); fitCam.lookAt(t); fitCam.updateMatrixWorld();
        let x = 0, y0 = 9, y1 = -9; for (const p of points) { q.copy(p).project(fitCam); x = Math.max(x, Math.abs(q.x)); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
        const need = Math.max(x / .97, (y1 - y0) / (tm - bm)); dist *= 1 + (need - 1) * .8; tz -= ((y1 + y0) / 2 - (tm + bm) / 2) * dist * .2;
    }
    return { pos: fitCam.position.clone(), look: t.clone() };
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function rect(pts, x, z, w, h, y = 0) { pts.push(V(x - w / 2, y, z - h / 2), V(x + w / 2, y, z - h / 2), V(x - w / 2, y, z + h / 2), V(x + w / 2, y, z + h / 2)); }
function candleTops(pts) { if (portrait) for (const [x, z, h] of L.candles) pts.push(V(x, h + 1.4, z), V(x - 1.7, 0, z), V(x + 1.7, 0, z)); }
const barH = () => H - $('t-bar').getBoundingClientRect().top;
function shotFor(ph) {
    const pts = [], topPx = Math.max($('t-top').getBoundingClientRect().bottom + 10, portrait ? 70 : 56);
    if (ph === 'ask') {
        rect(pts, DECK.x, DECK.z, portrait ? 6.4 : 15, CH + (portrait ? 2 : 5), 0); pts.push(V(DECK.x, 2, DECK.z - CH / 2));
        return fit(pts, portrait ? 62 : 50, topPx, H - $('t-ask').getBoundingClientRect().top + 10);
    }
    const sl = (L.xs.length - 1) * L.gap + CW * L.s;
    if (ph === 'draw') {
        rect(pts, 0, L.sz - .5, sl + .4, CH * L.s + 1.8); candleTops(pts);
        for (const a of [-L.span / 2, 0, L.span / 2]) for (const r of [L.rad - CH * L.fs / 2, L.rad + CH * L.fs / 2 + 1.2]) { const k = a ? .9 : 1; pts.push(V(Math.sin(a) * r * k, 0, L.cz - Math.cos(a) * r)); }
        if (portrait) for (const p of pts) p.x = Math.max(-5.6, Math.min(5.6, p.x));
        return fit(pts, portrait ? 64 : 58, topPx, barH() + 8);
    }
    rect(pts, 0, L.sz + .9, sl + (portrait ? .3 : 2), CH * L.s + 4.6); candleTops(pts);
    return fit(pts, portrait ? 68 : 62, topPx, barH() + 8);
}
let shot = { pos: V(0, 30, 30), look: V(0, 0, 0) }; const camLook = V(0, 0, 0);
function setShot(ph, snap = false) { shot = shotFor(ph); if (snap) { cam.position.copy(shot.pos); camLook.copy(shot.look); cam.lookAt(camLook); } }

/* ---------- poses & motion ---------- */
const turned = c => c?.draw?.isReversed ? Math.PI : 0;   // a reversed card lies turned round, even face down
const deckPose = i => { const c = cards[i]; return { x: DECK.x + c.jit[0], y: CT + i * .02, z: DECK.z + c.jit[1], spin: c.jit[2] + turned(c), flip: 0, pitch: 0, s: 1 }; };
function mag(t, f, n) { const w = Math.min(.2, Math.max(.012, 2.6 / (n - 1))), M = 2; const m = u => { const d = u - f; return f + d * (1 + M * Math.exp(-((d / w) ** 2))); }; const e0 = m(-.5), e1 = m(.5); return -.5 + (m(t) - e0) / (e1 - e0); }
function fanPose(i, n, focus) {
    let t = n > 1 ? i / (n - 1) - .5 : 0; const hasF = focus != null && n > 1; if (hasF) t = mag(t, focus / (n - 1) - .5, n);
    const a = t * L.span, lift = hasF && i === Math.round(focus), r = L.rad + (lift ? 1.4 : 0);
    return { x: Math.sin(a) * r, z: L.cz - Math.cos(a) * r, y: CT + i * .011 + (lift ? .55 : 0), spin: -a + turned(fan[i]), flip: 0, pitch: lift ? .12 : 0, s: L.fs * (lift ? 1.06 : 1) };
}
const slotPose = (k, c) => ({ x: L.xs[k] + c.jit[0] * .6, y: CT + .01, z: L.sz + c.jit[1] * .6, spin: c.jit[2] * .8 + (c.draw.isReversed ? Math.PI : 0), flip: 0, pitch: 0, s: L.s });
const pilePose = (i, c) => ({ x: L.pile.x + c.jit[0], y: CT + i * .02, z: L.pile.z + c.jit[1], spin: L.pile.spin + c.jit[2] + turned(c), flip: 0, pitch: 0, s: 1 });
// A card held up in front of the seeker, as big as the screen allows above the meaning panel.
function presentPose(c) {
    fitCam.aspect = W / H; fitCam.updateProjectionMatrix(); fitCam.position.copy(shot.pos); fitCam.lookAt(shot.look); fitCam.updateMatrixWorld();
    const D = shot.pos.distanceTo(shot.look) * .5, visH = 2 * D * Math.tan(THREE.MathUtils.degToRad(15)), visW = visH * W / H;
    const topPx = Math.max($('t-top').getBoundingClientRect().bottom + 8, portrait ? 66 : 52);
    const room = H - topPx - (portrait ? 268 : 236);          // what the meaning panel leaves free
    const sc = Math.min(room / H * visH / CH, (portrait ? .8 : .5) * visW / CW);
    const cy = 1 - 2 * topPx / H - CH * sc / visH;           // centre the card just below the top text
    const dir = new THREE.Vector3(0, cy, .5).unproject(fitCam).sub(shot.pos).normalize();
    const P = shot.pos.clone().addScaledVector(dir, D / dir.dot(shot.look.clone().sub(shot.pos).normalize()));
    const to = shot.pos.clone().sub(P), pitch = Math.PI / 2 - Math.atan2(to.y, Math.hypot(to.x, to.z));
    return { x: P.x, y: P.y, z: P.z, spin: c.draw.isReversed ? Math.PI : 0, flip: Math.PI, pitch: c.draw.isReversed ? -pitch : pitch, s: sc };
}
const ease = k => k < .5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
let now = performance.now();
function tween(c, to, dur, { arc = 0, delay = 0 } = {}) { c.target = null; c.tw = { from: { ...c.p }, to, t0: now + delay * SPEED, dur: Math.max(1, dur * SPEED), arc }; }
const KEYS = ['x', 'y', 'z', 'spin', 'flip', 'pitch', 's'];
function stepCard(c, dt) {
    if (c.tw) {
        const k = (now - c.tw.t0) / c.tw.dur; if (k < 0) return true;
        if (k >= 1) { c.p = { ...c.tw.to }; c.tw = null; } else { const e = ease(k); for (const key of KEYS) c.p[key] = c.tw.from[key] + (c.tw.to[key] - c.tw.from[key]) * e; c.p.y += Math.sin(Math.PI * e) * c.tw.arc; }
        applyPose(c); return true;
    }
    if (c.target) { const a = 1 - Math.exp(-dt * 14); let moving = false; for (const key of KEYS) { const d = c.target[key] - c.p[key]; if (Math.abs(d) > 1e-4) { c.p[key] += d * a; moving = true; } } applyPose(c); return moving; }
    return false;
}
const setCast = (c, on) => { c.body.castShadow = on; };

/* ---------- voice: the browser's own speech (Google voices on Android and Chrome) ---------- */
const TTS = 'speechSynthesis' in window ? window.speechSynthesis : null;
let voiceOn = true; try { voiceOn = localStorage.getItem('cosmic_tarot_voice') !== 'off'; } catch { }
let voice = null;
function pickVoice() {
    if (!TTS) return; const en = TTS.getVoices().filter(v => /^en/i.test(v.lang));
    voice = en.find(v => /en-GB/i.test(v.lang) && /google/i.test(v.name)) || en.find(v => /google/i.test(v.name)) || en.find(v => /en-GB/i.test(v.lang)) || en[0] || null;
}
if (TTS) { pickVoice(); TTS.addEventListener?.('voiceschanged', pickVoice); }
let sayTok = 0;
function say(text) {
    if (!TTS) return Promise.resolve(false); TTS.cancel(); const tok = ++sayTok;
    const parts = (String(text).match(/[^.!?;]+[.!?;]*/g) || [text]).map(t => t.trim()).filter(Boolean);
    return new Promise(res => {
        let i = 0;
        const next = () => {
            if (tok !== sayTok) return res(false); if (i >= parts.length) return res(true);
            const t = parts[i++], u = new SpeechSynthesisUtterance(t); if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'en-GB'; u.rate = .92; u.pitch = .95;
            let fired = false; const go = () => { if (fired) return; fired = true; clearTimeout(w); next(); };
            const w = setTimeout(go, t.split(/\s+/).length * 520 + 2500);   // some browsers never send 'end'
            u.onend = go; u.onerror = go; TTS.speak(u);
        };
        next();
    });
}
function hush() { sayTok++; TTS?.cancel(); }
function paintVoice() { const b = $('t-voice'); b.setAttribute('aria-pressed', voiceOn); b.textContent = voiceOn ? '♪ Voice on' : '♪ Voice off'; }
function setVoice(on) {
    voiceOn = on; try { localStorage.setItem('cosmic_tarot_voice', on ? 'on' : 'off'); } catch { }
    paintVoice(); if (!on) hush(); else if (presented) narrate(presented.k, presented.c);
}
if (TTS) { $('t-voice').hidden = false; paintVoice(); $('t-voice').onclick = () => setVoice(!voiceOn); }

/* ---------- state ---------- */
let phase = 'intro', fan = [], picked = [], focus = null, busy = false, run = 0, question = '';
const caption = t => { $('t-caption').textContent = t; };
const show = (id, on) => $(id).classList.toggle('t-hide', !on);
function setSpread(n, save = true) {
    nSlots = n;
    for (const b of document.querySelectorAll('#t-ask [role=radio]')) { const on = +b.dataset.n === n; b.setAttribute('aria-checked', on); b.textContent = (on ? '✓ ' : '') + (b.dataset.n === '1' ? 'One card' : 'Three cards'); }
    buildLayout(); if (save) App.setSpread(spreadKey()); if (phase === 'ask') setShot('ask');
}
const ordinal = k => nSlots === 1 ? 'your card' : ['your first card', 'your second card', 'your third card'][k];
const drawCaption = () => caption(picked.length < nSlots ? `Take ${ordinal(picked.length)}.` : '');
const howto = () => { $('t-howto').textContent = coarse ? 'Slide your finger along the fan. Lift it to take the card.' : 'Point at a card and click to take it. Arrow keys and Enter work too.'; };
const meaningOf = d => App.normalize(App.enrich(d.card).meanings[d.isReversed ? 'shadow' : 'light']);

function toAsk(snap) {
    phase = 'ask'; busy = false; picked = []; fan = []; focus = null; $('t-asked').textContent = '';
    handled = { riffles: 0, cuts: 0 };
    caption(App.deck.length ? 'Hold your question in mind, then touch the deck.' : 'Laying out the cards…'); showSlots(false);
    show('t-ask', true); show('t-bar', false); $('t-open').hidden = true; $('t-pick').hidden = false; setShot('ask', snap);
}

async function begin() {
    if (phase !== 'ask' || busy || !App.deck.length) return; busy = true; const my = ++run;
    await freshDeck(); if (my !== run) return;
    question = $('oracle-question').value.trim(); $('oracle-question').blur();
    // The deck is spread just as it lies: shuffling and cutting are the seeker's choice, before Begin.
    show('t-ask', false); caption(''); $('t-asked').textContent = question ? `“${question}”` : '';
    phase = 'draw'; showSlots(true); fan = [...cards]; show('t-bar', true); howto();
    requestAnimationFrame(() => setShot('draw'));
    fan.forEach((c, i) => tween(c, fanPose(i, fan.length, null), 650, { arc: .5, delay: i * 7 }));
    await sleep(650 + 78 * 7); if (my !== run) return;
    fan.forEach(c => c.target = c.p); busy = false; drawCaption(); if (!coarse) $('t-gl').focus({ preventScroll: true });
}

function relayFan() { fan.forEach((c, i) => { if (!c.tw) c.target = fanPose(i, fan.length, focus); }); }
let lastTake = 0;
function take(i) {
    if (phase !== 'draw' || busy || picked.length >= nSlots || i == null || !fan.length) return;
    if (now - lastTake < 380) return; lastTake = now;
    i = Math.max(0, Math.min(fan.length - 1, Math.round(i)));
    const c = fan.splice(i, 1)[0], k = picked.length; picked.push(c);
    faceMat(c.draw.card).then(m => c.bot.material = m);
    tween(c, slotPose(k, c), 620, { arc: 2.4 });
    if (focus != null) focus = Math.min(focus, fan.length - 1);
    relayFan(); drawCaption();
    if (picked.length === nSlots) {
        // The cards on the table will be gathered onto the top of the deck: save the deck as it will be.
        deckState.cards = [...picked.slice().reverse().map(p => p.draw), ...fan.slice().reverse().map(p => p.draw)];
        deckState.readings++; setRef(); saveDeckState();
        // Ask the AI straight away: the cards are read to the seeker while it writes.
        App.startReading(question, picked.map(p => ({ card: p.draw.card, isReversed: p.draw.isReversed })));
        reveal();
    }
}

/* ---------- card by card ---------- */
let skipNow = null, presented = null;
function hold(ms) { return new Promise(res => { const t = setTimeout(done, ms); function done() { clearTimeout(t); skipNow = null; res(); } skipNow = done; }); }
const cardWords = (k, c) => `${positions()[k].short}. ${c.draw.card.name}${c.draw.isReversed ? ', reversed' : ''}. ${meaningOf(c.draw)[0] || ''}`;
function narrate(k, c) { say(cardWords(k, c)).then(done => { if (done && presented?.k === k) setTimeout(() => { if (presented?.k === k) skipNow?.(); }, 1100); }); }
function showMeaning(k, c, ms) {
    const d = c.draw, el = $('t-meaning'), last = k === picked.length - 1;
    el.innerHTML = `<div class="pos">${esc(positions()[k].short.toUpperCase())}</div><h3>${esc(d.card.name)}</h3>${d.isReversed ? '<div class="rv">⟲ REVERSED</div>' : ''}
     <div class="kw">${(d.card.keywords || []).slice(0, 3).map(esc).join(' · ')}</div><p>${esc(meaningOf(d)[0] || '')}</p>
     <div class="next">${ms ? `<span class="timer" aria-hidden="true"><i style="animation-duration:${ms}ms"></i></span>` : `<button class="tag" type="button" id="t-hear">↺ Hear again</button>`}<button class="tag main" type="button" id="t-next">${last ? 'Your reading ›' : 'Next card ›'}</button></div>`;
    el.classList.remove('t-hide');
    $('t-next').onclick = e => { e.stopPropagation(); skipNow?.(); };
    if ($('t-hear')) $('t-hear').onclick = e => { e.stopPropagation(); narrate(k, c); };
}
async function reveal() {
    busy = true; phase = 'reveal'; const my = ++run; focus = null; $('t-pick').hidden = true; $('t-howto').textContent = ''; caption('');
    await sleep(700); if (my !== run) return;
    setShot('reveal'); show('t-bar', false);
    fan.forEach((c, i) => tween(c, pilePose(i, c), 700, { arc: .6, delay: i * 5 }));
    await sleep(1100); if (my !== run) return;
    for (let k = 0; k < picked.length; k++) {
        const c = picked[k]; c.bot.material = await faceMat(c.draw.card); if (my !== run) return;
        // Held up, the card is shown in its own colours, whatever the candles and spotlight do.
        const tableFace = c.bot.material; c.bot.material = new THREE.MeshBasicMaterial({ map: tableFace.map, toneMapped: false });
        setCast(c, false); veilTarget = .7; $('t-names').classList.add('t-dim');
        tween(c, presentPose(c), 900, { arc: CW * .4 });
        await sleep(900); if (my !== run) return;
        const v = voiceOn && !!TTS, ms = 6000; showMeaning(k, c, v ? 0 : ms);
        const h = hold(v ? 45000 : ms); presented = { k, c }; if (v) narrate(k, c);
        await h; presented = null; hush(); if (my !== run) return;
        $('t-meaning').classList.add('t-hide'); veilTarget = 0; $('t-names').classList.remove('t-dim');
        tween(c, { ...slotPose(k, c), flip: Math.PI }, 650, { arc: .8 });
        await sleep(660); if (my !== run) return; setCast(c, true); c.bot.material.dispose(); c.bot.material = tableFace; addName(k, c);
    }
    await sleep(400); if (my !== run) return; busy = false; openReport('reading');
}

const nameEls = [];
function addName(k, c) {
    const d = document.createElement('div'); d.className = 't-name';
    d.innerHTML = `${esc(c.draw.card.name)}${c.draw.isReversed ? '<small>⟲ Reversed</small>' : ''}`; d.style.setProperty('--r', ((k % 2 ? 1 : -1) * .8) + 'deg');
    $('t-names').appendChild(d); nameEls[k] = d; placeNames();
}
const tmpV = new THREE.Vector3();
function placeNames() {
    nameEls.forEach((d, k) => {
        if (!d || !picked[k]) return; tmpV.set(L.xs[k], 0, L.sz + CH * L.s / 2 + .25).project(cam);
        const cx = (tmpV.x + 1) / 2 * W, cy = (1 - tmpV.y) / 2 * H + 4; tmpV.set(L.xs[k] + CW * L.s / 2, 0, L.sz + CH * L.s / 2 + .25).project(cam); const half = (tmpV.x + 1) / 2 * W - cx;
        d.style.left = cx + 'px'; d.style.top = cy + 'px'; d.style.maxWidth = Math.max(80, half * 2 + 8) + 'px';
    });
}
function clearNames() { nameEls.forEach(d => d?.remove()); nameEls.length = 0; }

/* ---------- the report: the reading, then the cards ---------- */
let tab = 'reading';
function openReport(t) {
    if (t) tab = t;
    $('t-sheet').innerHTML = `<h1 id="t-rh">Your reading</h1>${question ? `<p class="q">“${esc(question)}”</p>` : ''}
     <div class="tabs" role="tablist" aria-label="Report pages"><button role="tab" type="button" id="t-tab-reading" aria-controls="t-pg">The reading</button><button role="tab" type="button" id="t-tab-cards" aria-controls="t-pg">The cards</button></div>
     <div id="t-pg" role="tabpanel"></div>
     <div class="row actions"><button class="tag" type="button" id="t-seetable">See the table</button><button class="tag main" type="button" id="t-gather">✦ New reading</button></div>`;
    $('t-tab-reading').onclick = () => { hush(); tab = 'reading'; renderPage(); };
    $('t-tab-cards').onclick = () => { hush(); tab = 'cards'; renderPage(); };
    renderPage();
    $('t-report').hidden = false; $('t-gl').classList.add('dim'); show('t-bar', false); show('t-top', false);
    $('t-seetable').onclick = closeReport; $('t-gather').onclick = () => { closeReport(); gather(); };
    $('t-sheet').scrollTop = 0; $('t-sheet').focus({ preventScroll: true });
}
function cardsPage() {
    return picked.map((c, i) => {
        const d = c.draw, card = App.enrich(d.card), pos = positions()[i];
        const all = App.normalize(card.meanings[d.isReversed ? 'shadow' : 'light']).join(' ');
        return `<div class="c"><div class="th${d.isReversed ? ' rev' : ''}"><img src="${esc(App.imageBaseUrl + card.img)}" alt="${esc(card.name)}${d.isReversed ? ', reversed' : ''}"></div><div>
         <h2>${esc(pos.short.toUpperCase())} · ${esc(card.name.toUpperCase())}${d.isReversed ? ' · <span class="rv">⟲ REVERSED</span>' : ''}</h2>
         <p class="pd">${esc(pos.desc)}</p><p class="kw">${(card.keywords || []).map(esc).join(' · ')}</p><p>${esc(all)}</p>
         ${card.imagery ? `<p class="img">${esc(card.imagery)}</p>` : ''}${card.advice ? `<p class="cadv">${esc(card.advice)}</p>` : ''}
         <button class="link" type="button" data-card="${esc(card.name)}">Study this card ›</button></div></div>`;
    }).join('');
}
const plain = s => String(s || '').replace(/[*_#>`]/g, '').replace(/\s+/g, ' ').trim();
function readingWords() {
    const parsed = App.parsed();
    if (!parsed) return plain(App.ai.text);
    return [parsed.summary, ...parsed.cards.map((t, i) => `${positions()[i].short}, ${picked[i].draw.card.name}. ${t}`), parsed.advice].filter(Boolean).join(' ');
}
function renderPage() {
    const pg = $('t-pg'); if (!pg) return;
    $('t-tab-reading').setAttribute('aria-selected', tab === 'reading'); $('t-tab-cards').setAttribute('aria-selected', tab === 'cards');
    if (tab === 'cards') { pg.innerHTML = cardsPage(); wireStudy(pg); return; }
    const ai = App.ai;
    if (ai.status === 'wait') { pg.innerHTML = `<div class="writing">The reader is writing your reading…<span class="ink"></span></div><p class="note">The card meanings are ready under “The cards”.</p>`; return; }
    if (ai.status === 'fail') {
        pg.innerHTML = `<p class="note">The reading could not be written: ${esc(ai.error)}</p><div class="row"><button class="tag" type="button" id="t-retry">↻ Try again</button><button class="tag" type="button" id="t-setup">AI setup</button></div>${cardsPage()}`;
        $('t-retry').onclick = () => { App.retryAi(); renderPage(); }; $('t-setup').onclick = () => App.openSettings(); wireStudy(pg); return;
    }
    if (ai.status !== 'ok') {
        const ready = App.isAiConfigured();
        pg.innerHTML = `<p class="note">${ready ? 'No AI reading for these cards yet.' : 'Set up an AI provider to have your cards read together. Here is what each card says.'}</p><div class="row">${ready ? '<button class="tag main" type="button" id="t-retry">✨ Read my cards</button>' : '<button class="tag" type="button" id="t-setup">AI setup</button>'}</div>${cardsPage()}`;
        if ($('t-retry')) $('t-retry').onclick = () => { App.retryAi(); renderPage(); };
        if ($('t-setup')) $('t-setup').onclick = () => App.openSettings();
        wireStudy(pg); return;
    }
    const parsed = App.parsed(), fresh = !pg.dataset.shown; pg.dataset.shown = '1';
    pg.innerHTML = `<div class="${fresh ? 'fadein' : ''}">${TTS ? '<div class="listen"><button class="tag" type="button" id="t-readit">♪ Read it to me</button></div>' : ''}
     ${parsed ? `${parsed.summary ? `<p class="verdict">${esc(parsed.summary)}</p>` : ''}
       ${parsed.cards.map((t, i) => { const d = picked[i].draw; return `<div class="c"><div class="th sm${d.isReversed ? ' rev' : ''}"><img src="${esc(App.imageBaseUrl + d.card.img)}" alt=""></div><div><h2>${esc(positions()[i].short.toUpperCase())} · ${esc(d.card.name.toUpperCase())}${d.isReversed ? ' · <span class="rv">⟲ REVERSED</span>' : ''}</h2><p>${esc(t)}</p></div></div>`; }).join('')}
       ${parsed.advice ? `<p class="adv">${esc(parsed.advice)}</p>` : ''}`
            : `<div class="md">${App.markdown(ai.text)}</div>`}</div>`;
    const b = $('t-readit');
    if (b) b.onclick = () => {
        if (b.dataset.on) { hush(); b.dataset.on = ''; b.textContent = '♪ Read it to me'; return; }
        b.dataset.on = '1'; b.textContent = '■ Stop reading';
        say(readingWords()).then(() => { if ($('t-readit') === b) { b.dataset.on = ''; b.textContent = '♪ Read it to me'; } });
    };
}
function wireStudy(pg) { pg.querySelectorAll('[data-card]').forEach(b => b.onclick = () => App.openCard(b.dataset.card)); }
function closeReport() {
    hush(); $('t-report').hidden = true; $('t-gl').classList.remove('dim'); show('t-top', true);
    if (phase === 'reveal') { show('t-bar', true); $('t-open').hidden = false; caption(''); }
}
$('t-open').onclick = () => openReport();
// The AI's reply (or failure) arrives while the cards are read or the sheet is open.
addEventListener('tarot:ai', () => { if (!$('t-report').hidden && tab === 'reading') renderPage(); });

async function gather() {
    // A finished reading is put away with its question; an abandoned draw keeps it for another try.
    if (phase !== 'draw') { $('oracle-question').value = ''; saveUserSettings(); }
    // Cards taken from an unfinished draw are put back on top of the deck, as by hand.
    if (phase === 'draw' && picked.length) { deckState.cards = [...picked.slice().reverse().map(p => p.draw), ...fan.slice().reverse().map(p => p.draw)]; setRef(); saveDeckState(); }
    const my = ++run; busy = true; phase = 'gather'; clearNames(); hush(); presented = null; skipNow?.(); veilTarget = 0;
    $('t-meaning').classList.add('t-hide'); $('t-asked').textContent = ''; caption('Gathering the cards…'); show('t-bar', false); $('t-report').hidden = true; $('t-gl').classList.remove('dim'); show('t-top', true);
    App.clearReading();
    orderMeshes(); focus = null; picked = []; fan = [];
    setShot('ask');
    cards.forEach((c, i) => { setCast(c, true); tween(c, deckPose(i), 700, { arc: c.p.flip > 1 ? 2 : .5, delay: i * 5 }); });
    await sleep(800 + 78 * 5); if (my !== run) return;
    toAsk(false);
}

/* ---------- input ---------- */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -.4), hit = new THREE.Vector3();
function tablePoint(e) { ndc.set(e.clientX / W * 2 - 1, -(e.clientY / H) * 2 + 1); ray.setFromCamera(ndc, cam); return ray.ray.intersectPlane(plane, hit); }
function fanIndexAt(e, loose) {
    if (!tablePoint(e) || fan.length < 1) return null;
    const dx = hit.x, dz = L.cz - hit.z, r = Math.hypot(dx, dz), a = Math.atan2(dx, dz);
    const inner = L.rad - CH * L.fs / 2 - (loose ? 3 : .6), outer = L.rad + CH * L.fs / 2 + (loose ? 3 : 1.8);
    if (r < inner || r > outer || Math.abs(a) > L.span / 2 + (loose ? .2 : .06)) return null;
    const t = Math.max(-.5, Math.min(.5, a / L.span)); return (t + .5) * (fan.length - 1);
}
function overDeck(e) { if (!tablePoint(e)) return false; return Math.abs(hit.x - DECK.x) < CW / 2 + .6 && Math.abs(hit.z - DECK.z) < CH / 2 + .6; }
let downOnFan = false, downId = null;
const gl = $('t-gl');
gl.addEventListener('pointerdown', e => {
    if (skipNow) {
        e.preventDefault();
        // With the voice on, touching the card held up reads it again; anywhere else moves on.
        if (voiceOn && presented) { ndc.set(e.clientX / W * 2 - 1, -(e.clientY / H) * 2 + 1); ray.setFromCamera(ndc, cam); if (ray.intersectObject(presented.c.turn, true).length) { narrate(presented.k, presented.c); return; } }
        skipNow(); return;
    }
    if (phase === 'ask' && overDeck(e)) { e.preventDefault(); begin(); return; }
    if (phase !== 'draw' || busy) return; const f = fanIndexAt(e, e.pointerType !== 'mouse'); if (f == null) return;
    downOnFan = true; downId = e.pointerId; gl.setPointerCapture(e.pointerId); focus = f; relayFan();
});
gl.addEventListener('pointermove', e => {
    if (phase === 'ask') { gl.style.cursor = overDeck(e) ? 'pointer' : 'default'; return; }
    if (phase !== 'draw' || busy) { gl.style.cursor = 'default'; return; }
    if (e.pointerType === 'mouse' || downOnFan) { const f = fanIndexAt(e, downOnFan); if (f != null || !downOnFan) { focus = f; relayFan(); } gl.style.cursor = f != null ? 'pointer' : 'default'; }
});
gl.addEventListener('pointerup', e => {
    if (!downOnFan || e.pointerId !== downId) return; downOnFan = false;
    const f = fanIndexAt(e, true); if (f != null) take(f); if (e.pointerType !== 'mouse') { focus = null; relayFan(); }
});
gl.addEventListener('pointercancel', () => { downOnFan = false; focus = null; relayFan(); });
gl.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !downOnFan && phase === 'draw') { focus = null; relayFan(); } });
gl.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
    if (!App.tableShown()) return;
    if (skipNow && ['Enter', ' ', 'ArrowRight'].includes(e.key) && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); skipNow(); return; }
    if (e.key === 'Escape' && !$('t-deck').hidden) { e.preventDefault(); closeDeckView(); return; }
    if (e.key === 'Escape' && !$('t-report').hidden) { e.preventDefault(); closeReport(); return; }
    if (e.key === 'Escape' && !$('t-menu').hidden) { e.preventDefault(); toggleMenu(false); return; }
    if (phase === 'ask' && e.key === 'Enter' && document.activeElement === $('oracle-question') && !e.shiftKey) { e.preventDefault(); begin(); return; }
    if (phase !== 'draw' || busy) return; const tg = document.activeElement; if (tg && tg !== gl && tg !== document.body) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const st = fan.length > 40 && e.shiftKey ? 5 : 1; focus = Math.max(0, Math.min(fan.length - 1, Math.round(focus ?? (fan.length - 1) / 2) + (e.key === 'ArrowLeft' ? -st : st))); relayFan(); }
    else if ((e.key === 'Enter' || e.key === ' ') && focus != null) { e.preventDefault(); take(focus); }
});
for (const b of document.querySelectorAll('#t-ask [role=radio]')) b.onclick = () => { if (phase === 'ask') setSpread(+b.dataset.n); };
$('t-begin').onclick = begin;
// Shuffle (one riffle a tap) and cut as often as the seeker likes before Begin; every one is kept in the deck.
let handled = { riffles: 0, cuts: 0 };
const times = n => n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
function handledCaption() {
    const parts = [handled.riffles && `Shuffled ${times(handled.riffles)}`, handled.cuts && `cut ${times(handled.cuts)}`].filter(Boolean).join(', ');
    caption(parts ? `${parts}. The deck is ${mixOf().word}. Shuffle again, or Begin.` : 'Hold your question in mind, then touch the deck.');
}
// Before the deck is used, take up any newer deck another device has saved since this page loaded.
async function freshDeck() { if (await App.refreshDeck()) { loadDeckState(); dressMeshes(); handled = { riffles: 0, cuts: 0 }; return true; } return false; }
document.addEventListener('visibilitychange', async () => {
    if (document.hidden || phase !== 'ask' || busy || !deckState) return;
    busy = true; const changed = await freshDeck(); busy = false; if (changed && phase === 'ask') handledCaption();
});
async function handle(action) {
    if (phase !== 'ask' || busy || !deckState) return; busy = true; const my = ++run; caption(action === 'cut' ? 'Cutting…' : 'Shuffling…');
    await freshDeck(); if (my !== run) return;
    if (action === 'cut') await cutOnce(my); else await riffleOnce(my); if (my !== run) return;
    handled[action === 'cut' ? 'cuts' : 'riffles']++; saveDeckState(); busy = false; handledCaption();
}
$('t-shuffle').onclick = () => handle('riffle');
$('t-cut').onclick = () => handle('cut');
$('t-again').onclick = () => gather();
$('t-pick').onclick = async () => {
    if (phase !== 'draw' || busy) return; $('t-pick').disabled = true;
    while (phase === 'draw' && picked.length < nSlots) { focus = rand() * (fan.length - 1); relayFan(); await sleep(420); if (phase !== 'draw') break; lastTake = 0; take(focus); }
    $('t-pick').disabled = false;
};
// The menu: card library, AI setup and the version.
function toggleMenu(open = $('t-menu').hidden) { $('t-menu').hidden = !open; $('t-menubtn').setAttribute('aria-expanded', open); }
$('t-menubtn').onclick = e => { e.stopPropagation(); toggleMenu(); };
document.addEventListener('click', e => { if (!$('t-menu').hidden && !$('t-menu').contains(e.target)) toggleMenu(false); });
$('t-library').onclick = () => { toggleMenu(false); App.openLibrary(); };
$('t-setupbtn').onclick = () => { toggleMenu(false); App.openSettings(); };
$('t-deckbtn').onclick = () => { toggleMenu(false); openDeckView(); };

/* ---------- looking through the deck ---------- */
function openDeckView(confirmNew = false) {
    if (!deckState) return;
    const onTable = new Set(picked.map(c => c.draw)), list = deckState.cards, rev = list.filter(d => d.isReversed).length;
    const since = new Date(deckState.newAt).toLocaleDateString([], { dateStyle: 'medium' });
    const canRenew = phase === 'ask' && !busy;
    $('t-deckview').innerHTML = `<h1 id="t-dh">The deck</h1>
     <p class="note">From the top card down, as it lies now. ${rev} of ${list.length} cards are reversed.</p>
     ${mixPanel()}
     <p class="stats">${deckState.readings} readings · ${deckState.riffles} riffles · ${deckState.turns} packets turned · ${deckState.cuts} cuts · this deck since ${esc(since)}</p>
     <ol class="t-decklist">${list.map((d, i) => `<li${onTable.has(d) ? ' class="out"' : ''}><span class="n">${i + 1}</span><img class="${d.isReversed ? 'rev' : ''}" src="${esc(App.imageBaseUrl + d.card.img)}" alt="" loading="lazy"><span class="nm">${esc(d.card.name)}${d.isReversed ? '<small>⟲ Reversed</small>' : ''}${onTable.has(d) ? '<small class="tb">On the table</small>' : ''}</span></li>`).join('')}</ol>
     <div class="row actions">${confirmNew
            ? `<p class="note">Put all 78 cards back in their box order, all upright, and forget this deck's shuffles?</p><button class="tag" type="button" id="t-keepdeck">Keep this deck</button><button class="tag main" type="button" id="t-renew">Yes, a new deck</button>`
            : `<button class="tag" type="button" id="t-newdeck"${canRenew ? '' : ' disabled title="Finish or gather up the reading first"'}>Start a new deck</button><button class="tag main" type="button" id="t-closedeck">Close</button>`}</div>`;
    $('t-deck').hidden = false;
    if (confirmNew) { $('t-keepdeck').onclick = () => openDeckView(); $('t-renew').onclick = () => { deckState = newDeckState(); saveDeckState(); dressMeshes(); handled = { riffles: 0, cuts: 0 }; handledCaption(); closeDeckView(); }; }
    else { $('t-closedeck').onclick = closeDeckView; $('t-newdeck').onclick = () => openDeckView(true); }
    if (!confirmNew) { $('t-deckview').scrollTop = 0; $('t-deckview').focus({ preventScroll: true }); }
}
function mixPanel() {
    const m = mixOf(), s = deckState.sinceRef, rev = deckState.cards.filter(d => d.isReversed).length;
    return `<div class="t-mix"><p class="t-mixword">Mix: <strong>${m.word}</strong></p>
     <div class="t-mixbar" role="meter" aria-label="How well the deck is mixed" aria-valuemin="1" aria-valuemax="40" aria-valuenow="${m.rs}" aria-valuetext="${m.word}, ${m.rs} rising sequences"><i style="width:${(m.fill * 100).toFixed(0)}%"></i></div>
     <p class="t-mixfig">${m.rs} rising sequences (runs of cards still in the order of a new pack) of about 40 in a deck shuffled at random; about 8 riffles mix a new pack of 78 fully · ${s.riffles} ${s.riffles === 1 ? 'riffle' : 'riffles'} and ${s.cuts} ${s.cuts === 1 ? 'cut' : 'cuts'} since the cards were last gathered · ${rev} of ${deckState.cards.length} reversed</p></div>`;
}
function closeDeckView() { $('t-deck').hidden = true; }
const fsb = $('t-fs'); if (!document.fullscreenEnabled) fsb.hidden = true;
fsb.onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); };
document.addEventListener('fullscreenchange', () => { fsb.textContent = document.fullscreenElement ? '✕' : '⛶'; fsb.setAttribute('aria-label', document.fullscreenElement ? 'Leave full screen' : 'Full screen'); });

/* ---------- resize ---------- */
function onResize() {
    W = innerWidth; H = innerHeight; const was = portrait; portrait = W / H < .85; R.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix();
    if (was !== portrait) {
        buildLayout();
        picked.forEach((c, k) => { if (!c.tw) { const p = slotPose(k, c); if (c.p.flip > 1) p.flip = Math.PI; c.p = p; applyPose(c); } });
        if (phase === 'reveal') fan.forEach((c, i) => { c.p = pilePose(i, c); applyPose(c); }); relayFan();
    }
    setShot(phase === 'intro' || phase === 'gather' ? 'ask' : phase, true);
    if (presented) { presented.c.p = presentPose(presented.c); applyPose(presented.c); }
}
let rT; addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(onResize, 120); });

/* ---------- loop ---------- */
let last = performance.now(), lastDraw = 0;
function frame(t) {
    requestAnimationFrame(frame); const dt = Math.min(.05, (t - last) / 1000); last = t; now = t;
    if (!App.tableShown()) return;                                         // the card library is open
    let moving = false; for (const c of cards) if (stepCard(c, dt)) moving = true;
    const a = 1 - Math.exp(-dt * 2.6);
    if (cam.position.distanceToSquared(shot.pos) > 1e-4 || camLook.distanceToSquared(shot.look) > 1e-4) { cam.position.lerp(shot.pos, a); camLook.lerp(shot.look, a); moving = true; }
    cam.lookAt(camLook);
    const vo = veil.material.opacity, vt = veilTarget;
    if (Math.abs(vo - vt) > .004) {
        veil.material.opacity = vo + (vt - vo) * (1 - Math.exp(-dt * 6)); veil.visible = true; moving = true;
        const D = cam.position.distanceTo(camLook) * .56, h = 2 * D * Math.tan(THREE.MathUtils.degToRad(15)) * 1.2; veil.position.set(0, 0, -D); veil.scale.set(h * W / H, h, 1);
    } else if (vt === 0) veil.visible = false;
    if (!$('t-report').hidden && !moving) return;                          // the report is open: the table rests
    if (!moving && t - lastDraw < 40) return;                               // idle: about 25 frames a second, for the candles
    for (const f of flames) { const n = Math.sin(t * .011 + f.ph) * .5 + Math.sin(t * .023 + f.ph * 2) * .3 + Math.sin(t * .051) * .2; f.L.intensity = f.power * (.9 + n * .08); f.fl.scale.set(1 - n * .04, 1 + n * .1, 1 - n * .04); f.g1.material.opacity = .82 + n * .1; }
    if (nameEls.length) placeNames();
    R.render(S, cam); lastDraw = t;
}

/* ---------- start ---------- */
// A finished reading saved before a reload comes back on the table, with its report.
function restoreReading() {
    const st = App.storedReading(); if (!st) return false;
    setSpread(st.spread === 'single' ? 1 : 3, false); question = st.question || '';
    $('t-asked').textContent = question ? `“${question}”` : '';
    const m = meshMap(), byName = new Map(deckState.cards.map(e => [e.card.name, e]));
    picked = st.draws.map(d => m.get(byName.get(d.card.name))).filter(Boolean);
    if (picked.length !== st.draws.length) return false;
    picked.forEach((c, k) => { c.draw.isReversed = st.draws[k].isReversed; });
    fan = cards.filter(c => !picked.includes(c)); phase = 'reveal'; showSlots(true); show('t-ask', false);
    fan.forEach((c, i) => { c.p = pilePose(i, c); applyPose(c); });
    picked.forEach((c, k) => { c.p = { ...slotPose(k, c), flip: Math.PI }; applyPose(c); faceMat(c.draw.card).then(m => c.bot.material = m); addName(k, c); });
    setShot('reveal', true); show('t-bar', true); $('t-pick').hidden = true; $('t-open').hidden = false; caption('');
    openReport('reading'); return true;
}
function onDeckReady() {
    if (phase !== 'intro' && phase !== 'ask') return;
    setSpread(App.spread === 'three' ? 3 : 1, false);
    loadDeckState(); dressMeshes();
    if (!restoreReading()) toAsk(phase === 'intro');
    $('t-begin').disabled = false;
}
nSlots = App.spread === 'three' ? 3 : 1; buildLayout();
cards.forEach((c, i) => { c.p = deckPose(i); applyPose(c); });
toAsk(true); $('t-begin').disabled = true;
requestAnimationFrame(frame);
requestAnimationFrame(() => { $('t-load').classList.add('gone'); setTimeout(() => $('t-load').remove(), 900); });
if (App.deck.length) onDeckReady(); else addEventListener('tarot:deck-ready', onDeckReady, { once: true });
window.__table = { mix: () => deckState ? mixOf() : null, deck: () => deckState ? { order: deckState.cards.map(d => d.card.name + (d.isReversed ? '*' : '')), readings: deckState.readings, riffles: deckState.riffles, turns: deckState.turns, cuts: deckState.cuts } : null, get phase() { return phase; }, get picked() { return picked.length; }, get fan() { return fan.length; }, get busy() { return busy; }, cam, L: () => L };
