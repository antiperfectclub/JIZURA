/* Layout/text/timeline components. Design coordinates are x-right/y-down. */
var JZComponents = (function(N,G){
'use strict';
/* Fallback order is explicit: requested style, same family's installed style, script-compatible
   installed fallback families, then Cavalry's default font. A missing font never aborts the import
   or swaps CJK lyrics to an incompatible symbol/Arabic font; it is reported as a substitution. */
var STYLE_ORDER=['Regular','Medium','Bold','Light','Black','SemiBold','ExtraBold','ExtraLight','Thin','Italic','Oblique'];
var GENERIC_CSS=/^(sans-serif|serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace)$/i;
var UNSAFE_FALLBACK=/^\.|braille|wingdings|webdings|dingbats|symbol|emoji|al bay|al nil|al tar|damascus|geeza|kufi|nadeem|baghdad|diwan|farah|farisi|mishafi|sana|waseem|academy engraved|lastresort/i;
var SCRIPT_FALLBACKS={
  ko:['Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR','Pretendard','NanumGothic','NanumBarunGothic','Hiragino Sans','Arial Unicode MS'],
  ja:['Hiragino Sans','Hiragino Kaku Gothic ProN','Yu Gothic','YuGothic','Meiryo','Noto Sans JP','MS PGothic','MS Gothic','Apple SD Gothic Neo','Arial Unicode MS'],
  cjk:['Noto Sans CJK JP','Noto Sans CJK KR','PingFang SC','PingFang TC','Hiragino Sans','Microsoft YaHei','Apple SD Gothic Neo','Arial Unicode MS'],
  latin:['Arial','Helvetica Neue','Helvetica','Segoe UI','Inter','Lato','Roboto','Noto Sans']
};
function cleanFamilies(value){
  if(typeof value!=='string')return [];
  return value.split(',').map(function(part){
    return part.trim().replace(/^["']+|["']+$/g,'').trim();
  }).filter(function(name){return name&&!GENERIC_CSS.test(name);});
}
function detectScript(text){
  var s=String(text||'');
  if(/[\uAC00-\uD7AF\u3130-\u318F]/.test(s))return 'ko';
  if(/[\u3040-\u30FF]/.test(s))return 'ja';
  if(/[\u4E00-\u9FFF]/.test(s))return 'cjk';
  return 'latin';
}
function sampleChar(text){
  var chars=Array.from(String(text||'').replace(/\s+/g,''));
  for(var i=0;i<chars.length;i++){
    if(/[\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF]/.test(chars[i]))return chars[i];
  }
  return chars[0]||'A';
}
function namesOf(value,key){
  var out=[];
  (Array.isArray(value)?value:[value]).forEach(function(item){
    if(typeof item==='string')out.push(item);
    else if(item&&typeof item==='object'){
      var name=item[key]||item.style||item.name||item.fontStyle||item.family;
      if(typeof name==='string'&&name)out.push(name);
    }
  });
  return out;
}
function apiList(methods,arg){
  if(typeof cavalry==='undefined'||!cavalry)return null;
  for(var i=0;i<methods.length;i++){
    var fn=cavalry[methods[i]];
    if(typeof fn!=='function')continue;
    try{var value=fn.call(cavalry,arg);if(value!=null)return value;}catch(e){}
  }
  return null;
}
function stylesOf(family){
  return namesOf(apiList(['getFontStyles','fontStyles','getStylesForFont'],family),'style');
}
function familiesOf(){
  var list=apiList(['getFontFamilies','fontFamilies','getFamilies','getFonts','fonts']);
  if(!list)return [];
  var out=[];
  (Array.isArray(list)?list:[list]).forEach(function(item){
    if(typeof item==='string')out.push(item);
    else if(item&&typeof item==='object'&&typeof item.family==='string')out.push(item.family);
    else if(item&&typeof item==='object'&&typeof item.name==='string')out.push(item.name);
  });
  return out.filter(function(v,i,a){return v&&!UNSAFE_FALLBACK.test(v)&&a.indexOf(v)===i;});
}
function exists(family,style){
  if(!family||!style)return false;
  if(typeof cavalry==='undefined'||!cavalry||typeof cavalry.fontExists!=='function')return true;
  try{return !!cavalry.fontExists(family,style);}catch(e){return false;}
}
function pick(family,preferred){
  if(!family)return null;
  if(preferred&&exists(family,preferred))return {family:family,style:preferred};
  var styles=stylesOf(family);
  var order=(styles.length?styles:STYLE_ORDER).filter(function(v,i,a){return a.indexOf(v)===i&&v!==preferred;});
  for(var i=0;i<order.length;i++)if(exists(family,order[i]))return {family:family,style:order[i]};
  return null;
}
function candidate(value){
  if(typeof value==='string'){
    var list=cleanFamilies(value);
    return list.length?{family:list[0],style:null}:null;
  }
  if(value&&typeof value==='object'){
    var list2=cleanFamilies(value.family||value.name||'');
    var style=value.style||value.fontStyle||null;
    return list2.length?{family:list2[0],style:style}:null;
  }
  return null;
}
function font(node,options){
  if(node._jzFont)return node._jzFont;
  options=options||{};
  var overrides=options.fontOverrides||{};
  var requested=overrides[node.font&&node.font.key]||node.font||{};
  var requestedFamilies=cleanFamilies(requested.family||'');
  var family=requestedFamilies[0]||null,style=requested.style||null;
  var info=null;
  if(family&&exists(family,style))info={family:family,style:style,fallback:false,reason:'exact'};
  else {
    for(var fi=0;fi<requestedFamilies.length;fi++){
      var same=pick(requestedFamilies[fi],style);
      if(same){info={family:same.family,style:same.style,fallback:true,reason:fi===0?'style':'family'};break;}
    }
    if(!info)info={family:null,style:null,fallback:true,reason:family?'family':'metadata',default:true};
  }
  if(info.fallback&&!info.family){
    var candidates=[], seen=Object.create(null);
    function add(value){
      var c=candidate(value);
      if(!c||c.family===family||seen[c.family]||UNSAFE_FALLBACK.test(c.family))return;
      seen[c.family]=true;
      candidates.push(c);
    }
    if(Array.isArray(options.fontFallbacks))options.fontFallbacks.forEach(add);
    else add(options.fontFallbacks);
    add(options.fontFallback);add(options.defaultFont);
    Object.keys(overrides).forEach(function(k){add(overrides[k]);});
    var script=detectScript(node.text);
    (SCRIPT_FALLBACKS[script]||[]).forEach(add);
    if(script!=='latin')SCRIPT_FALLBACKS.latin.forEach(add);
    if(script==='latin')familiesOf().slice(0,48).forEach(add);
    var ch=sampleChar(node.text);
    for(var i=0;i<candidates.length;i++){
      var picked=pick(candidates[i].family,candidates[i].style);
      if(!picked)continue;
      if(typeof cavalry!=='undefined'&&cavalry&&typeof cavalry.measureText==='function'){
        try{
          var m=cavalry.measureText(ch,picked.family,picked.style,24);
          if(m&&!(m.width>0))continue;
        }catch(e){}
      }
      info={family:picked.family,style:picked.style,fallback:true,reason:'fallback'};
      break;
    }
  }
  info.requested={family:requested.family||null,style:requested.style||null,
    key:node.font&&node.font.key||null};
  node._jzFont=info;
  return info;
}
function glyphs(node,f) {
  if(Array.isArray(node.glyphs)) {
    var joined=node.glyphs.map(function(g){return g.ch;}).join('');
    if(joined!==node.text.replace(/\n/g,''))throw new Error('Glyph payload does not preserve text '+node.id);
    return node.glyphs.map(function(g){return Object.assign({},g);});
  }
  var lines=node.text.split('\n'), lead=(node.lead||1.3)*node.size, out=[], index=0;
  lines.forEach(function(line,li){
    var chars=Array.from(line), widths=chars.map(function(ch){
      if(node.vertical&&!/[A-Za-z0-9]/.test(ch))return node.size;
      if(f&&f.family&&f.style&&typeof cavalry!=='undefined'&&cavalry&&typeof cavalry.measureText==='function'){
        try{var m=cavalry.measureText(ch,f.family,f.style,node.size);if(m&&N.finite(m.width)>0)return m.width;}catch(e){}
      }
      return node.size*(ch===' '?0.33:0.62);
    });
    var total=widths.reduce(function(a,b){return a+b;},0)+Math.max(0,chars.length-1)*(node.track||0)*node.size;
    var at=node.vertical?(node.align==='left'?0:-total/2):(node.align==='left'?0:node.align==='right'?-total:-total/2);
    chars.forEach(function(ch,ci){
      var small='ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ'.indexOf(ch)>=0;
      var punct='、。，．'.indexOf(ch)>=0, v=node.vertical;
      out.push({ch:ch,i:index++,li:li,ci:ci,n:chars.length,x:v?-(li-(lines.length-1)/2)*lead:at+widths[ci]/2,
        y:v?at+widths[ci]/2:(li-(lines.length-1)/2)*lead,w:v?node.size:widths[ci],h:v?widths[ci]:node.size,
        vx:v?(small?.11*node.size:punct?.3*node.size:0):0,vy:v?(small?-.11*node.size:punct?-.3*node.size:0):0,
        r90:v&&('ー〜～…‥―—-()（）「」『』【】〈〉《》〔〕[]［］→←:：;；=＝'.indexOf(ch)>=0||/[A-Za-z0-9]/.test(ch)),fs:1});
      at+=widths[ci]+(node.track||0)*node.size;
    });
  }); return out;
}
function sample(g,id,start,end,fn) {
  var previous={}, pending={}, last={}, buf={};
  function put(attr,f,v,tp){(buf[attr]=buf[attr]||[]).push({f:f,v:v,tp:tp||1});last[attr]=f;}
  for(var frame=start;frame<end;frame++) {
    var state=fn(frame); Object.keys(state).forEach(function(attr){
      var v=state[attr];
      if (typeof v==='string') {
        if (!(attr in previous) || previous[attr]!==v) { put(attr,frame,v,2); previous[attr]=v; }
        pending[attr]=frame; return;
      }
      N.finite(v,attr);
      if(!(attr in previous)){put(attr,frame,v,1);previous[attr]=v;pending[attr]=frame;return;}
      if(Math.abs(previous[attr]-v)>1e-9){if(pending[attr]>last[attr])put(attr,pending[attr],previous[attr],1);put(attr,frame,v,1);previous[attr]=v;pending[attr]=frame;}
      else pending[attr]=frame;
    });
  }
  /* Collapse collinear numeric runs to their endpoints: linear motion needs two
     keys, not one per frame. Exact (slope equality), so sampled values at every
     frame are unchanged. Step keys (type 2) and strings are never collapsed. */
  Object.keys(buf).forEach(function(attr){
    var pts=buf[attr];
    if(pts.length<3||pts.some(function(k){return k.tp!==1||typeof k.v!=='number';}))return;
    var out=[pts[0]];
    for(var i=1;i<pts.length-1;i++){
      var a=out[out.length-1],b=pts[i],c=pts[i+1];
      var slopeAB=(b.v-a.v)/(b.f-a.f),slopeBC=(c.v-b.v)/(c.f-b.f);
      if(Math.abs(slopeAB-slopeBC)>1e-9*Math.max(1,Math.abs(slopeAB),Math.abs(slopeBC)))out.push(b);
    }
    out.push(pts[pts.length-1]);
    buf[attr]=out;
  });
  var layer=g.byId[id];
  Object.keys(buf).forEach(function(attr){
    if(layer&&layer.keys&&layer.keys[attr]){
      Object.keys(layer.keys[attr]).forEach(function(k){
        var kf=+k; if(kf>=start&&kf<end) delete layer.keys[attr][k];
      });
    }
    buf[attr].forEach(function(k){g.key(id,attr,k.f,k.v,k.tp);});
  });
}
function text(graph,cut,node,parent,options,animate) {
  var f=font(node,options), gs=glyphs(node,f), start=Math.max(cut.start,cut.origin+(node.delayFrames||0));
  if(start>=cut.end)return [];
  var place=graph.add('null',node.id+' / Placement',parent,start,cut.end,{
    position:[node.x-graph.comp.width/2,graph.comp.height/2-node.y],rotation:-(node.rotation||0),scale:[node.sx==null?1:node.sx,1]});
  var ids=[];
  gs.forEach(function(glyph,i){
    var attrs={text:glyph.ch,fontSize:node.size*(glyph.fs||1),autoWidth:true,autoHeight:true,
      horizontalAlignment:1,verticalAlignment:1,position:[glyph.x+(glyph.vx||0),-glyph.y-(glyph.vy||0)],
      rotation:glyph.r90?-90:0,scale:[1,1],fill:true,stroke:false,'material.materialColor':node.color};
    if(f.family&&f.style)attrs.font={font:f.family,style:f.style};
    var id=graph.add('textShape',node.id+' / '+i,place,start,cut.end,attrs);
    sample(graph,id,start,cut.end,function(frame){
      var s={dx:0,dy:0,rot:0,sx:1,sy:1,a:1};animate(s,glyph,gs,frame);
      return {'position.x':glyph.x+(glyph.vx||0)+s.dx,'position.y':-glyph.y-(glyph.vy||0)-s.dy,
        rotation:-(glyph.r90?90:0)-s.rot,'scale.x':s.sx,'scale.y':s.sy,alpha:N.clamp(s.a)};
    }); ids.push(id);
  }); return ids;
}
/* Native Cavalry single textShape + Sub-Mesh (Characters) + Stagger (shapeTimeOffset) builder.
   `nativeHooks` (optional) attach Noise/Random/Falloff behaviours to the Sub-Mesh instead of baking
   per-character keys; callers keep their baked path when a host profile disables behaviours. */
function textSubMesh(graph,cut,node,parent,options,baseFrames,delayFrames,nativeHooks) {
  var f=font(node,options), start=Math.max(cut.start,cut.origin+(node.delayFrames||0)), end=cut.end;
  if(start>=end)return [];
  var place=graph.add('null',node.id+' / Placement',parent,start,end,{
    position:[node.x-graph.comp.width/2,graph.comp.height/2-node.y],
    rotation:-(node.rotation||0),scale:[node.sx==null?1:node.sx,1]});
  var attrs={text:node.text,fontSize:node.size,autoWidth:true,autoHeight:true,
    horizontalAlignment:node.align==='left'?0:node.align==='right'?2:1,verticalAlignment:1,
    position:[0,0],rotation:0,scale:[1,1],fill:true,stroke:false,'material.materialColor':node.color};
  if(Math.abs(node.track||0)>1e-6)attrs.letterSpacing=node.track*node.size;
  if(f.family&&f.style)attrs.font={font:f.family,style:f.style};
  var id=graph.add('textShape',node.id+' / Text',place,start,end,attrs);
  var hasHooks=Array.isArray(nativeHooks)&&nativeHooks.length>0;
  var isStatic=!hasHooks&&(baseFrames||[]).every(function(v){
    return Math.abs(v.dx)<1e-6&&Math.abs(v.dy)<1e-6&&Math.abs(v.rot)<1e-6&&
      Math.abs(v.sx-1)<1e-6&&Math.abs(v.sy-1)<1e-6&&Math.abs(v.a-1)<1e-6;
  });
  if(isStatic)return [id];
  var mesh=graph.add('subMesh',node.id+' / Characters',id,start,end,{levelMode:3});
  graph.connect(mesh,'id',id,'deformers');
  if(baseFrames&&baseFrames.length){
    sample(graph,mesh,start,end,function(frame){
      var v=baseFrames[frame-start];
      return {'shapePosition.x':v.dx,'shapePosition.y':-v.dy,shapeRotation:-v.rot,
        'shapeScale.x':v.sx,'shapeScale.y':v.sy,shapeOpacity:N.clamp(v.a)*100};
    });
  }
  if(delayFrames){
    var chars=Array.from(String(node.text||'').replace(/\s+/g,'')).length;
    var span=delayFrames*Math.max(0,chars-1);
    stagger(graph,{start:start,end:end},node.id+' / Character delay',mesh,Math.min(0,span),Math.max(0,span),mesh,'shapeTimeOffset');
  }
  if(hasHooks){
    nativeHooks.forEach(function(attach){
      attach({graph:graph,cut:{start:start,end:end},node:node,textId:id,meshId:mesh,options:options});
    });
  }
  return [id];
}
/* One editable path. `paint` is either an object {fill, stroke, width, alpha} or the legacy
   (color, width, alpha) arguments. A shape with no paint is an error, never an empty layer. */
function shape(graph,cut,name,parent,commands,paint,width,alpha) {
  if(!Array.isArray(commands)||commands.length<2)throw new Error('Missing geometry: '+name);
  var fill=null, stroke=null, w=null, a=1;
  if (paint && typeof paint==='object') {
    fill=paint.fill||null; stroke=paint.stroke||null; w=paint.width; a=paint.alpha==null?1:paint.alpha;
  } else if (width>0) { stroke=paint||null; w=width; a=alpha==null?1:alpha; }
  else { fill=paint||null; a=alpha==null?1:alpha; }
  if (!fill&&!stroke) throw new Error('Shape has no paint: '+name);
  if (stroke&&!(N.finite(w,'stroke width')>0)) throw new Error('Stroke without a positive width: '+name);
  N.finite(a,'shape alpha');
  if (!(a>0)) throw new Error('Invisible shape: '+name);
  return graph.add('path',name,parent,cut.start,cut.end,{position:[0,0],fill:!!fill,stroke:!!stroke,
    'material.materialColor':fill||stroke,'stroke.strokeColor':stroke||fill,alpha:a,'stroke.width':stroke?w:1},commands);
}
/* Native Cavalry Duplicator helper (api.create('duplicator') + setGenerator + connect('id' -> 'shapes')). */
function duplicator(graph,cut,name,parent,inputId,distribution,attrs) {
  var dupId=graph.add('duplicator',name,parent,cut.start,cut.end,attrs||{});
  if(distribution)graph.setGenerator(dupId,distribution);
  graph.connect(inputId,'id',dupId,'shapes');
  return dupId;
}
/* Native Cavalry Stagger Behaviour helper. */
function stagger(graph,cut,name,parent,minVal,maxVal,targetId,targetInput,extra) {
  var attrs=Object.assign({minimum:minVal,maximum:maxVal},extra||{});
  var stId=graph.add('stagger',name,parent,cut.start,cut.end,attrs);
  if(targetId&&targetInput)graph.connect(stId,'id',targetId,targetInput);
  return stId;
}
/* Native Cavalry Oscillator Behaviour helper. */
function oscillator(graph,cut,name,parent,attrs,targetId,targetInput) {
  var oscId=graph.add('oscillator',name,parent,cut.start,cut.end,attrs||{});
  if(targetId&&targetInput)graph.connect(oscId,'id',targetId,targetInput);
  return oscId;
}
/* Native Cavalry Falloff Behaviour helper. Same connect contract as Stagger/Oscillator. */
function falloff(graph,cut,name,parent,attrs,targetId,targetInput) {
  var id=graph.add('falloff',name,parent,cut.start,cut.end,attrs||{});
  if(targetId&&targetInput)graph.connect(id,'id',targetId,targetInput);
  return id;
}
/* Native Cavalry Noise Behaviour helper (per-character / per-instance organic drift). */
function noiseBehaviour(graph,cut,name,parent,attrs,targetId,targetInput) {
  var id=graph.add('noise',name,parent,cut.start,cut.end,attrs||{});
  if(targetId&&targetInput)graph.connect(id,'id',targetId,targetInput);
  return id;
}
/* Native Cavalry Random Behaviour helper (seeded per-instance/character variation). */
function randomBehaviour(graph,cut,name,parent,minVal,maxVal,seed,targetId,targetInput,extra) {
  var attrs=Object.assign({minimum:minVal,maximum:maxVal,randomSeed:seed|0},extra||{});
  var id=graph.add('random',name,parent,cut.start,cut.end,attrs);
  if(targetId&&targetInput)graph.connect(id,'id',targetId,targetInput);
  return id;
}
/* Native Cavalry Connect Shape helper (links a shapes source into the Connect Shape node). */
function connectShape(graph,cut,name,parent,sourceId,attrs) {
  var id=graph.add('connectShape',name,parent,cut.start,cut.end,attrs||{});
  if(sourceId)graph.connect(sourceId,'id',id,'inputShapes');
  return id;
}
/* Two linearDistribution passes make a grid without depending on gridDistribution attribute names. */
function gridDuplicator(graph,cut,name,parent,inputId,columns,rows,stepX,stepY,attrs) {
  if(!(columns>0&&rows>0))throw new Error('Invalid grid size');
  var rowsDup=duplicator(graph,cut,name+' / rows',parent,inputId,'linearDistribution',
    {'generator.count':columns,'generator.size':stepX*(columns-1),'generator.direction':0});
  return duplicator(graph,cut,name,parent,rowsDup,'linearDistribution',
    Object.assign({},attrs||{}, {'generator.count':rows,'generator.size':stepY*(rows-1),'generator.direction':1}));
}
/* Deterministic colour picker for multi-colour patterns (not a host node). */
function pickColor(colors,index) {
  if(!Array.isArray(colors)||!colors.length)return null;
  return colors[((index|0)%colors.length+colors.length)%colors.length];
}
/* Native Cavalry Color Array utility (scheme palette in, Duplicator/Sub-Mesh target out). */
function colorArray(graph,cut,name,parent,colors,targetId,targetInput) {
  var attrs={};
  (colors||[]).forEach(function(hex,idx){attrs['array.'+idx]=hex;});
  var id=graph.add('colorArray',name,parent,cut.start,cut.end,attrs);
  if(targetId&&targetInput)graph.connect(id,'id',targetId,targetInput);
  return id;
}
/* Spring Behaviour helper (elastic/bounce entrances without per-frame baking).
   Host node type/ports are unverified: callers gate on hostProfile.spring !== false
   and keep a keyframed fallback. */
function spring(graph,cut,name,parent,attrs,targetId,targetInput) {
  var id=graph.add('spring',name,parent,cut.start,cut.end,attrs||{});
  if(targetId&&targetInput)graph.connect(id,'id',targetId,targetInput);
  return id;
}
/* Magic Easing utility helper: two keys + easing curve instead of baked frames.
   Same host-verification caveat as spring; gate on hostProfile.magicEasing !== false. */
function magicEasing(graph,cut,name,parent,attrs,targetId,targetInput) {
  var id=graph.add('magicEasing',name,parent,cut.start,cut.end,attrs||{});
  if(targetId&&targetInput)graph.connect(id,'id',targetId,targetInput);
  return id;
}
/* Value / Math utility helpers for rig wiring (motionScale, beatIntensity, ...). */
function valueNode(graph,cut,name,parent,initial) {
  return graph.add('value',name,parent,cut.start,cut.end,{value:initial==null?0:initial});
}
function mathNode(graph,cut,name,parent,attrs,targetId,targetInput) {
  var id=graph.add('math',name,parent,cut.start,cut.end,attrs||{});
  if(targetId&&targetInput)graph.connect(id,'id',targetId,targetInput);
  return id;
}
/* Master rig control: one Null exposing the global JIZURA knobs as editable attrs.
   Recipes read these at compile time today; the node is the host-side anchor users
   can keyframe, and future behaviour wiring connects from here. */
function rigControl(graph,cut,name,parent,knobs) {
  var attrs={};
  Object.keys(knobs||{}).forEach(function(k){attrs[k]=knobs[k];});
  return graph.add('null',name,parent,cut.start,cut.end,attrs);
}
/* Clone a null root and every descendant, including behaviour/deformer edges inside the subtree.
   Treatments use this so a compacted textShape keeps its Sub-Mesh and Stagger instead of being
   copied as a bare, un-animated text layer. */
function cloneSubtree(graph,rootId,label,parentId) {
  var root=graph.byId[rootId];
  if(!root)throw new Error('Missing clone root '+rootId);
  var map=Object.create(null), ids=[];
  function cloneNode(src,parent) {
    var nid=graph.add(src.type,src.name+' / '+label,parent,src.start,src.end,
      JSON.parse(JSON.stringify(src.attrs)),src.commands?JSON.parse(JSON.stringify(src.commands)):null);
    var dst=graph.byId[nid];
    dst.keys=JSON.parse(JSON.stringify(src.keys));
    if(src.generator)graph.setGenerator(nid,src.generator);
    map[src.id]=nid;ids.push(nid);
    return nid;
  }
  var newRoot=cloneNode(root,parentId===undefined?root.parent:parentId);
  var queue=[rootId];
  while(queue.length){
    var pid=queue.shift();
    var children=graph.layers.filter(function(n){return n.parent===pid&&!map[n.id];});
    children.forEach(function(child){cloneNode(child,map[pid]);queue.push(child.id);});
  }
  graph.edges.forEach(function(e){
    if(map[e.from]&&map[e.to])graph.edges.push({from:map[e.from],output:e.output,to:map[e.to],input:e.input});
  });
  return {root:newRoot,ids:ids,map:map};
}
return {text:text,textSubMesh:textSubMesh,glyphs:glyphs,font:font,sample:sample,shape:shape,duplicator:duplicator,stagger:stagger,oscillator:oscillator,
  falloff:falloff,noiseBehaviour:noiseBehaviour,randomBehaviour:randomBehaviour,connectShape:connectShape,
  spring:spring,magicEasing:magicEasing,valueNode:valueNode,mathNode:mathNode,rigControl:rigControl,
  gridDuplicator:gridDuplicator,pickColor:pickColor,colorArray:colorArray,cloneSubtree:cloneSubtree};
})(JZNative,JZGraph);
