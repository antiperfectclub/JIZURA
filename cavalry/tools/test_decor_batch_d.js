'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const files = ['m', 'n'].map(suffix => 'cavalry/packs/p_decor_x2_x' + suffix + '.js');
// Guard policy: every decor-pack conversion is native by default (useNative)
// and falls back only when the host profile disables duplicator/subMesh.
const defaultOn = new Set(['xmFuse', 'xmSettle', 'xmSwarm', 'xmPendulum', 'xmFountain', 'xmDominoes',
  'xmConveyor', 'xmStairs', 'xmScatter', 'xmBeatSteps', 'xmWhirl',
  'xnLevelMeter', 'xnStars', 'xnKeycaps']);
const head = '82612056639a91387beaefe094b3c02cba280664';
const audit = process.argv.includes('--audit');
const modes = {
  default: {},
  legacy: { hostProfile: { duplicator: false, subMesh: false } },
  experimental: { hostProfile: { experimentalDecor: true } }
};

function modules(dir, filter) {
  const folder = 'cavalry/' + dir;
  return fs.readdirSync(path.join(root, folder)).filter(filter).sort().map(name => folder + '/' + name);
}

function loadRuntime(useBaseline = false) {
  const owners = new Map();
  const sandbox = vm.createContext({
    cavalry: {
      fontExists: () => true,
      measureText: (text, family, style, size) => ({
        width: Array.from(text).length * size * 0.62, height: size, x: 0, y: 0, centreX: 0, centreY: 0
      })
    }
  });
  // In this checkout build_cavalry.py loads sorted native modules, sorted packs,
  // then assembly. Capture every runtime registration in that order.
  const native = modules('native', name => /^\d.*\.js$/.test(name) && name !== '30_assembly.js');
  const packs = modules('packs', name => /^p_.*\.js$/.test(name));
  const recipes = [];
  let activeFile;
  for (const file of [...native, ...packs, 'cavalry/native/30_assembly.js']) {
    activeFile = file;
    const source = useBaseline && files.includes(file)
      ? execFileSync('git', ['show', head + ':' + file], { cwd: root, encoding: 'utf8' })
      : fs.readFileSync(path.join(root, file), 'utf8');
    vm.runInContext(source, sandbox, { filename: file });
    if (file.endsWith('/00_registry.js')) {
      const register = sandbox.JZNative.register;
      sandbox.JZNative.register = (group, key, definition) => {
        if (group === 'decor') owners.set(key, [...(owners.get(key) || []), activeFile]);
        return register(group, key, definition);
      };
    }
    if (files.includes(file)) {
      source.split('\n').forEach((line, i) => {
        const found = /^reg\('([^']+)'/.exec(line);
        if (found) recipes.push({ key: found[1], file, line: i + 1 });
      });
    }
  }
  const { JZNative: registry, JZCavalry: runtime } = sandbox;
  assert.equal(registry, sandbox.JZPresets);
  assert.equal(owners.size, 261);
  assert.equal(Object.keys(registry.manifest().decor).length, owners.size);
  for (const registrations of owners.values()) assert.equal(registrations.length, 1);
  for (const file of files) assert.equal(recipes.filter(row => row.file === file).length, 30);
  for (const recipe of recipes) {
    const registrations = owners.get(recipe.key);
    assert.deepEqual(registrations, [recipe.file], recipe.key);
    recipe.registrations = registrations.length;
    recipe.bundleOwner = registrations[0];
  }
  return { sandbox, runtime, registry, recipes, owners };
}

const dark = {
  bg: '#101010', fg: '#ffffff', sub: '#999999', dim: '#3c3c3c', ink: '#eeeeee',
  accent: '#ff5577', accent2: '#55ccff'
};
const light = {
  bg: '#f2ede8', fg: '#182636', sub: '#565b63', dim: '#b0b0b0', ink: '#141320',
  accent: '#ae174d', accent2: '#195a8d'
};
const mono = { key: 'mono', family: 'Batch D Mono', style: 'Medium' };
const font = { key: 'body', family: 'Batch D Multilingual', style: 'Regular' };
const fixtures = [
  { id: 'default', fps: 30, text: '夜明けの蓋を開けて' },
  { id: 'min', fps: 24, text: 'A', params: { n: 1, seed: 71 }, origin: 9 },
  { id: 'large-flipped', fps: 60, text: 'Sing 42 again', palette: light, origin: 12,
    params: { n: 3, seed: 71, big: true, right: true, low: true, vertical: true, corner: true, accent: true, v: 2 } },
  { id: 'portrait-vertical-trimmed', fps: 30, portrait: true, vertical: true, align: 'left',
    text: '한글 세로\nカタカナー', origin: -9, start: 0, palette: light,
    params: { n: 3, seed: 71, low: true, right: false, vertical: true, v: 3 } },
  { id: 'portrait-multiline', fps: 24, portrait: true, align: 'right', text: '밤에\n歌の声\nSing', origin: 8,
    start: 12, params: { n: 1, seed: 246, right: true, low: false, vertical: false } },
  { id: 'short', fps: 60, text: 'ABCD', origin: 7, frames: 1, params: { n: 1, seed: 71 } }
];

