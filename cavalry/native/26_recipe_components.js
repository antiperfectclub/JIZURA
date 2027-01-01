/* Native recipe components shared by the requested packs.
 * Loaded after 25_recipe_tools.js and before every pack.
 *
 * Uses Cavalry-native Sub-Mesh + Stagger for uniform horizontal lyrics and Duplicator + Stagger
 * (shapeTimeOffset / shapeOpacity) for Comet trails, falling back cleanly when hostProfile disables them.
 */
var JZRecipeComponents = (function (N, G, C, R) {
'use strict';

var EPS = 1e-6;
var D = Math.PI / 180;
var TAU = Math.PI * 2;

function copy(v) { return JSON.parse(JSON.stringify(v)); }

function param(c, key, fallback) {
  var p = c.preset && c.preset.params || {};
  return p[key] == null ? fallback : p[key];
}

function font(c, node) {
  return C.font(node, c.options || {});
}

function glyphs(c, node) { return C.glyphs(node, font(c, node)); }

function bounds(gs) {
  if (!gs.length) throw new Error('Cannot measure empty glyph geometry');
  var b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  gs.forEach(function (g) {
    var x = g.x + (g.vx || 0);
    var y = g.y + (g.vy || 0);
    b.x0 = Math.min(b.x0, x - g.w / 2); b.x1 = Math.max(b.x1, x + g.w / 2);
    b.y0 = Math.min(b.y0, y - g.h / 2); b.y1 = Math.max(b.y1, y + g.h / 2);
  });
  b.w = b.x1 - b.x0; b.h = b.y1 - b.y0;
  b.cx = (b.x0 + b.x1) / 2; b.cy = (b.y0 + b.y1) / 2;
  [b.x0, b.y0, b.x1, b.y1].forEach(function (x) { N.finite(x, 'rest bounds'); });
  return b;
}

function rest(c) {
  var points = [];
  c.cut.nodes.forEach(function (node) {
    var a = (node.rotation || 0) * D, cs = Math.cos(a), sn = Math.sin(a), sx = node.sx == null ? 1 : node.sx;
    glyphs(c, node).forEach(function (g) {
      [-1, 1].forEach(function (ix) {
        [-1, 1].forEach(function (iy) {
          var x = (g.x + (g.vx || 0) + ix * g.w / 2) * sx;
          var y = g.y + (g.vy || 0) + iy * g.h / 2;
          points.push([node.x + x * cs - y * sn, node.y + x * sn + y * cs]);
        });
      });
    });
  });
  if (!points.length) throw new Error('No rest geometry: ' + c.cut.id);
  var xs = points.map(function (p) { return p[0]; });
  var ys = points.map(function (p) { return p[1]; });
  var b = { x0: Math.min.apply(null, xs), x1: Math.max.apply(null, xs),
    y0: Math.min.apply(null, ys), y1: Math.max.apply(null, ys) };
  b.w = b.x1 - b.x0; b.h = b.y1 - b.y0;
  b.cx = (b.x0 + b.x1) / 2; b.cy = (b.y0 + b.y1) / 2;
  return b;
}

function spans(gs, vertical) {
  var map = Object.create(null);
  gs.forEach(function (g) {
    if (/^[\s\u3000]$/.test(g.ch)) return;
    var a = vertical ? g.y : g.x, z = vertical ? g.h : g.w;
    var cross = vertical ? g.x : g.y, li = g.li || 0, row = map[li];
    if (!row) row = map[li] = { li: li, a0: Infinity, a1: -Infinity, c: cross, glyphs: [] };
    row.a0 = Math.min(row.a0, a - z / 2); row.a1 = Math.max(row.a1, a + z / 2);
    row.glyphs.push(g);
  });
  return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return a.li - b.li; });
}

function polygon(x0, y0, x1, y1) { return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; }

function commands(points, close) {
  if (!points || points.length < 2) throw new Error('Insufficient path points');
  var out = points.map(function (p, i) {
    N.finite(p[0], 'path x'); N.finite(p[1], 'path y');
    return [i ? 'L' : 'M', p[0], -p[1]];
  });
  if (close) out.push(['Z']);
  return out;
}

