/* Cavalry Host Verification Harness for Native Decor Conversions.
 *
 * Usage inside Cavalry's Script Editor:
 *   1. Load dist/JIZURA_Cavalry.js first so global `JZCavalry` is in scope.
 *   2. Run this script (`host_verify_decor_native.js`).
 *   3. Record the logged JSON report (version, capability probe, created layer
 *      counts, Unicode text readback, finite bounding boxes, errors).
 *   4. Visually compare the frame-snapshot checkpoints listed below across
 *      `default`, explicit `legacy` (`{ duplicator: false, subMesh: false }`),
 *      and explicit `experimental` (`{ experimentalDecor: true }`) modes at
 *      matching font, resolution (1920x1080), and FPS (30):
 *        - First frame:          cut.start (0)
 *        - Reveal boundaries:    origin + 1, origin + inFrames - 1, origin + inFrames
 *        - Beat boundaries:      half-second steps (f = 15, 30, 45, 60)
 *        - Steady state:         Math.floor((cut.start + cut.end) / 2)
 *        - Exit start / mid:     cut.sourceEnd - cut.outFrames, + Math.floor(outFrames / 2)
 *        - Last frame:           cut.end - 1
 *   5. Note: `api.create` returns host-created layer IDs; compare compile-plan
 *      `result.graph.layers.length` against actual `result.layerIds.length`.
 */