function assembly(fixture, name) {
  const { fps, text, portrait, vertical, align, palette = dark, origin = 0, params = {} } = fixture;
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const start = fixture.start ?? Math.max(0, origin);
  const end = start + (fixture.frames ?? Math.round(fps * 2.2));
  return {
    format: 'jizura.cavalry.assembly', version: 2, title: 'Batch D graph regression',
    composition: { width, height, fps, frameCount: end },
    style: { schemes: [palette], fx: { motion: 0.7, decor: 0.65 } },
    cuts: [{
      id: 'cut', start, end, origin, sourceEnd: end, inFrames: fixture.inFrames ?? Math.round(fps * 0.25),
      outFrames: fixture.outFrames ?? Math.round(fps * 0.32),
      source: { text, lineText: text, layout: 'graphics', seed: 71 }, line: 2,
      layoutInstruction: { name: 'graphics' },
      nodes: [{ id: 'lyric', kind: 'text', text, font, x: width / 2, y: height / 2, size: 74,
        sx: 1, rotation: 0, delayFrames: 0, track: 0.08, lead: 1.4, align: align || 'center',
        vertical: !!vertical, color: palette.fg }],
      presets: { decor: name ? [{ name, params }] : [] }
    }],
    events: []
  };
}

function compile(runtime, input, profile, errors = []) {
  const before = JSON.stringify(input);
  const options = { ...profile, strict: true, decorFonts: { mono, body: font } };
  const optionsBefore = JSON.stringify(options);
  const result = runtime.compile(input, options);
  assert.equal(JSON.stringify(input), before, 'assembly JSON changed');
  assert.equal(JSON.stringify(options), optionsBefore, 'export options changed');
  assert.deepEqual(Array.from(result.report.errors, error => error.message), errors);
  const { graph } = result;
  graph.validate();
  assert.equal(Object.keys(graph.byId).length, graph.layers.length);
  for (const layer of graph.layers) assert.equal(graph.byId[layer.id], layer);
  for (const edge of graph.edges) assert(graph.byId[edge.from] && graph.byId[edge.to], 'dangling edge');
  for (const layer of graph.layers.filter(node => node.type === 'duplicator')) {
    const inputs = graph.edges.filter(edge => edge.to === layer.id && edge.input === 'shapes');
    assert(inputs.length > 0, layer.name + ' has no source');
    for (const { from } of inputs) assert.equal(graph.byId[from].attrs.hidden, true, layer.name);
  }
  const decor = input.cuts[0].presets.decor;
  if (!errors.length && decor.length) assert.equal(result.report.built['decor:' + decor[0].name], 1);
  return result;
}

function metrics({ graph, report }, empty) {
  const { layers, edges } = graph;
  const textShape = layers.filter(n => n.type === 'textShape').length;
  const path = layers.filter(n => n.type === 'path').length;
  const duplicators = layers.filter(n => n.type === 'duplicator').length;
  const total = {
    layers: layers.length, textShape, path, duplicators,
    helpers: layers.length - textShape - path - duplicators,
    edges: edges.length,
    keys: layers.reduce((sum, node) => sum +
      Object.values(node.keys).reduce((subtotal, track) => subtotal + Object.keys(track).length, 0), 0),
    pathCommands: layers.reduce((sum, n) => sum + (n.commands?.length || 0), 0),
    errors: report.errors.length
  };
  if (!empty) return total;
  return Object.fromEntries(Object.entries(total).map(([key, value]) => [key, value - empty[key]]));
}