function shape(c, name, points, paint, parent) {
  return C.shape(c.graph, c.cut, c.cut.id + ' / ' + name, parent == null ? c.parent : parent,
    commands(points, true), paint);
}
function line(c, name, points, color, width, alpha, parent) {
  return C.shape(c.graph, c.cut, c.cut.id + ' / ' + name, parent == null ? c.parent : parent,
    commands(points, false), { stroke: color, width: width, alpha: alpha == null ? 1 : alpha });
}
function rect(c, name, x, y, w, h, paint, parent) {
  if (!(w > 0 && h > 0)) throw new Error('Degenerate rectangle: ' + name);
  return shape(c, name, polygon(x, y, x + w, y + h), paint, parent);
}

function local(c, node, label) {
  return c.graph.add('null', c.cut.id + ' / ' + node.id + ' / ' + label, c.parent, c.cut.start, c.cut.end, {
    position: [node.x - c.comp.width / 2, c.comp.height / 2 - node.y],
    rotation: -(node.rotation || 0), scale: [node.sx == null ? 1 : node.sx, 1]
  });
}

function envelope(c, node, frame) {
  var start = c.cut.origin + (node.delayFrames || 0);
  var pin = R.clamp((frame - start) / c.cut.inFrames);
  var pout = R.clamp((frame - c.cut.sourceEnd + c.cut.outFrames) / c.cut.outFrames);
  var amt = R.clamp((frame - start - c.cut.inFrames * 0.85) / (c.comp.fps * 0.25)) * (1 - pout);
  return { t: (frame - c.cut.origin) / c.comp.fps, pin: pin, pout: pout, amt: amt };
}

function animate(c, id, fn) {
  C.sample(c.graph, id, c.cut.start, c.cut.end, function (f) { return fn(R.env(c, f), f); });
}

function cloneLayer(graph, id, label) {
  var src = graph.byId[id];
  if (!src) throw new Error('Missing source layer: ' + id);
  var dst = graph.add(src.type, src.name + ' / ' + label, src.parent, src.start, src.end,
    copy(src.attrs), src.commands ? copy(src.commands) : null);
  graph.byId[dst].keys = copy(src.keys);
  return graph.byId[dst];
}

function changeTrack(n, attr, fn) {
  if (n.keys[attr]) {
    Object.keys(n.keys[attr]).forEach(function (f) {
      n.keys[attr][f].value = fn(n.keys[attr][f].value, +f);
    });
  } else {
    n.attrs[attr] = fn(n.attrs[attr], n.start);
  }
}

function axisPoint(vertical, along, cross) { return vertical ? [cross, along] : [along, cross]; }
function state() { return { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, a: 1 }; }

function glyphClip(points, g, s) {
  var gx = g.x + (g.vx || 0) + s.dx, gy = g.y + (g.vy || 0) + s.dy;
  var a = -(s.rot + (g.r90 ? 90 : 0)) * D, cs = Math.cos(a), sn = Math.sin(a);
  if (Math.abs(s.sx) < EPS || Math.abs(s.sy) < EPS) return polygon(0, 0, EPS, EPS);
  return points.map(function (p) {
    var x = p[0] - gx, y = p[1] - gy;
    return [(x * cs - y * sn) / s.sx, -(x * sn + y * cs) / s.sy];
  });
}

function clipDeformer(graph, target, frames, difference, label, options) {
  var profile = options && options.hostProfile && options.hostProfile.javaScriptDeformer ||
    { layerType: 'javaScriptDeformer' };
  if (!profile || typeof profile.layerType !== 'string' || !profile.layerType) {
    throw new Error('Invalid JavaScript Deformer layer profile');
  }
  var n = graph.byId[target], data = JSON.stringify(frames);
  var method = difference ? 'difference' : 'intersect';
  var expression = [
    '(function(){', 'var frames=', data, ';',
    'var at=Math.max(0,Math.min(frames.length-1,', 'Math.floor(n0)-' + String(n.start), '));',
    'var points=frames[at];', 'if(!points)return;',
    'var clip=new cavalry.Path();',
    'points.forEach(function(p,i){', 'if(i)clip.lineTo(p[0],p[1]);', 'else clip.moveTo(p[0],p[1]);', '});',
    'clip.close();', 'var depth=def.highestDepthWithPath();', 'var meshes=def.getMeshesAtDepth(depth);',
    'meshes.forEach(function(mesh){', 'for(var i=0;i<mesh.count();i++){',
    'var p=mesh.getPathAtIndex(i);', 'p.' + method + '(clip);', 'mesh.setPathAtIndex(i,p);', '}',
    '});', 'def.setMeshesAtDepth(depth,meshes);', '})();'
  ].join('');
  var id = graph.add(profile.layerType, n.name + ' / ' + label, target, n.start, n.end,
    { expression: expression, 'array.0': n.start });
  graph.key(id, 'array.0', n.start, n.start, 1);
  if (n.end - n.start > 1) graph.key(id, 'array.0', n.end - 1, n.end - 1, 1);
  graph.connect(id, 'id', target, 'deformers');
  return id;
}

