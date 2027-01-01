'use strict';

/* Batch B regression test: p_decor_core2.js (55 recipes) + p_decor_x2_xl.js (29) = 84.
   Covers:
   - all 84 recipes in default / legacy / explicit experimental modes
   - Section 4 fixture matrix: counts, 16:9 + 9:16, 24/30/60 fps, seeds, light+dark,
     KO/JA/EN lyrics, vertical + multi-line, delayed origin, flips, short cut, rotated+sx
   - frame-by-frame equivalence against `git show head:` baseline (probe frames for
     unchanged recipes, every frame for the 8 consolidated recipes)
   - exact static consolidations via split-contour world-space comparison
   - native gates (momiji/musicNotes/xlDoubleRule), legacy fallback, hidden sources
   - rest-bounds vs animated-bounds (delayFrames must not move decor) for all 84
   - rotated/non-uniform-sx bounds tracking for representative decor
   - xlLadder ownership (p_requested_decor.js, never p_decor_x2_xl.js)
   - rollback: truncate must clean layers, byId and edges when a recipe throws
   Prints a machine-readable JSON summary; exits non-zero on any failure.
   `--audit` prints the full audit_batch_b.json payload. */

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const files = ['cavalry/packs/p_decor_core2.js', 'cavalry/packs/p_decor_x2_xl.js'];
const head = '82612056639a91387beaefe094b3c02cba280664';
const VS = 'graph-verified / host-unverified / render-unverified';
const audit = process.argv.includes('--audit');
const modes = {
  default: {},
  legacy: { hostProfile: { duplicator: false, subMesh: false } },
  experimental: { hostProfile: { experimentalDecor: true } }
};
const expectedPerFile = {
  'cavalry/packs/p_decor_core2.js': 55,
  'cavalry/packs/p_decor_x2_xl.js': 29
};
/* Recipes with default-on useNativeDecor paths (11 pre-88db9ea + 20 from 88db9ea). */
const NEW_NATIVE = new Set([
  'seigaiha', 'hanabi', 'sensu', 'namiGashira', 'hexGrid', 'spectrumRing', 'spinner',
  'headingTape', 'swatches', 'ruledLines', 'starField', 'moonPhases', 'sunRays',
  'polkaPatch', 'tally',
  'xlHopCorners', 'xlCaliper', 'xlProtractor', 'xlAngleMark', 'xlCutLine'
]);
/* Pre-88db9ea native recipes whose shapeOpacity percent scale or generator.randomSeed
   was fixed by 24346fc. */
const PATCHED_24346FC = new Set(['momiji', 'rainRipples', 'bubbles', 'dandelion', 'fireflies', 'musicNotes']);
const NATIVE = new Set(['rainRipples', 'bubbles', 'dandelion', 'fireflies', 'volumeBars',
  'momiji', 'musicNotes', 'xlTransformBox', 'xlRepeatBars', 'xlDoubleRule', 'xlWingLines',
  ...NEW_NATIVE]);

/* Audit verdict table: key -> [category, Korean reason (D only) | null, English explanation].
   Verdict strings are derived strictly from category:
     A/B -> 이미 충분히 압축, C -> 전환·그래프만 검증(기본 비활성), D -> 기존 경로 유지(<reason>)
   전환·호스트 검증 is never emitted (Cavalry host is not installed on this machine). */