// Phase 1 core: default mode adds Palette/Rig Control nodes and compacts tracked
// text into one textShape; decor comparisons ignore those assembly-level layers.
const graphJSON = ({ graph }) => {
  const drop = n => n.name === 'JIZURA / Palette' || n.name === 'JIZURA / Rig Control' ||
    (/^lyric \//.test(n.name) && n.name !== 'lyric / Placement');
  const keep = graph.layers.filter(n => !drop(n));
  const ids = new Map(keep.map((n, i) => [n.id, 'n' + (i + 1)]));
  const layers = keep.map(n => ({ ...n, id: ids.get(n.id), parent: ids.get(n.parent) || null }));
  const edges = graph.edges.filter(e => ids.has(e.from) && ids.has(e.to))
    .map(e => ({ ...e, from: ids.get(e.from), to: ids.get(e.to) }));
  return JSON.stringify([layers, edges]);
};
const at = (layer, attribute, frame, fallback) => current.sandbox.JZSceneTools.value(layer, attribute, frame, fallback);
const layersNamed = (graph, prefix) => graph.layers.filter(n => n.name.startsWith('cut / ' + prefix));
function label(graph, name) {
  const node = graph.layers.find(n => n.name === 'cut / ' + name);
  assert(node, 'expected ' + name);
  return node;
}
function close(actual, expected, message) {
  assert(Math.abs(actual - expected) < 1e-8, message + ': expected ' + expected + ', got ' + actual);
}
const clamp = n => Math.max(0, Math.min(1, n));
const expo = n => n >= 1 ? 1 : 1 - 2 ** (-10 * clamp(n));
const back = n => 1 + 2.9 * (clamp(n) - 1) ** 3 + 1.9 * (clamp(n) - 1) ** 2;
const fade = (cut, frame) => 1 - clamp((frame - cut.sourceEnd + cut.outFrames) / cut.outFrames) ** 3;

function checkBeat(fixture, profile) {
  const input = assembly(fixture, 'xmBeatSteps');
  const { graph } = compile(current.runtime, input, profile);
  const cut = input.cuts[0];
  const delay = Math.min(cut.inFrames * 0.6, fixture.fps * 0.35);
  const outlines = layersNamed(graph, 'xmBeatStep box ');
  const lit = layersNamed(graph, 'xmBeatStep on ');
  assert.equal(outlines.length, 8);
  assert.equal(lit.length, 8);
  for (let i = 0; i < 8; i++) {
    assert.deepEqual(lit[i].attrs.position, outlines[i].attrs.position);
    assert.equal(graph.layers.indexOf(lit[i]), graph.layers.indexOf(outlines[i]) + 1);
  }
  const visited = new Set();
  for (let frame = cut.start; frame < cut.end; frame++) {
    const t = (frame - cut.origin - delay) / fixture.fps;
    const out = fade(cut, frame);
    const active = t > 0 && out > 0.003 ? Math.floor(t * 2) % 8 : -1;
    if (active >= 0) visited.add(active);
    assert.equal(lit.filter(n => at(n, 'alpha', frame) > 0).length, Number(active >= 0),
      'binary active count at frame ' + frame);
    for (let i = 0; i < 8; i++) {
      const entry = back((t - i * 0.03) / 0.3);
      const context = 'beat step ' + i + ' frame ' + frame;
      close(at(outlines[i], 'alpha', frame), active < 0 || i === active ? 0 :
        (i < active ? 0.6 : 0.8) * entry * out, context + ' outline');
      close(at(lit[i], 'alpha', frame), i === active ? out : 0, context + ' fill');
      if (i === active) {
        const scale = (1 + 0.4 * Math.exp(-(t % 0.5) * 7)) * entry * out;
        close(at(lit[i], 'scale.x', frame), scale, context + ' x scale');
        close(at(lit[i], 'scale.y', frame), scale, context + ' y scale');
      }
    }
  }
  assert.equal(visited.size, 8, 'fixture must exercise every beat including the last cell');
}

function checkMeter(fixture, profile) {
  const input = assembly(fixture, 'xnLevelMeter');
  const { graph } = compile(current.runtime, input, profile);
  const cells = layersNamed(graph, 'xnMeter seg ');
  const { JZRecipeTools: R } = current.sandbox;
  assert.equal(cells.length, 28);
  let sawHot = false;
  let sawLast = false;
  let sawNone = false;
  for (let ch = 0; ch < 2; ch++) {
    const cut = input.cuts[0];
    const row = cells.slice(14 * ch, 14 * (ch + 1));
    for (let i = 0; i < 14; i++) {
      assert.equal(row[i].name, 'cut / xnMeter seg ' + ch + '_' + i);
      assert.equal(row[i].attrs['material.materialColor'], i >= 11 ? dark.accent : dark.fg);
      if (i) close(row[i].commands[0][1] - row[i - 1].commands[0][1], 16, 'meter pitch');
    }
    const a = row[0].attrs.alpha;
    for (let frame = cut.start; frame < cut.end; frame++) {
      const lt = (frame - cut.origin) / fixture.fps;
      const t = lt - 0.04;
      const ltb = lt + fixture.params.lag;
      const out = fade(cut, frame);
      const level = clamp((0.52 + 0.36 * R.noise1(ltb * 3.1 + ch * 7.3, fixture.params.seed + ch) +
        0.1 * Math.sin(ltb * 9 + ch)) * expo(t / 0.45));
      const threshold = Math.round(level * 14);
      const on = t > 0 && out > 0.003;
      sawHot ||= on && threshold >= 12;
      sawLast ||= on && threshold === 14;
      sawNone ||= threshold === 0;
      for (const [i, node] of row.entries()) {
        close(at(node, 'alpha', frame), on ? a * out * (i < threshold ? 1 : 0.2) : 0,
          'channel ' + ch + ' cell ' + i + ' frame ' + frame);
      }
    }
  }
  assert(sawHot && sawLast && sawNone, 'meter fixture must hit empty, hot zone and the last cell');
}

function checkKeys(fixture, profile, expectedText) {
  const input = assembly(fixture, 'xnKeycaps');
  const { graph } = compile(current.runtime, input, profile);
  const cut = input.cuts[0];
  const tops = layersNamed(graph, 'xnKeycap top ');
  const bases = label(graph, 'xnKeycap bases');
  const labels = layersNamed(graph, 'xnKeycap ch ');
  assert.deepEqual(Array.from(labels, node => node.attrs.text), [...expectedText, 'RET']);
  assert.equal(tops.length, labels.length);
  assert.equal(bases.commands.filter(cmd => cmd[0] === 'C').length, labels.length * 4);
  assert.equal(bases.attrs['stroke.strokeColor'], dark.sub);
  assert(graph.layers.indexOf(bases) < graph.layers.indexOf(tops[0]));
  const pressed = new Set();
  for (const [i, top] of tops.entries()) {
    const text = labels[i];
    assert.equal(text.attrs.horizontalAlignment, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(text.attrs.font)), { font: mono.family, style: mono.style });
    assert.equal(top.commands.filter(cmd => cmd[0] === 'C').length, 4);
    assert.equal(top.attrs['material.materialColor'], text.attrs.text === 'RET' ? dark.accent : dark.bg);
    assert.equal(graph.layers.indexOf(text), graph.layers.indexOf(top) + 1);
    for (let frame = cut.start; frame < cut.end; frame++) {
      const t = (frame - cut.origin) / fixture.fps - 0.04;
      const out = fade(cut, frame);
      const dt = t - (0.4 + i * 0.13);
      const press = dt > 0 ? Math.exp(-9 * dt) : 0;
      const available = t > 0 && out > 0.003;
      close(at(top, 'alpha', frame), available ? top.attrs.alpha * out * expo((t - i * 0.035) / 0.3) : 0,
        'key ' + i + ' fade at frame ' + frame);
      if (available) {
        if (press > 0.5) pressed.add(i);
        const [x, y] = text.attrs.position;
        close(at(top, 'position.x', frame), x, 'key centered under label');
        close(at(top, 'position.y', frame), y - press * 4, 'key press at frame ' + frame);
      }
    }
  }
  assert.equal(pressed.size, tops.length);
  assert(tops.at(-1).commands[1][1] > tops[0].commands[1][1], 'RET must be wider');
  return { graph, expected: expectedText + 'RET' };
}

