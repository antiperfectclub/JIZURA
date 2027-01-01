'use strict';

/* Full-bundle decor audit across all 261 registered decor recipes.
 * Loads the actual built bundle (CLI arg, default dist/JIZURA_Cavalry.js) and compares
 * against both 82612056639a91387beaefe094b3c02cba280664 (pre-wave baseline bundle) and
 * 88db9ea7ae1e60bbe0c5486fe111fd3905cc73be (53 native duplicator conversions).
 *
 * Host/render caveat: Cavalry is not installed here, so every check is
 * graph-verified / host-unverified / render-unverified (mock font metrics). */

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const bundleArg = process.argv.slice(2).find(arg => !arg.startsWith('--')) || 'dist/JIZURA_Cavalry.js';
const bundlePath = path.resolve(root, bundleArg);
const reportPath = '/Users/mrsmaveric/Library/Application Support/orca/agy-sessions/43b092c2b0f382bb84c07ddece3e57ac/brain/0dd8c956-8c20-410a-9fe8-6364e8803cc7/scratch/final_verification_report.json';

const BASE_826 = '82612056639a91387beaefe094b3c02cba280664';
const MID_88D = '88db9ea7ae1e60bbe0c5486fe111fd3905cc73be';
const VS = 'graph-verified / host-unverified / render-unverified';

const TARGET_PACKS = [
  'packs/p_decor_base.js',
  'packs/p_decor_core1.js',
  'packs/p_decor_core2.js',
  'packs/p_decor_themes.js',
  'packs/p_decor_x2_xl.js',
  'packs/p_decor_x2_xm.js',
  'packs/p_decor_x2_xn.js',
  'packs/p_requested_decor.js'
];
const EXPECTED_PACK_COUNTS = {
  'packs/p_decor_base.js': 15,
  'packs/p_decor_core1.js': 42,
  'packs/p_decor_core2.js': 55,
  'packs/p_decor_themes.js': 54,
  'packs/p_decor_x2_xl.js': 29,
  'packs/p_decor_x2_xm.js': 30,
  'packs/p_decor_x2_xn.js': 30,
  'packs/p_requested_decor.js': 3,
  'packs/p_00_registry.js': 1,
  'packs/p_graphics.js': 2
};
const MODES = {
  default: {},
  legacy: { hostProfile: { duplicator: false, subMesh: false } },
  experimental: { hostProfile: { experimentalDecor: true } }
};
const HELPER_TYPES = new Set([
  'stagger', 'oscillator', 'noise', 'random', 'falloff', 'connectShape', 'colorArray', 'subMesh'
]);
const CONVERTED_53 = [
  // core1 (10)
  'progressRing', 'timecodeBar', 'rulerEdge', 'concentricSquares', 'lineBurst',
  'plusGrid', 'guides', 'checkerStrip', 'rainStreaks', 'snow',
  // core2 (15)
  'seigaiha', 'hanabi', 'sensu', 'namiGashira', 'hexGrid', 'spectrumRing', 'spinner',
  'headingTape', 'swatches', 'ruledLines', 'starField', 'moonPhases', 'sunRays',
  'polkaPatch', 'tally',
  // xl (5)
  'xlHopCorners', 'xlCaliper', 'xlProtractor', 'xlAngleMark', 'xlCutLine',
  // themes (10)
  'hrDrips', 'hzFootprints', 'hzCobweb', 'hzFilmDirt', 'knSpeedTrail', 'knWordTicks',
  'kzImpactTicks', 'kzBounceDot', 'kzChevronRun', 'tzDotLeader',
  // xm (10)
  'xmSettle', 'xmSwarm', 'xmPendulum', 'xmFountain', 'xmDominoes', 'xmConveyor',
  'xmStairs', 'xmScatter', 'xmBeatSteps', 'xmWhirl',
  // xn (3)
  'xnLevelMeter', 'xnStars', 'xnKeycaps'
];