const TABLE = {
  /* --- A: existing default-on native conversions (11) --- */
  rainRipples: ['A', null, 'Default-on HEAD native duplicator with hidden source (6 layers vs 8 legacy fallback); legacy flag disables it. Pre-existing HEAD delta: randomDistribution differs from seeded H.random/clearOf positions.'],
  bubbles: ['A', null, 'Default-on HEAD native duplicator with hidden source (6 layers vs 7 legacy fallback); legacy preserved. Pre-existing HEAD delta: randomDistribution/oscillator replaces per-bubble wrap and H.clearOf.'],
  dandelion: ['A', null, 'Default-on HEAD native duplicator gated to Nn>=5 with hidden source (6 layers vs 8 legacy at default n=1; 6 vs 6 at n=0); legacy preserved. Pre-existing HEAD delta: randomDistribution/oscillator replaces wrap/clearOf.'],
  fireflies: ['A', null, 'Default-on HEAD native duplicator with hidden source (6 layers vs 8 legacy fallback); legacy preserved. Pre-existing HEAD delta: colorArray/oscillator replaces per-firefly radial orbit and clearOf.'],
  volumeBars: ['A', null, 'Default-on HEAD native duplicator gated to nB>=5 with hidden source (7 layers vs 10 legacy fallback); legacy preserved. Pre-existing HEAD delta: uniform shapeScale stagger replaces upward-anchored bar heights and bar-7 alpha 0.3.'],
  momiji: ['A', null, 'HEAD native random-behaviour rig gated to Nn>=9 with hidden source; default params (Nn=5) use the minimal 5-layer fallback; legacy preserved.'],
  musicNotes: ['A', null, 'HEAD native randomDistribution rig gated to Nn>=8 with hidden source; default params (Nn=5) use the 5-layer fallback; legacy preserved.'],
  xlTransformBox: ['A', null, 'Default-on HEAD native handle duplicators (4) with hidden source (9 layers vs 12 legacy fallback); legacy preserved.'],
  xlRepeatBars: ['A', null, 'Default-on HEAD native 2x2 gridDuplicator dots with hidden source (5 layers vs 6 legacy fallback); this batch also merged the 4 bars into 2 single-path layers (-2 layers, animated scale axis shares origin, other axis scale=1).'],
  xlDoubleRule: ['A', null, 'HEAD v===2 diamond 2x2 gridDuplicator with hidden source (default v=0 uses 3 layers vs 4 at HEAD); this batch merged the 2 thick rules into 1 layer (-1 layer, same origin/axis analysis).'],
  xlWingLines: ['A', null, 'Default-on HEAD native wing duplicators (2) with hidden sources and 4 helpers (8 layers vs 10 legacy fallback); legacy preserved. Pre-existing HEAD delta: linear shapeScale stagger replaces symmetric pyramid lengths, pulse, and width taper.'],
  /* --- A: unique-element recipes with no consolidation opportunity (15) --- */
  tsukiKumo: ['A', null, 'Moon, halo and cloud are 3 unique single-path elements with different paints; nothing to merge.'],
  staple: ['A', null, 'Sheet corner and staple wire are distinct single-path elements; already minimal (2 layers).'],
  paperClip: ['A', null, 'Single path layer; no repeated siblings.'],
  starburst: ['A', null, 'Badge and rim use different paints; no same-paint siblings.'],
  cursorClick: ['A', null, 'Cursor arrow (fill) and ripple (animated stroke) differ in paint and timing; 2 layers minimal.'],
  progressBar: ['A', null, 'Track and fill are z-dependent layers with different paints; 2 layers minimal.'],
  notifBell: ['A', null, 'Bell body and accent badge differ in paint; 2 layers minimal.'],
  likeCounter: ['A', null, 'Single heart path layer.'],
  xlBubbleLine: ['A', null, 'Single outline path layer.'],
  xlSlur: ['A', null, 'Single slur path layer.'],
  xlPlumb: ['A', null, 'Ceiling, string and bob use different paints; 3 layers minimal.'],
  xlCompass: ['A', null, 'Circle, legs, hub and tip are 4 distinct-paint elements; 4 layers minimal.'],
  xlHandArrow: ['A', null, 'Shaft (stroke) and head (fill) differ in paint; 2 layers minimal.'],
  xlPennant: ['A', null, 'Pole, base and flag are 3 distinct-paint elements; 3 layers minimal.'],
  xlCheckBox: ['A', null, 'Outline (stroke) and tick (fill, animated) differ in paint/timing; 2 layers minimal.'],
  /* --- B: already packed at HEAD or statically consolidated this batch (32) --- */
  seigaiha: ['B', null, 'Single path layer with 528 packed tile subpaths; already fully consolidated.'],
  asanoha: ['B', null, 'Mesh packed into one path (330 subpaths) plus rim; no same-paint siblings.'],
  shimenawa: ['B', null, 'Merged Shide 0/1/2 into one multi-subpath path (-2 layers); zero-area overlap, identical paint and alpha keys.'],
  sensu: ['B', null, 'Leaf and 15 ribs already packed as single paths; 3 layers.'],
  namiGashira: ['B', null, 'All 13 crests packed in one path (1 layer).'],
  hexGrid: ['B', null, 'Outline (18 subpaths) and lit cells packed; no mergeable siblings.'],
  spectrumRing: ['B', null, '46 bars packed in one path; remaining layers have distinct paints.'],
  spinner: ['B', null, '12 blades packed in one path (4 layers).'],
  headingTape: ['B', null, '22 ticks packed in one path; pointer distinct.'],
  glyphLock: ['B', null, '2 single-path layers with distinct paints.'],
  circuit: ['B', null, 'Traces (5) and pads (5) packed; 2 layers.'],
  ruledLines: ['B', null, '12 lines packed in one path; margin distinct.'],
  punchHoles: ['B', null, 'Merged Punch ring 0/1 and Punch hole 0/1 into 2 layers (-2); concentric ring-below-hole z preserved.'],
  vines: ['B', null, 'Stem and 10 leaves packed; 2 layers.'],
  moonPhases: ['B', null, '8 outlines and 7 phases packed into single paths; 4 layers.'],
  sunRays: ['B', null, 'All 16 rays packed in one path (1 layer).'],
  zigzagRibbon: ['B', null, 'Back and front already single paths; 2 layers.'],
  polkaPatch: ['B', null, '18 dots packed in one path (1 layer).'],
  stripeCircle: ['B', null, 'Fill (16 subpaths), shade and rim packed; 4 layers.'],
  decoCorners: ['B', null, '8 corner lines packed in one path; 2 layers.'],
  loopArrows: ['B', null, 'Merged Loop arc 0/1 into one rig-child path (-1); identical paint/timing, disjoint arcs.'],
  toggleSwitch: ['B', null, 'Merged Toggle pill 0/1 into one path (-1); knobs stay above pills, labels horizontally disjoint.'],
  mediaControls: ['B', null, 'Merged Pause L/R + Skip -1/1 into one path (-3); disjoint fills, ring z preserved.'],
  xlGapFrame: ['B', null, 'Single path layer (4 frame subpaths).'],
  xlDashTrack: ['B', null, '71 dashes packed in one path; start/runner distinct.'],
  xlFocusHunt: ['B', null, '8 corners and 8 locked markers packed; 4 layers.'],
  xlBezier: ['B', null, 'Merged hA/hB handles, 2 anchors and 2 knobs into 3 paths (-3); curve stays below handles.'],
  xlCaliper: ['B', null, '52 ticks packed in one path; jawMov and vernier share segment at xbT (cannot merge without stroke overlap); 7 layers.'],
  xlProtractor: ['B', null, '37 ticks packed in one path; base/arc/needle/hub distinct.'],
  xlAngleMark: ['B', null, '17 base ticks packed in one path; 5 layers.'],
  xlLevel: ['B', null, 'Marks packed; tube/bubble distinct (4 layers).'],
  xlSeam: ['B', null, 'All 205 stitches packed in one path (1 layer).'],
  /* --- D: repeated siblings that are genuinely independent (26) --- */
  kamon: ['D', '원·원2 선폭 1.5u/0.8u 상이 및 alpha 키/정적 0.55 알파 분기', 'Ring (1.5u) and ring2 (0.8u) use different stroke widths and keyed vs static alpha.'],
  hanabi: ['D', '폭죽 2기 각각 고유 지연·3색페인트 분기', 'Two bursts with independent delay keys and 3-color paint branching.'],
  chochin: ['D', '등롱별 독립 흔들림 리그·줄 길이·페이드 지연·가사 문자', 'Three lanterns (2-4) each have their own swaying rig null (distinct freq/phase), random cord length, idx*0.08 fade delay, and lyric character.'],
  kasumi: ['D', '띠별 이동 방향·등장 지연 0.12s 분기', 'Three cloud bands (2-3) have alternating slide directions and independent idx*0.12s entry-delay keys.'],
  dataColumns: ['D', '행별 고유 지연 6종 키 및 강조 행 색 분기', 'Six rows with unique hex strings, independent idx*0.04s delay keys, and accent color on row 0.'],
  atomOrbit: ['D', '궤도별 기울기 리그·전자 속도/위상 분기', 'Three tilted orbit plane nulls (60 deg apart), three electrons with distinct speeds/phases, nucleus, and label.'],
  sonarArcs: ['D', '좌우 중심 상이·파형별 색 및 위상 차 분기', 'Left/right sides have different scale centres; each side has 3 waves with accent on index 0 and staggered phase offsets.'],
  swatches: ['D', '6색×2종 페인트로 동일 페인트 조건 불충족', 'Six colors x two variants = 12 distinct fills plus 7 text labels; no identical-paint siblings.'],
  registration: ['D', '판 3종 3색 분기 및 잠금 이동 방향 상이', 'Three plates with 3 distinct colors (acc/acc2/fg) and 3 distinct lock slide directions (shared delay 0.05s).'],
  indexTabs: ['D', '탭 5종 2색 분기 및 고유 지연 5종 키', 'Five tabs with accent on active tab, dim on others, independent idx*0.06s delays, and 5 distinct labels.'],
  cloudPuffs: ['D', '구름별 반대 표류 방향 분기', 'Two clouds (2-3) with opposite horizontal drift directions (same entry timing).'],
  starField: ['D', '원근층 3종 반경·알파·반짝임 주기 상이', 'Three depth layers sharing color but differing in dot radius (1.2/1.9/2.8u), base alpha (0.45/0.65/0.9), and twinkle frequency/phase.'],
  smoke: ['D', '연기 가닥별 수평 흔들림 위상·경로 상이', 'Two wisps (2-3) with distinct noise paths and distinct sway phases (ltb + w).'],
  memphis: ['D', '6조각 3형상·3색·랜덤 회전 분기', 'Six shapes cycling 3 geometries (zigzag/triangle/circle) and 3 colors (acc/acc2/fg) with seeded rotations.'],
  halfCircles: ['D', 'HalfCircle 2가 1·3 사이 z로 겹쳐 병합 시 z 순서 변경', 'HalfCircle 2 sits on the z-axis between overlapping stroke arcs 1 and 3; merging 1 and 3 would reorder z.'],
  tally: ['D', '획별 0.14s 고유 stagger 지연 10종', 'Ten strokes across 5 distinct geometries with per-stroke 0.14s stagger delays.'],
  windowChrome: ['D', '창 버튼 3종 3색 분기(정적 동일 타이밍)', 'Frame, bar, divider, title text, and 3 static buttons using 3 distinct colors (acc/acc2/sub); no identical-paint siblings.'],
  xlHopCorners: ['D', '모서리 4종 이산 스텝 점등 및 점 지연 분기', 'Four corners toggle via discrete step-active hopping (floor(q.t/0.85)) and 4 dots have idx*0.05s fade delays.'],
  xlSketchBox: ['D', '스케치 획 8종 고유 지터 경로 및 지연 8종 키', 'Eight jittered strokes (different random paths) with independent side*0.12 + pass*0.5s delays.'],
  xlCurlyBrace: ['D', '좌우 중괄호 앵커 및 슬라이드 방향 반대', 'Left/right braces scale from opposite anchors with opposite slide directions (shared entry duration).'],
  xlNestBracket: ['D', '중첩괄호 6종 선폭 3종·지연/위상·슬라이드 방향 상이', 'Six same-color brackets differing in stroke width (4.6/3.4/2.2u), delay (idx*0.07s), pulse phase (idx*0.9), and slide side.'],
  xlArrowRules: ['D', '상하 화살표 방향 반대 및 지연 0.2s 분기', 'Upper/lower arrow shafts and heads move in opposite directions with distinct delays (0s vs 0.2s).'],
  xlHairpin: ['D', '공유 꼭짓점 선 겹침으로 페이드 시 알파 누적 변화', 'Both arms share vertex p0 and overlap within stroke width; merging would alter alpha accumulation during exit fade (q.o<0.5).'],
  xlEdgeTether: ['D', 'tether별 지연·축 방향·노드 위치 독립', 'Each tether (2-4) has an independent idx*0.07s delay, scale axis (dx/dy), and anchor node circle.'],
  xlAccentTicks: ['D', '눈금별 각도·지연 0.03s·방사 이동 독립', 'Default 1 corner x 3 ticks (max 3x3), each with distinct angle, i*0.03s delay, and radial nudge vector.'],
  xlCutLine: ['D', '가위날 2기 반대 회전 리그 및 선·고리 선폭 겹침', 'Two scissor blades rotate symmetrically on separate hinge nulls; blade line and loop strokes overlap near the handle junction.']
};