function checkTextReadback({ graph, expected }) {
  class MockPath {
    count = 0;
    moveTo() { this.count++; }
    lineTo() { this.count++; }
    cubicTo() { this.count++; }
    close() {}
    empty() { return this.count < 2; }
  }
  const attrs = new Map();
  let comp;
  function create() {
    const id = attrs.size + 1;
    attrs.set(id, {});
    return id;
  }
  const { sandbox } = current;
  sandbox.cavalry.Path = MockPath;
  sandbox.api = {
    createComp: create, create, createEditable: create,
    getActiveComp: () => comp, setActiveComp: id => { comp = id; },
    getFrame: () => 0, setFrame() {}, setInFrame() {}, setOutFrame() {}, parent() {},
    set: (id, values) => Object.assign(attrs.get(id), values),
    get: (id, key) => key === 'opacity' ? 100 : attrs.get(id)[key],
    setFill() {}, setStroke() {}, keyframe() {}, modifyKeyframe() {}, select() {},
    deleteLayer: id => attrs.delete(id)
  };
  const result = graph.emit({});
  assert.equal(result.errors.length, 0, JSON.stringify(result.errors));
  const labels = graph.layers.flatMap((node, i) => node.name.startsWith('cut / xnKeycap ch ')
    ? [attrs.get(result.layerIds[i]).text] : []);
  assert.equal(labels.join(''), expected);
  delete sandbox.api;
  delete sandbox.cavalry.Path;
}