function makeSandbox() {
  return vm.createContext({
    console: { log() {}, warn() {}, error() {} },
    cavalry: {
      fontExists() { return true; },
      measureText(text, family, style, size) {
        return {
          width: Array.from(String(text)).length * size * 0.62,
          height: size, x: 0, y: 0, centreX: 0, centreY: 0
        };
      }
    }
  });
}

function loadBundleSource(source, label) {
  const sandbox = makeSandbox();
  vm.runInContext(source, sandbox, { filename: label, timeout: 30000 });
  return sandbox;
}

function loadRefModules(ref, moduleOrder) {
  const sandbox = makeSandbox();
  const owners = new Map();
  let activeFile = null;
  for (const mod of moduleOrder) {
    activeFile = mod;
    const src = execFileSync('git', ['show', `${ref}:cavalry/${mod}`], {
      cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
    });
    vm.runInContext(src, sandbox, { filename: `${ref}:cavalry/${mod}`, timeout: 20000 });
    if (mod === 'native/00_registry.js') {
      const origReg = sandbox.JZNative.register;
      sandbox.JZNative.register = (group, key, def) => {
        if (group === 'decor') owners.set(key, [...(owners.get(key) || []), activeFile]);
        return origReg(group, key, def);
      };
    }
  }
  return { sandbox, owners };
}

function loadCurrentOwnership(moduleOrder) {
  const sandbox = makeSandbox();
  const owners = new Map();
  let activeFile = null;
  for (const mod of moduleOrder) {
    activeFile = mod;
    const src = fs.readFileSync(path.join(root, 'cavalry', mod), 'utf8');
    vm.runInContext(src, sandbox, { filename: `cavalry/${mod}`, timeout: 20000 });
    if (mod === 'native/00_registry.js') {
      const origReg = sandbox.JZNative.register;
      sandbox.JZNative.register = (group, key, def) => {
        if (group === 'decor') owners.set(key, [...(owners.get(key) || []), activeFile]);
        return origReg(group, key, def);
      };
    }
  }
  return owners;
}

function soloAssembly(name, opts) {
  opts = opts || {};
  const width = opts.width || 1920;
  const height = opts.height || 1080;
  const fps = opts.fps || 30;
  const duration = opts.duration || 4;
  const end = Math.round(fps * duration);
  const text = opts.text || '透明なまま';
  const params = Object.assign({ seed: 71 }, opts.params || {});
  if (name === 'romajiLine' && params.text === undefined) params.text = 'toumei na mama';
  return {
    format: 'jizura.cavalry.assembly',
    version: 3,
    title: 'Decor full-bundle audit',
    composition: { width, height, fps, frameCount: end },
    style: {
      schemes: [{
        bg: '#101010', fg: '#ffffff', sub: '#999999', dim: '#444444',
        ink: '#eeeeee', accent: '#ff5577', accent2: '#55ccff',
        ghostA: '#e4007f', ghostB: '#00a0e9'
      }],
      fx: { motion: 0.7, decor: 0.65 }
    },
    cuts: [{
      id: 'cut-0', start: 0, end, origin: 0, sourceEnd: end,
      inFrames: 8, outFrames: 10, background: null,
      source: { layout: 'graphics', seed: 71, romaji: 'toumei na mama', text, lineText: text },
      layoutInstruction: { name: 'graphics', params: {} },
      graphics: [],
      nodes: [{
        id: 'text-0', kind: 'text', text,
        font: { key: 'test', family: 'Mock Multilingual', style: 'Regular' },
        x: width / 2, y: height / 2, size: 64, sx: 1, rotation: 0, delayFrames: 0,
        track: 0.04, lead: 1.35, align: 'center', color: '#ffffff',
        vertical: !!opts.vertical
      }],
      presets: {
        enter: { name: 'cut' }, hold: { name: 'still' }, exit: { name: 'cut' },
        decor: name ? [{ name, params }] : []
      }
    }],
    events: []
  };
}