function verdictOf(entry) {
  if (entry[0] === 'D') return '기존 경로 유지(' + entry[1] + ')';
  if (entry[0] === 'C') return '전환·그래프만 검증(기본 비활성)';
  return '이미 충분히 압축';
}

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
  // build_cavalry.py loads sorted native modules, sorted packs, then assembly.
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
  assert.equal(owners.size, 261, 'bundle must register 261 unique decor recipes');
  assert.equal(Object.keys(registry.manifest().decor).length, owners.size);
  for (const registrations of owners.values()) assert.equal(registrations.length, 1, 'no duplicate registrations');
  for (const file of files) {
    assert.equal(recipes.filter(row => row.file === file).length, expectedPerFile[file], file + ' recipe count');
  }
  for (const recipe of recipes) {
    const registrations = owners.get(recipe.key);
    assert.deepEqual(registrations, [recipe.file], recipe.key + ' ownership');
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
const mono = { key: 'mono', family: 'Batch B Mono', style: 'Medium' };
const font = { key: 'body', family: 'Batch B Multilingual', style: 'Regular' };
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
  { id: 'short', fps: 60, text: 'ABCD', origin: 7, frames: 1, params: { n: 1, seed: 71 } },
  { id: 'min-n0', fps: 24, text: 'AB', params: { n: 0, seed: 71 }, origin: 0 },
  { id: 'rotated-sx', fps: 30, text: '回転テスト AB', rotation: 15, sx: 1.4, origin: 6,
    params: { n: 2, seed: 71, right: true, low: true } }
];