function checkFuse(sampled, experimental, cut) {
  const exact = layersNamed(sampled, 'xmFuse ray ');
  const source = label(experimental, 'xmFuse ray source');
  const dup = label(experimental, 'xmFuse rays');
  const rotation = label(experimental, 'xmFuse ray rotation');
  assert.equal(exact.length, 6);
  assert.equal(source.attrs.hidden, true);
  assert.equal(dup.generator, 'linearDistribution');
  assert.equal(dup.attrs['generator.count'], 6);
  assert.equal(dup.attrs['generator.size'], 0);
  assert.equal(rotation.attrs.minimum, 0);
  assert.equal(rotation.attrs.maximum, -300);
  assert.equal(experimental.edges.find(edge => edge.from === rotation.id && edge.to === dup.id).input, 'shapeRotation');
  assert.deepEqual(dup.keys.alpha, exact[0].keys.alpha);
  assert.deepEqual(dup.keys['position.x'], exact[0].keys['position.x']);
  assert.deepEqual(dup.keys['position.y'], exact[0].keys['position.y']);
  assert(new Set(exact.map(n => n.attrs['stroke.strokeColor'])).size > 1);
  assert(exact.every(n => n.keys['scale.x']) || cut.end - cut.start === 1);
  assert.equal(dup.keys['scale.x'], undefined);
}

function rollback() {
  const key = '__batchDThrows';
  current.registry.register('decor', key, { source: 'test', scope: 'cut', build(c) {
    const first = c.graph.add('null', 'rollback parent', c.parent, c.cut.start, c.cut.end, {});
    const second = c.graph.add('null', 'rollback child', first, c.cut.start, c.cut.end, {});
    c.graph.connect(first, 'id', second, 'shapes');
    throw new Error('intentional Batch D rollback');
  } });
  const input = assembly(fixtures[0], 'xnBattery');
  input.cuts[0].presets.decor.push({ name: 'xnClock' });
  const clean = compile(current.runtime, input, modes.default).graph;
  input.cuts[0].presets.decor.splice(1, 0, { name: key });
  const failed = compile(current.runtime, input, modes.default, ['intentional Batch D rollback']);
  assert.equal(failed.report.errors[0].label, 'decor:' + key);
  assert.equal(failed.report.errors[0].kind, 'recipe');
  assert.deepEqual(Array.from(failed.graph.layers, n => n.name), Array.from(clean.layers, n => n.name));
  assert.equal(failed.graph.edges.length, clean.edges.length);
  assert.equal(failed.report.built['decor:xnClock'], 1, 'dispatch after rollback must succeed');
}

const mergedPaths = {
  xnBattery: /^cut \/ xnBattery sig(?:nal| \d+)$/,
  xnTimeline: /^cut \/ xnTimeline clip /,
  xnSyllables: /^cut \/ xnSyl dot(?:s| \d+)$/,
  xnBreadcrumb: /^cut \/ xnBreadcrumb seps?/,
  xnPager: /^cut \/ xnPager btns?/,
  xnKeycaps: /^cut \/ xnKeycap base(?:s| \d+)$/,
  xnSliders: /^cut \/ xnSlider (?:track|fill)/,
  xnTrackList: /^cut \/ xnTrack (?:sep|skel)/
};