var originalEmit = G.Graph.prototype.emit;
G.Graph.prototype.emit = function (options) {
  options = options || {};
  var profile = (options.hostProfile || {}).gaussianBlur, saved = [], graph = this;
  var layersBefore = this.layers, edgesBefore = this.edges;
  var dropped = Object.create(null);
  this.layers.forEach(function (n) {
    if (n.type !== '$gaussianBlur') return;
    if (!profile || profile.verified !== true || !profile.layerType || !profile.radius || !profile.input) {
      dropped[n.id] = true;
      graph.emitErrors = graph.emitErrors || [];
      graph.emitErrors.push({ kind: 'effect', label: n.name,
        message: 'Gaussian blur skipped: hostProfile.gaussianBlur {verified:true, layerType, radius, input} is missing.' });
      return;
    }
    saved.push({ node: n, type: n.type, attrs: n.attrs, keys: n.keys });
    var attrs = {}; attrs[profile.radius] = n.attrs.radius;
    n.attrs = attrs;
    var keys = {}; keys[profile.radius] = n.keys.radius; n.keys = keys;
    n.type = profile.layerType;
  });
  if (Object.keys(dropped).length) {
    this.layers = this.layers.filter(function (n) { return !dropped[n.id]; });
    this.edges = this.edges.filter(function (e) { return !dropped[e.from] && !dropped[e.to]; });
  }
  var edgeSaved = [];
  this.edges.forEach(function (e) {
    if (e.input !== '$gaussianBlur') return;
    edgeSaved.push({ edge: e, input: e.input }); e.input = profile.input;
  });
  try {
    return originalEmit.call(graph, options);
  } finally {
    saved.forEach(function (s) { s.node.type = s.type; s.node.attrs = s.attrs; s.node.keys = s.keys; });
    edgeSaved.forEach(function (s) { s.edge.input = s.input; });
    graph.layers = layersBefore; graph.edges = edgesBefore;
  }
};

/* Compress uniform/staggered horizontal lyrics into 1 textShape + 1 Sub-Mesh + 1 Stagger. */
/* A compacted Sub-Mesh text keeps Cavalry's own advance, so a glyph payload is only
   compactable when every glyph is upright, unscaled and free of per-glyph offsets. */
function hasUniformHorizontalGlyphs(node) {
  if (!Array.isArray(node.glyphs)) return true;
  return node.glyphs.every(function (g) {
    return !g.r90 && Math.abs((g.fs == null ? 1 : g.fs) - 1) < EPS &&
      Math.abs(g.vx || 0) < EPS && Math.abs(g.vy || 0) < EPS;
  });
}

/* The payload must also sit exactly where Cavalry would lay the same string out; otherwise
   replacing the glyph layers with one textShape would silently move hand-placed glyphs. */
function glyphLayoutMatches(node, options) {
  if (!Array.isArray(node.glyphs)) return true;
  var f = C.font(node, options);
  var supplied = C.glyphs(node, f);
  var plain = {};
  Object.keys(node).forEach(function (k) { if (k !== 'glyphs') plain[k] = node[k]; });
  var def = C.glyphs(plain, f);
  if (def.length !== supplied.length) return false;
  for (var i = 0; i < def.length; i++) {
    if (Math.abs(def[i].x - supplied[i].x) > EPS || Math.abs(def[i].y - supplied[i].y) > EPS) return false;
  }
  return true;
}

