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

function assembly(name, params, width, height, fps, origin, count, mode, lyric, vertical, duration = 4) {
  const start = 0, end = Math.round(fps * duration);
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
  for (const dup of result.graph.layers.filter(n => n.type === 'duplicator')) {
    const inputs = result.graph.edges.filter(e => e.to === dup.id && e.input === 'shapes');
    assert(inputs.length > 0, `duplicator ${dup.name} needs a source connection`);
    const stack = inputs.map(e => e.from);
    const seen = new Set();
    let leafShapes = 0;
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      const src = result.graph.byId[id];
      if (src.type === 'duplicator') {
        const sub = result.graph.edges.filter(e => e.to === src.id && e.input === 'shapes');
        assert(sub.length > 0, `intermediate duplicator ${src.name} needs a source connection`);
        for (const e of sub) stack.push(e.from);
      } else {
        leafShapes++;
        assert.strictEqual(src.attrs.hidden, true, `duplicator source must be hidden: ${dup.name} -> ${src.name}`);
      }
    }
    assert(leafShapes > 0, `duplicator ${dup.name} must resolve to at least one hidden source shape`);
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

function valueAt(layer, attr, frame) {
  const track = layer.keys[attr];
  if (!track) return layer.attrs[attr];
  const candidates = Object.keys(track).map(Number).filter(k => k <= frame).sort((a, b) => b - a);
  return candidates.length ? track[candidates[0]].value : layer.attrs[attr];
}

function assertReticleMerge(sandbox, headSandbox) {
  const input = assembly('reticle', {}, 1920, 1080, 30, 0, 1, 'light', 'reticle proof', false);
  const merged = compileResult(sandbox, input, {});
  const legacy = compileResult(headSandbox, input, { hostProfile: { duplicator: false, subMesh: false } });
  const mergedArcs = merged.graph.layers.filter(n => n.name.endsWith('/ Reticle arcs'));
  const legacyArcs = legacy.graph.layers.filter(n => /\/ Reticle arc \d$/.test(n.name));
  const mergedRecipe = merged.graph.layers.filter(n => n.name.startsWith('batch-a-cut / Reticle'));
  const legacyRecipe = legacy.graph.layers.filter(n => n.name.startsWith('batch-a-cut / Reticle'));
  assert.strictEqual(mergedArcs.length, 1);
  assert.strictEqual(legacyArcs.length, 4);
  assert.strictEqual(merged.graph.layers.filter(n => n.type === 'duplicator').length, 0);
  assert.strictEqual(merged.graph.edges.length, 0);
  assert.strictEqual(mergedRecipe.length, 9);
  assert.strictEqual(mergedRecipe.length, legacyRecipe.length - 3);
  assert.strictEqual(mergedArcs[0].commands.filter(c => c[0] === 'M').length, 4);
  assert.strictEqual(
    JSON.stringify(mergedArcs[0].commands),
    JSON.stringify(legacyArcs.flatMap(n => n.commands))
  );
  const mergedArc = mergedArcs[0];
  const rig = merged.graph.byId[mergedArc.parent];
  const legacyRig = legacy.graph.byId[legacyArcs[0].parent];
  assert(rig && legacyRig);
  assert.strictEqual(JSON.stringify(rig.attrs.position), JSON.stringify(legacyRig.attrs.position));
  for (const attr of ['position', 'rotation', 'scale', 'stroke', 'stroke.strokeColor', 'stroke.width', 'material.materialColor']) {
    assert.strictEqual(JSON.stringify(mergedArc.attrs[attr]), JSON.stringify(legacyArcs[0].attrs[attr]),
      `reticle arc paint/placement ${attr}`);
  }
  const outsideMerged = mergedRecipe.filter(n => n !== mergedArc).map(n => n.name);
  const outsideLegacy = legacyRecipe.filter(n => !legacyArcs.includes(n)).map(n => n.name);
  assert.strictEqual(JSON.stringify(outsideMerged), JSON.stringify(outsideLegacy), 'reticle layer order around arc paths');
  const mergedIndex = mergedRecipe.indexOf(mergedArc);
  const legacyIndex = legacyRecipe.indexOf(legacyArcs[0]);
  assert.strictEqual(mergedIndex, legacyIndex, 'reticle arc insertion order');
  const fps = input.composition.fps;
  const frames = Array.from({ length: input.composition.frameCount }, (_, f) => f);
  const envContext = { assembly: input, cut: input.cuts[0], comp: input.composition, preset: { params: {} } };
  let lowEven = false, lowOdd = false, locked = false;
  frames.forEach(frame => {
    const env = sandbox.JZRecipeTools.env(envContext, frame);
    assert.strictEqual(env.step, undefined, 'HEAD environment does not define env.step');
    const lock = sandbox.JZRecipeTools.E.outExpo(Math.max(0, Math.min(1, env.lt / 0.6)));
    if (lock <= 0.97) {
      if (frame % 2 === 0) lowEven = true;
      else lowOdd = true;
    } else locked = true;
    for (const attr of ['position.x', 'position.y', 'rotation', 'scale.x', 'scale.y']) {
      assert.strictEqual(valueAt(rig, attr, frame), valueAt(legacyRig, attr, frame), `reticle rig ${attr}@${frame}`);
    }
    const mergedAlpha = valueAt(mergedArc, 'alpha', frame);
    const on = lock > 0.97 || env.step % 2 === 0;
    const expectedAlpha = Math.max(0, Math.min(1, env.lt / 0.12)) *
      (1 - sandbox.JZRecipeTools.E.inCubic(env.pOut)) * (on ? 1 : 0.5);
    assert.strictEqual(mergedAlpha, expectedAlpha, `reticle merged alpha must match HEAD sampler@${frame}`);
    legacyArcs.forEach((arc, idx) => {
      assert.strictEqual(valueAt(arc, 'alpha', frame), mergedAlpha, `reticle alpha arc ${idx}@${frame}`);
      for (const attr of ['stroke.strokeColor', 'stroke.width', 'material.materialColor']) {
        assert.strictEqual(JSON.stringify(arc.attrs[attr]), JSON.stringify(mergedArc.attrs[attr]),
          `reticle ${attr} arc ${idx}`);
      }
      assert.strictEqual(arc.start <= frame && frame < arc.end, mergedArc.start <= frame && frame < mergedArc.end,
        `reticle visible arc ${idx}@${frame}`);
    });
    assert.strictEqual((mergedArc.start <= frame && frame < mergedArc.end) ? 4 : 0,
      legacyArcs.filter(arc => arc.start <= frame && frame < arc.end).length,
      `reticle visible subpath count@${frame}`);
  });
  assert(lowEven && lowOdd && locked, 'reticle proof must cover odd/even flicker and locked frames');
  return frames.length * 13 + 12;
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

const emptyBaseline = {};
for (const mode of ['default', 'legacy', 'experimental']) {
  const emptyA = assembly(names[0].key, {}, 1920, 1080, 30, 0, 1, 'light', 'JIZURA', false);
  emptyA.cuts[0].presets.decor = [];
  const options = mode === 'legacy'
    ? { hostProfile: { duplicator: false, subMesh: false } }
    : mode === 'experimental' ? { hostProfile: { experimentalDecor: true } } : {};
  emptyBaseline[mode] = metrics(compileResult(current, emptyA, options));
}
const reticleFrameChecks = assertReticleMerge(current, baseline);

let checks = reticleFrameChecks;
const fixtureModes = [
  { width: 1920, height: 1080, fps: 24, origin: 0, count: 1, palette: 'light', lyric: 'English', vertical: false, params: {} },
  { width: 1080, height: 1920, fps: 30, origin: 0, count: 7, palette: 'dark', lyric: '한국어 가사\n두 번째 줄', vertical: true, params: { right: true, low: true } },
  { width: 1920, height: 1080, fps: 60, origin: 0, count: 28, palette: 'light', lyric: '日本語の歌詞', vertical: false, params: { right: false, low: false } },
  { width: 1920, height: 1080, fps: 24, origin: -6, count: 1, palette: 'dark', lyric: 'short cut', vertical: false, params: { right: true }, duration: 1 }
];

const auditSpec = {
  crosshair: ['D', '기존 경로 유지(팔별 지연·길이·강조색과 중심 표식이 독립)', '4개 팔은 방향별 reveal/scale이 다르고, cap·tick·end marker·좌표 라벨은 각자 paint와 표시 조건이 다르다.'],
  reticle: ['A', '이미 충분히 압축', '기본은 네 개의 동기화된 arc subpath를 1 editable path로 합쳐 9 layers를 유지하고, legacy hostProfile은 4개 arc를 보존한다.'],
  radar: ['A', '이미 충분히 압축', '기존 기본 Duplicator 경로 및 hidden source를 유지한다. Native randomDistribution은 seeded R.random 위치/순서 및 blip sweep 감쇠와 동등하다고 가정하지 않는다.'],
  progressRing: ['D', '기존 경로 유지(진행 arc·틱·숫자 갱신 주기가 서로 다름)', '60 ticks는 이미 H.segCmds 단일 path다. 진행 arc는 매 프레임 geometry가 변하고 중앙 퍼센트는 step text라 한 path로 합칠 수 없다.'],
  timecodeBar: ['D', '기존 경로 유지(타임코드·헤드·진행률의 갱신과 위치가 다름)', 'TC digits/frame/IN/OUT은 독립 text이며, progress line과 이동 head는 별도 position·scale track을 가진다.'],
  rulerEdge: ['D', '기존 경로 유지(틱은 집약됐고 19개 숫자 라벨은 독립)', '틱은 H.segCmds 단일 path로 이미 묶였고, 숫자/측정값은 별도 정렬·위치·텍스트다.'],
  dimension: ['D', '기존 경로 유지(치수선·화살표·숫자 라벨의 paint와 표시 조건이 다름)', '확장선·치수선·머리표식/틱은 서로 다른 색·폭·분기이며 치수 텍스트는 별도다.'],
  dateStamp: ['B', '이미 충분히 압축', '날짜의 7-segment 면들은 H.polyCmds로 한 fill path에 합쳐져 있고 같은 alpha sampler를 공유한다.'],
  qrBlock: ['B', '이미 충분히 압축', 'QR 사각형은 H.rectCmds로 전경/강조색 두 path에 집약됐으며 ID는 별도 mono text다.'],
  glitchRects: ['D', '기존 경로 유지(사각형별 색·속채움·점멸 시드가 다름)', '각 rectangle은 랜덤 위치/크기, fill-vs-stroke와 개별 hash 점멸을 가져 합치면 paint 또는 alpha가 달라진다.'],
  concentricSquares: ['D', '기존 경로 유지(사각형별 크기·색·회전·지연이 다름)', '각 outline은 독립 scale/rotation/alpha를 가지며 강조 링만 다른 stroke width/color다.'],
  triangleSpin: ['D', '기존 경로 유지(겹친 삼각형의 회전·색·지연이 다름)', '두 대형 삼각형은 서로 다른 stroke 및 회전 curve, 작은 variant는 별도 orbit marker를 포함한다.'],
  lineBurst: ['B', '이미 충분히 압축', '동일 paint 그룹별 radial segments가 두 개의 H.segCmds path로 묶였고 강조색 그룹은 폭과 alpha가 다르다.'],
  plusGrid: ['D', '기존 경로 유지(강조 십자만 셀 사이를 이동)', '기본 grid는 한 H.segCmds path지만 강조 십자는 별도 위치 key를 가진다.'],
  guides: ['D', '기존 경로 유지(점선 프레임과 네 핸들의 도형·paint가 다름)', '가이드는 H.segCmds path, 핸들은 H.rectCmds stroke path, 두 라벨은 별도 text다.'],
  waveLine: ['D', '기존 경로 유지(두 파형의 위상·진폭·reveal 지연이 다름)', '두 sampleShape는 프레임마다 서로 다른 geometry, phase, amplitude, stroke color/width로 갱신된다.'],
  spiralLine: ['B', '이미 충분히 압축', '나선/사각 나선은 한 editable polyline path이며 회전·scale은 부모가 아닌 그 path에만 key된다.'],
  halftonePatch: ['B', '이미 충분히 압축', '점 집합은 H.dotCmds 단일 fill path로 생성되고 전체가 같은 alpha envelope를 공유한다.'],
  checkerStrip: ['B', '이미 충분히 압축', '체커 셀은 H.rectCmds 단일 fill path로 집약되어 같은 색과 alpha를 공유한다.'],
  beatRing: ['D', '기존 경로 유지(세 링의 시작 위상과 pulse 크기가 다름)', '각 링은 index별 p/r scale/alpha envelope를 계산하므로 path 통합은 독립 pulse를 없앤다.'],
  orbitDots: ['D', '기존 경로 유지(궤도와 각 점의 주기·색·크기가 다름)', 'orbit은 별도 stroke path이고 2–4개 점은 index별 radius, phase, speed, paint를 가진다.'],
  constellation: ['D', '기존 경로 유지(별·연결선·라벨의 paint와 레이어 순서가 다름)', '연결 polyline, fill dot 집합, C-number text가 각기 다른 색과 alpha 시점으로 쌓인다.'],
  confetti: ['A', '이미 충분히 압축', '기존 기본 Duplicator/hidden source를 유지한다. randomDistribution 및 host Random/ColorArray/Oscillator는 seeded R.random 위치·회전·sway/wrap/fade와 같다고 단정하지 않는다.'],
  petals: ['A', '이미 충분히 압축', '기존 기본 Duplicator/hidden source를 유지한다. Native random positions/behaviours는 seeded petal별 방향 drift, wrap, clearance 및 크기/회전 curve와 동등하지 않을 수 있다.'],
  rainStreaks: ['B', '이미 충분히 압축', '24개의 streak는 band별 H.segCmds path 세 개로 묶였고 band별 stroke width·속도·alpha는 달라 더 합치지 않는다.'],
  snow: ['B', '이미 충분히 압축', 'flurry dots는 band별 H.dotCmds 세 path에 집약됐으며 크기·속도·색상 alpha가 band마다 다르다.'],
  lightLeak: ['D', '기존 경로 유지(세 광원 blob의 색·반경·깜박임이 다름)', '세 원은 크기/색/기본 alpha가 다른 별도 circle이며 밝기 modulation도 각 원별 값에 의존한다.'],
  bokeh: ['A', '이미 충분히 압축', '기존 기본 Duplicator/hidden source를 유지한다. Host distribution/Random/ColorArray/Oscillator의 위치·크기·색·twinkle은 seeded per-circle geometry와 drift curve의 동등성 검증이 필요하다.'],
  speedCorner: ['B', '이미 충분히 압축', '모든 속도 다각형이 H.polyCmds 단일 fill path에 모이고 전체에 공통 jitter/alpha만 적용된다.'],
  risingParticles: ['A', '이미 충분히 압축', '기존 기본 Duplicator/hidden source를 유지한다. Native distribution/behaviours는 seeded 개별 초기 위치·상승 속도·sway·sin fade를 재현한다고 가정하지 않는다.'],
  twinkle: ['A', '이미 충분히 압축', '기존 기본 Duplicator/hidden source는 visibleCount>6일 때만 사용된다. Native random placement/pulse는 seeded perimeter placements, clearance 및 개별 blink cycle과 다를 수 있다.'],
  brushStroke: ['B', '이미 충분히 압축', '수백 개의 brush segments가 H.segCmds 기반 단일 stroke path이며 reveal은 공통 scale sampler다.'],
  tapePieces: ['D', '기존 경로 유지(조각별 코너 위치·회전·등장 지연이 다름)', '각 테이프 조각은 코너별 seed geometry와 독립 rotation/scale/alpha 지연을 가진다.'],
  scribbleCircle: ['B', '이미 충분히 압축', '진행형 scribble loop는 한 sampleShape path로 geometry reveal과 alpha를 공유한다.'],
  scribbleUnder: ['D', '기존 경로 유지(밑줄 variant마다 stroke 폭과 reveal 지연이 다름)', 'v=0은 이중 stroke이고 각 stroke의 시작 시간이 달라 path 합치기는 순차 reveal을 바꾼다.'],
  crossOut: ['D', '기존 경로 유지(취소선과 대상 텍스트의 paint·등장 시점이 다름)', '단어 text와 지연된 accent stroke는 별도 레이어여야 텍스트가 먼저 보인다.'],
  highlightMark: ['B', '이미 충분히 압축', '강조 mark는 단일 fill path로 구성되며 방향별 reveal은 한 scale axis만 key한다.'],
  heartsStars: ['D', '기존 경로 유지(기호별 도형·paint·위치·모션이 다름)', 'heart/star, fill/stroke, 크기/색과 개별 bob/rotation/reveal이 seed index마다 다르다.'],
  watermarkKanji: ['D', '기존 경로 유지(문자·글꼴·fill/outline 속성이 텍스트 전용)', '단일 CJK textShape가 script별 font role, fill/outline와 glyph-safe rendering을 사용한다.'],
  verticalStrip: ['D', '기존 경로 유지(문자별 순차 표시와 track/Unicode 보존 필요)', '각 세로 glyph는 문자를 잃지 않고 독립 delay로 나타나며 rule/mark/line-number는 별도 요소다.'],
  bracketsJP: ['D', '기존 경로 유지(좌우·상하 괄호가 반대 방향으로 이동)', '양쪽의 위치와 flip 축이 달라 한 path transform으로 동시 전개할 수 없다.'],
  seal: ['D', '기존 경로 유지(바탕과 CJK 문자 레이어·색·alpha가 다름)', 'seal body fill과 중앙 glyph의 대비 색상 및 alpha track이 별개이며 text rendering이 필요하다.']
};
assert.deepStrictEqual(Object.keys(auditSpec).sort(), names.map(n => n.key).sort(),
  'every recipe needs an explicit evidence-based audit classification');
const auditNotes = {
  reticle: 'Pre-existing, intentionally unchanged: R.env does not define env.step, so env.step % 2 is false; arcs stay at half alpha until lock > 0.97. Reticle core reads the same undefined field with its own fallback.',
  glitchRects: 'Pre-existing, intentionally unchanged: R.env does not define env.step, so the hash-based per-frame visibility expression receives undefined rather than a frame index.',
  speedCorner: 'Pre-existing, intentionally unchanged: R.env does not define env.step, so the seeded jitter expression receives undefined rather than a frame index.'
};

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
        fixture.origin, fixture.count, fixture.palette, fixture.lyric, fixture.vertical, fixture.duration);
      const before = JSON.stringify(a);
      const result = compileResult(current, a, options);
      assert.strictEqual(JSON.stringify(a), before);
      if (['radar', 'confetti', 'petals', 'bokeh', 'risingParticles'].includes(item.key)) {
        assert.strictEqual(result.graph.layers.some(n => n.type === 'duplicator'), mode !== 'legacy',
          `${item.key}: existing native branch must preserve its default/legacy hostProfile behavior`);
      }
      if (item.key === 'twinkle' && fixture.count === 28) {
        assert.strictEqual(result.graph.layers.some(n => n.type === 'duplicator'), mode !== 'legacy',
          'twinkle native branch must preserve its visible-count and legacy hostProfile gates');
      }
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

  const [category, verdict, replacement] = auditSpec[item.key];

  recipes.push(Object.assign({
    key: item.key,
    file: 'cavalry/packs/p_decor_core1.js',
    line: item.line,
    registrations: 1,
    bundleOwner: 'p_decor_core1.js',
    category,
    baselineDefault: delta(metrics(baseResult), emptyBaseline.default),
    baselineLegacy: delta(metrics(legacyResult), emptyBaseline.legacy),
    afterDefault: delta(metrics(afterDefault), emptyBaseline.default),
    afterLegacy: delta(metrics(afterLegacy), emptyBaseline.legacy),
    afterExperimental: delta(metrics(afterExperimental), emptyBaseline.experimental),
    verdict,
    replacementOrReason: replacement,
    verificationState: 'graph-verified / host-unverified / render-unverified'
  }, auditNotes[item.key] ? { note: auditNotes[item.key] } : {}));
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
  const key = r.verdict.startsWith('기존 경로 유지(') ? '기존 경로 유지' : r.verdict;
  out[key] = (out[key] || 0) + 1;
  return out;
}, {});
const categoryCounts = recipes.reduce((out, r) => {
  out[r.category] = (out[r.category] || 0) + 1;
  return out;
}, {});
const allowedVerdict = v => ['전환·호스트 검증', '전환·그래프만 검증(기본 비활성)', '이미 충분히 압축'].includes(v) ||
  /^기존 경로 유지\(.+\)$/.test(v) || /^차단\(.+\)$/.test(v);
assert(recipes.every(r => allowedVerdict(r.verdict) && r.replacementOrReason.length > 0),
  'audit verdicts must use an allowed exact form and every recipe needs a concrete reason');
const audit = {
  batch: 'A',
  files: ['cavalry/packs/p_decor_core1.js'],
  head: '82612056639a91387beaefe094b3c02cba280664',
  verificationState: 'graph-verified / host-unverified / render-unverified',
  emptyBaseline,
  summary: { recipes: recipes.length, categoryCounts, verdictCounts: counts, checks, hostVerified: false, renderVerified: false },
  recipes
};
fs.mkdirSync(path.dirname(auditPath), { recursive: true });
fs.writeFileSync(auditPath, JSON.stringify(audit, null, 2) + '\n');

const report = { pass: true, batch: 'A', recipes: recipes.length, checks, verdictCounts: counts, auditPath };
console.log(JSON.stringify(report));