function compositeAssembly(width, height, fps) {
  const cutLen = Math.round(fps * 2.5);
  const specs = [
    { lyric: '새벽의 색을 기억하고 있어', originOff: 0, decor: [{ name: 'stripes', params: { seed: 11 } }, { name: 'reticle', params: { seed: 12 } }] },
    { lyric: '透明なまま夜を越える', originOff: 4, decor: [{ name: 'dots', params: { seed: 21 } }, { name: 'plusGrid', params: { seed: 22 } }] },
    { lyric: 'Hold the horizon steady', originOff: -3, decor: [{ name: 'seigaiha', params: { seed: 31 } }, { name: 'punchHoles', params: { seed: 32 } }] },
    { lyric: '빛이 닿는 모서리', originOff: 6, decor: [{ name: 'xlLadder', params: { seed: 41 } }, { name: 'xlDoubleRule', params: { v: 2, seed: 42 } }] },
    { lyric: '風を切って走る', originOff: 0, decor: [{ name: 'hrDrips', params: { seed: 51 } }, { name: 'wzUroko', params: { seed: 52 } }] },
    { lyric: 'Keep every beat aligned', originOff: 5, decor: [{ name: 'tzDotLeader', params: { seed: 61 } }, { name: 'xmBeatSteps', params: { seed: 62 } }] },
    { lyric: '마지막 페이지의 기록', originOff: -2, decor: [{ name: 'xmFuse', params: { seed: 71 } }, { name: 'xnLevelMeter', params: { seed: 72 } }] },
    { lyric: '星の座標をなぞる', originOff: 3, decor: [{ name: 'xnKeycaps', params: { seed: 81 } }, { name: 'toggleSwitch', params: { seed: 82 } }] }
  ];
  const cuts = specs.map((sp, i) => {
    const start = i * cutLen;
    const end = start + cutLen;
    const origin = Math.max(0, start - Math.abs(sp.originOff));
    return {
      id: `cut-${i}`, start, end, origin, sourceEnd: end,
      inFrames: Math.round(fps * 0.25), outFrames: Math.round(fps * 0.3),
      background: null,
      source: { layout: 'graphics', seed: 100 + i, romaji: 'toumei na mama', text: sp.lyric, lineText: sp.lyric },
      layoutInstruction: { name: 'graphics', params: {} },
      graphics: [],
      nodes: [{
        id: `lyric-${i}`, kind: 'text', text: sp.lyric,
        font: { key: 'body', family: 'Mock Multilingual', style: 'Regular' },
        x: width / 2, y: height / 2, size: width > height ? 68 : 54, sx: 1, rotation: 0,
        delayFrames: i % 2 === 0 ? 0 : 4, track: 0.04, lead: 1.35, align: 'center', color: '#ffffff'
      }],
      presets: {
        enter: { name: 'cut' }, hold: { name: 'still' }, exit: { name: 'cut' },
        decor: sp.decor
      }
    };
  });
  return {
    format: 'jizura.cavalry.assembly',
    version: 3,
    title: `Synthetic Multi-Cut Composite ${width}x${height}@${fps}`,
    composition: { width, height, fps, frameCount: specs.length * cutLen },
    style: {
      schemes: [{
        bg: '#101010', fg: '#ffffff', sub: '#999999', dim: '#444444',
        ink: '#eeeeee', accent: '#ff5577', accent2: '#55ccff',
        ghostA: '#e4007f', ghostB: '#00a0e9'
      }],
      fx: { motion: 0.7, decor: 0.65 }
    },
    cuts,
    events: []
  };
}

function measure(result, empty) {
  const g = result.graph;
  let keys = 0;
  let pathCommands = 0;
  let duplicators = 0;
  let helpers = 0;
  let textShape = 0;
  let pathCount = 0;
  for (const n of g.layers) {
    if (n.type === 'textShape') textShape++;
    else if (n.type === 'path') {
      pathCount++;
      pathCommands += Array.isArray(n.commands) ? n.commands.length : 0;
    } else if (n.type === 'duplicator') duplicators++;
    else if (HELPER_TYPES.has(n.type)) helpers++;
    for (const attr of Object.keys(n.keys)) keys += Object.keys(n.keys[attr]).length;
  }
  const total = {
    createdLayers: g.layers.length,
    hostCreatedLayers: null,
    textShape,
    path: pathCount,
    duplicators,
    helpers,
    edges: g.edges.length,
    keys,
    pathCommands,
    errors: result.report.errors.length
  };
  if (!empty) return total;
  return {
    layers: total.createdLayers - empty.createdLayers,
    textShape: total.textShape - empty.textShape,
    path: total.path - empty.path,
    duplicators: total.duplicators - empty.duplicators,
    helpers: total.helpers - empty.helpers,
    edges: total.edges - empty.edges,
    keys: total.keys - empty.keys,
    pathCommands: total.pathCommands - empty.pathCommands,
    errors: total.errors - empty.errors
  };
}