function tryCompactText(graph, cut, node, parent, options, sampler) {
  var hp = options && options.hostProfile || {};
  if (hp.subMesh === false) return null;
  /* Tracked text compacts too: textSubMesh maps node.track to native letterSpacing,
     and glyphLayoutMatches already proves the payload sits at the tracked positions.
     Hosts whose letterSpacing path is unverified can opt out with compactTracked:false. */
  var tracked = Math.abs(node.track || 0) > EPS && hp.compactTracked === false;
  if (node.vertical || !hasUniformHorizontalGlyphs(node) || !glyphLayoutMatches(node, options) ||
      tracked ||
      (node._jzPost && node._jzPost.length) || (node._jzTwins && node._jzTwins.length)) return null;
  /* A nativeMotion sampler carries attach callbacks. `_jzNativeOnly` means the sampler's
     own curve is the base motion only (enter/exit + hold envelope) and the periodic hold
     lives in native behaviours, so curve matching runs on `_jzBase` instead. */
  var nativeHooks = Array.isArray(sampler && sampler._jzNative) ? sampler._jzNative : null;
  var nativeOnly = !!(nativeHooks && nativeHooks.length && sampler._jzNativeOnly);
  var motion = nativeOnly && typeof sampler._jzBase === 'function' ? sampler._jzBase : sampler;
  var gs = C.glyphs(node, C.font(node, options));
  var start = Math.max(cut.start, cut.origin + (node.delayFrames || 0)), end = cut.end;
  if (start >= end || gs.length < 2 || end - start > 1200) return null;
  var rows = [];
  for (var gi = 0; gi < gs.length; gi++) {
    var row = [];
    for (var f = start; f < end; f++) {
      var s = state();
      motion(s, gs[gi], gs, f);
      if (s.clipPolygon || (s.blur || 0) > EPS || s.ch != null || s.color) return null;
      row.push(s);
    }
    rows.push(row);
  }
  var fields = ['dx', 'dy', 'rot', 'sx', 'sy', 'a'];
  function same(a, b) { return fields.every(function (k) { return Math.abs(a[k] - b[k]) < 1e-6; }); }
  function matches(d) {
    var base = rows[d < 0 ? rows.length - 1 : 0];
    return rows.every(function (r, idx) {
      var shift = Math.abs(d) * (d < 0 ? rows.length - 1 - idx : idx);
      return r.every(function (v, fi) { return same(v, base[Math.max(0, fi - shift)]); });
    });
  }
  var delay = 0;
  while (!matches(delay)) {
    delay = delay <= 0 ? 1 - delay : -delay;
    if (Math.abs(delay) > Math.min(24, end - start - 1)) return null;
  }
  var base = rows[delay < 0 ? rows.length - 1 : 0];
  return C.textSubMesh(graph, cut, node, parent, options, base, delay, nativeHooks);
}

/* Native Cavalry Duplicator + Stagger (shapeTimeOffset & shapeOpacity) for Comet trails. */
function buildCometDuplicator(graph, cut, node, ids, options) {
  var hp = options && options.hostProfile || {};
  if (!node._jzComet || !ids.length || hp.duplicator === false) return false;
  var placeId = graph.byId[ids[0]] && graph.byId[ids[0]].parent;
  var place = placeId && graph.byId[placeId];
  if (!place || !ids.every(function (id) { return graph.byId[id].parent === place.id; })) return false;
  var attrs = Object.assign({}, place.attrs, { 'generator.count': 8, 'generator.size': 0 });
  var dup = C.duplicator(graph, place, place.name + ' / Comet trail', place.parent, place.id, 'linearDistribution', attrs);
  var step = -(cut.inFrames * 0.6 / 8);
  C.stagger(graph, place, node.id + ' / Trail delay', dup, step * 8, step, dup, 'shapeTimeOffset');
  C.stagger(graph, place, node.id + ' / Trail opacity', dup, Math.pow(0.66, 8) * 100, 66, dup, 'shapeOpacity');
  var trailEnd = Math.min(place.end, cut.origin + (node.delayFrames || 0) + cut.inFrames);
  if (trailEnd < place.end) graph.key(dup, 'alpha', Math.max(place.start, trailEnd), 0, 2);
  if (trailEnd > place.start) graph.key(dup, 'alpha', place.start, 1, 2);
  return true;
}