(function () {
'use strict';

if (typeof api === 'undefined' || typeof cavalry === 'undefined') {
  throw new Error('Run host_verify_decor_native.js inside Cavalry Script Editor.');
}
if (typeof JZCavalry === 'undefined' || typeof JZCavalry.run !== 'function') {
  throw new Error('Load dist/JIZURA_Cavalry.js before running host_verify_decor_native.js.');
}

var RECIPES = [
  'reticle', 'stripes', 'dots', 'xlLadder', 'tyGlyphBody', 'romajiLine',
  'tzDotLeader', 'wzUroko', 'hrDrips', 'wzUme',
  'xmBeatSteps', 'xmFuse', 'xnLevelMeter', 'xnKeycaps', 'xnSyllables', 'xnPager',
  'toggleSwitch', 'xlDoubleRule'
];

var MODES = {
  default: {},
  legacy: { hostProfile: { duplicator: false, subMesh: false } },
  experimental: { hostProfile: { experimentalDecor: true } }
};

function probeCapabilities() {
  var probe = {
    cavalryVersion: typeof api.getVersion === 'function' ? api.getVersion()
      : (typeof cavalry.version !== 'undefined' ? cavalry.version : 'unknown'),
    hasAttribute: typeof api.hasAttribute === 'function',
    setGenerator: typeof api.setGenerator === 'function',
    duplicator: null,
    stagger: null,
    oscillator: null,
    random: null,
    colorArray: null,
    subMesh: null
  };
  if (typeof api.create === 'function' && typeof api.deleteLayer === 'function') {
    var types = ['duplicator', 'stagger', 'oscillator', 'random', 'colorArray', 'subMesh'];
    types.forEach(function (t) {
      var id = null;
      try {
        id = api.create(t, '__jz_cap_probe_' + t);
        probe[t] = !!id;
      } catch (e) {
        probe[t] = false;
      } finally {
        if (id) { try { api.deleteLayer(id); } catch (_) {} }
      }
    });
  }
  return probe;
}

function makeAssembly(recipeName) {
  var fps = 30, frameCount = 90;
  var params = { seed: 71 };
  if (recipeName === 'romajiLine') params.text = 'toumei na mama';
  if (recipeName === 'xlDoubleRule') params.v = 2;
  return {
    format: 'jizura.cavalry.assembly',
    version: 3,
    title: 'JZ Host Verify / ' + recipeName,
    composition: { width: 1920, height: 1080, fps: fps, frameCount: frameCount },
    style: {
      schemes: [{
        bg: '#101010', fg: '#FFFFFF', sub: '#999999', dim: '#444444',
        ink: '#EEEEEE', accent: '#FF5577', accent2: '#55CCFF',
        ghostA: '#E4007F', ghostB: '#00A0E9'
      }],
      fx: { motion: 0.7, decor: 0.65 }
    },
    cuts: [{
      id: 'verify-cut-0', start: 0, end: frameCount, origin: 0, sourceEnd: frameCount,
      inFrames: 8, outFrames: 10, background: null,
      source: {
        layout: 'graphics', seed: 71, romaji: 'toumei na mama',
        text: '새벽의 색을 透明なまま Hold', lineText: '새벽의 색을 透明なまま Hold'
      },
      layoutInstruction: { name: 'graphics', params: {} },
      graphics: [],
      nodes: [{
        id: 'verify-text-0', kind: 'text', text: '새벽의 색을 透明なまま Hold',
        font: { key: 'body', family: 'Noto Sans KR', style: 'Regular' },
        x: 960, y: 540, size: 64, sx: 1, rotation: 0, delayFrames: 0,
        track: 0.04, lead: 1.35, align: 'center', color: '#FFFFFF'
      }],
      presets: {
        enter: { name: 'cut' }, hold: { name: 'still' }, exit: { name: 'cut' },
        decor: [{ name: recipeName, params: params }]
      }
    }],
    events: []
  };
}

function checkpointsFor(cut, fps) {
  var exit = cut.sourceEnd - cut.outFrames;
  var raw = [
    cut.start,
    cut.origin + 1,
    cut.origin + cut.inFrames - 1,
    cut.origin + cut.inFrames,
    cut.origin + Math.round(fps * 0.5),
    cut.origin + fps,
    Math.floor((cut.start + cut.end) / 2),
    exit,
    exit + Math.floor(cut.outFrames / 2),
    cut.end - 1
  ];
  return raw.filter(function (f, i) {
    return f >= cut.start && f < cut.end && raw.indexOf(f) === i;
  });
}

var capabilities = probeCapabilities();
var results = [];

RECIPES.forEach(function (name) {
  var entry = { recipe: name, modes: {} };
  Object.keys(MODES).forEach(function (mode) {
    var asm = makeAssembly(name);
    var compiled = null;
    if (typeof JZCavalry.compile === 'function') {
      compiled = JZCavalry.compile(asm, MODES[mode]);
    }
    var runResult = JZCavalry.run(asm, MODES[mode]);
    var textIds = (runResult.textLayerIds || []).filter(function (id) {
      return typeof api.getLayerType !== 'function' || api.getLayerType(id) === 'textShape';
    });
    var textMismatch = [];
    textIds.forEach(function (id) {
      var val = api.get(id, 'text');
      if (typeof val !== 'string' || val.indexOf('?') >= 0) textMismatch.push(id + ':' + val);
    });
    var badBounds = [];
    (runResult.layerIds || []).forEach(function (id) {
      var b = api.getBoundingBox(id, false);
      if (b && (!isFinite(b.width) || !isFinite(b.height))) badBounds.push(id);
    });
    entry.modes[mode] = {
      compositionId: runResult.compositionId,
      compilePlanLayers: compiled ? compiled.graph.layers.length : null,
      hostCreatedLayers: (runResult.layerIds || []).length,
      textLayers: textIds.length,
      textMismatch: textMismatch,
      badBounds: badBounds,
      errors: (runResult.report && runResult.report.errors) ? runResult.report.errors : [],
      checkpoints: checkpointsFor(asm.cuts[0], asm.composition.fps)
    };
  });
  results.push(entry);
});

var summary = {
  format: 'jizura.cavalry.host-verify-decor-native',
  capabilities: capabilities,
  recipeCount: results.length,
  results: results
};
console.log('JIZURA host verify decor native:', JSON.stringify(summary, null, 2));
})();