function compileChecked(sandbox, input, options, label, intermediateNoteList, checkLeafHidden = true) {
  const before = JSON.stringify(input);
  const res = sandbox.JZCavalry.compile(input, options);
  assert.equal(JSON.stringify(input), before, `${label}: compile mutated input JSON`);
  res.graph.validate();
  assert.equal(res.report.errors.length, 0, `${label}: report.errors non-empty: ${JSON.stringify(res.report.errors)}`);
  const missingKeys = Object.keys(res.report.missingRecipes || {});
  assert.equal(missingKeys.length, 0, `${label}: missingRecipes non-empty: ${missingKeys.join(', ')}`);
  const g = res.graph;
  for (const e of g.edges) {
    assert(g.byId[e.from] && g.byId[e.to], `${label}: dangling edge ${e.from}->${e.to}`);
  }
  for (const n of g.layers) {
    if (n.parent !== null) assert(g.byId[n.parent], `${label}: dangling parent ${n.parent} on ${n.name}`);
  }
  // Check leaf source shapes wired into duplicators are hidden; record intermediate rows duplicators.
  for (const dup of g.layers.filter(n => n.type === 'duplicator')) {
    const inputs = g.edges.filter(e => e.to === dup.id && e.input === 'shapes');
    assert(inputs.length > 0, `${label}: duplicator ${dup.name} has no shape source`);
    const stack = inputs.map(e => e.from);
    const seen = new Set();
    let leafCount = 0;
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      const src = g.byId[id];
      if (src.type === 'duplicator') {
        if (src.attrs.hidden !== true && intermediateNoteList) {
          intermediateNoteList.push({ label, dup: dup.name, intermediate: src.name });
        }
        const sub = g.edges.filter(e => e.to === src.id && e.input === 'shapes');
        assert(sub.length > 0, `${label}: intermediate duplicator ${src.name} has no shape source`);
        for (const e of sub) stack.push(e.from);
      } else {
        leafCount++;
        if (checkLeafHidden) {
          assert.equal(src.attrs.hidden, true, `${label}: leaf source ${src.name} wired to ${dup.name} must be hidden`);
        }
      }
    }
    assert(leafCount > 0, `${label}: duplicator ${dup.name} has zero leaf sources`);
  }
  return res;
}

function rollbackTest(sandbox) {
  const key = '__auditRollbackTest';
  sandbox.JZNative.register('decor', key, {
    source: 'audit-rollback',
    scope: 'cut',
    build(c) {
      const p = c.graph.add('null', 'rollback parent', c.parent, c.cut.start, c.cut.end, {});
      const ch = c.graph.add('null', 'rollback child', p, c.cut.start, c.cut.end, {});
      c.graph.connect(p, 'id', ch, 'shapes');
      throw new Error('intentional audit rollback');
    }
  });
  const cleanA = soloAssembly('reticle');
  const clean = sandbox.JZCavalry.compile(cleanA, {});
  const dirtyA = soloAssembly('reticle');
  dirtyA.cuts[0].presets.decor.push({ name: key, params: {} });
  dirtyA.cuts[0].presets.decor.push({ name: 'stripes', params: {} });
  const expectedA = soloAssembly('reticle');
  expectedA.cuts[0].presets.decor.push({ name: 'stripes', params: {} });
  const expected = sandbox.JZCavalry.compile(expectedA, {});
  const failed = sandbox.JZCavalry.compile(dirtyA, {});
  assert(failed.report.errors.some(e => e.kind === 'recipe' && e.label === `decor:${key}`), 'rollback error recorded');
  assert.deepEqual(Array.from(failed.graph.layers, n => n.name), Array.from(expected.graph.layers, n => n.name), 'rollback cleaned layers');
  assert.equal(Object.keys(failed.graph.byId).length, Object.keys(expected.graph.byId).length, 'rollback cleaned byId');
  const edgeSig = g => g.edges.map(e => `${g.byId[e.from].name}.${e.output}->${g.byId[e.to].name}.${e.input}`);
  assert.deepEqual(edgeSig(failed.graph), edgeSig(expected.graph), 'rollback cleaned edges');
  assert.equal(failed.report.built['decor:stripes'], 1, 'dispatch continues after rollback');
  assert(clean.report.errors.length === 0);
  return true;
}

