'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const root = process.cwd();
const auditPath = '/Users/mrsmaveric/Library/Application Support/orca/agy-sessions/43b092c2b0f382bb84c07ddece3e57ac/brain/0dd8c956-8c20-410a-9fe8-6364e8803cc7/scratch/audit_batch_a.json';
const coreFile = path.join(root, 'cavalry/packs/p_decor_core1.js');

function makeSandbox() {
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    cavalry: {
      fontExists() { return true; },
      measureText(text, family, style, size) {
        return { width: Array.from(String(text)).length * size * 0.62, height: size };
      },
      Path: class MockPath {
        constructor() { this.used = 0; }
        moveTo() { this.used++; } lineTo() { this.used++; } quadTo() { this.used++; } cubicTo() { this.used++; }
        close() {} append() {} empty() { return this.used === 0; }
      }
    }
  };
  vm.createContext(sandbox);
  const natives = fs.readdirSync(path.join(root, 'cavalry/native'))
    .filter(name => name.endsWith('.js') && name !== '30_assembly.js' && name !== 'browser_adapter.js')
    .sort();
  natives.forEach(name => vm.runInContext(fs.readFileSync(path.join(root, 'cavalry/native', name), 'utf8'), sandbox, { filename: name }));
  fs.readdirSync(path.join(root, 'cavalry/packs'))
    .filter(name => /^p_.*\.js$/.test(name))
    .sort()
    .filter(name => name !== 'p_decor_core1.js')
    .forEach(name => vm.runInContext(fs.readFileSync(path.join(root, 'cavalry/packs', name), 'utf8'), sandbox, { filename: name }));
  vm.runInContext(fs.readFileSync(path.join(root, 'cavalry/native/30_assembly.js'), 'utf8'), sandbox, { filename: '30_assembly.js' });
  return sandbox;
}

function loadCore(sandbox, source) {
  vm.runInContext(source, sandbox, { filename: 'p_decor_core1.js', timeout: 20000 });
}

function assembly(name, params, width, height, fps, origin, count, mode, lyric, vertical) {
  const start = 0, end = fps * 4;
  return {
    format: 'jizura.cavalry.assembly', version: 2, title: 'Batch A regression',
    composition: { width, height, fps, frameCount: end },
    style: {
      schemes: [{
        bg: mode === 'dark' ? '#101010' : '#f5f5f0',
        fg: mode === 'dark' ? '#ffffff' : '#111111',
        sub: mode === 'dark' ? '#aaaaaa' : '#555555',
        dim: mode === 'dark' ? '#666666' : '#bbbbbb',
        ink: mode === 'dark' ? '#eeeeee' : '#222222',
        accent: '#ff5577', accent2: '#55ccff'
      }],
      fx: { motion: 0.7 }
    },
    cuts: [{
      id: 'batch-a-cut', start, end, origin: origin, sourceEnd: end,
      inFrames: 12, outFrames: 12, background: null,
      source: { layout: 'graphics', seed: 71 },
      layoutInstruction: { name: 'graphics', params: {} }, graphics: [],
      nodes: [{
        id: 'batch-a-text', kind: 'text', text: lyric, font: { key: 'test', family: 'Mock', style: 'Regular' },
        x: width / 2, y: height / 2, size: 32, sx: 1, rotation: 0, delayFrames: 0,
        track: 0, lead: 1.3, align: 'center', color: mode === 'dark' ? '#ffffff' : '#111111',
        vertical: !!vertical
      }],
      presets: {
        enter: { name: 'cut' }, hold: { name: 'still' }, exit: { name: 'cut' },
        decor: [{ name, params: Object.assign({ n: count, seed: 71 }, params || {}) }]
      }
    }],
    events: []
  };
}

function compileResult(sandbox, a, options) {
  const before = JSON.stringify(a);
  const result = sandbox.JZCavalry.compile(a, options);
  assert.strictEqual(JSON.stringify(a), before, 'compile must not mutate assembly JSON');
  result.graph.validate();
  assert.strictEqual(result.report.errors.length, 0, 'unexpected report errors');
  for (const edge of result.graph.edges) {
    assert(result.graph.byId[edge.from] && result.graph.byId[edge.to], 'dangling graph edge');
  }
  for (const layer of result.graph.layers) {
    if (layer.type === 'duplicator') assert.strictEqual(layer.attrs && layer.attrs.hidden, undefined,
      'duplicator nodes are hosts and must not be source shapes');
  }
  for (const layer of result.graph.layers) {
    if (/source|src$/i.test(layer.name) && layer.attrs && Object.prototype.hasOwnProperty.call(layer.attrs, 'hidden')) {
      assert.strictEqual(layer.attrs.hidden, true, 'duplicator source must be hidden');
    }
  }
  return result;
}