function assembly(fixture, name, params) {
  const { fps, text, portrait, vertical, align, palette = dark, origin = 0,
    rotation = 0, sx = 1 } = fixture;
  const p = params !== undefined ? params : (fixture.params || {});
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const start = fixture.start ?? Math.max(0, origin);
  const end = start + (fixture.frames ?? Math.round(fps * 2.2));
  return {
    format: 'jizura.cavalry.assembly', version: 2, title: 'Batch B graph regression',
    composition: { width, height, fps, frameCount: end },
    style: { schemes: [palette], fx: { motion: 0.7, decor: 0.65 } },
    cuts: [{
      id: 'cut', start, end, origin, sourceEnd: end, inFrames: fixture.inFrames ?? Math.round(fps * 0.25),
      outFrames: fixture.outFrames ?? Math.round(fps * 0.32),
      source: { text, lineText: text, layout: 'graphics', seed: 71 }, line: 2,
      layoutInstruction: { name: 'graphics' },
      nodes: [{ id: 'lyric', kind: 'text', text, font, x: width / 2, y: height / 2, size: 74,
        sx, rotation, delayFrames: 0, track: 0.08, lead: 1.4, align: align || 'center',
        vertical: !!vertical, color: palette.fg }],
      presets: { decor: name ? [{ name, params: p }] : [] }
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
  assert.equal(Object.keys(graph.byId).length, graph.layers.length, 'byId must match layers');
  for (const layer of graph.layers) assert.equal(graph.byId[layer.id], layer);
  for (const edge of graph.edges) assert(graph.byId[edge.from] && graph.byId[edge.to], 'dangling edge');
  for (const layer of graph.layers.filter(node => node.type === 'duplicator')) {
    const inputs = graph.edges.filter(edge => edge.to === layer.id && edge.input === 'shapes');
    assert(inputs.length > 0, layer.name + ' has no source');
    const stack = inputs.map(edge => edge.from);
    const seen = new Set();
    let leafShapes = 0;
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      const src = graph.byId[id];
      if (src.type === 'duplicator') {
        const sub = graph.edges.filter(edge => edge.to === src.id && edge.input === 'shapes');
        assert(sub.length > 0, src.name + ' has no source');
        for (const edge of sub) stack.push(edge.from);
      } else {
        leafShapes++;
        assert.equal(src.attrs.hidden, true, layer.name + ' source ' + src.name + ' must be hidden');
      }
    }
    assert(leafShapes > 0, layer.name + ' must resolve to at least one hidden source shape');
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

const graphJSON = ({ graph }) => JSON.stringify([graph.layers, graph.edges]);
/* Decor-only view: cut root is 'cut', Camera rig is 'cut / Camera*'. */
const decorJSON = ({ graph }) => JSON.stringify(graph.layers.filter(
  n => n.name.startsWith('cut / ') && !n.name.startsWith('cut / Camera')));
const at = (layer, attribute, frame, fallback) => current.sandbox.JZSceneTools.value(layer, attribute, frame, fallback);
const layersNamed = (graph, prefix) => graph.layers.filter(n => n.name.startsWith('cut / ' + prefix));
function layerIndex(graph, name) {
  const i = graph.layers.findIndex(n => n.name === name);
  assert(i >= 0, 'expected layer ' + name);
  return i;
}
function close(actual, expected, message) {
  assert(Math.abs(actual - expected) < 1e-8, message + ': expected ' + expected + ', got ' + actual);
}

/* Recipes whose emission order changed when siblings were consolidated: contour order is
   normalised for comparison, with explicit z-order asserts kept for the pairs that overlap. */
const mergedPaths = {
  shimenawa: /^cut \/ Shide/,
  punchHoles: /^cut \/ Punch (?:ring|hole)/,
  loopArrows: /^cut \/ Loop arc/,
  toggleSwitch: /^cut \/ Toggle pill/,
  mediaControls: /^cut \/ (?:Media controls|Pause [LR]|Skip -?\d)/,
  xlBezier: /^cut \/ xlBezier (?:h|anchor|knob)/,
  xlDoubleRule: /^cut \/ xlDouble thick/,
  xlRepeatBars: /^cut \/ xlRepeat bar/
};
const orderFlexible = new Set(['punchHoles', 'toggleSwitch', 'xlRepeatBars']);
/* Group size for inter-member overlap checks: shimenawa baseline layers each hold 4 stacked
   rects whose strokes already touch inside one Shide i layer, so overlap is checked between
   4-rect shide groups rather than intra-shide rects. */
const overlapGroupSize = { shimenawa: 4 };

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

const round = v => Math.round(v * 1e6) / 1e6;

/* Segment sampling for stroke-only overlap: curved strokes whose axis-aligned
   bboxes touch may still be disjoint (e.g. loop arcs), so fall back to minimum
   centerline segment distance, mirroring the merge finder's proof. */
function segsOf(commands) {
  const segs = [];
  let cur = null, start = null;
  const bez = (p0, p1, p2, p3) => {
    const out = [];
    for (let i = 1; i <= 12; i++) {
      const t = i / 12, k = 1 - t;
      out.push([k * k * k * p0[0] + 3 * k * k * t * p1[0] + 3 * k * t * t * p2[0] + t * t * t * p3[0],
        k * k * k * p0[1] + 3 * k * k * t * p1[1] + 3 * k * t * t * p2[1] + t * t * t * p3[1]]);
    }
    return out;
  };
  for (const cmd of commands) {
    if (cmd[0] === 'M') { cur = [cmd[1], cmd[2]]; start = cur; continue; }
    if (cmd[0] === 'L') { const p = [cmd[1], cmd[2]]; segs.push([cur, p]); cur = p; continue; }
    if (cmd[0] === 'C') {
      const p3 = [cmd[5], cmd[6]];
      const pts = bez(cur, [cmd[1], cmd[2]], [cmd[3], cmd[4]], p3);
      let prev = cur;
      for (const p of pts) { segs.push([prev, p]); prev = p; }
      cur = p3; continue;
    }
    if (cmd[0] === 'Q') {
      const p2 = [cmd[3], cmd[4]], pts = [];
      for (let i = 1; i <= 12; i++) {
        const t = i / 12, k = 1 - t;
        pts.push([k * k * cur[0] + 2 * k * t * cur[0] + t * t * p2[0],
          k * k * cur[1] + 2 * k * t * cur[1] + t * t * p2[1]]);
      }
      let prev = cur;
      for (const p of pts) { segs.push([prev, p]); prev = p; }
      cur = p2; continue;
    }
    if (cmd[0] === 'Z') { if (cur && start) segs.push([cur, start]); cur = start; continue; }
  }
  return segs;
}
function ptSeg(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}
const segDist = (sa, sb) => Math.min(
  ptSeg(sa[0][0], sa[0][1], sb[0], sb[1]), ptSeg(sa[1][0], sa[1][1], sb[0], sb[1]),
  ptSeg(sb[0][0], sb[0][1], sa[0], sa[1]), ptSeg(sb[1][0], sb[1][1], sa[0], sa[1]));

/* World-space bake for consolidated layers: Cavalry transforms a layer as
   world = parent · (rotation · scale · local + position) (see JZSceneTools.matrix).
   Baking rotation/scale/position into each subpath makes a merged layer and its
   baseline members compare as identical world contours regardless of which helper
   baked coordinates. Verified for the animated merges: the animated scale axis
   always shares its position component between members, the differing axis has
   scale=1, so baking is exact for every frame. */
function paintState(graph, frame, split, label = '') {
  return Array.from(graph.layers).filter(n => frame >= n.start && frame < n.end && !n.attrs.hidden)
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
      const [px, py] = state.position;
      const [sx, sy] = state.scale;
      const rot = state.rotation * Math.PI / 180;
      const cs = Math.cos(rot), sn = Math.sin(rot);
      const transform = cmd => {
        const out = [cmd[0]];
        for (let i = 1; i + 1 < cmd.length; i += 2) {
          const xs = sx * cmd[i], ys = sy * cmd[i + 1];
          out.push(round(px + cs * xs - sn * ys), round(py + sn * xs + cs * ys));
        }
        return out;
      };
      const paths = splitSubpaths(n.commands).map(p => p.map(transform));
      const strokeW = n.attrs.stroke ? (n.attrs['stroke.width'] || 1) : 0;
      const strokeOnly = !!n.attrs.stroke && !n.attrs.fill;
      const gSize = overlapGroupSize[label] || 1;
      const groups = [];
      for (let i = 0; i < paths.length; i += gSize) groups.push(paths.slice(i, i + gSize));
      const groupBoxes = groups.map(gp => {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const p of gp) {
          const b = bboxOf(p, strokeOnly ? strokeW * 0.5 + 0.25 : strokeW * 0.5);
          x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
        }
        return [x0, y0, x1, y1];
      });
      for (let i = 0; i < paths.length; i++) {
        assert.equal(paths[i][0][0], 'M', 'split subpath must start with M in ' + n.name);
        if (n.attrs.fill && !n.attrs.stroke) assert.equal(paths[i].at(-1)[0], 'Z', 'closed fill in ' + n.name);
      }
      for (let i = 0; i < groups.length; i++) {
        for (let j = 0; j < i; j++) {
          const [ax0, ay0, ax1, ay1] = groupBoxes[j];
          const [bx0, by0, bx1, by1] = groupBoxes[i];
          // Zero-area contact (touching) cannot change alpha accumulation and is allowed;
          // real area overlap would compound alpha across subpaths and is rejected.
          // EPS absorbs the 1e-6 bake rounding at exactly-touching edges.
          const EPS = 1e-6;
          const bboxDisjoint = ax1 <= bx0 + EPS || bx1 <= ax0 + EPS
            || ay1 <= by0 + EPS || by1 <= ay0 + EPS;
          if (bboxDisjoint) continue;
          if (!strokeOnly) {
            assert(false, 'merged contours overlap in ' + n.name + ' (' + label + ') @' + frame);
          }
          const need = strokeW + 0.25;
          const sa = groups[j].flatMap(segsOf), sb = groups[i].flatMap(segsOf);
          let min = Infinity;
          for (const x of sa) {
            for (const y of sb) {
              min = Math.min(min, segDist(x, y));
              if (min <= need) break;
            }
            if (min <= need) break;
          }
          assert(min > need, 'merged contours overlap in ' + n.name + ' (' + label + ') @' + frame);
        }
      }
      const base = { ...state, position: [0, 0], rotation: 0, scale: [1, 1], commands: null };
      return paths.map(commands => ({ ...base, name: 'static contour', commands }));
    });
}

function sameFrames(actual, expected, frames, description, split, normalizeOrder, recipeKey = '') {
  for (const frame of frames) {
    let actualState = paintState(actual.graph, frame, split, recipeKey);
    let expectedState = paintState(expected.graph, frame, split, recipeKey);
    assert.equal(actualState.filter(n => n.visible).length, expectedState.filter(n => n.visible).length,
      description + ' visible count at frame ' + frame);
    if (normalizeOrder) {
      const rank = row => (row.name === 'static contour'
        ? row.paint.join('|') + ':' + bboxOf(row.commands).join(',') : row.name);
      actualState = actualState.slice().sort((a, b) => rank(a).localeCompare(rank(b)));
      expectedState = expectedState.slice().sort((a, b) => rank(a).localeCompare(rank(b)));
    }
    assert.equal(JSON.stringify(actualState), JSON.stringify(expectedState),
      description + ' frame ' + frame);
  }
}

/* First frame, reveal boundary, steady state, exit start/mid, last frame, plus
   half-second beat boundaries (env cycles) around the reveal. */
function probeFrames(cut, fps) {
  const exit = cut.sourceEnd - cut.outFrames;
  const probes = [cut.start, cut.start + 1,
    cut.origin + cut.inFrames - 1, cut.origin + cut.inFrames,
    cut.origin + Math.round(fps * 0.45),
    exit - 1, exit, exit + Math.floor(cut.outFrames / 2), cut.end - 1];
  for (let f = cut.origin; f < cut.end; f += fps / 2) probes.push(Math.ceil(f) - 1, Math.ceil(f), Math.ceil(f) + 1);
  return [...new Set(probes)].filter(f => f >= cut.start && f < cut.end);
}

const allFrames = cut => Array.from({ length: cut.end - cut.start }, (_, i) => cut.start + i);

/* Rest bounds vs animated bounds: decor must be built from V.rest bounds, so a
   changed text delayFrames may only move the lyric layers, never the decor. */
function checkRestBounds(input, compiled) {
  const delayed = JSON.parse(JSON.stringify(input));
  delayed.cuts[0].nodes[0].delayFrames = 45;
  const moved = compile(current.runtime, delayed, modes.default);
  graphCompiles++;
  assert.equal(decorJSON(moved), decorJSON(compiled),
    input.cuts[0].presets.decor[0].name + ' decor must track rest bounds, not animated bounds');
  assert.notEqual(graphJSON(moved), graphJSON(compiled),
    input.cuts[0].presets.decor[0].name + ' text layers must change with delayFrames');
  restBoundsChecks++;
}

/* Rotated lyric text and non-uniform sx change V.rest bounds -> bounds-tracking
   decor must be re-placed. (All 84 also run through the rotated-sx fixture for
   baseline equivalence; this asserts sensitivity itself.) */
function checkBoundsTracking() {
  const sensitive = ['progressBar', 'toggleSwitch', 'loopArrows', 'xlBezier',
    'xlGapFrame', 'spectrumRing', 'windowChrome', 'headingTape'];
  for (const key of sensitive) {
    const base = assembly(fixtures[0], key);
    const a = compile(current.runtime, base, modes.default);
    const rotated = JSON.parse(JSON.stringify(base));
    rotated.cuts[0].nodes[0].rotation = 15;
    rotated.cuts[0].nodes[0].sx = 1.4;
    const vertical = JSON.parse(JSON.stringify(base));
    vertical.cuts[0].nodes[0].vertical = true;
    const multiline = JSON.parse(JSON.stringify(base));
    multiline.cuts[0].nodes[0].text = '夜明けの\n蓋を開けて';
    multiline.cuts[0].source.text = '夜明けの\n蓋を開けて';
    const shortTxt = JSON.parse(JSON.stringify(base));
    shortTxt.cuts[0].nodes[0].text = 'A';
    shortTxt.cuts[0].source.text = 'A';
    const b = compile(current.runtime, rotated, modes.default);
    const v = compile(current.runtime, vertical, modes.default);
    const m = compile(current.runtime, multiline, modes.default);
    const s = compile(current.runtime, shortTxt, modes.default);
    graphCompiles += 5;
    assert.notEqual(decorJSON(a), decorJSON(b),
      key + ' decor must track rotated / non-uniform-sx rest bounds');
    assert.notEqual(decorJSON(a), decorJSON(v),
      key + ' decor must track vertical writing rest bounds');
    assert.notEqual(decorJSON(a), decorJSON(m),
      key + ' decor must track multi-line rest bounds');
    assert.notEqual(decorJSON(a), decorJSON(s),
      key + ' decor must track short 1-2 char rest bounds');
  }
  boundsChecks += sensitive.length * 4;
}

/* Native gate behaviour: gates open only for the documented params; the legacy
   flag always disables the native path and never changes a non-native recipe. */
function checkNativeGates() {
  const cases = [
    ['momiji', { n: 5 }, true],        // Nn = 4 + 5 = 9 >= 9
    ['momiji', {}, false],             // Nn = 5, gate closed
    ['musicNotes', { n: 2 }, true],    // Nn = min(8, 5 + 4) = 8
    ['musicNotes', {}, false],         // Nn = 5, gate closed
    ['xlDoubleRule', { v: 2 }, true],  // diamond gridDuplicator
    ['xlDoubleRule', { v: 1 }, false]  // diamonds drawn as plain paths
  ];
  for (const [key, params, native] of cases) {
    const input = assembly(fixtures[0], key, params);
    const d = compile(current.runtime, input, modes.default);
    const l = compile(current.runtime, input, modes.legacy);
    graphCompiles += 2;
    const label = key + ' ' + JSON.stringify(params);
    assert.equal(metrics(l).duplicators, 0, label + ' legacy must disable the native path');
    if (native) {
      assert(metrics(d).duplicators > 0, label + ' native gate must open');
      assert.notEqual(graphJSON(d), graphJSON(l), label + ' native must differ from fallback');
    } else {
      assert.equal(graphJSON(d), graphJSON(l), label + ' closed gate must equal the fallback');
    }
  }
  nativeGateChecks += cases.length;
}

/* Rollback: a recipe throwing mid-build must leave no residue — truncate cleans
   layers, byId and edges, and the following dispatch still succeeds. */
function rollback() {
  const key = '__batchBThrows';
  current.registry.register('decor', key, { source: 'test', scope: 'cut', build(c) {
    const first = c.graph.add('null', 'rollback parent', c.parent, c.cut.start, c.cut.end, {});
    const second = c.graph.add('null', 'rollback child', first, c.cut.start, c.cut.end, {});
    c.graph.connect(first, 'id', second, 'shapes');
    throw new Error('intentional Batch B rollback');
  } });
  const input = assembly(fixtures[0], 'seigaiha');
  input.cuts[0].presets.decor.push({ name: 'punchHoles' });
  const clean = compile(current.runtime, input, modes.default).graph;
  input.cuts[0].presets.decor.splice(1, 0, { name: key });
  const failed = compile(current.runtime, input, modes.default, ['intentional Batch B rollback']);
  assert.equal(failed.report.errors[0].label, 'decor:' + key);
  assert.equal(failed.report.errors[0].kind, 'recipe');
  assert.deepEqual(Array.from(failed.graph.layers, n => n.name), Array.from(clean.layers, n => n.name),
    'truncate must clean layers');
  assert.equal(Object.keys(failed.graph.byId).length, Object.keys(clean.byId).length,
    'truncate must clean byId');
  assert.equal(JSON.stringify(failed.graph.edges), JSON.stringify(clean.edges),
    'truncate must clean edges');
  assert.equal(failed.report.built['decor:punchHoles'], 1, 'dispatch after rollback must succeed');
}

const current = loadRuntime();
const baseline = loadRuntime(true);
const emptyBaseline = Object.fromEntries(Object.entries(modes).map(([mode, profile]) => [
  mode, metrics(compile(current.runtime, assembly(fixtures[0]), profile))
]));
for (const [mode, profile] of Object.entries(modes)) {
  assert.deepEqual(metrics(compile(baseline.runtime, assembly(fixtures[0]), profile)), emptyBaseline[mode],
    'baseline empty graph must match current empty graph in ' + mode);
}

/* ---- Audit table consistency (enforced on every run) ---- */
assert.equal(current.recipes.length, 84, 'exactly 84 recipes in the two owned packs');
const categoryCounts = { A: 0, B: 0, C: 0, D: 0 };
const verdictCounts = {};
for (const recipe of current.recipes) {
  const entry = TABLE[recipe.key];
  assert(entry, 'missing audit table entry for ' + recipe.key);
  categoryCounts[entry[0]]++;
  const verdict = verdictOf(entry);
  const allowed = verdict === '전환·그래프만 검증(기본 비활성)' || verdict === '이미 충분히 압축'
    || verdict === '차단(필요한 증거)' || verdict.startsWith('기존 경로 유지(');
  assert(allowed, recipe.key + ' verdict must be one of the 5 allowed Korean strings: ' + verdict);
  assert.notEqual(verdict, '전환·호스트 검증', 'host verdict forbidden while host is not installed');
  if (entry[0] === 'D') assert(entry[1] && entry[1].length > 4, recipe.key + ' needs a real Korean reason');
  assert(entry[2] && entry[2].length > 4, recipe.key + ' needs an English explanation');
  verdictCounts[verdict] = (verdictCounts[verdict] || 0) + 1;
}
assert.deepEqual(categoryCounts, { A: 26, B: 32, C: 0, D: 26 }, 'category distribution');
for (const recipe of current.recipes) assert(TABLE[recipe.key], recipe.key);

/* xlLadder ownership: lives in p_requested_decor.js, never in p_decor_x2_xl.js. */
assert.deepEqual(current.owners.get('xlLadder'), ['cavalry/packs/p_requested_decor.js'],
  'xlLadder must be owned solely by p_requested_decor.js');
assert(!current.recipes.some(row => row.key === 'xlLadder'), 'xlLadder must not be registered by owned packs');
assert(!fs.readFileSync(path.join(root, 'cavalry/packs/p_decor_x2_xl.js'), 'utf8').includes("reg('xlLadder'"),
  'p_decor_x2_xl.js must not contain xlLadder');

let graphCompiles = 0;
let baselineRecipeCompiles = 0;
let frameComparisons = 0;
let restBoundsChecks = 0;
let boundsChecks = 0;
let nativeGateChecks = 0;

for (const recipe of current.recipes) {
  const key = recipe.key;
  const split = mergedPaths[key];
  const isNative = NATIVE.has(key);
  for (const [fixtureIndex, fixture] of fixtures.entries()) {
    const input = assembly(fixture, key);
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
      const repeat = compile(current.runtime, input, modes.default);
      graphCompiles++;
      assert.equal(graphJSON(compiled.default), graphJSON(repeat), key + ' same seed produced a different graph');
      /* No experimental-gated paths exist in Batch B: experimental must equal default. */
      assert.equal(graphJSON(compiled.default), graphJSON(compiled.experimental),
        key + ' experimental must equal default (no experimental paths)');
      /* Legacy semantics: turns off native paths only. */
      if (isNative) {
        assert.equal(metrics(compiled.legacy).duplicators, 0,
          key + ' legacy must disable native duplicators');
        if (metrics(compiled.default).duplicators > 0) {
          assert.notEqual(graphJSON(compiled.default), graphJSON(compiled.legacy),
            key + ' active native path must differ from the legacy fallback');
        } else {
          assert.equal(graphJSON(compiled.default), graphJSON(compiled.legacy),
            key + ' closed native gate must equal the legacy fallback');
        }
      } else {
        assert.equal(graphJSON(compiled.default), graphJSON(compiled.legacy),
          key + ' legacy flag must not change a non-native recipe');
      }
      /* Frame-by-frame equivalence against the git-show baseline. */
      const bDefault = compile(baseline.runtime, input, modes.default);
      baselineRecipeCompiles++;
      if (NEW_NATIVE.has(key)) {
        /* 88db9ea converted these to default-on native duplicators; verify the legacy
           fallback matches the 8261205 baseline (checked below for fixture 0 and here
           for every fixture). */
        const bLeg = compile(baseline.runtime, input, modes.legacy);
        if (split) {
          const frames = allFrames(cut);
          sameFrames(compiled.legacy, bLeg, frames, key + ' legacy vs baseline',
            split, orderFlexible.has(key), key);
          frameComparisons += frames.length;
        } else if (key === 'ruledLines') {
          // 88db9ea moved Ruled margin above the native/legacy branch; frames match order-insensitively.
          const frames = probeFrames(cut, fixture.fps);
          sameFrames(compiled.legacy, bLeg, frames, key + ' legacy vs baseline frames', null, true, key);
          frameComparisons += frames.length;
        } else {
          assert.equal(graphJSON(compiled.legacy), graphJSON(bLeg), key + ' baseline legacy changed');
          const frames = probeFrames(cut, fixture.fps);
          sameFrames(compiled.legacy, bLeg, frames, key + ' legacy vs baseline frames', null, false);
          frameComparisons += frames.length;
        }
      } else if (PATCHED_24346FC.has(key)) {
        /* 24346fc fixed shapeOpacity oscillators (0-100 scale) and integer randomSeed.
           Verify legacy matches 8261205 exactly and verify shapeOpacity scale + seed. */
        const bLeg = compile(baseline.runtime, input, modes.legacy);
        assert.equal(graphJSON(compiled.legacy), graphJSON(bLeg), key + ' baseline legacy changed');
        for (const edge of compiled.default.graph.edges) {
          const src = compiled.default.graph.byId[edge.from];
          if (src && src.type === 'oscillator' && edge.input === 'shapeOpacity') {
            assert(src.attrs.amplitude > 1 && src.attrs.offset > 1,
              key + ' shapeOpacity oscillator must use 0-100 percent scale');
          }
        }
        for (const dup of compiled.default.graph.layers.filter(n => n.type === 'duplicator')) {
          if (dup.attrs['generator.randomSeed'] !== undefined) {
            assert.equal(dup.attrs['generator.randomSeed'], dup.attrs['generator.randomSeed'] | 0,
              key + ' generator.randomSeed must be a 32-bit integer');
          }
        }
      } else if (split) {
        const frames = allFrames(cut);
        sameFrames(compiled.default, bDefault, frames, key + ' default vs baseline',
          split, orderFlexible.has(key), key);
        frameComparisons += frames.length;
        if (fixtureIndex === 0) {
          assert(compiled.default.graph.layers.length < bDefault.graph.layers.length,
            key + ' failed to reduce layers');
        } else {
          assert(compiled.default.graph.layers.length <= bDefault.graph.layers.length,
            key + ' increased layers');
        }
      } else {
        assert.equal(graphJSON(compiled.default), graphJSON(bDefault), key + ' baseline default changed');
        const frames = probeFrames(cut, fixture.fps);
        sameFrames(compiled.default, bDefault, frames, key + ' default vs baseline frames', null, false);
        frameComparisons += frames.length;
      }
      if (fixtureIndex === 0) {
        const bLegacy = compile(baseline.runtime, input, modes.legacy);
        baselineRecipeCompiles++;
        recipe.baselineDefault = metrics(bDefault, emptyBaseline.default);
        recipe.baselineLegacy = metrics(bLegacy, emptyBaseline.legacy);
        if (split) {
          const frames = allFrames(cut);
          sameFrames(compiled.legacy, bLegacy, frames, key + ' legacy vs baseline',
            split, orderFlexible.has(key), key);
          frameComparisons += frames.length;
        } else if (key === 'ruledLines') {
          sameFrames(compiled.legacy, bLegacy, probeFrames(cut, fixture.fps), key + ' legacy vs baseline', null, true, key);
        } else {
          assert.equal(graphJSON(compiled.legacy), graphJSON(bLegacy), key + ' baseline legacy changed');
        }
        /* Z-order for consolidations that re-emitted siblings: overlapping pairs must
           keep their baseline relative z (non-overlapping pairs are free to reorder). */
        if (key === 'punchHoles') {
          assert(layerIndex(compiled.legacy.graph, 'cut / Punch ring') <
            layerIndex(compiled.legacy.graph, 'cut / Punch hole'),
          'punchHoles: merged rings must stay below merged holes');
        }
        if (key === 'toggleSwitch') {
          const pill = layerIndex(compiled.legacy.graph, 'cut / Toggle pill');
          for (const knob of layersNamed(compiled.legacy.graph, 'Toggle knob ')) {
            assert(pill < compiled.legacy.graph.layers.indexOf(knob),
              'toggleSwitch: pills must stay below knobs');
          }
        }
        if (key === 'xlBezier') {
          const curve = layerIndex(compiled.legacy.graph, 'cut / xlBezier curve');
          assert(curve < layerIndex(compiled.legacy.graph, 'cut / xlBezier h'),
            'xlBezier: curve must stay below handles');
          assert(curve < layerIndex(compiled.legacy.graph, 'cut / xlBezier anchor'),
            'xlBezier: curve must stay below anchors');
          assert(curve < layerIndex(compiled.legacy.graph, 'cut / xlBezier knob'),
            'xlBezier: curve must stay below knobs');
        }
        checkRestBounds(input, compiled.default);
      }
    } catch (error) {
      error.message = key + ' / ' + fixture.id + ': ' + error.message;
      throw error;
    }
  }
}