// 1. Load rebuilt bundle + 8261205 baseline (bundle if tracked, else modules in moduleOrder) + 88db9ea modules.
const bundleSource = fs.readFileSync(bundlePath, 'utf8');
const afterBundle = loadBundleSource(bundleSource, bundlePath);
const moduleOrder = Array.from(afterBundle.JZCavalryBuild.moduleOrder);
let base826Bundle;
let base826SourceKind = 'bundle';
try {
  const base826Source = execFileSync('git', ['show', `${BASE_826}:dist/JIZURA_Cavalry.js`], {
    cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe']
  });
  base826Bundle = loadBundleSource(base826Source, `${BASE_826}:dist/JIZURA_Cavalry.js`);
} catch (_) {
  base826SourceKind = 'modules';
  base826Bundle = loadRefModules(BASE_826, moduleOrder).sandbox;
}
const { sandbox: mid88dBundle } = loadRefModules(MID_88D, moduleOrder);

let assertionsPassed = 0;

// 2. Metadata & ownership checks.
const relevantOrder = moduleOrder.filter(m =>
  TARGET_PACKS.includes(m) || m === 'packs/p_00_registry.js' || m === 'packs/p_graphics.js');
const owners = loadCurrentOwnership(moduleOrder);
assert.equal(owners.size, 261, 'must register exactly 261 unique decor recipes');
assertionsPassed++;
const manifestDecor = Object.keys(afterBundle.JZNative.manifest().decor).sort();
assert.equal(manifestDecor.length, 261, 'bundle manifest must contain 261 decor recipes');
assertionsPassed++;
for (const [k, list] of owners.entries()) {
  assert.equal(list.length, 1, `duplicate decor registration for ${k}: ${list.join(', ')}`);
}
assertionsPassed++;
const perPackActual = {};
for (const list of owners.values()) {
  perPackActual[list[0]] = (perPackActual[list[0]] || 0) + 1;
}
assert.deepEqual(perPackActual, EXPECTED_PACK_COUNTS, 'per-pack decor recipe counts mismatch');
assertionsPassed++;
const xlLadderOwner = owners.get('xlLadder');
assert.deepEqual(xlLadderOwner, ['packs/p_requested_decor.js'], 'xlLadder must be owned exclusively by p_requested_decor.js');
assertionsPassed++;
const xlSource = fs.readFileSync(path.join(root, 'cavalry/packs/p_decor_x2_xl.js'), 'utf8');
assert(!xlSource.includes("reg('xlLadder'"), 'p_decor_x2_xl.js must not register xlLadder');
assertionsPassed++;

// 3. Per-mode emptyBaseline across all 3 runtimes.
const emptyBaseline = { baseline8261205: {}, baseline88db9ea: {}, afterBundle: {} };
for (const [mode, opts] of Object.entries(MODES)) {
  const emptyA = soloAssembly(null);
  emptyBaseline.baseline8261205[mode] = measure(base826Bundle.JZCavalry.compile(emptyA, opts));
  emptyBaseline.baseline88db9ea[mode] = measure(mid88dBundle.JZCavalry.compile(emptyA, opts));
  emptyBaseline.afterBundle[mode] = measure(afterBundle.JZCavalry.compile(emptyA, opts));
}
assertionsPassed += 3;

