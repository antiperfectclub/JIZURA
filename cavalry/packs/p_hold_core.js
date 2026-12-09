/* Core hold recipes (33 recipes). Source math: ae/p_hold / src/05_anim.js (read-only). */
(function (N, R, C) {
'use strict';
var TAU = R.T, PI = Math.PI, rand = N.random;

/* Native hold path: the sampler's base curve is identity, so the subMesh compacts with the
   enter/exit curve and the periodic motion is attached as Cavalry Behaviours. The original
   sampler is still the fallback whenever Duplicator or Sub-Mesh is disabled. */
function noHold() { return null; }
function mk(e) { return Math.max(0, Math.min(1.6, e.M / 0.7)); }
function mkOf(c) {
  var M = (c.assembly.style.fx || {}).motion;
  return Math.max(0, Math.min(1.6, (M == null ? 0.7 : M) / 0.7));
}
function gainAt(c, full, node, f) {
  var fps = c.comp.fps, start = full.origin + (node.delayFrames || 0);
  var a = Math.max(0, Math.min(1, (f - start - full.inFrames * 0.85) / (fps * 0.25)));
  var out = 1 - Math.max(0, Math.min(1, (f - (full.sourceEnd - full.outFrames)) / full.outFrames));
  return a * out * mkOf(c);
}
/* specs: {input, freq, amp, size, phase, offset, dc}. amp/dc are multiplied by size when
   size is true. Both amplitude and DC are keyed with the hold envelope so the native copy
   starts from the enter pose instead of jumping. */
function osc(label, specs, phase) {
  return function (c) {
    return function (ctx) {
      var G = ctx.graph, mesh = ctx.meshId, cut = ctx.cut, node = ctx.node, full = c.cut || ctx.cut;
      specs.forEach(function (sp) {
        var unit = sp.size ? node.size : 1;
        var amp = sp.amp * unit, dc = (sp.dc || 0) * unit;
        var id = C.oscillator(G, cut, cut.id + ' / ' + label + ' ' + sp.input, mesh,
          { frequency: sp.freq, amplitude: 0, phase: sp.phase || 0, offset: sp.offset == null ? 0 : sp.offset },
          mesh, sp.input);
        C.sample(G, id, cut.start, cut.end, function (f) {
          var g = gainAt(c, full, node, f);
          return { amplitude: amp * g, offset: (sp.offset == null ? 0 : sp.offset) + dc * g };
        });
      });
      if (phase && phase.step) {
        var has = G.edges.some(function (e) { return e.to === mesh && e.input === 'shapeTimeOffset'; });
        if (!has) {
          var chars = Array.from(String(node.text || '').replace(/\n/g, '')).length;
          var step = -(phase.step / phase.omega) * c.comp.fps;
          C.stagger(G, cut, cut.id + ' / ' + label + ' phase', mesh, 0, step * Math.max(1, chars - 1), mesh, 'shapeTimeOffset');
        }
      }
    };
  };
}
/* Random jitter holds: one seeded Random behaviour per axis, with a new seed at the
   recipe's step rate so the value keeps jumping. */
function jitter(label, specs, rate, salt, every, prob) {
  return function (c) {
    return function (ctx) {
      var G = ctx.graph, mesh = ctx.meshId, cut = ctx.cut, node = ctx.node, full = c.cut || ctx.cut;
      var seed = ((cut.seed || 0) + salt) | 0, fps = c.comp.fps;
      specs.forEach(function (sp, si) {
        var unit = sp.size ? node.size : 1;
        var id = C.randomBehaviour(G, cut, cut.id + ' / ' + label + ' ' + sp.input, mesh,
          sp.min * unit, sp.max * unit, seed + si * 17, mesh, sp.input);
        C.sample(G, id, cut.start, cut.end, function (f) {
          var g = gainAt(c, full, node, f);
          var on = 1;
          if (every && prob != null) {
            var step = Math.floor((f - cut.start) / Math.max(1, every));
            on = rand(seed + si, step, 1) <= prob ? 1 : 0;
          }
          var k = g * on;
          return {
            minimum: sp.min * unit * k,
            maximum: sp.max * unit * k,
            randomSeed: (seed + si * 17 + Math.floor((f - cut.start) / Math.max(1, fps / rate)) * 131) | 0
          };
        });
      });
    };
  };
}
/* Seeded Noise behaviour holds (organic drift), amplitude keyed by the hold envelope. */
function noise(label, specs, phaseSpan) {
  return function (c) {
    return function (ctx) {
      var G = ctx.graph, mesh = ctx.meshId, cut = ctx.cut, node = ctx.node, full = c.cut || ctx.cut;
      var seed = (cut.seed || 0) | 0;
      specs.forEach(function (sp, si) {
        var unit = sp.size ? node.size : 1, amp = sp.amp * unit;
        var id = C.noiseBehaviour(G, cut, cut.id + ' / ' + label + ' ' + sp.input, mesh,
          { frequency: sp.freq, amplitude: 0, randomSeed: seed + si * 23 + (sp.salt || 0) }, mesh, sp.input);
        C.sample(G, id, cut.start, cut.end, function (f) {
          return { amplitude: amp * gainAt(c, full, node, f) };
        });
      });
      if (phaseSpan) {
        var has = G.edges.some(function (e) { return e.to === mesh && e.input === 'shapeTimeOffset'; });
        if (!has) {
          var chars = Array.from(String(node.text || '').replace(/\n/g, '')).length;
          C.stagger(G, cut, cut.id + ' / ' + label + ' phase', mesh, 0, phaseSpan * Math.max(1, chars - 1), mesh, 'shapeTimeOffset');
        }
      }
    };
  };
}
function reg(k, fn, native) {
  if (native) R.nativeMotion('hold', k, 'src/05_anim.js / hold:' + k, fn, native.attach, native.base || noHold);
  else R.motion('hold', k, 'src/05_anim.js / hold:' + k, fn);
}

reg('glitchtick', function (a, g, gs, e) {
  var f = Math.floor(e.t * 24 + 1e-6);
  if (rand(e.seed, Math.floor(f / 3), 1) > 0.25) return null;
  var amp = e.size * 0.08 * a * mk(e);
  return { dx: (rand(e.seed, f, g.i, 2) * 2 - 1) * amp, dy: (rand(e.seed, f, g.i, 3) * 2 - 1) * amp * 0.3 };
}, { attach: jitter('Glitch tick', [
  { input: 'shapePosition.x', min: -0.08, max: 0.08, size: true },
  { input: 'shapePosition.y', min: -0.024, max: 0.024, size: true }
], 8, 3, 3, 0.25) });
reg('float', function (a, g, gs, e) {
  return { dy: Math.sin(e.t * 2.1 + g.i * 0.35) * e.size * 0.055 * a * mk(e), rot: Math.cos(e.t * 1.4 + g.i * 0.2) * 1.8 * a * mk(e) };
}, { attach: osc('Float', [
  { input: 'shapePosition.y', freq: 2.1 / TAU, amp: -0.055, size: true },
  { input: 'shapeRotation', freq: 1.4 / TAU, amp: -1.8, phase: 90 }
], { omega: 2.1, step: 0.35 }) });
reg('sway', function (a, g, gs, e) {
  return { rot: Math.sin(e.t * 1.8 + g.i * 0.15) * 3.5 * a * mk(e), dx: Math.cos(e.t * 1.8) * e.size * 0.03 * a * mk(e) };
}, { attach: osc('Sway', [
  { input: 'shapeRotation', freq: 1.8 / TAU, amp: -3.5 },
  { input: 'shapePosition.x', freq: 1.8 / TAU, amp: 0.03, size: true, phase: 90 }
], { omega: 1.8, step: 0.15 }) });
reg('pulse', function (a, g, gs, e) {
  var k = 1 + 0.06 * Math.sin(e.t * TAU * 1.2) * a * mk(e);
  return { s: k };
}, { attach: osc('Pulse', [
  { input: 'shapeScale.x', freq: 1.2, amp: 0.06, offset: 1 },
  { input: 'shapeScale.y', freq: 1.2, amp: 0.06, offset: 1 }
]) });
reg('shimmer', function (a, g, gs, e) {
  var v = 0.8 + 0.2 * Math.sin(e.t * 9 + g.i * 1.3);
  return { a: 1 - (1 - v) * a };
});
reg('colorRun', function (a, g, gs, e) {
  var ph = ((e.t * 2.2 - g.i * 0.12) % 1 + 1) % 1;
  return { s: 1 + 0.05 * Math.sin(ph * TAU) * a * mk(e) };
}, { attach: osc('Color run', [
  { input: 'shapeScale.x', freq: 2.2, amp: 0.05, offset: 1 },
  { input: 'shapeScale.y', freq: 2.2, amp: 0.05, offset: 1 }
], { omega: TAU * 2.2, step: -TAU * 0.12 }) });
reg('rotateSlow', function (a, g, gs, e) {
  return { rot: Math.sin(e.t * 0.9 + g.i * 0.2) * 4.5 * a * mk(e) };
}, { attach: osc('Rotate slow', [
  { input: 'shapeRotation', freq: 0.9 / TAU, amp: -4.5 }
], { omega: 0.9, step: 0.2 }) });
reg('trackBreathe', function (a, g, gs, e) {
  var row = R.rows(gs, g), ix = row.indexOf(g) - (row.length - 1) / 2;
  var tr = 0.045 * Math.sin(e.t * TAU * 0.45) * a * mk(e) * e.size;
  return e.node.vertical ? { dy: ix * tr } : { dx: ix * tr };
});
reg('skewWobble', function (a, g, gs, e) {
  return { rot: Math.sin(e.t * 3.2 + g.i * 0.3) * 4 * a * mk(e), sx: 1 + 0.04 * Math.cos(e.t * 3.2) * a * mk(e) };
}, { attach: osc('Skew wobble', [
  { input: 'shapeRotation', freq: 3.2 / TAU, amp: -4 },
  { input: 'shapeScale.x', freq: 3.2 / TAU, amp: 0.04, offset: 1, phase: 90 }
], { omega: 3.2, step: 0.3 }) });
reg('beatHop', function (a, g, gs, e) {
  var b = e.beat(0.5), hop = Math.exp(-b.since * 9) * Math.sin(Math.min(1, b.since * 6) * PI);
  return { dy: -hop * e.size * 0.14 * a * mk(e), s: 1 + hop * 0.06 * a * mk(e) };
});
reg('hWave', function (a, g, gs, e) {
  return { dx: Math.sin(e.t * 5 + g.i * 0.7) * e.size * 0.05 * a * mk(e) };
}, { attach: osc('H wave', [
  { input: 'shapePosition.x', freq: 5 / TAU, amp: 0.05, size: true }
], { omega: 5, step: 0.7 }) });
reg('heartbeat', function (a, g, gs, e) {
  var per = 1.1, t = ((e.t % per) + per) % per, d2 = 0.28;
  var k = Math.exp(-t * 10) + (t > d2 ? 0.65 * Math.exp(-(t - d2) * 10) : 0);
  return { s: 1 + 0.07 * k * a * mk(e) };
});
reg('orbitSmall', function (a, g, gs, e) {
  var th = e.t * 2.4 + g.i * 0.5, r = e.size * 0.04 * a * mk(e);
  return { dx: Math.cos(th) * r, dy: Math.sin(th) * r };
}, { attach: osc('Orbit small', [
  { input: 'shapePosition.x', freq: 2.4 / TAU, amp: 0.04, size: true, phase: 90 },
  { input: 'shapePosition.y', freq: 2.4 / TAU, amp: -0.04, size: true }
], { omega: 2.4, step: 0.5 }) });
reg('jelly', function (a, g, gs, e) {
  var w = Math.sin(e.t * 7 + g.i * 0.5) * 0.05 * a * mk(e);
  return { sx: 1 + w, sy: 1 - w };
}, { attach: osc('Jelly', [
  { input: 'shapeScale.x', freq: 7 / TAU, amp: 0.05, offset: 1 },
  { input: 'shapeScale.y', freq: 7 / TAU, amp: -0.05, offset: 1 }
], { omega: 7, step: 0.5 }) });
reg('scanBand', function (a, g, gs, e) {
  var band = Math.exp(-Math.pow((((e.t * 0.8) % 1) - (gs.length > 1 ? g.i / (gs.length - 1) : 0.5)) * 5, 2));
  return { s: 1 + band * 0.08 * a * mk(e), dy: -band * e.size * 0.04 * a * mk(e) };
});
reg('noiseDrift', function (a, g, gs, e) {
  var amp = e.size * 0.05 * a * mk(e);
  return { dx: R.noise(e.t * 1.4, e.seed + g.i) * amp, dy: R.noise(e.t * 1.2 + 5, e.seed + g.i + 17) * amp };
}, { attach: noise('Noise drift', [
  { input: 'shapePosition.x', freq: 1.4, amp: 0.05, size: true, salt: 0 },
  { input: 'shapePosition.y', freq: 1.2, amp: 0.05, size: true, salt: 17 }
], 18) });
reg('tilt', function (a, g, gs, e) {
  return { rot: (g.i % 2 ? 1 : -1) * (2.5 + 1.5 * Math.sin(e.t * 2)) * a * mk(e) };
});
reg('zoomSlow', function (a, g, gs, e) {
  return { s: 1 + 0.06 * e.u * a * mk(e) };
});
reg('stretchPulse', function (a, g, gs, e) {
  var w = 0.5 - 0.5 * Math.cos(e.t * 3.5);
  return { sx: 1 + 0.09 * w * a * mk(e), sy: 1 - 0.03 * w * a * mk(e) };
}, { attach: osc('Stretch pulse', [
  { input: 'shapeScale.x', freq: 3.5 / TAU, amp: -0.045, dc: 0.045, offset: 1, phase: 90 },
  { input: 'shapeScale.y', freq: 3.5 / TAU, amp: 0.015, dc: -0.015, offset: 1, phase: 90 }
]) });
reg('glitchJump', function (a, g, gs, e) {
  var q = Math.floor(e.t * 6);
  if (rand(e.seed, q, g.i, 1) > 0.2) return null;
  return { dx: (rand(e.seed, q, g.i, 2) * 2 - 1) * e.size * 0.12 * a * mk(e), dy: (rand(e.seed, q, g.i, 3) * 2 - 1) * e.size * 0.06 * a * mk(e) };
}, { attach: jitter('Glitch jump', [
  { input: 'shapePosition.x', min: -0.12, max: 0.12, size: true },
  { input: 'shapePosition.y', min: -0.06, max: 0.06, size: true }
], 6, 7, 4, 0.2) });
reg('echoTrail', function (a, g, gs, e) {
  var w = Math.sin(e.t * 3.5 - g.i * 0.45);
  return { dy: w * e.size * 0.05 * a * mk(e), a: 1 - (1 - (0.85 + 0.15 * w)) * a * 0.5 };
});
reg('glowFlicker', function (a, g, gs, e) {
  var f = Math.floor(e.t * 18);
  var v = 0.78 + 0.22 * rand(e.seed, f, g.i, 7);
  return { a: 1 - (1 - v) * a };
});
reg('windGust', function (a, g, gs, e) {
  var gust = Math.max(0, Math.sin(e.t * 1.4 - g.i * 0.18));
  return { dx: gust * e.size * 0.09 * a * mk(e), rot: gust * 5 * a * mk(e) };
}, { attach: osc('Wind gust', [
  { input: 'shapePosition.x', freq: 1.4 / TAU, amp: 0.045, dc: 0.0286, size: true },
  { input: 'shapeRotation', freq: 1.4 / TAU, amp: 2.5, dc: 1.59 }
], { omega: 1.4, step: -0.18 }) });
reg('dangle', function (a, g, gs, e) {
  var ang = Math.sin(e.t * 2.6 + g.i * 0.4) * 5 * a * mk(e);
  return { rot: ang, dy: Math.abs(ang) * e.size * 0.005 };
}, { attach: osc('Dangle', [
  { input: 'shapeRotation', freq: 2.6 / TAU, amp: -5 },
  { input: 'shapePosition.y', freq: 5.2 / TAU, amp: -0.0106, dc: -0.0159, size: true, phase: 90 }
], { omega: 2.6, step: 0.4 }) });
reg('eqBounce', function (a, g, gs, e) {
  var bar = Math.abs(Math.sin(e.t * 5.2 + g.i * 0.9)) * a * mk(e);
  return { sy: 1 + bar * 0.14, dy: -bar * e.size * 0.04 };
}, { attach: osc('EQ bounce', [
  { input: 'shapeScale.y', freq: 10.4 / TAU, amp: -0.0594, dc: 0.0594, offset: 1 },
  { input: 'shapePosition.y', freq: 10.4 / TAU, amp: 0.017, dc: -0.0255, size: true, phase: 90 }
], { omega: 10.4, step: 1.8 }) });
reg('flashBox', function (a, g, gs, e) {
  var hit = Math.floor(e.t * 4) % 3 === g.i % 3 ? 1 : 0;
  return { s: 1 + hit * 0.06 * a * mk(e) };
});
reg('glintSweep', function (a, g, gs, e) {
  var ph = ((e.t * 0.9) % 1 + 1) % 1, u = gs.length > 1 ? g.i / (gs.length - 1) : 0.5;
  var k = Math.exp(-Math.pow((ph - u) * 7, 2));
  return { s: 1 + k * 0.08 * a * mk(e) };
});
reg('flipSwap', function (a, g, gs, e) {
  var ph = Math.abs(Math.cos(e.t * 2.2 + g.i * 0.3));
  return { sx: Math.max(0.15, 1 - (1 - ph) * 0.35 * a * mk(e)) };
}, { attach: osc('Flip swap', [
  { input: 'shapeScale.x', freq: 4.4 / TAU, amp: 0.175, dc: -0.175, offset: 1 }
], { omega: 4.4, step: 0.6 }) });
reg('shadowSway', function (a, g, gs, e) {
  return { dx: Math.sin(e.t * 1.7) * e.size * 0.04 * a * mk(e), dy: Math.cos(e.t * 1.7) * e.size * 0.025 * a * mk(e) };
}, { attach: osc('Shadow sway', [
  { input: 'shapePosition.x', freq: 1.7 / TAU, amp: 0.04, size: true },
  { input: 'shapePosition.y', freq: 1.7 / TAU, amp: -0.025, size: true, phase: 90 }
]) });
reg('magnetJiggle', function (a, g, gs, e) {
  var f = Math.floor(e.t * 14);
  return { dx: (rand(e.seed, f, g.i, 9) * 2 - 1) * e.size * 0.03 * a * mk(e), rot: (rand(e.seed, f, g.i, 10) * 2 - 1) * 3 * a * mk(e) };
}, { attach: jitter('Magnet jiggle', [
  { input: 'shapePosition.x', min: -0.03, max: 0.03, size: true },
  { input: 'shapeRotation', min: -3, max: 3 }
], 14, 9) });
reg('typeRattle', function (a, g, gs, e) {
  var f = Math.floor(e.t * 16);
  return { dy: (rand(e.seed, f, g.i, 11) * 2 - 1) * e.size * 0.035 * a * mk(e) };
}, { attach: jitter('Type rattle', [
  { input: 'shapePosition.y', min: -0.035, max: 0.035, size: true }
], 16, 11) });
reg('focusRack', function (a, g, gs, e) {
  var w = 0.5 - 0.5 * Math.cos(e.t * 1.6);
  return { s: 1 + w * 0.04 * a * mk(e) };
}, { attach: osc('Focus rack', [
  { input: 'shapeScale.x', freq: 1.6 / TAU, amp: -0.02, dc: 0.02, offset: 1, phase: 90 },
  { input: 'shapeScale.y', freq: 1.6 / TAU, amp: -0.02, dc: 0.02, offset: 1, phase: 90 }
]) });
reg('pluckString', function (a, g, gs, e) {
  var b = e.beat(0.75), d = Math.exp(-b.since * 8) * Math.sin(b.since * 32);
  return { dy: d * e.size * 0.09 * a * mk(e) };
});
})(JZNative, JZRecipeTools, JZComponents);