checkNativeGates();
checkBoundsTracking();

/* Net cost rule: legacy consolidation shrinks exactly the 8 merged recipes by -15
   layers total vs 8261205. Default mode deltas are recorded separately since 88db9ea
   converted 20 additional recipes to native duplicator rigs (some trade 1 path for
   duplicator/helper nodes). */
let netLayerReduction = 0;
let recipesReduced = 0;
let netDefaultLayerDelta = 0;
for (const recipe of current.recipes) {
  const legacyDelta = recipe.afterLegacy.layers - recipe.baselineLegacy.layers;
  assert(legacyDelta <= 0, recipe.key + ' legacy increased layers vs baseline (' + legacyDelta + ')');
  if (legacyDelta < 0) recipesReduced++;
  netLayerReduction += legacyDelta;
  netDefaultLayerDelta += recipe.afterDefault.layers - recipe.baselineDefault.layers;
}
assert.equal(recipesReduced, 8, 'exactly 8 recipes must reduce legacy layers');
assert.equal(netLayerReduction, -15, 'net legacy layer reduction must be -15');

const bundleDecorRegistrations = current.owners.size;
rollback();

const summary = {
  passed: true, recipes: current.recipes.length, bundleDecorRegistrations,
  duplicateRegistrations: 0, modes: Object.keys(modes), fixtures: fixtures.map(fixture => fixture.id),
  graphCompiles, baselineRecipeCompiles, frameComparisons, rollback: 'passed',
  hostVerified: false, renderVerified: false,
  categoryCounts, verdictCounts,
  mergedRecipes: Object.keys(mergedPaths),
  recipesReduced, netLayerReduction, netDefaultLayerDelta,
  restBoundsChecks, boundsChecks, nativeGateChecks
};

if (audit) {
  for (const recipe of current.recipes) {
    const entry = TABLE[recipe.key];
    recipe.category = entry[0];
    recipe.verdict = verdictOf(entry);
    recipe.replacementOrReason = entry[2];
    recipe.verificationState = VS;
  }
}
process.stdout.write(JSON.stringify(audit
  ? { batch: 'B', files, head, verificationState: VS, emptyBaseline, summary, recipes: current.recipes }
  : summary) + '\n');