var originalText = C.text;
C.text = function (graph, cut, node, parent, options, sampler) {
  var compact = tryCompactText(graph, cut, node, parent, options, sampler);
  if (compact) {
    buildCometDuplicator(graph, cut, node, compact, options);
    return compact;
  }
  var records = Object.create(null);
  var ids = originalText(graph, cut, node, parent, options, function (s, g, gs, frame) {
    sampler(s, g, gs, frame);
    if (!records[g.i]) records[g.i] = { glyph: g, glyphs: gs, frames: Object.create(null) };
    records[g.i].frames[frame] = copy(s);
  });

  var cometBuilt = buildCometDuplicator(graph, cut, node, ids, options);
  Object.keys(records).map(Number).sort(function (a, b) { return a - b; }).forEach(function (index, outputIndex) {
    var id = ids[outputIndex];
    if (!id) return;
    var n = graph.byId[id], rec = records[index];
    var clipFrames = [], hasClip = false, blur = [], hasBlur = false, lastText = null, lastColor = null;
    for (var f = n.start; f < n.end; f++) {
      var s = rec.frames[f];
      if (!s) throw new Error('Missing glyph sample: ' + n.name);
      if (s.clipPolygon) { hasClip = true; clipFrames.push(glyphClip(s.clipPolygon, rec.glyph, s)); }
      else clipFrames.push(null);
      var radius = s.blur || 0;
      blur.push(radius); hasBlur = hasBlur || radius > EPS;
      if (s.ch != null && s.ch !== lastText) { graph.key(id, 'text', f, String(s.ch), 2); lastText = String(s.ch); }
      if (s.color && s.color !== lastColor) { graph.key(id, 'material.materialColor', f, s.color, 2); lastColor = s.color; }
    }
    if (hasClip) clipDeformer(graph, id, clipFrames, false, 'Native clip', options);
    if (hasBlur) {
      var filter = graph.add('$gaussianBlur', n.name + ' / Focus blur', id, n.start, n.end, { radius: blur[0] });
      for (var bf = n.start; bf < n.end; bf++) graph.key(filter, 'radius', bf, blur[bf - n.start], 1);
      graph.connect(filter, 'id', id, '$gaussianBlur');
    }
    if (node._jzComet && !cometBuilt) {
      for (var tail = 8; tail >= 1; tail--) {
        var clone = cloneLayer(graph, id, 'Comet trail ' + tail);
        clone.keys = {};
        for (var tf = n.start; tf < n.end; tf++) {
          var delay = cut.inFrames * 0.6 * tail / 8, ss = state();
          sampler(ss, rec.glyph, rec.glyphs, tf - delay);
          var pin = R.clamp((tf - cut.origin - (node.delayFrames || 0)) / cut.inFrames);
          var alpha = pin > 0 && pin < 1 ? N.clamp(ss.a) * Math.pow(0.66, tail) : 0;
          graph.key(clone.id, 'position.x', tf, rec.glyph.x + (rec.glyph.vx || 0) + ss.dx, 1);
          graph.key(clone.id, 'position.y', tf, -rec.glyph.y - (rec.glyph.vy || 0) - ss.dy, 1);
          graph.key(clone.id, 'rotation', tf, -(rec.glyph.r90 ? 90 : 0) - ss.rot, 1);
          graph.key(clone.id, 'scale.x', tf, ss.sx, 1);
          graph.key(clone.id, 'scale.y', tf, ss.sy, 1);
          graph.key(clone.id, 'alpha', tf, alpha, 1);
        }
      }
    }
  });
  return ids;
};

return { copy: copy, param: param, font: font, glyphs: glyphs, bounds: bounds, rest: rest,
  spans: spans, polygon: polygon, commands: commands, shape: shape, line: line, rect: rect,
  local: local, envelope: envelope, animate: animate, cloneLayer: cloneLayer,
  changeTrack: changeTrack, axisPoint: axisPoint, clipDeformer: clipDeformer, TAU: TAU, D: D };
})(JZNative, JZGraph, JZComponents, JZRecipeTools);