// 4. Solo compilation of ALL 261 decor recipes across all 3 modes.
const intermediateNotes = [];
const all261Records = [];
const changedRecipesVs826 = [];
const changedRecipesVs88d = [];
const converted53Records = [];
const converted53Set = new Set(CONVERTED_53);

for (const key of manifestDecor) {
  const owner = owners.get(key)[0];
  const rec = { key, owner, converted53: converted53Set.has(key), baseline826: {}, baseline88d: {}, after: {} };
  for (const [mode, opts] of Object.entries(MODES)) {
    const a = soloAssembly(key);
    const resAfter = compileChecked(afterBundle, a, opts, `after:${key}:${mode}`, intermediateNotes);
    assert(resAfter.report.built[`decor:${key}`] === 1, `after:${key}:${mode} was unexpectedly skipped`);
    const mAfter = measure(resAfter, emptyBaseline.afterBundle[mode]);
    rec.after[mode] = mAfter;

    const res826 = base826Bundle.JZCavalry.compile(a, opts);
    assert.equal(res826.report.errors.length, 0, `826:${key}:${mode} errors`);
    rec.baseline826[mode] = measure(res826, emptyBaseline.baseline8261205[mode]);

    const res88d = mid88dBundle.JZCavalry.compile(a, opts);
    assert.equal(res88d.report.errors.length, 0, `88d:${key}:${mode} errors`);
    rec.baseline88d[mode] = measure(res88d, emptyBaseline.baseline88db9ea[mode]);

    assertionsPassed++;
  }
  const diff826 = {};
  const diff88d = {};
  for (const mode of Object.keys(MODES)) {
    const fields = ['layers', 'path', 'duplicators', 'helpers', 'edges', 'keys', 'pathCommands'];
    const d1 = {};
    const d2 = {};
    for (const f of fields) {
      if (rec.after[mode][f] !== rec.baseline826[mode][f]) d1[f] = rec.after[mode][f] - rec.baseline826[mode][f];
      if (rec.after[mode][f] !== rec.baseline88d[mode][f]) d2[f] = rec.after[mode][f] - rec.baseline88d[mode][f];
    }
    if (Object.keys(d1).length) diff826[mode] = d1;
    if (Object.keys(d2).length) diff88d[mode] = d2;
  }
  all261Records.push(rec);
  if (Object.keys(diff826).length) changedRecipesVs826.push({ key, owner, delta: diff826, after: rec.after, baseline826: rec.baseline826 });
  if (Object.keys(diff88d).length) changedRecipesVs88d.push({ key, owner, delta: diff88d, after: rec.after, baseline88d: rec.baseline88d });
  if (converted53Set.has(key)) converted53Records.push(rec);
}

// Verify intentional vertical skip on tyGlyphBody (no crash, no errors).
{
  const vertA = soloAssembly('tyGlyphBody', { vertical: true });
  const vertRes = compileChecked(afterBundle, vertA, MODES.experimental, 'after:tyGlyphBody:vertical', intermediateNotes);
  assert.equal(vertRes.report.errors.length, 0);
  assertionsPassed++;
}

// 5. Synthetic multi-cut composites (16:9 1920x1080@24fps and 9:16 1080x1920@30fps).
function runComposite(width, height, fps) {
  const input = compositeAssembly(width, height, fps);
  const out = { synthetic: true, width, height, fps, cuts: input.cuts.length, baseline8261205: {}, baseline88db9ea: {}, afterBundle: {} };
  for (const [mode, opts] of Object.entries(MODES)) {
    const r826 = compileChecked(base826Bundle, input, opts, `826:comp${width}x${height}:${mode}`, null, false);
    const r88d = compileChecked(mid88dBundle, input, opts, `88d:comp${width}x${height}:${mode}`, null, false);
    const rAfter = compileChecked(afterBundle, input, opts, `after:comp${width}x${height}:${mode}`, null, true);
    out.baseline8261205[mode] = measure(r826);
    out.baseline88db9ea[mode] = measure(r88d);
    out.afterBundle[mode] = measure(rAfter);
    assertionsPassed += 3;
  }
  return out;
}
const composite16x9 = runComposite(1920, 1080, 24);
const composite9x16 = runComposite(1080, 1920, 30);

