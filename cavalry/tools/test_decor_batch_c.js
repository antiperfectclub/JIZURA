'use strict';

// Graph-only regression. No Cavalry host or generated bundle is required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const files = ['p_decor_base', 'p_requested_decor', 'p_decor_themes'].map(f => 'cavalry/packs/' + f + '.js');
const modes = {
  default: {},
  legacy: { hostProfile: { duplicator: false, subMesh: false } },
  experimental: { hostProfile: { experimentalDecor: true } }
};
const state = 'graph-verified / host-unverified / render-unverified';
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const json = JSON.stringify;
const stats = { compilations: 0, frames: 0 };

function load(source = read) {
  const s = vm.createContext({ console, cavalry: {
    fontExists: () => true,
    measureText: (text, family, style, size) => ({ width: Array.from(text).length * size * 0.62, height: size })
  } });
  const list = (dir, re) => fs.readdirSync(path.join(root, dir)).filter(f => re.test(f)).sort().map(f => dir + '/' + f);
  const run = file => vm.runInContext(source(file), s, { filename: file });
  list('cavalry/native', /^(?!30_assembly)\d+.*\.js$/).forEach(run);
  const owners = new Map();
  for (const file of list('cavalry/packs', /^p_.*\.js$/)) {
    run(file);
    for (const key of Object.keys(s.JZNative.manifest().decor)) if (!owners.has(key)) owners.set(key, file);
  }
  run('cavalry/native/30_assembly.js');
  const entries = files.flatMap((file, i) => {
    const defs = [];
    source(file).split('\n').forEach((line, j) => {
      const m = /^reg(?:ister)?\('(\w+)'/.exec(line);
      if (m) {
        const key = m[1];
        assert.equal(owners.get(key), file, key);
        // The registry rejects duplicate registrations.
        defs.push({ key, file, line: j + 1, registrations: 1, bundleOwner: owners.get(key) });
      }
    });
    assert.equal(defs.length, [15, 3, 54][i]);
    return defs;
  });
  assert.equal(new Set(entries.map(d => d.key)).size, 72);
  return { s, entries };
}

function fixture(key, params = {}, o = {}) {
  const [width, height] = o.portrait ? [1080, 1920] : [1920, 1080];
  const { fps = 30, start = 0, origin = start, length = fps * 2, size = 96, text = '透明なまま' } = o;
  const end = start + length;
  const sc = { bg: '#101010', fg: '#ffffff', sub: '#999999', dim: '#666666', ink: '#eeeeee',
    accent: '#ff5577', accent2: '#55ccff', ghostA: '#e4007f', ghostB: '#00a0e9' };
  if (o.light) Object.assign(sc, { fg: '#101010', bg: '#ffffff', sub: '#454545', ink: '#222222' });
  const node = { id: 'lyric', kind: 'text', text, font: { key: 'mock', family: 'Mock', style: 'Regular' },
    x: o.x ?? width / 2, y: o.y ?? height / 2, size, sx: 1, rotation: 0, delayFrames: 0,
    vertical: !!o.vertical, track: 0.03, lead: 1.3, align: 'center', color: sc.fg };
  return { format: 'jizura.cavalry.assembly', version: 2, title: 'Decor C',
    composition: { width, height, fps, frameCount: end }, style: { schemes: [sc], fx: { motion: 0.7 } },
    beats: [0, 0.4, 0.8, 1.2, 1.6], events: [], cuts: [{
      id: 'cut', start, origin, end, sourceEnd: end, inFrames: 6, outFrames: Math.min(9, length),
      background: null, source: { layout: 'graphics', seed: 71, text, romaji: o.kana ? undefined : 'toumei na mama' },
      layoutInstruction: { name: 'graphics', params: {} }, graphics: [], nodes: [node],
      presets: { enter: { name: 'cut' }, hold: { name: 'still' }, exit: { name: 'cut' },
        decor: key ? [{ name: key, params }] : [] }
    }] };
}

function compile(runtime, a, options, baseline = false) {
  const before = json(a), key = a.cuts[0].presets.decor[0]?.name;
  const { graph, report } = runtime.s.JZCavalry.compile(a, options);
  stats.compilations++;
  assert.equal(json(a), before, 'mutated ' + key);
  assert.equal(report.errors.length, 0, key + ' ' + json(report.errors));
  if (key) assert.equal(report.built['decor:' + key], 1, key);
  graph.validate();
  assert.equal(graph.layers.length, Object.keys(graph.byId).length);
  for (const n of graph.layers) {
    assert.equal(graph.byId[n.id], n);
    if (n.type === 'duplicator' && !baseline) {
      const sources = graph.edges.filter(e => e.to === n.id && e.input === 'shapes');
      assert(sources.length);
      for (const e of sources) assert.equal(graph.byId[e.from].attrs.hidden, true, n.name);
    }
  }
  for (const e of graph.edges) {
    assert(graph.byId[e.from] && graph.byId[e.to], key + ' dangling edge');
    assert(!graph.byId[e.to].keys[e.input], key + ' competing driver ' + e.input);
  }
  return graph;
}

function metrics(g) {
  const m = { layers: g.layers.length, textShape: 0, path: 0, duplicators: 0, helpers: 0,
    edges: g.edges.length, keys: 0, pathCommands: 0, errors: 0 };
  for (const n of g.layers) {
    if (n.type === 'duplicator') m.duplicators++;
    else if (n.type === 'textShape' || n.type === 'path') m[n.type]++;
    else if (n.type !== 'null') m.helpers++;
    for (const t of Object.values(n.keys)) m.keys += Object.keys(t).length;
    m.pathCommands += n.commands?.length || 0;
  }
  return m;
}

function measure(runtime, baseline = false) {
  const empty = {}, rows = {};
  for (const [mode, opts] of Object.entries(modes)) {
    empty[mode] = metrics(compile(runtime, fixture(), opts, baseline));
    for (const { key } of runtime.entries) {
      const m = metrics(compile(runtime, fixture(key), opts, baseline));
      for (const k of Object.keys(m)) m[k] -= empty[mode][k];
      (rows[key] ||= {})[mode] = m;
    }
  }
  return { empty, rows };
}

const current = load();
const { value, matrix, point } = current.s.JZSceneTools;
const near = (x, y, label = '') => assert(Math.abs(x - y) < 1e-7, label + ' ' + x + ' != ' + y);
const vec = (p, q) => { assert.equal(p.length, q.length); p.forEach((x, i) => near(x, q[i])); };
const nodes = (g, re) => g.layers.filter(n => re.test(n.name));
const duplicates = g => g.layers.filter(n => n.type === 'duplicator');
const alpha = (n, f) => value(n, 'alpha', f, 1);
const scale = (n, f) => ['scale.x', 'scale.y'].map(k => value(n, k, f, 1));
const position = (n, f) => ['position.x', 'position.y'].map(k => value(n, k, f, 0));
const clamp = x => Math.max(0, Math.min(x, 1));
const cubic = x => 1 - (1 - clamp(x)) ** 3;
const expo = x => x >= 1 ? 1 : 1 - 2 ** (-10 * clamp(x));
function eachFrame(a, fn) {
  const c = a.cuts[0];
  for (let f = c.start; f < c.end; f++) {
    const t = (f - c.origin) / a.composition.fps;
    fn(f, t, 1 - clamp((f - c.sourceEnd + c.outFrames) / c.outFrames) ** 3);
    stats.frames++;
  }
}
function bounds(a) {
  return current.s.JZRecipeComponents.rest({ cut: a.cuts[0], options: {} });
}
function source(g, d, input = 'shapes') {
  const e = g.edges.filter(edge => edge.to === d.id && edge.input === input);
  assert.equal(e.length, 1);
  return g.byId[e[0].from];
}

// Phase 1 core: default mode adds Palette/Rig Control nodes and compacts tracked
// text into one textShape; decor comparisons ignore those assembly-level layers.
function normLayers(layers) {
  const drop = n => n.name === 'JIZURA / Palette' || n.name === 'JIZURA / Rig Control' ||
    /^lyric \//.test(n.name) && n.name !== 'lyric / Placement';
  const keep = layers.filter(n => !drop(n));
  const ids = new Map(keep.map((n, i) => [n.id, 'n' + (i + 1)]));
  return keep.map(n => ({ ...n, id: ids.get(n.id), parent: ids.get(n.parent) || null }));
}
const normJSON = layers => JSON.stringify(normLayers(layers));

function graphs(a) {
  return Object.values(modes).map(opts => compile(current, a, opts));
}

const head = '82612056639a91387beaefe094b3c02cba280664';
// --metrics additionally compares the pre-patch packs from Git, without touching the checkout.
const audit = process.argv.includes('--metrics');
const old = audit && load(file => files.includes(file) ?
  require('node:child_process').execFileSync('git', ['show', head + ':' + file], { cwd: root, encoding: 'utf8' }) : read(file));
const before = old && measure(old, true);
const after = measure(current);
const procedural = new Set(['stripes', 'dots', 'sparks', 'xlLadder', 'tyGlyphBody', 'hrDustBeam', 'wzUroko']);
// Guard policy: every decor-pack conversion is native by default (useNative)
// and falls back only when the host profile disables duplicator/subMesh,
// including the requested pack (xlLadder, tyGlyphBody).
const defaultOn = new Set(['stripes', 'dots', 'sparks', 'hrDustBeam', 'wzUroko', 'xlLadder', 'tyGlyphBody',
  'hrDrips', 'hzFootprints', 'hzCobweb', 'hzFilmDirt',
  'knSpeedTrail', 'knWordTicks', 'kzImpactTicks', 'kzBounceDot', 'kzChevronRun', 'tzDotLeader']);
// knWordTicks/kzBounceDot need word timings the assembly context does not supply yet,
// so their native branch is dormant here and verified by direct invocation instead.
const dormantNative = new Set(['knWordTicks', 'kzBounceDot']);
const flattened = ['hrDrips', 'hrScratches', 'hzHandprints', 'knSpeedTrail', 'tzTrackMarks', 'wzUme', 'tzDotLeader'];

// Compare effective transforms, paint and ordered visible contours after removing
// redundant parents or packing disjoint subpaths. Branch origins and numeral
// spacing are intentional fixes, checked separately from the geometry comparison.
function contours(g, key, f) {
  const out = [];
  for (const n of g.layers) {
    if (!n.commands || !n.name.includes(key) || (key === 'wzUme' && / b\d+_/.test(n.name))) continue;
    let a = 1;
    for (let p = n; p; p = g.byId[p.parent]) a *= alpha(p, f);
    if (!a) continue;
    const m = matrix(g, n.id, f);
    for (const [op, ...coords] of n.commands) {
      if (op === 'M') out.push([a, ...m.slice(0, 4), n.attrs.fill, n.attrs.stroke, n.attrs['stroke.width'],
        n.attrs['material.materialColor'], n.attrs['stroke.strokeColor']]);
      out.push(op);
      for (let i = 0; i < coords.length; i += 2) out.push(...point(m, coords.slice(i, i + 2)));
    }
  }
  return json(out, (k, v) => typeof v === 'number' ? Math.round(v * 1e7) : v);
}

function matrixTests() {
  const cases = [
    [{}, {}],
    [{ n: 1, seed: 3, low: false, right: false }, { fps: 24, text: '봄날', portrait: true, start: 6, origin: 2, light: true }],
    [{ n: 6, seed: 29, low: true, right: true, big: true }, { fps: 60, text: 'NIGHT\nWIND', start: 7, length: 12 }],
    [{ n: 3, seed: 13, right: true, vertical: true }, { fps: 30, text: '夜明け', vertical: true, portrait: true }],
    [{ n: 2, seed: 41, right: false, low: true }, { fps: 24, text: 'A', size: 36, length: 7 }]
  ];
  for (const { key } of current.entries) {
    for (const [params, opts] of cases) {
      const a = fixture(key, params, opts);
      const [def, legacy, exp] = graphs(a);
      assert(!legacy.layers.some(n => /^(duplicator|subMesh|stagger|oscillator|random|noise|falloff|colorArray|connectShape)$/.test(n.type)), key);
      if (!defaultOn.has(key)) assert.equal(normJSON(def.layers), normJSON(legacy.layers), key);
      // Default-on and non-procedural recipes are unaffected by the experimental flag;
      // experimental-only recipes differ between default (legacy) and experimental.
      if (!procedural.has(key) || defaultOn.has(key)) assert.equal(normJSON(def.layers), normJSON(exp.layers), key);
      if (duplicates(exp).length) {
        // hzCobweb trades radial layers for behaviour nodes at equal total layer count
        // while still reducing path layers, so net cost is <=, not <.
        assert(normLayers(exp.layers).length <= normLayers(legacy.layers).length, key + ' net cost');
        assert(exp.layers.filter(n => n.type === 'path').length <
          legacy.layers.filter(n => n.type === 'path').length, key + ' path cost');
      }
      assert.equal(normJSON(exp.layers), normJSON(compile(current, a, modes.experimental).layers), key + ' seed');
      if (old) {
        const ref = compile(old, a, modes.legacy, true);
        if (flattened.includes(key)) {
          eachFrame(a, f => assert.equal(contours(legacy, key, f), contours(ref, key, f), key + '@' + f));
        } else if (!['romajiLine', 'tyGlyphBody', 'hzFootprints', 'kzImpactTicks', 'kzBounceDot',
          'tzHeadEnd', 'tzNumStrip', 'wzRyusui', 'wzUroko'].includes(key)) {
          assert.equal(json(legacy.layers), json(ref.layers), key + ' vs base');
        }
      }
    }
  }
  for (const key of procedural) {
    const a = fixture(key);
    assert(duplicates(compile(current, a, modes.experimental)).length, key);
    for (const flag of ['duplicator', 'subMesh']) {
      const g = compile(current, a, { hostProfile: { experimentalDecor: true, [flag]: false } });
      assert.equal(duplicates(g).length, 0);
    }
  }
  for (const key of defaultOn) {
    if (dormantNative.has(key)) continue;
    const a = fixture(key);
    assert(duplicates(compile(current, a, modes.default)).length, key + ' default-on');
    for (const flag of ['duplicator', 'subMesh']) {
      const g = compile(current, a, { hostProfile: { [flag]: false } });
      assert.equal(duplicates(g).length, 0, key + ' fallback ' + flag);
    }
  }
}
matrixTests();

const times = [
  { fps: 24, start: 5, origin: 2, light: true },
  { fps: 30, portrait: true },
  { fps: 60, start: 4, text: '길고 긴 노래' },
  { fps: 24, length: 8, text: 'A', size: 8 }
];
const flags = [false, true];
function ladder(a, p) {
  const [, g, exp] = graphs(a), b = bounds(a); // g = legacy rungs, exp = native duplicator
  const { width: w, height: h } = a.composition;
  const sc = a.style.schemes[0], v = p.vertical;
  const axis = (along, cross) => v ? [cross - w / 2, h / 2 - along] : [along - w / 2, h / 2 - cross];
  const min = (v ? b.y0 : b.x0) - 10, max = (v ? b.y1 : b.x1) + 10;
  const n = Math.max(1, Math.floor((max - min) / 26)), dir = p.right ? -1 : 1;
  const at = i => (p.right ? max : min) + dir * (max - min) * i / n;
  const gap = 28 + (v ? b.w : b.h) * 0.08;
  const cross = p.low ? (v ? b.x1 : b.y1) + gap : (v ? b.x0 : b.y0) - gap;
  const rails = nodes(g, /Ladder rail/), bars = nodes(g, /Ladder rung /), lit = nodes(g, /Ladder lit/);
  assert.equal(rails.length, 2);
  assert.equal(bars.length, n + 1);
  assert.equal(lit.length, 3);
  assert.equal(json(nodes(g, /Ladder/)), json([...rails, ...bars, ...lit]));
  assert.equal(duplicates(exp).length, n + 1 > 3 ? 1 : 0);
  if (duplicates(exp).length) {
    const d = duplicates(exp)[0];
    assert.equal(d.attrs['generator.count'], n + 1);
    assert.equal(d.attrs['generator.direction'], +v);
    near(d.attrs['generator.size'], dir * (max - min));
    vec(d.attrs.position, axis((max + min) / 2, cross));
    assert.equal(source(exp, d, 'shapeTimeOffset').attrs.minimum, 0);
  }
  bars.forEach((bar, i) => {
    assert.equal(bar.attrs['stroke.strokeColor'], sc.fg);
    near(bar.attrs['stroke.width'], 1.6);
    vec(bar.commands[0].slice(1), axis(at(i), cross - 12));
    vec(bar.commands[1].slice(1), axis(at(i), cross + 12));
  });
  eachFrame(a, (f, t, o) => {
    const e = cubic(t / 0.6), first = Math.ceil((1 - o) * n - 1e-6), last = Math.floor(e * n + 1e-6);
    rails.forEach((r, i) => {
      const len = Math.max(0, e - (1 - o));
      vec(position(r, f), axis(at(n * (1 - o)), cross + (i ? 12 : -12)));
      vec(scale(r, f), [len, len]);
      vec(r.commands[1].slice(1), v ? [0, -dir * (max - min)] : [dir * (max - min), 0]);
      near(alpha(r, f), 0.9 * o);
      assert.equal(r.attrs['stroke.strokeColor'], sc.fg);
    });
    bars.forEach((r, i) => near(alpha(r, f), i >= first && i <= last ? 0.8 * o : 0));
    assert.equal(bars.filter(r => alpha(r, f) > 0).length, Math.max(0, last - first + 1));
    lit.forEach((r, j) => {
      const tail = 2 - j, i = Math.floor(t * 10.6) % (n + 1) - tail;
      vec(position(r, f), axis(at(i), cross));
      near(alpha(r, f), i >= 0 && i / n <= e ? o * (1 - tail * 0.35) : 0);
      assert.equal(r.attrs['stroke.strokeColor'], sc.accent);
    });
  });
}
for (const o of times) for (const vertical of flags) for (const right of flags) for (const low of flags) {
  const p = { vertical, right, low };
  ladder(fixture('xlLadder', p, o), p);
}

function glyphBody(o, p = {}) {
  const a = fixture('tyGlyphBody', p, o), b = bounds(a), { height: h, width: w, fps } = a.composition;
  const [, g, exp] = graphs(a); // g = legacy divisions, exp = native duplicator
  const count = Array.from(a.cuts[0].source.text.replace(/\s/g, '')).length;
  const n = Math.max(1, Math.min(16, count)), gap = 10 + b.h * 0.06, m = p.margin ?? 32.4;
  if (b.h > b.w * 1.3) {
    for (const graph of [g, exp]) assert.equal(nodes(graph, /Glyph body/).length, 0);
    return;
  }
  for (const [side, y, to, room] of [['upper', b.y0 - gap, m, b.y0 - gap > m],
    ['lower', b.y1 + gap, h - m, b.y1 + gap < h - m]]) {
    const rules = nodes(g, new RegExp('Glyph body ' + side + ' division '));
    assert.equal(rules.length, room ? n + 1 : 0);
    const dup = nodes(exp, new RegExp('Glyph body ' + side + ' divisions'))[0];
    assert.equal(!!dup, room && n + 1 > 3);
    if (dup) {
      assert.equal(dup.attrs['generator.count'], n + 1);
      near(dup.attrs['generator.size'], b.w);
      vec(dup.attrs.position, [b.cx - w / 2, h / 2 - y]);
      const src = source(exp, dup), lag = source(exp, dup, 'shapeTimeOffset');
      assert.equal(src.attrs.alpha, 1);
      assert.equal(json(Object.keys(src.keys).sort()), '["scale.x","scale.y"]');
      assert.equal(lag.attrs.minimum, 0);
      near(lag.attrs.maximum, 0.015 * n * fps);
      assert(!exp.edges.some(e => e.to === dup.id && /opacity|alpha/i.test(e.input)));
      eachFrame(a, (f, t, out) => {
        near(alpha(dup, f), 0.45 * out);
        near(scale(src, f)[1], expo(t / 0.7));
      });
    }
    eachFrame(a, (f, t, out) => rules.forEach((r, i) => {
      vec(position(r, f), [b.x0 + b.w * i / n - w / 2, h / 2 - y]);
      vec(r.commands[1].slice(1), [0, y - to]);
      near(scale(r, f)[1], expo((t - i * 0.015) / 0.7));
      near(alpha(r, f), 0.45 * out);
    }));
  }
  for (const [side, room] of [['left', b.x0 - gap > m], ['right', b.x1 + gap < w - m]]) {
    const rules = nodes(g, new RegExp('Glyph body ' + side));
    assert.equal(rules.length, room ? 2 : 0);
    eachFrame(a, (f, t, out) => rules.forEach(r => {
      near(scale(r, f)[0], expo((t - 0.1) / 0.8));
      near(alpha(r, f), 0.45 * out);
    }));
  }
  const label = nodes(g, /Glyph body dimensions/)[0];
  assert.equal(!!label, p.labels !== false && b.y0 - gap > m + 2 * 1080 * 0.019 * 0.75);
  if (label) {
    assert.equal(label.attrs.text, String(count).padStart(2, '0') + ' / W' + Math.round(b.w));
    near(label.attrs.letterSpacing, 0.12 * label.attrs.fontSize);
    assert.equal(label.attrs.horizontalAlignment, 0);
  }
}
for (const o of times) glyphBody(o);
for (const o of [{ y: 70 }, { y: 1010 }, { x: 100 }, { x: 1820 }, { vertical: true },
  { text: 'AB' }, { text: 'A', size: 48 }, { text: '012345678901234567890' }]) glyphBody(o);
glyphBody({}, { margin: 500 });
glyphBody({}, { margin: 960 });
glyphBody({}, { labels: false });

function labels() {
  const decorFonts = { mono: { family: 'Mono', style: 'Regular' }, body: { family: 'Body', style: 'Book' } };
  for (const opts of Object.values(modes)) for (const up of flags) {
    const a = fixture('romajiLine', up ? { up } : { text: '봄 É 𠮷', v: 1, upper: false }, { text: 'がっこう', kana: true });
    const g = compile(current, a, { ...opts, decorFonts }), b = bounds(a);
    const label = nodes(g, /Romaji annotation/)[0], rule = nodes(g, /Romaji leader/)[0];
    assert.equal(label.attrs.text, up ? 'GAKKOU' : '봄 É 𠮷');
    assert.equal(label.attrs.font.font, up ? 'Mono' : 'Body');
    assert.equal(label.attrs.horizontalAlignment, 1);
    near(label.attrs.letterSpacing, label.attrs.fontSize * 0.34);
    near(label.attrs.position[1], (up ? 1 : -1) * (b.h / 2 + label.attrs.fontSize * 1.8));
    eachFrame(a, (f, t, out) => {
      near(alpha(label, f), cubic((t - 0.18) / 0.4) * out);
      near(alpha(rule, f), cubic((t - 0.1) / 0.4) * out);
    });
  }
  const a = fixture('romajiLine', { text: 'AB\n한𠮷' });
  const gs = nodes(compile(current, a, modes.default), /Romaji annotation/).filter(n => n.type === 'textShape');
  // Tracked text compacts to one textShape with native letterSpacing (Phase 1).
  assert.equal(gs.length, 1);
  assert.equal(gs[0].attrs.text, 'AB\n한𠮷');
  near(gs[0].attrs.letterSpacing, gs[0].attrs.fontSize * 0.34);
  assert.equal(current.s.JZPresets.romaji('カタカナ'), 'katakana');
  assert.equal(current.s.JZPresets.romaji('夜明け'), null);
}
labels();

function stripes(o, reverse) {
  // The references define a fixed angle, pitch and count. Unsupported switches
  // must not introduce a different layout on the native branch.
  const a = fixture('stripes', { corner: reverse, accent: reverse, right: reverse,
    vertical: o.portrait, reverse, density: reverse ? 2 : 1 }, o);
  const [g, fallback] = graphs(a), { width: w, height: h } = a.composition;
  const d = duplicates(g)[0], src = source(g, d), rig = g.byId[d.parent], sc = a.style.schemes[0];
  const bars = nodes(fallback, /Stripe -?\d/), pitch = h * 0.08;
  assert.equal(d.attrs['generator.count'], 13);
  assert.equal(bars.length, 13);
  near(d.attrs['generator.size'], pitch * 12);
  assert.equal(src.attrs.alpha, 1);
  assert.equal(src.attrs['material.materialColor'], reverse ? sc.accent : sc.dim);
  assert.equal(rig.attrs.rotation, 35);
  vec(rig.attrs.position, [(reverse ? 1 : -1) * w * 0.35, (reverse ? 1 : -1) * h * 0.35]);
  assert(g.layers.indexOf(d) < g.layers.findIndex(n => n.type === 'textShape'));
  bars.forEach(n => assert.equal(json(n.commands), json(src.commands)));
  eachFrame(a, (f, t, out) => {
    const e = cubic(t / 0.3) * out;
    near(alpha(src, f) * alpha(d, f), e > 0.005 ? 0.9 : 0);
    near(scale(d, f)[1], Math.max(0.001, e));
    bars.forEach((n, i) => {
      near(alpha(n, f), alpha(d, f));
      vec(scale(n, f), scale(d, f));
      near(position(n, f)[0], position(d, f)[0] + (i - 6) * pitch);
      near(position(n, f)[0], t * 40 % pitch + (i - 6) * pitch);
    });
  });
}
function dots(o) {
  const a = fixture('dots', {}, o), [, g, exp] = graphs(a), b = bounds(a); // g = legacy ring, exp = native
  const sc = a.style.schemes[0], radius = Math.max(b.w, b.h) * 0.62 + a.composition.height * 0.04;
  const ring = nodes(g, /Ring dot \d/), rig = g.byId[ring[0].parent], d = duplicates(exp)[0];
  assert.equal(ring.length, 36);
  assert.equal(d.generator, 'pointDistribution');
  near(source(exp, d).commands[0][1], 2.5);
  assert.equal(source(exp, d).attrs.alpha, 1);
  const colors = source(exp, d, 'colors');
  ring.forEach((n, i) => {
    const r = i % 6 ? 2.2 : 4, theta = i * Math.PI / 18;
    vec(n.commands[0].slice(1), [radius * Math.cos(theta) + r, -radius * Math.sin(theta)]);
    assert.equal(n.attrs['material.materialColor'], i % 6 ? sc.fg : sc.accent);
    assert.equal(colors.attrs['array.' + i], n.attrs['material.materialColor']);
  });
  eachFrame(a, (f, t, out) => {
    const e = cubic(t / 0.3) * out;
    near(value(rig, 'rotation', f), -t * 20);
    ring.forEach((n, i) => near(alpha(n, f), i / 36 < e ? 0.85 : 0));
    near(alpha(d, f), e * 0.85);
  });
}

function leader(o, right) {
  // Batched-dot geometry is the legacy fallback; default mode is a duplicator row.
  const a = fixture('tzDotLeader', { right }, o), g = compile(current, a, modes.legacy), b = bounds(a);
  assert(duplicates(compile(current, a, modes.default)).length, 'tzDotLeader default-on');
  const dots = nodes(g, /tzDotLeader d\d/), label = nodes(g, /tzDotLeader num/)[0];
  const w = a.composition.width, gap = 14 + Math.min(b.w, b.h) * 0.06, dir = right ? 1 : -1;
  const xa = right ? b.x1 + gap : b.x0 - gap;
  const inset = 54 + 20 * 2 * 0.7 + 16 * 0.7, span = Math.abs((right ? w - inset : inset) - xa);
  const pitch = Math.max(12.8, span / 36), count = Math.min(36, Math.floor(span / pitch));
  assert.equal(label.attrs.horizontalAlignment, right ? 2 : 0);
  near(label.attrs.letterSpacing, 1.6);
  assert(g.layers.indexOf(label) > g.layers.indexOf(dots.at(-1)));
  eachFrame(a, (f, t, out) => {
    const last = Math.floor(count * cubic((t - 0.1) / 0.8));
    let i = 0;
    for (const n of dots) {
      assert.equal(n.commands.length % 5, 0);
      for (let j = 0; j < n.commands.length; j += 5, i++) {
        near(n.commands[j][1], xa + dir * pitch * i - 1.3 - w / 2);
        near(alpha(n, f), i <= last ? 0.8 * out : 0);
      }
    }
    assert(i >= last + 1);
    assert.equal(dots.reduce((sum, n) => sum + (alpha(n, f) ? n.commands.length / 5 : 0), 0), last + 1);
    near(alpha(label, f), cubic((t - 0.75) / 0.3) * out);
  });
}
function uroko(o, right, low) {
  const a = fixture('wzUroko', { right, low, n: 3 }, o), [, g, exp] = graphs(a), b = bounds(a); // g = legacy triangles, exp = native
  const { height: h, width: w, fps } = a.composition, th = 42 * 0.82;
  const count = Math.min(20, Math.floor(Math.max(210, b.w) / 42)), start = Math.min(0.3, 3 / fps);
  let total = 0;
  for (let row = 0; row < 3; row++) {
    const n = count - row % 2, y = low ? b.y1 + 24 + (row + 1) * th : b.y0 - 24 - row * th;
    const triangles = nodes(g, new RegExp('wzUroko ' + row + '_'));
    assert.equal(triangles.length, n);
    total += n;
    const dup = nodes(exp, new RegExp('wzUroko row ' + row))[0];
    assert.equal(!!dup, n >= 5);
    if (dup) {
      const stagger = source(exp, dup, 'shapeTimeOffset');
      near(stagger.attrs[right ? 'minimum' : 'maximum'], (n - 1) * 0.022 * fps);
      vec(dup.attrs.position, [b.cx - w / 2, h / 2 - y + th / 3]);
    }
    triangles.forEach((tri, i) => {
      const idx = right ? n - 1 - i : i;
      vec(tri.attrs.position, [b.cx - w / 2 + (i - (n - 1) / 2) * 42, h / 2 - y + th / 3]);
      assert.equal(tri.attrs['material.materialColor'], triangles[0].attrs['material.materialColor']);
      eachFrame(a, (f, t, out) => {
        const z = clamp((t - start - (idx * 0.022 + row * 0.1)) / 0.3) - 1;
        const e = (1 + 2.6 * z ** 3 + 1.6 * z ** 2) * out;
        const s = e <= 0.01 ? 0.01 : e;
        vec(scale(tri, f), [s, s]);
        near(alpha(tri, f), e <= 0.01 ? 0 : out * (0.62 + 0.38 * Math.sin(t * 3.3 - idx * 0.5 - row)));
        if (dup) near(alpha(dup, f), out);
      });
    });
  }
  assert.equal(nodes(g, /wzUroko/).length, total);
}
for (const o of times) {
  dots(o);
  for (const right of flags) {
    stripes(o, right);
    leader(o, right);
    for (const low of flags) uroko(o, right, low);
  }
}

function rollback() {
  const { s } = current, empty = compile(current, fixture(), {});
  s.JZNative.register('decor', 'failForTest', { scope: 'cut', source: 'test', build(c) {
    const id = s.JZComponents.shape(c.graph, c.cut, 'temporary', c.parent, s.JZGraph.rect(0, 0, 1, 1), c.sc.fg);
    c.graph.byId[id].attrs.hidden = true;
    s.JZComponents.duplicator(c.graph, c.cut, 'temporary copy', c.parent, id, 'linearDistribution', { 'generator.count': 2 });
    throw Error('intentional test failure');
  } });
  const a = fixture('failForTest'), saved = json(a), { graph, report } = s.JZCavalry.compile(a, {});
  assert.equal(json(a), saved);
  assert.equal(report.errors.length, 1);
  assert.equal(report.errors[0].message, 'intentional test failure');
  for (const k of ['layers', 'byId', 'edges']) assert.equal(json(graph[k]), json(empty[k]), 'truncate ' + k);
}
rollback();

const summary = { batch: 'C', recipes: current.entries.length, modes: Object.keys(modes), ...stats,
  errors: 0, danglingEdges: 0, inputMutation: false, rollback: 'passed', verificationState: state };
if (audit) {
  assert.equal(json(before.empty), json(after.empty));
  summary.files = files;
  summary.head = head;
  summary.emptyBaseline = after.empty;
  summary.recipes = current.entries.map(entry => {
    const b = before.rows[entry.key], a = after.rows[entry.key];
    return { ...entry, baselineDefault: b.default, baselineLegacy: b.legacy,
      afterDefault: a.default, afterLegacy: a.legacy, afterExperimental: a.experimental, verificationState: state };
  });
}
console.log(json(summary));