function metrics(result) {
  const g = result.graph;
  let keys = 0, pathCommands = 0;
  g.layers.forEach(n => {
    Object.keys(n.keys).forEach(attr => { keys += Object.keys(n.keys[attr]).length; });
    if (n.type === 'path') pathCommands += Array.isArray(n.commands) ? n.commands.length : 0;
  });
  return {
    layers: g.layers.length,
    textShape: g.layers.filter(n => n.type === 'textShape').length,
    path: g.layers.filter(n => n.type === 'path').length,
    duplicators: g.layers.filter(n => n.type === 'duplicator').length,
    helpers: g.layers.filter(n => ['stagger', 'oscillator', 'noise', 'random', 'falloff', 'connectShape', 'colorArray', 'subMesh'].includes(n.type)).length,
    edges: g.edges.length,
    keys,
    pathCommands,
    errors: result.report.errors.length
  };
}

function delta(m, empty) {
  const out = {};
  Object.keys(m).forEach(k => { out[k] = m[k] - empty[k]; });
  return out;
}

function snapshot(g, frames) {
  return frames.map(f => g.layers.map(n => {
    const attrs = {};
    ['position.x', 'position.y', 'rotation', 'scale.x', 'scale.y', 'alpha', 'material.materialColor'].forEach(attr => {
      const track = n.keys[attr];
      if (track) {
        const candidates = Object.keys(track).map(Number).filter(k => k <= f).sort((a, b) => b - a);
        attrs[attr] = candidates.length ? track[candidates[0]].value : n.attrs[attr];
      } else attrs[attr] = n.attrs[attr];
    });
    return { id: n.id, name: n.name, parent: n.parent, hidden: !!n.attrs.hidden,
      visible: n.start <= f && f < n.end, attrs };
  }));
}

const names = [];
const sourceLines = fs.readFileSync(coreFile, 'utf8').split('\n');
sourceLines.forEach((line, i) => {
  const match = /^reg\('([^']+)'/m.exec(line);
  if (match) names.push({ key: match[1], line: i + 1 });
});
assert.strictEqual(names.length, 42, 'Batch A must contain exactly 42 recipes');

const current = makeSandbox();
loadCore(current, fs.readFileSync(coreFile, 'utf8'));
const baseline = makeSandbox();
loadCore(baseline, execFileSync('git', ['show', '82612056639a91387beaefe094b3c02cba280664:cavalry/packs/p_decor_core1.js'], { cwd: root, encoding: 'utf8' }));

const emptyA = assembly(names[0].key, {}, 1920, 1080, 30, 0, 1, 'light', 'JIZURA', false);
emptyA.cuts[0].presets.decor = [];
const emptyBaseline = metrics(compileResult(current, emptyA, {}));

let checks = 0;
const fixtureModes = [
  { width: 1920, height: 1080, fps: 24, origin: 0, count: 1, palette: 'light', lyric: 'English', vertical: false, params: {} },
  { width: 1080, height: 1920, fps: 30, origin: 0, count: 7, palette: 'dark', lyric: '한국어 가사\n두 번째 줄', vertical: true, params: { right: true, low: true } },
  { width: 1920, height: 1080, fps: 60, origin: 0, count: 28, palette: 'light', lyric: '日本語の歌詞', vertical: false, params: { right: false, low: false } }
];