// 6. Rollback cleanup test on a fresh bundle instance.
const rollbackPassed = rollbackTest(loadBundleSource(bundleSource, bundlePath));
assertionsPassed++;

// 7. Summarize all 261 recipes.
const all261Summary = {
  total: all261Records.length,
  modeTotals: {}
};
for (const mode of Object.keys(MODES)) {
  const sum = (src, field) => all261Records.reduce((acc, r) => acc + r[src][mode][field], 0);
  all261Summary.modeTotals[mode] = {
    baseline826: { layers: sum('baseline826', 'layers'), path: sum('baseline826', 'path'), duplicators: sum('baseline826', 'duplicators'), helpers: sum('baseline826', 'helpers'), edges: sum('baseline826', 'edges'), keys: sum('baseline826', 'keys') },
    baseline88d: { layers: sum('baseline88d', 'layers'), path: sum('baseline88d', 'path'), duplicators: sum('baseline88d', 'duplicators'), helpers: sum('baseline88d', 'helpers'), edges: sum('baseline88d', 'edges'), keys: sum('baseline88d', 'keys') },
    after: { layers: sum('after', 'layers'), path: sum('after', 'path'), duplicators: sum('after', 'duplicators'), helpers: sum('after', 'helpers'), edges: sum('after', 'edges'), keys: sum('after', 'keys') }
  };
}

const currentHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const branch = execFileSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' }).trim();

// Deduplicate intermediate duplicator notes.
const uniqueIntermediate = [];
const seenInt = new Set();
for (const n of intermediateNotes) {
  const k = `${n.label}|${n.dup}|${n.intermediate}`;
  if (!seenInt.has(k)) { seenInt.add(k); uniqueIntermediate.push(n); }
}

const report = {
  baseHead: BASE_826,
  base826SourceKind,
  intermediateHead: MID_88D,
  currentHead,
  branch,
  bundlePath: path.relative(root, bundlePath),
  buildId: afterBundle.JZCavalryBuild.buildId,
  moduleOrder,
  relevantModuleOrder: relevantOrder,
  perPackCounts: perPackActual,
  verificationState: VS,
  hostVerified: false,
  renderVerified: false,
  xlLadderOwner: xlLadderOwner[0],
  emptyBaseline,
  composite16x9,
  composite9x16,
  changedRecipesCountVs826: changedRecipesVs826.length,
  changedRecipesCountVs88d: changedRecipesVs88d.length,
  changedRecipesVs826,
  changedRecipesVs88d,
  converted53Count: converted53Records.length,
  converted53Recipes: converted53Records,
  unhiddenIntermediateDuplicators: uniqueIntermediate,
  all261: all261Summary,
  assertionsPassed,
  errors: 0,
  rollbackPassed
};

fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');

const summary = {
  passed: true,
  bundle: path.relative(root, bundlePath),
  buildId: afterBundle.JZCavalryBuild.buildId,
  recipes: 261,
  xlLadderOwner: xlLadderOwner[0],
  changedVs826: changedRecipesVs826.length,
  changedVs88d: changedRecipesVs88d.length,
  converted53: converted53Records.length,
  unhiddenIntermediateDuplicators: uniqueIntermediate.length,
  comp16x9DefaultLayers: {
    base826: composite16x9.baseline8261205.default.createdLayers,
    mid88d: composite16x9.baseline88db9ea.default.createdLayers,
    after: composite16x9.afterBundle.default.createdLayers
  },
  comp9x16DefaultLayers: {
    base826: composite9x16.baseline8261205.default.createdLayers,
    mid88d: composite9x16.baseline88db9ea.default.createdLayers,
    after: composite9x16.afterBundle.default.createdLayers
  },
  assertionsPassed,
  errors: 0,
  rollbackPassed,
  hostVerified: false,
  renderVerified: false,
  verificationState: VS,
  reportPath
};
process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