function splitSubpaths(commands) {
  const paths = [];
  for (const command of commands) {
    if (command[0] === 'M') paths.push([]);
    paths.at(-1).push(command);
  }
  return paths;
}

function bboxOf(commands, pad = 0) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const cmd of commands) {
    for (let i = 1; i + 1 < cmd.length; i += 2) {
      x0 = Math.min(x0, cmd[i]); x1 = Math.max(x1, cmd[i]);
      y0 = Math.min(y0, cmd[i + 1]); y1 = Math.max(y1, cmd[i + 1]);
    }
  }
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}

function paintState(graph, frame, split) {
  return Array.from(graph.layers).filter(n => frame >= n.start && frame < n.end && !n.attrs.hidden &&
    n.name !== 'JIZURA / Palette' && n.name !== 'JIZURA / Rig Control' &&
    !(/^lyric \//.test(n.name) && n.name !== 'lyric / Placement'))
    .flatMap(n => {
      const alpha = at(n, 'alpha', frame, 1);
      const state = {
        type: n.type,
        name: n.name,
        parent: n.parent && graph.byId[n.parent].name,
        position: [at(n, 'position.x', frame, 0), at(n, 'position.y', frame, 0)],
        rotation: at(n, 'rotation', frame, 0),
        scale: [at(n, 'scale.x', frame, 1), at(n, 'scale.y', frame, 1)],
        alpha,
        visible: alpha > 0 && (n.type === 'path' || n.type === 'textShape'),
        paint: [n.attrs.fill, n.attrs.stroke, n.attrs['stroke.width'],
          n.attrs['material.materialColor'], n.attrs['stroke.strokeColor']],
        text: at(n, 'text', frame),
        typography: [n.attrs.font, n.attrs.fontSize, n.attrs.horizontalAlignment, n.attrs.verticalAlignment],
        commands: n.commands
      };
      if (!split || !split.test(n.name)) return [state];
      const paths = splitSubpaths(n.commands);
      const pad = n.attrs.stroke ? (n.attrs['stroke.width'] || 1) * 0.5 : 0;
      const boxes = paths.map(p => bboxOf(p, pad));
      for (let i = 0; i < paths.length; i++) {
        assert.equal(paths[i][0][0], 'M');
        if (n.attrs.fill && !n.attrs.stroke) assert.equal(paths[i].at(-1)[0], 'Z');
        for (let j = 0; j < i; j++) {
          const [ax0, ay0, ax1, ay1] = boxes[j];
          const [bx0, by0, bx1, by1] = boxes[i];
          assert(ax1 < bx0 || bx1 < ax0 || ay1 < by0 || by1 < ay0,
            'merged contours overlap or touch in ' + n.name);
        }
      }
      return paths.map(commands => ({ ...state, name: 'static contour', commands }));
    });
}

function sameFrames(actual, expected, frames, description, split, normalizeOrder) {
  for (const frame of frames) {
    let actualState = paintState(actual.graph, frame, split);
    let expectedState = paintState(expected.graph, frame, split);
    assert.equal(actualState.filter(n => n.visible).length, expectedState.filter(n => n.visible).length,
      description + ' visible count at frame ' + frame);
    if (normalizeOrder) {
      const rank = row => (row.name === 'static contour' ? row.paint.join('|') + ':' + bboxOf(row.commands).join(',') : row.name);
      actualState = actualState.slice().sort((a, b) => rank(a).localeCompare(rank(b)));
      expectedState = expectedState.slice().sort((a, b) => rank(a).localeCompare(rank(b)));
    }
    assert.equal(JSON.stringify(actualState), JSON.stringify(expectedState), description + ' frame ' + frame);
  }
}

function probeFrames(cut, fps) {
  const exit = cut.sourceEnd - cut.outFrames;
  const probes = [cut.start, cut.start + 1, cut.origin + cut.inFrames,
    cut.origin + Math.round(fps * 0.45), exit - 1, exit, exit + Math.floor(cut.outFrames / 2), cut.end - 1];
  for (let f = cut.origin; f < cut.end; f += fps / 2) probes.push(Math.ceil(f) - 1, Math.ceil(f), Math.ceil(f) + 1);
  return [...new Set(probes)].filter(f => f >= cut.start && f < cut.end);
}

function compareBaseline(key, cut, actual, legacy, isDefaultFixture) {
  const split = mergedPaths[key];
  if (split) {
    const frames = Array.from({ length: cut.end - cut.start }, (_, i) => cut.start + i);
    if (key === 'xnKeycaps') {
      // Compare keycaps with local-coords normalization on animated tops and order normalization on disjoint bases.
      const roundCmds = cmds => cmds.map(cmd => [cmd[0], ...cmd.slice(1).map(c => Math.round(c * 1e6) / 1e6)]);
      const toWorldTop = ({ graph }, addPos) => ({
        graph: {
          ...graph,
          layers: graph.layers.map(n => {
            if (!n.name.startsWith('cut / xnKeycap top ')) return n;
            const idx = n.name.slice('cut / xnKeycap top '.length);
            const ch = graph.layers.find(l => l.name === 'cut / xnKeycap ch ' + idx);
            const [x, y] = addPos ? ch.attrs.position : [0, 0];
            return {
              ...n,
              commands: roundCmds(n.commands.map(cmd => [cmd[0], ...cmd.slice(1).map((c, j) => c + (j % 2 ? y : x))]))
            };
          })
        }
      });
      const normActual = toWorldTop(actual, true);
      const normLegacy = toWorldTop(legacy, false);
      const tops = layersNamed(actual.graph, 'xnKeycap top ');
      const bases = label(actual.graph, 'xnKeycap bases');
      assert(actual.graph.layers.indexOf(bases) < actual.graph.layers.indexOf(tops[0]));
      for (const frame of frames) {
        const aState = paintState(normActual.graph, frame, split);
        const eState = paintState(normLegacy.graph, frame, split);
        const aStatics = aState.filter(s => s.name === 'static contour').sort((a, b) => bboxOf(a.commands)[0] - bboxOf(b.commands)[0]);
        const eStatics = eState.filter(s => s.name === 'static contour').sort((a, b) => bboxOf(a.commands)[0] - bboxOf(b.commands)[0]);
        assert.equal(JSON.stringify(aStatics), JSON.stringify(eStatics), 'xnKeycaps bases frame ' + frame);
        const aDyn = aState.filter(s => s.name !== 'static contour');
        const eDyn = eState.filter(s => s.name !== 'static contour');
        assert.equal(JSON.stringify(aDyn), JSON.stringify(eDyn), 'xnKeycaps tops/labels frame ' + frame);
      }
      assert(actual.graph.layers.length <= legacy.graph.layers.length, 'xnKeycaps fallback grew layers');
      return;
    }
    const orderFlexible = key === 'xnSyllables' || key === 'xnBreadcrumb' || key === 'xnPager' || key === 'xnSliders' || key === 'xnTrackList';
    sameFrames(actual, legacy, frames, key, split, orderFlexible);
    if (key === 'xnSliders') {
      const tracks = label(actual.graph, 'xnSlider tracks');
      const fills = label(actual.graph, 'xnSlider fills');
      const knobs = layersNamed(actual.graph, 'xnSlider knob ');
      assert(actual.graph.layers.indexOf(tracks) < actual.graph.layers.indexOf(fills));
      assert(actual.graph.layers.indexOf(fills) < actual.graph.layers.indexOf(knobs[0]));
    }
    if (isDefaultFixture) assert(actual.graph.layers.length <= legacy.graph.layers.length, key + ' fallback grew layers');
    else assert(actual.graph.layers.length <= legacy.graph.layers.length, key + ' increased layers');
    return;
  }
  if (key === 'xmBeatSteps') {
    const removeCorrection = ({ graph }) => graph.layers.map(n =>
      n.name.startsWith('cut / xmBeatStep ') ? { ...n, keys: {} } : n
    );
    assert.equal(JSON.stringify(removeCorrection(actual)), JSON.stringify(removeCorrection(legacy)), key);
    return;
  }
  assert.equal(graphJSON(actual), graphJSON(legacy), key + ' baseline fallback changed');
}

const current = loadRuntime();
const baseline = audit ? loadRuntime(true) : null;
const emptyBaseline = Object.fromEntries(Object.entries(modes).map(([mode, profile]) => [
  mode, metrics(compile(current.runtime, assembly(fixtures[0]), profile))
]));
if (baseline) {
  for (const [mode, profile] of Object.entries(modes)) {
    assert.deepEqual(metrics(compile(baseline.runtime, assembly(fixtures[0]), profile)), emptyBaseline[mode]);
  }
}

let graphCompiles = 0;
let baselineRecipeCompiles = 0;
let frameComparisons = 0;
for (const recipe of current.recipes) {
  for (const [fixtureIndex, fixture] of fixtures.entries()) {
    const input = assembly(fixture, recipe.key);
    const cut = input.cuts[0];
    const compiled = {};
    try {
      for (const [mode, profile] of Object.entries(modes)) {
        compiled[mode] = compile(current.runtime, input, profile);
        graphCompiles++;
        if (fixtureIndex === 0) {
          const name = mode[0].toUpperCase() + mode.slice(1);
          recipe['after' + name] = metrics(compiled[mode], emptyBaseline[mode]);
        }
      }
      const frames = probeFrames(cut, fixture.fps);
      assert(!compiled.legacy.graph.layers.some(n =>
        /^(duplicator|subMesh|stagger|oscillator|random|noise|falloff|colorArray|connectShape)$/.test(n.type)),
        recipe.key + ' legacy fallback has native helpers');
      if (!defaultOn.has(recipe.key)) {
        assert.equal(graphJSON(compiled.default), graphJSON(compiled.legacy));
        sameFrames(compiled.default, compiled.legacy, frames, 'legacy');
        frameComparisons += frames.length;
      }
      if (recipe.key === 'xmFuse') {
        checkFuse(compiled.legacy.graph, compiled.default.graph, cut);
        for (const flag of ['duplicator', 'subMesh']) {
          const disabled = compile(current.runtime, input, { hostProfile: { [flag]: false } });
          assert.equal(graphJSON(disabled), graphJSON(compiled.legacy));
        }
        graphCompiles += 2;
        assert.equal(graphJSON(compiled.default), graphJSON(compiled.experimental));
        sameFrames(compiled.default, compiled.experimental, frames, 'experimental');
        frameComparisons += frames.length;
      } else {
        assert.equal(graphJSON(compiled.default), graphJSON(compiled.experimental));
        sameFrames(compiled.default, compiled.experimental, frames, 'experimental');
        frameComparisons += frames.length;
      }
      const repeat = compile(current.runtime, input, modes.default);
      assert.equal(graphJSON(compiled.default), graphJSON(repeat), 'same seed produced a different graph');
      graphCompiles++;
      if (baseline) {
        const legacy = compile(baseline.runtime, input, modes.legacy);
        baselineRecipeCompiles++;
        compareBaseline(recipe.key, cut, compiled.legacy, legacy, fixtureIndex === 0);
        if (fixtureIndex === 0) {
          recipe.baselineLegacy = metrics(legacy, emptyBaseline.legacy);
          recipe.baselineDefault = metrics(compile(baseline.runtime, input, modes.default), emptyBaseline.default);
          baselineRecipeCompiles++;
        }
      }
    } catch (error) {
      error.message = recipe.key + ' / ' + fixture.id + ': ' + error.message;
      throw error;
    }
  }
}

// Structure checks pin the legacy fallback geometry; default mode is native for these
// recipes, so assert the duplicator there instead of the per-instance layers.
for (const fps of [24, 30, 60]) {
  checkBeat({ fps, text: 'Step 8', origin: 7, frames: fps * 5, inFrames: 10, outFrames: fps }, modes.legacy);
}
checkMeter({ fps: 60, text: 'Stereo', origin: 9, frames: 480, params: { seed: 2, lag: 0.11 } }, modes.legacy);
for (const text of ['ABCD', 'KEY42', '歌の声']) {
  checkTextReadback(checkKeys({ fps: 60, text, origin: 13 }, modes.legacy, text === '歌の声' ? 'LYRIC' : text));
}
for (const key of ['xmBeatSteps', 'xnLevelMeter', 'xnKeycaps']) {
  const { graph } = compile(current.runtime, assembly(fixtures[0], key), modes.default);
  assert(graph.layers.some(n => n.type === 'duplicator'), key + ' default-on');
}
const bundleDecorRegistrations = current.owners.size;
rollback();

const summary = {
  passed: true, recipes: current.recipes.length, bundleDecorRegistrations,
  duplicateRegistrations: 0, modes: Object.keys(modes), fixtures: fixtures.map(fixture => fixture.id),
  graphCompiles, baselineRecipeCompiles, frameComparisons, rollback: 'passed',
  hostVerified: false, renderVerified: false
};
process.stdout.write(JSON.stringify(audit ? { head, files, emptyBaseline, summary, recipes: current.recipes } : summary) + '\n');