const recipes = [];
for (const item of names) {
  for (const mode of ['default', 'legacy', 'experimental']) {
    for (const fixture of fixtureModes) {
      const options = mode === 'legacy'
        ? { hostProfile: { duplicator: false, subMesh: false } }
        : mode === 'experimental'
          ? { hostProfile: { experimentalDecor: true } }
          : {};
      const a = assembly(item.key, fixture.params, fixture.width, fixture.height, fixture.fps,
        fixture.origin, fixture.count, fixture.palette, fixture.lyric, fixture.vertical);
      const before = JSON.stringify(a);
      const result = compileResult(current, a, options);
      assert.strictEqual(JSON.stringify(a), before);
      const frames = [0, 1, 6, 12, 30, fixture.fps * 2, fixture.fps * 3, fixture.fps * 4 - 1]
        .filter(f => f >= 0 && f < a.composition.frameCount);
      snapshot(result.graph, frames);
      for (const layer of result.graph.layers) {
        if (/source|src$/i.test(layer.name) && layer.attrs.hidden !== true &&
            result.graph.layers.some(n => n.type === 'duplicator' && n.parent === layer.parent)) {
          assert.fail(`duplicator source is not hidden: ${layer.name}`);
        }
      }
      checks++;
    }
  }

  const determinismA = assembly(item.key, { seed: 71, right: true }, 1920, 1080, 30, 0, 7, 'light', 'fixed seed', false);
  const determinismB = assembly(item.key, { seed: 71, right: true }, 1920, 1080, 30, 0, 7, 'light', 'fixed seed', false);
  const expA = compileResult(current, determinismA, { hostProfile: { experimentalDecor: true } });
  const expB = compileResult(current, determinismB, { hostProfile: { experimentalDecor: true } });
  assert.deepStrictEqual(
    snapshot(expA.graph, [0, 15, 60, 119]),
    snapshot(expB.graph, [0, 15, 60, 119]),
    `${item.key}: experimental fixed seed is not deterministic`
  );
  checks++;

  const baseA = assembly(item.key, {}, 1920, 1080, 30, 0, 1, 'light', 'English', false);
  const baseLegacy = assembly(item.key, { right: false, low: false }, 1920, 1080, 30, 0, 28, 'light', 'English', false);
  const baseResult = compileResult(baseline, baseA, {});
  const legacyResult = compileResult(baseline, baseLegacy, { hostProfile: { duplicator: false, subMesh: false } });
  const afterDefault = compileResult(current, baseA, {});
  const afterLegacy = compileResult(current, baseLegacy, { hostProfile: { duplicator: false, subMesh: false } });
  const afterExperimental = compileResult(current, baseA, { hostProfile: { experimentalDecor: true } });

  const experimentalNative = ['reticle', 'radar', 'confetti', 'petals', 'bokeh', 'risingParticles', 'twinkle'].includes(item.key);
  const verdict = item.key === 'reticle'
    ? '이미 충분히 압축'
    : experimentalNative
      ? '전환·그래프만 검증(기본 비활성)'
      : ['crosshair', 'rulerEdge'].includes(item.key)
        ? '기존 경로 유지(이유)'
        : '이미 충분히 압축';
  const replacement = item.key === 'reticle'
    ? 'One editable path merges four identical-paint, identical-parent arcs; exact flicker sampler is retained and no duplicator node is added.'
    : experimentalNative
      ? 'Keep legacy builder by default; enable the existing/new procedural native nodes only with experimentalDecor=true.'
      : 'Keep the existing standard editable path/text construction; no proven net-cost reduction in the graph.';

  recipes.push({
    key: item.key,
    file: 'cavalry/packs/p_decor_core1.js',
    line: item.line,
    registrations: 1,
    bundleOwner: 'p_decor_core1.js',
    category: experimentalNative ? 'C' : (/squares|Rects|strip|Grid|Patch|strip|ruler|dimension|guides|checker|rain|snow|bokeh|petals|confetti|particles/i.test(item.key) ? 'A' : 'B'),
    baselineDefault: delta(metrics(baseResult), emptyBaseline),
    baselineLegacy: delta(metrics(legacyResult), emptyBaseline),
    afterDefault: delta(metrics(afterDefault), emptyBaseline),
    afterLegacy: delta(metrics(afterLegacy), emptyBaseline),
    afterExperimental: delta(metrics(afterExperimental), emptyBaseline),
    verdict,
    replacementOrReason: replacement,
    verificationState: 'graph-verified / host-unverified / render-unverified'
  });
  checks++;
}

// Rollback check: a thrown decor build must truncate only nodes and edges added after dispatch.
const rollback = makeSandbox();
loadCore(rollback, fs.readFileSync(coreFile, 'utf8'));
const rollbackAssembly = assembly('reticle', {}, 1920, 1080, 30, 0, 1, 'light', 'rollback', false);
const cleanAssembly = assembly('reticle', {}, 1920, 1080, 30, 0, 1, 'light', 'rollback', false);
cleanAssembly.cuts[0].presets.decor = [];
const cleanResult = sandboxCompile(rollback, cleanAssembly);
assert.strictEqual(cleanResult.report.errors.length, 0);
const reticleDef = rollback.JZNative.get('decor', 'reticle');
const originalBuild = reticleDef.build;
reticleDef.build = function(c) {
  const n = c.graph.layers.length;
  c.graph.add('null', 'Rollback partial node', c.parent, c.cut.start, c.cut.end, {});
  assert.strictEqual(c.graph.layers.length, n + 1);
  throw new Error('intentional rollback test');
};
const rolled = sandboxCompile(rollback, rollbackAssembly);
assert(rolled.report.errors.some(e => e.kind === 'recipe' && /reticle/.test(e.label)));
assert.strictEqual(rolled.graph.layers.length, cleanResult.graph.layers.length, 'rollback must remove partial recipe nodes');
assert.strictEqual(rolled.graph.edges.length, cleanResult.graph.edges.length, 'rollback must remove partial recipe edges');
reticleDef.build = originalBuild;
checks += 4;

function sandboxCompile(sandbox, a) {
  return sandbox.JZCavalry.compile(a, {});
}

const counts = recipes.reduce((out, r) => {
  out[r.verdict] = (out[r.verdict] || 0) + 1;
  return out;
}, {});
const audit = {
  batch: 'A',
  files: ['cavalry/packs/p_decor_core1.js'],
  head: '82612056639a91387beaefe094b3c02cba280664',
  verificationState: 'graph-verified / host-unverified / render-unverified',
  emptyBaseline,
  summary: { recipes: recipes.length, verdictCounts: counts, checks, hostVerified: false, renderVerified: false },
  recipes
};
fs.mkdirSync(path.dirname(auditPath), { recursive: true });
fs.writeFileSync(auditPath, JSON.stringify(audit, null, 2) + '\n');

const report = { pass: true, batch: 'A', recipes: recipes.length, checks, verdictCounts: counts, auditPath };
console.log(JSON.stringify(report));
