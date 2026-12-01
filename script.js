(function () {
  var canvasRain = document.getElementById('rain');
  var canvasAscii = document.getElementById('ascii');
  var spotlight = document.querySelector('.spotlight');
  var taglineEl = document.getElementById('tagline');
  var bioPanel = document.getElementById('bio-panel');
  var statusText = document.getElementById('status-text');
  var statusLine = document.getElementById('status-line');

  var ctx2d = canvasRain.getContext('2d');
  var gl = null;
  var webglReady = false;
  var videoReady = false;
  var showAscii = false;
  var videoDisabled = false;
  var videoOpacitySlider = document.getElementById('video-opacity');
  var videoOpacity = 50;
  var videoPlaying = true;
  var videoPlayPauseBtn = document.getElementById('video-playpause');
  var settingsToggle = document.getElementById('settings-toggle');
  var settingsPanel = document.getElementById('settings-panel');
  var cellSizeSlider = document.getElementById('cell-size');
  var cellSizeVal = document.getElementById('cell-size-val');
  var tileOpacitySlider = document.getElementById('tile-opacity');
  var tileOpacityVal = document.getElementById('tile-opacity-val');
  var glyphOpacitySlider = document.getElementById('glyph-opacity');
  var glyphOpacityVal = document.getElementById('glyph-opacity-val');
  var settingsOpen = false;
  var boomerang = true;

  // ---- Mouse ----
  var targetX = -500;
  var targetY = -500;
  var mouseX = -500;
  var mouseY = -500;

  // ---- Binary rain ----
  var drops = [];
  var speeds = [];
  var rainCols = 0;
  var fontSize = 14;
  var rainChars = [];
  var rainCharTimers = [];

  // ---- Config ----
  var cellSizePx = 10;
  var cellAspectRatio = 0.6;
  var charAspectRatio = 0.85;
  var charFillRatio = 1;
  var tileOpacity = 0.45;
  var glyphOpacity = 0.8;
  var gamma = 2.0;
  var edgeLo = 0;
  var edgeHi = 1;
  var blendStrength = 0.6;

  var density = "$@B%8&WM#*oahkbdpqwmZO0QLCJUYZXcvunxrj/ft\\|()1{}[]?_-+~<>i!lI;:\",^'.  ";
  var densityLen = density.length;

  // ---- Glow config ----
  var glowRadiusMultiplier = 6;
  var glowDuration = 1;
  var glowIntensity = 2.5;
  var glowOpacity = 1;
  var glowSaturationBoost = 1;
  var glowInnerFrac = 0.99;
  var glowFalloffExp = 0.1;
  var glowShrinkStrength = 0.12;
  var glowLumaGain = 0.6;
  var glowLumaExp = 1.5;
  var stampInterval = 20;
  var MAX_GLOW_SHADER = 8;
  var MAX_GLOW_JS = 64;

  // ---- WebGL resources ----
  var dpr = 1;
  var prog;
  var locs = {};
  var atlasTex;
  var videoTex;
  var videoTexB;
  var webglCols = 80;
  var webglRows = 45;
  var actualCellSize = 12;
  var csW = 0;
  var csH = 0;
  var glowPoints = [];
  var lastStamp = 0;
  var glowCenters = new Float32Array(MAX_GLOW_SHADER * 2);
  var glowRadiiPx = new Float32Array(MAX_GLOW_SHADER);
  var glowStarts = new Float32Array(MAX_GLOW_SHADER);
  var videoW = 0;
  var videoH = 0;

  // ---- Content ----
  var taglines = [
    "I'm just a guy",
    "...who loves building",
    "...still learning",
    "...somewhere on the internet"
  ];

  var statuses = [
    "Currently: supporting HPC AIOps at LANL",
    "Based in: Santa Fe, NM",
    "Say hi: detimzhao@gmail.com"
  ];

  var taglineIdx = 0;
  var statusIdx = 0;
  var bioOpen = false;
  var taglinePaused = false;

  // ---- Video rotation ----
  var urlParams = new URLSearchParams(window.location.search);
  var customVideo = urlParams.get('video');
  var debugPerf = urlParams.get('debug') === '1';
  var lastFrameTime = 0;

  var CLIPS = [
    { fwd: './assets/videos/IMG_0783.mp4', rev: './assets/videos/IMG_0783_rev.mp4' },
    { fwd: './assets/videos/IMG_1309.mp4', rev: './assets/videos/IMG_1309_rev.mp4' },
    { fwd: './assets/videos/IMG_1417.mp4', rev: './assets/videos/IMG_1417_rev.mp4' }
  ];
  var CROSSFADE_MS = 500;
  var nextClipPos = 0;
  var currentDirection = 'fwd';
  var crossfading = false;
  var crossfadeStart = 0;
  var crossfadeProgress = 0;
  var crossfadeInEl = null;

  var elemSt = {};

  // ── Video clip management ──

  function getSt(el) {
    if (!elemSt[el.id]) {
      elemSt[el.id] = {
        loaded: false, frameReady: false, frameDirty: false,
        alloc: false, lastPF: -1, lastVT: 0, vw: 0, vh: 0
      };
    }
    return elemSt[el.id];
  }

  var slots = [];
  var activeSlotIdx = 0;
  var video = null;

  function nextClipIdx() {
    var idx = nextClipPos % CLIPS.length;
    nextClipPos++;
    return idx;
  }

  function updateVideoPtr() {
    var s = slots[activeSlotIdx];
    video = (currentDirection === 'fwd') ? s.fwd : s.rev;
  }

  function pauseAllSlots() {
    for (var i = 0; i < slots.length; i++) {
      if (slots[i].fwd && !slots[i].fwd.paused) slots[i].fwd.pause();
      if (slots[i].rev && !slots[i].rev.paused) slots[i].rev.pause();
    }
  }

  function playActiveSlot() {
    var s = slots[activeSlotIdx];
    var el = (currentDirection === 'fwd') ? s.fwd : s.rev;
    attemptPlay(el);
    if (crossfading && crossfadeInEl) {
      attemptPlay(crossfadeInEl);
    }
  }

  function loadClip(slotIdx, clipIdx) {
    var s = slots[slotIdx];
    var clip = CLIPS[clipIdx];
    s.clipIdx = clipIdx;
    s.fwd.preload = 'auto';
    s.rev.preload = 'auto';
    s.fwd.src = clip.fwd;
    s.rev.src = clip.rev;
    s.fwd.load();
    s.rev.load();
  }

  function switchDirection(toRev) {
    var s = slots[activeSlotIdx];
    var newEl = toRev ? s.rev : s.fwd;
    var oldEl = toRev ? s.fwd : s.rev;
    renderToken++;
    currentDirection = toRev ? 'rev' : 'fwd';
    video = newEl;
    var st = getSt(newEl);
    st.frameReady = false;
    st.frameDirty = false;
    st.alloc = false;
    st.lastPF = -1;
    st.lastVT = 0;
    lastFrameTime = 0;
    attemptPlay(newEl);
    if (oldEl && oldEl !== newEl && oldEl.readyState >= 1) {
      oldEl.currentTime = 0;
    }
    if (showAscii && webglReady) startRenderLoop();
  }

  function startCrossfade() {
    var inactiveIdx = 1 - activeSlotIdx;
    var incoming = slots[inactiveIdx];
    var inEl = incoming.fwd;
    crossfading = true;
    crossfadeStart = performance.now();
    crossfadeProgress = 0;
    crossfadeInEl = inEl;
    var st = getSt(inEl);
    st.frameReady = false;
    st.frameDirty = false;
    st.alloc = false;
    st.lastPF = -1;
    inEl.currentTime = 0;
    attemptPlay(inEl);
    renderToken++;
    startRenderLoop();
  }

  function completeCrossfade() {
    crossfading = false;
    crossfadeProgress = 0;
    crossfadeInEl = null;
    var oldSlot = slots[activeSlotIdx];
    var oldEl = (currentDirection === 'fwd') ? oldSlot.fwd : oldSlot.rev;
    if (oldEl.readyState >= 1) oldEl.currentTime = 0;
    activeSlotIdx = 1 - activeSlotIdx;
    currentDirection = 'fwd';
    updateVideoPtr();
    var st = getSt(video);
    st.frameReady = false;
    st.frameDirty = false;
    st.alloc = false;
    st.lastPF = -1;
    st.lastVT = 0;
    videoW = 0;
    videoH = 0;
    videoReady = true;
    var inactiveIdx = 1 - activeSlotIdx;
    var nextIdx = nextClipIdx();
    loadClip(inactiveIdx, nextIdx);
    renderToken++;
    startRenderLoop();
  }

  function advanceClip() {
    var inactiveIdx = 1 - activeSlotIdx;
    var incoming = slots[inactiveIdx];
    if (incoming.fwd.readyState >= 2) {
      startCrossfade();
    } else {
      var clipIdx = nextClipIdx();
      loadClip(activeSlotIdx, clipIdx);
      currentDirection = 'fwd';
      updateVideoPtr();
      videoReady = true;
      renderToken++;
      attemptPlay(video);
      if (showAscii && webglReady) startRenderLoop();
    }
  }

  function skipToNext() {
    if (crossfading) return;
    var inactiveIdx = 1 - activeSlotIdx;
    var incoming = slots[inactiveIdx];
    if (incoming.fwd.readyState >= 2) {
      startCrossfade();
    } else {
      var clipIdx = nextClipIdx();
      loadClip(activeSlotIdx, clipIdx);
      currentDirection = 'fwd';
      updateVideoPtr();
      videoReady = true;
      renderToken++;
      attemptPlay(video);
      if (showAscii && webglReady) startRenderLoop();
    }
  }

  function wireSlot(slot, slotIdx) {
    slot.fwd.addEventListener('loadeddata', function () {
      var st = getSt(slot.fwd);
      st.loaded = true;
      st.vw = slot.fwd.videoWidth;
      st.vh = slot.fwd.videoHeight;
      if (slotIdx === activeSlotIdx && currentDirection === 'fwd') {
        videoW = st.vw;
        videoH = st.vh;
        videoReady = true;
        if (videoPlaying && !videoDisabled) {
          ensureVideoRunning();
        }
      }
    });
    slot.fwd.addEventListener('error', function () {
      if (slotIdx === activeSlotIdx && currentDirection === 'fwd') videoReady = false;
    });
    slot.fwd.addEventListener('ended', function () {
      if (slotIdx !== activeSlotIdx || currentDirection !== 'fwd') return;
      if (!boomerang) return;
      switchDirection(true);
    });
    slot.rev.addEventListener('loadeddata', function () {
      getSt(slot.rev).loaded = true;
    });
    slot.rev.addEventListener('ended', function () {
      if (slotIdx !== activeSlotIdx || currentDirection !== 'rev') return;
      advanceClip();
    });
    wireMediaState(slot.fwd);
    wireMediaState(slot.rev);
  }

  // ── WebGL pipeline ──

  // =========================================================================
  // WEBGL INIT
  // =========================================================================

  function initWebGL() {
    try {
      gl = canvasAscii.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: false });
      if (!gl) return false;

      dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));

      canvasAscii.addEventListener('webglcontextlost', function (e) {
        e.preventDefault();
        webglReady = false;
        showAscii = false;
        canvasAscii.classList.remove('active');
      }, false);
      canvasAscii.addEventListener('webglcontextrestored', function () {
        initWebGLPipeline();
        if (videoReady && videoPlaying && !videoDisabled) activateAscii();
      }, false);

      initWebGLPipeline();
      return true;
    } catch (e) {
      return false;
    }
  }

  function initWebGLPipeline() {
    gl = canvasAscii.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: false });
    if (!gl) return;

    dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));

    setupShaders();
    setupGeometry();
    setupVideoTexture();
    setupAtlas();
    updateWebGLGrid();
    setupWebGLUniforms();
    webglReady = true;

    if (videoReady && videoPlaying && !videoDisabled) activateAscii();
  }

  // ---- Shaders ----

  function compileShader(type, src) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('Shader error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function setupShaders() {
    var vsSrc =
      'attribute vec2 aPos;attribute vec2 aUV;varying vec2 vUV;void main(){vUV=aUV;gl_Position=vec4(aPos,0.0,1.0);}';

    var fsSrc =
      'precision mediump float;varying vec2 vUV;' +
      'uniform sampler2D uVideo;uniform sampler2D uVideoB;uniform sampler2D uAtlas;' +
      'uniform float uCrossfade;' +
      'uniform vec2 uCanvasSize;uniform float uCols;uniform float uRows;uniform vec2 uInvGrid;uniform vec2 uCellSizePx;' +
      'uniform float uCharAspectRatio;uniform float uCharFillRatio;' +
      'uniform float uGamma;uniform float uEdgeLo;uniform float uEdgeHi;' +
      'uniform float uTileOpacity;uniform float uGlyphOpacity;uniform float uBlendStrength;' +
      'uniform float uGlyphCount;uniform vec2 uAtlasGrid;uniform vec2 uAtlasPadding;' +
      'const int MAX_GLOW=8;uniform int uGlowCount;uniform vec2 uGlowCenters[MAX_GLOW];uniform float uGlowRadiiPx[MAX_GLOW];uniform float uGlowStart[MAX_GLOW];' +
      'uniform float uNow;uniform float uGlowDuration;uniform float uGlowIntensity;uniform float uGlowOpacity;' +
      'uniform float uGlowSaturationBoost;uniform float uGlowInnerFrac;uniform float uGlowFalloffExp;uniform float uGlowShrinkStrength;' +
      'uniform float uGlowLumaGain;uniform float uGlowLumaExp;' +

      'float luminance(vec3 c){return dot(c,vec3(0.299,0.587,0.114));}' +

      'vec3 rgb2hsv(vec3 c){' +
      'vec4 K=vec4(0.0,-1.0/3.0,2.0/3.0,-1.0);' +
      'vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));' +
      'vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r));' +
      'float d=q.x-min(q.w,q.y);float e=1e-10;' +
      'return vec3(abs(q.z+(q.w-q.y)/(6.0*d+e)),d/(q.x+e),q.x);' +
      '}' +
      'vec3 hsv2rgb(vec3 c){' +
      'vec4 K=vec4(1.0,2.0/3.0,1.0/3.0,3.0);' +
      'vec3 p=abs(fract(c.xxx+K.xyz)*6.0-K.www);' +
      'return c.z*mix(K.xxx,clamp(p-K.xxx,0.0,1.0),c.y);' +
      '}' +

      'float glowAmount(vec2 tcUV){' +
      'float combined=0.0;' +
      'for(int i=0;i<MAX_GLOW;i++){' +
      'if(i<uGlowCount){' +
      'float age=uNow-uGlowStart[i];' +
      'float timeF=clamp(1.0-age/max(0.0001,uGlowDuration),0.0,1.0);' +
      'vec2 dpPx=(tcUV-uGlowCenters[i])*uCanvasSize;' +
      'float distPx=length(dpPx);' +
      'float r=max(1.0,uGlowRadiiPx[i]);' +
      'float sepPx=length((uGlowCenters[i]-uGlowCenters[0])*uCanvasSize);' +
      'float shrinkK=max(0.0,uGlowShrinkStrength);' +
      'float sf=(shrinkK>0.0)?max(0.15,exp(-shrinkK*sepPx/r)):1.0;' +
      'float rScaled=r*sf;' +
      'float r0=clamp(uGlowInnerFrac,0.0,0.99)*rScaled;' +
      'float spatial;' +
      'if(distPx<=r0){spatial=1.0;}' +
      'else{float t=clamp((distPx-r0)/max(0.0001,(rScaled-r0)),0.0,1.0);spatial=pow(1.0-t,max(0.0001,uGlowFalloffExp));}' +
      'combined=min(1.0,combined+spatial*timeF);' +
      '}}return combined;}' +

      'void main(){' +
      'vec2 grid=vec2(uCols,uRows);' +
      'vec2 cellCoord=floor(vUV*grid);' +
      'vec2 cellUV=fract(vUV*grid);' +
      'vec2 tileCenterUV=(cellCoord+0.5)*uInvGrid;' +
      'vec3 vA=texture2D(uVideo,tileCenterUV).rgb;' +
      'vec3 vB=texture2D(uVideoB,tileCenterUV).rgb;' +
      'vec3 videoRGB=mix(vA,vB,uCrossfade);' +
      'float lum=pow(luminance(videoRGB),uGamma);' +
      'float gAmt=0.0;if(uGlowCount>0){gAmt=glowAmount(tileCenterUV);}' +
      'float lumAdj=lum;' +
      'if(gAmt>0.0){lumAdj=clamp(lum+pow(gAmt,uGlowLumaExp)*uGlowLumaGain,0.0,1.0);}' +
      'float glyphIdx=floor(lumAdj*(uGlyphCount-1.0)+0.5);' +
      'float charH=uCellSizePx.y*uCharFillRatio;' +
      'float charW=charH*uCharAspectRatio;' +
      'vec2 charSizeInCell=vec2(charW/uCellSizePx.x,charH/uCellSizePx.y);' +
      'vec2 charStart=(1.0-charSizeInCell)*0.5;' +
      'float charMask=1.0;' +
      'if(cellUV.x<charStart.x||cellUV.x>charStart.x+charSizeInCell.x||cellUV.y<charStart.y||cellUV.y>charStart.y+charSizeInCell.y){charMask=0.0;}' +
      'vec2 charUV=(cellUV-charStart)/charSizeInCell;charUV=clamp(charUV,0.0,1.0);' +
      'float aCols=uAtlasGrid.x;' +
      'float ax=mod(glyphIdx,aCols);float ay=floor(glyphIdx/aCols);' +
      'vec2 pUV=uAtlasPadding+charUV*(1.0-2.0*uAtlasPadding);' +
      'vec2 atlasUV=(vec2(ax,ay)+pUV)/uAtlasGrid;' +
      'float glyphAlpha=texture2D(uAtlas,atlasUV).r;' +
      'glyphAlpha=smoothstep(uEdgeLo,uEdgeHi,glyphAlpha);' +
      'glyphAlpha*=charMask*uGlyphOpacity;' +
      'vec3 baseRGB=mix(vec3(0.0),videoRGB,uTileOpacity);' +
      'vec3 additive=baseRGB+videoRGB;' +
      'vec3 blended=mix(baseRGB,additive,uBlendStrength);' +
      'float bl=max(0.0001,luminance(baseRGB));float cl=max(0.0001,luminance(blended));' +
      'blended=baseRGB*(cl/bl);' +
      'vec3 finalRGB=mix(baseRGB,clamp(blended,0.0,1.0),glyphAlpha);' +
      'if(gAmt>0.0){' +
      'vec3 top=clamp(finalRGB*uGlowIntensity,0.0,1.0);' +
      'vec3 glowed=1.0-(1.0-finalRGB)*(1.0-top);' +
      'finalRGB=mix(finalRGB,glowed,clamp(uGlowOpacity*gAmt,0.0,1.0));' +
      'if(uGlowSaturationBoost>0.0){' +
      'vec3 hsv=rgb2hsv(finalRGB);hsv.y=clamp(hsv.y*(1.0+uGlowSaturationBoost*gAmt),0.0,1.0);finalRGB=hsv2rgb(hsv);' +
      '}}' +
      'gl_FragColor=vec4(finalRGB,1.0);' +
      '}';

    var vs = compileShader(gl.VERTEX_SHADER, vsSrc);
    var fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) { webglReady = false; return; }

    prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('Program link error:', gl.getProgramInfoLog(prog));
      webglReady = false;
      return;
    }

    var uniformNames = [
      'uVideo', 'uVideoB', 'uAtlas', 'uCrossfade',
      'uCanvasSize', 'uCols', 'uRows', 'uInvGrid', 'uCellSizePx',
      'uCharAspectRatio', 'uCharFillRatio', 'uGamma', 'uEdgeLo', 'uEdgeHi',
      'uTileOpacity', 'uGlyphOpacity', 'uBlendStrength', 'uGlyphCount',
      'uAtlasGrid', 'uAtlasPadding',
      'uGlowCount', 'uGlowCenters', 'uGlowRadiiPx', 'uGlowStart', 'uNow',
      'uGlowDuration', 'uGlowIntensity', 'uGlowOpacity', 'uGlowSaturationBoost',
      'uGlowInnerFrac', 'uGlowFalloffExp', 'uGlowShrinkStrength',
      'uGlowLumaGain', 'uGlowLumaExp'
    ];
    for (var i = 0; i < uniformNames.length; i++) {
      locs[uniformNames[i]] = gl.getUniformLocation(prog, uniformNames[i]);
    }
  }

  // ---- Geometry ----

  function setupGeometry() {
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1, 0, 0,  1, -1, 1, 0,  -1, 1, 0, 1,
      -1, 1, 0, 1,  1, -1, 1, 0,  1, 1, 1, 1
    ]), gl.STATIC_DRAW);

    var aPos = gl.getAttribLocation(prog, 'aPos');
    var aUV = gl.getAttribLocation(prog, 'aUV');
    gl.enableVertexAttribArray(aPos);
    gl.enableVertexAttribArray(aUV);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(aUV, 2, gl.FLOAT, false, 16, 8);
  }

  // ---- Video Texture ----

  function setupVideoTexture() {
    var black = new Uint8Array([0, 0, 0, 255]);

    videoTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, videoTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, black);

    videoTexB = gl.createTexture();
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, videoTexB);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, black);
  }

  // ---- Glyph Atlas ----

  function setupAtlas() {
    var atlasGlyphSize = 50;
    var gridCols = Math.ceil(Math.sqrt(densityLen));
    var gridRows = Math.ceil(densityLen / gridCols);
    var atlasW = gridCols * atlasGlyphSize;
    var atlasH = gridRows * atlasGlyphSize;

    var atlasCanvas = document.createElement('canvas');
    atlasCanvas.width = atlasW;
    atlasCanvas.height = atlasH;
    var actx = atlasCanvas.getContext('2d');
    actx.fillStyle = '#000';
    actx.fillRect(0, 0, atlasW, atlasH);
    actx.fillStyle = '#fff';
    actx.textAlign = 'center';
    actx.textBaseline = 'middle';
    actx.font = Math.floor(atlasGlyphSize * 0.8) + 'px monospace';

    for (var i = 0; i < densityLen; i++) {
      var gx = i % gridCols;
      var gy = Math.floor(i / gridCols);
      var cx = gx * atlasGlyphSize + atlasGlyphSize * 0.5;
      var cy = gy * atlasGlyphSize + atlasGlyphSize * 0.5;
      actx.fillText(density.charAt(i), cx, cy);
    }

    atlasTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);

    gl.useProgram(prog);
    gl.uniform2f(locs['uAtlasGrid'], gridCols, gridRows);
    var pad = 2 / atlasGlyphSize;
    gl.uniform2f(locs['uAtlasPadding'], pad, pad);
  }

  // ---- Grid ----

  function getResponsiveScale() {
    var sw = window.innerWidth || document.documentElement.clientWidth || 0;
    var bps = [
      { maxWidth: 480,  scale: 0.7 },
      { maxWidth: 768,  scale: 0.8 },
      { maxWidth: 1024, scale: 0.9 },
      { maxWidth: 1440, scale: 1.0 },
      { maxWidth: 1920, scale: 1.05 },
      { maxWidth: 2560, scale: 1.1 },
      { maxWidth: 3840, scale: 1.2 },
      { maxWidth: 99999, scale: 1.3 }
    ];
    for (var i = 0; i < bps.length; i++) {
      if (sw <= bps[i].maxWidth) return bps[i].scale;
    }
    return 1;
  }

  function updateWebGLGrid() {
    csW = canvasAscii.width;
    csH = canvasAscii.height;
    if (csW < 2 || csH < 2) return;

    var scale = getResponsiveScale();
    var targetDevPx = Math.max(1, cellSizePx * scale * dpr);
    var maxCols = 256;
    var minCols = 10;
    var colsBySize = Math.max(1, Math.floor(csW / targetDevPx));
    webglCols = Math.max(minCols, Math.min(maxCols, colsBySize));

    var ar = Math.max(0.0001, cellAspectRatio);
    var cellW = csW / webglCols;
    var cellH = cellW / ar;
    var minRows = 5;
    webglRows = Math.max(minRows, Math.floor(csH / cellH));
    actualCellSize = cellW;

    if (prog && locs['uCols']) {
      gl.useProgram(prog);
      gl.uniform1f(locs['uCols'], webglCols);
      gl.uniform1f(locs['uRows'], webglRows);
      gl.uniform2f(locs['uInvGrid'], 1 / webglCols, 1 / webglRows);
      gl.uniform2f(locs['uCellSizePx'], csW / webglCols, csH / webglRows);
      gl.uniform2f(locs['uCanvasSize'], csW, csH);
    }
  }

  function resizeWebGLCanvas() {
    var cssW = window.innerWidth;
    var cssH = window.innerHeight;
    var desiredW = Math.max(2, Math.floor(cssW * dpr));
    var desiredH = Math.max(2, Math.floor(cssH * dpr));
    var maxDim = 5120;
    if (desiredW > maxDim || desiredH > maxDim) {
      var s = maxDim / Math.max(desiredW, desiredH);
      desiredW = Math.max(2, Math.floor(desiredW * s));
      desiredH = Math.max(2, Math.floor(desiredH * s));
    }
    if (canvasAscii.width !== desiredW || canvasAscii.height !== desiredH) {
      canvasAscii.width = desiredW;
      canvasAscii.height = desiredH;
      gl.viewport(0, 0, desiredW, desiredH);
      updateWebGLGrid();
    }
  }

  // ---- Uniforms ----

  function setupWebGLUniforms() {
    gl.useProgram(prog);
    gl.uniform1i(locs['uVideo'], 0);
    gl.uniform1i(locs['uVideoB'], 2);
    gl.uniform1i(locs['uAtlas'], 1);
    gl.uniform1f(locs['uCrossfade'], 0);
    gl.uniform1f(locs['uCharAspectRatio'], charAspectRatio);
    gl.uniform1f(locs['uCharFillRatio'], charFillRatio);
    gl.uniform1f(locs['uGamma'], gamma);
    gl.uniform1f(locs['uEdgeLo'], edgeLo);
    gl.uniform1f(locs['uEdgeHi'], edgeHi);
    gl.uniform1f(locs['uTileOpacity'], tileOpacity);
    gl.uniform1f(locs['uGlyphOpacity'], glyphOpacity);
    gl.uniform1f(locs['uBlendStrength'], blendStrength);
    gl.uniform1f(locs['uGlyphCount'], densityLen);
    gl.uniform1f(locs['uGlowDuration'], glowDuration);
    gl.uniform1f(locs['uGlowIntensity'], glowIntensity);
    gl.uniform1f(locs['uGlowOpacity'], glowOpacity);
    gl.uniform1f(locs['uGlowSaturationBoost'], glowSaturationBoost);
    gl.uniform1f(locs['uGlowInnerFrac'], glowInnerFrac);
    gl.uniform1f(locs['uGlowFalloffExp'], glowFalloffExp);
    gl.uniform1f(locs['uGlowShrinkStrength'], glowShrinkStrength);
    gl.uniform1f(locs['uGlowLumaGain'], glowLumaGain);
    gl.uniform1f(locs['uGlowLumaExp'], glowLumaExp);
    gl.uniform2f(locs['uCanvasSize'], canvasAscii.width, canvasAscii.height);
  }

  // ── Glow ──

  function stampGlow() {
    if (!showAscii) return;
    if (targetX < 0 || targetY < 0) return;
    var now = performance.now();
    if (now - lastStamp < stampInterval) return;
    lastStamp = now;

    var rect = canvasAscii.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    var u = (targetX - rect.left) / rect.width;
    var v = 1 - (targetY - rect.top) / rect.height;
    var rPx = actualCellSize * glowRadiusMultiplier;

    glowPoints.unshift({ x: u, y: v, rPx: rPx, tSec: now / 1000 });
    if (glowPoints.length > MAX_GLOW_JS) glowPoints.length = MAX_GLOW_JS;
  }

  function pushGlowDynamics() {
    if (!locs['uGlowCount']) return;
    var nowSec = performance.now() / 1000;

    var writeIdx = 0;
    var maxAge = glowDuration + 0.25;
    for (var i = 0; i < glowPoints.length; i++) {
      var p = glowPoints[i];
      if (nowSec - p.tSec <= maxAge) {
        if (writeIdx !== i) glowPoints[writeIdx] = p;
        writeIdx++;
      }
    }
    glowPoints.length = writeIdx;

    var count = Math.min(glowPoints.length, MAX_GLOW_SHADER);
    for (var i = 0; i < count; i++) {
      var p = glowPoints[i];
      glowCenters[i * 2] = p.x;
      glowCenters[i * 2 + 1] = p.y;
      glowRadiiPx[i] = p.rPx;
      glowStarts[i] = p.tSec;
    }

    gl.useProgram(prog);
    gl.uniform1f(locs['uNow'], nowSec);
    gl.uniform1i(locs['uGlowCount'], count);
    if (count > 0) {
      gl.uniform2fv(locs['uGlowCenters'], glowCenters.subarray(0, count * 2));
      gl.uniform1fv(locs['uGlowRadiiPx'], glowRadiiPx.subarray(0, count));
      gl.uniform1fv(locs['uGlowStart'], glowStarts.subarray(0, count));
    }
  }

  // ---- Render ----

  var rafId = 0;
  var renderToken = 0;

  function startVfc(el, token) {
    var st = getSt(el);
    if (typeof el.requestVideoFrameCallback === 'function') {
      el.requestVideoFrameCallback(function callback(now, metadata) {
        if (token !== renderToken || !showAscii) return;
        var presented = metadata && typeof metadata.presentedFrames === 'number' ? metadata.presentedFrames : -1;
        var isNew = presented !== st.lastPF;
        st.lastPF = presented;
        if (isNew) {
          st.frameDirty = true;
          if (!st.frameReady && presented > 0 && el.videoWidth > 0) {
            st.frameReady = true;
          }
        }
        if (debugPerf) {
          var nowMs = performance.now();
          if (lastFrameTime > 0) {
            var dt = nowMs - lastFrameTime;
            if (dt > 50) console.log('perf: VFC gap ' + dt.toFixed(1) + 'ms (was idle)');
          }
          lastFrameTime = nowMs;
        }
        if (token === renderToken && showAscii) {
          el.requestVideoFrameCallback(callback);
        }
      });
    } else {
      if (el.currentTime !== st.lastVT) {
        st.lastVT = el.currentTime;
        st.frameDirty = true;
      }
    }
  }

  function startRenderLoop() {
    var token = renderToken;
    if (!showAscii) return;
    startVfc(video, token);
    if (crossfading && crossfadeInEl) {
      startVfc(crossfadeInEl, token);
    }
  }

  function renderLoopRaf() {
    rafId = requestAnimationFrame(renderLoopRaf);
    if (!showAscii || !webglReady || !gl) return;
    pushGlowDynamics();
    drawWebGLFrame();
  }

  function uploadEl(texUnit, tex, el, st) {
    if (!st.frameReady) return;
    var vw = el.videoWidth || 0;
    var vh = el.videoHeight || 0;
    if (vw <= 0 || vh <= 0) return;
    gl.activeTexture(texUnit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    try {
      if (!st.alloc) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
        st.alloc = true;
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, el);
      }
    } catch (e) {
      st.alloc = false;
    }
    if (vw !== videoW || vh !== videoH) {
      videoW = vw;
      videoH = vh;
    }
  }

  function drawWebGLFrame() {
    if (!webglReady || !gl) return;

    var st = getSt(video);
    if (st.frameDirty) {
      uploadEl(gl.TEXTURE0, videoTex, video, st);
      st.frameDirty = false;
    }

    if (crossfading && crossfadeInEl) {
      var stIn = getSt(crossfadeInEl);
      if (stIn.frameDirty) {
        uploadEl(gl.TEXTURE2, videoTexB, crossfadeInEl, stIn);
        stIn.frameDirty = false;
      }
      var elapsed = performance.now() - crossfadeStart;
      crossfadeProgress = Math.min(1, elapsed / CROSSFADE_MS);
      gl.useProgram(prog);
      gl.uniform1f(locs['uCrossfade'], crossfadeProgress);
      if (crossfadeProgress >= 1) {
        completeCrossfade();
      }
    } else {
      gl.useProgram(prog);
      gl.uniform1f(locs['uCrossfade'], 0);
    }

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.useProgram(prog);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  function activateAscii() {
    if (showAscii) return;
    showAscii = true;
    ctx2d.clearRect(0, 0, canvasRain.width, canvasRain.height);
    resizeWebGLCanvas();
    var st = getSt(video);
    st.lastPF = -1;
    st.frameDirty = true;
    canvasAscii.classList.add('active');
    startRenderLoop();
  }

  // ── 2D canvas & text rotation ──

  // =========================================================================
  // BINARY RAIN (Canvas 2D fallback)
  // =========================================================================

  function resizeRain() {
    canvasRain.width = window.innerWidth;
    canvasRain.height = window.innerHeight;
    fontSize = window.innerWidth > 1600 ? 16 : 14;
    rainCols = Math.floor(canvasRain.width / fontSize);

    while (drops.length < rainCols) {
      drops.push(Math.floor(Math.random() * -canvasRain.height / fontSize));
      speeds.push(0.4 + Math.random() * 1.2);
    }
    while (rainChars.length < rainCols) {
      rainChars.push(density.charAt(Math.floor(Math.random() * densityLen)));
      rainCharTimers.push(Math.floor(Math.random() * 60));
    }
  }

  function drawBinaryRain() {
    if (showAscii) return;

    ctx2d.fillStyle = 'rgba(0, 0, 0, 0.06)';
    ctx2d.fillRect(0, 0, canvasRain.width, canvasRain.height);

    ctx2d.globalCompositeOperation = 'lighter';
    ctx2d.font = fontSize + 'px "Space Grotesk", monospace';
    ctx2d.textBaseline = 'top';
    ctx2d.textAlign = 'left';

    for (var i = 0; i < rainCols; i++) {
      if (drops[i] === undefined) {
        drops[i] = Math.floor(Math.random() * -canvasRain.height / fontSize);
        speeds[i] = 0.4 + Math.random() * 1.2;
      }
      if (rainChars[i] === undefined) {
        rainChars[i] = density.charAt(Math.floor(Math.random() * densityLen));
        rainCharTimers[i] = 30 + Math.floor(Math.random() * 90);
      }

      rainCharTimers[i]--;
      if (rainCharTimers[i] <= 0) {
        rainChars[i] = density.charAt(Math.floor(Math.random() * densityLen));
        rainCharTimers[i] = 30 + Math.floor(Math.random() * 90);
      }

      var ch = rainChars[i];
      var gx = i * fontSize;
      var gy = drops[i] * fontSize;

      if (gy > canvasRain.height && Math.random() > 0.975) {
        drops[i] = 0;
        rainChars[i] = density.charAt(Math.floor(Math.random() * densityLen));
      }

      var dist = Math.hypot(gx - mouseX, gy - mouseY);
      var spotlightRadius = 300;
      var glow = dist < spotlightRadius ? 1 - dist / spotlightRadius : 0;
      glow = glow * glow;
      var alpha = 0.35 + glow * 0.20;

      ctx2d.fillStyle = 'rgba(235, 235, 235, ' + alpha.toFixed(3) + ')';
      ctx2d.fillText(ch, gx, gy);
      drops[i] += speeds[i];
    }

    ctx2d.globalCompositeOperation = 'source-over';
  }

  // =========================================================================
  // MAIN LOOP
  // =========================================================================

  function draw() {
    if (!showAscii) {
      drawBinaryRain();
    }

    mouseX += (targetX - mouseX) * 0.15;
    mouseY += (targetY - mouseY) * 0.15;
  }

  function updateSpotlight() {
    spotlight.style.background =
      'radial-gradient(circle 300px at ' + mouseX + 'px ' + mouseY + 'px, ' +
      'rgba(235, 235, 235, 0.03) 0%, transparent 70%)';
  }

  // =========================================================================
  // TAGLINE ROTATION
  // =========================================================================

  function rotateTagline() {
    if (bioOpen || taglinePaused) return;
    taglineEl.style.opacity = '0';
    setTimeout(function () {
      taglineIdx = (taglineIdx + 1) % taglines.length;
      taglineEl.textContent = taglines[taglineIdx];
      taglineEl.style.opacity = '1';
    }, 400);
  }

  // =========================================================================
  // STATUS ROTATION
  // =========================================================================

  function rotateStatus() {
    statusText.classList.add('fading');
    setTimeout(function () {
      statusIdx = (statusIdx + 1) % statuses.length;
      statusText.textContent = statuses[statusIdx];
      statusText.classList.remove('fading');
    }, 600);
  }

  // ── UI: bio / playback / settings / pointer ──

  // =========================================================================
  // BIO TOGGLE
  // =========================================================================

  function openBio() {
    bioOpen = true;
    bioPanel.classList.add('open');
    taglineEl.classList.add('bio-open');
    taglineEl.setAttribute('aria-expanded', 'true');
    taglinePaused = true;
    taglineEl.style.opacity = '1';
  }

  function closeBio() {
    bioOpen = false;
    bioPanel.classList.remove('open');
    taglineEl.classList.remove('bio-open');
    taglineEl.setAttribute('aria-expanded', 'false');
    taglinePaused = false;
  }

  function toggleBio(e) {
    e.stopPropagation();
    if (bioOpen) { closeBio(); }
    else { openBio(); }
  }

  // =========================================================================
  // PLAY / PAUSE
  // =========================================================================

  function pauseVideo() {
    videoPlaying = false;
    pauseAllSlots();
    showAscii = false;
    canvasAscii.classList.remove('active');
    videoPlayPauseBtn.classList.remove('playing');
    localStorage.setItem('video-playing', '0');
  }

  // ── Playback resilience ──
  // The browser can refuse the automatic play(): iOS blocks it without a user
  // gesture (background/low-power), and it also pauses media when the page is
  // hidden or the app is backgrounded. Every play() used to be
  // `.catch(function () {})`, so a refusal left the background frozen with the
  // button still claiming "playing" — and the first tap then PAUSED it, so it
  // took two taps to recover. Everything now routes through ensureVideoRunning():
  // idempotent, and re-armed on the events that can unblock playback.

  function syncPlayButton() {
    if (!video || videoDisabled) return;
    // No data yet: don't flip the icon during the first frames of loading
    // (readyState 0 means load() hasn't produced anything to report on).
    if (video.readyState < 1) return;
    if (video.paused) {
      videoPlayPauseBtn.classList.remove('playing');
    } else {
      videoPlayPauseBtn.classList.add('playing');
    }
  }

  // play() on the active element, keeping the button honest and retrying later
  // instead of swallowing a refusal.
  function attemptPlay(el) {
    var p = el.play();
    if (p && typeof p.then === 'function') {
      p.catch(function () {
        if (el === video) syncPlayButton();
      });
    }
  }

  function ensureVideoRunning() {
    if (!video || videoDisabled || !videoPlaying || !videoReady) return;
    if (!video.paused) {
      if (webglReady && !showAscii) activateAscii();
      return;
    }
    if (video.ended) return;
    var p = video.play();
    if (p && typeof p.then === 'function') {
      p.then(function () {
        if (videoDisabled || !videoPlaying) return;
        syncPlayButton();
        if (webglReady && !showAscii) activateAscii();
      }).catch(function () {
        // still blocked (no gesture yet, or interrupted) — don't pretend it plays
        syncPlayButton();
      });
    }
  }

  function wireMediaState(el) {
    el.addEventListener('play', function () {
      if (el === video) syncPlayButton();
    });
    el.addEventListener('playing', function () {
      if (el !== video) return;
      syncPlayButton();
      if (videoPlaying && !videoDisabled && webglReady && !showAscii) activateAscii();
    });
    el.addEventListener('pause', function () {
      if (el !== video) return;
      syncPlayButton();
      // A pause we did not ask for (autoplay block, iOS interruption, page
      // backgrounded) — try again shortly. A user pause sets videoPlaying false
      // first, so it is skipped; a finished clip hands off to the boomerang.
      if (videoPlaying && !videoDisabled && !el.ended) setTimeout(ensureVideoRunning, 400);
    });
  }

  function playVideoFn() {
    videoPlaying = true;
    videoPlayPauseBtn.classList.add('playing');
    localStorage.setItem('video-playing', '1');

    if (!videoReady) {
      // data not in yet — the loadeddata handler runs ensureVideoRunning()
      video.load();
      return;
    }

    ensureVideoRunning();
  }

  function togglePlayPause() {
    if (videoDisabled) return;
    // Decide from the element, not from intent: after a refused autoplay the
    // intent still says "playing", so an intent-based toggle would PAUSE (and do
    // nothing visible) on the first tap.
    if (video && !video.paused) {
      pauseVideo();
    } else {
      playVideoFn();
    }
  }

  function updatePlayPauseVisibility() {
    if (videoDisabled) {
      videoPlayPauseBtn.classList.remove('visible');
      settingsToggle.classList.remove('visible');
      closeSettings();
    } else {
      videoPlayPauseBtn.classList.add('visible');
      settingsToggle.classList.add('visible');
    }
  }

  // =========================================================================
  // VIDEO OPACITY SLIDER
  // =========================================================================

  function applyVideoOpacity(val) {
    videoOpacity = val;
    videoOpacitySlider.value = val;
    localStorage.setItem('video-opacity', val);

    var wasDisabled = videoDisabled;
    videoDisabled = (val === 0);

    if (val === 0) {
      pauseAllSlots();
      showAscii = false;
      canvasAscii.classList.remove('active');
      canvasAscii.style.opacity = '';
      videoPlayPauseBtn.classList.remove('visible', 'playing');
      settingsToggle.classList.remove('visible');
      closeSettings();
    } else {
      canvasAscii.style.opacity = (val / 100).toFixed(2);
      updatePlayPauseVisibility();

      if (wasDisabled) {
        playVideoFn();
      } else if (videoPlaying && videoReady && webglReady && !showAscii) {
        activateAscii();
      }
    }
  }

  function onVideoOpacityChange() {
    applyVideoOpacity(parseInt(videoOpacitySlider.value, 10));
  }

  // =========================================================================
  // ASCII SETTINGS
  // =========================================================================

  function applyCellSize(val) {
    if (isNaN(val)) return;
    cellSizePx = Math.max(6, Math.min(24, val));
    cellSizeSlider.value = cellSizePx;
    cellSizeVal.textContent = cellSizePx;
    localStorage.setItem('cell-size', cellSizePx);
    if (webglReady && gl) {
      updateWebGLGrid();
    }
  }

  function applyTileOpacity(val) {
    if (isNaN(val)) return;
    tileOpacity = val / 100;
    tileOpacitySlider.value = val;
    tileOpacityVal.textContent = val;
    localStorage.setItem('tile-opacity', val);
    if (webglReady && gl && locs['uTileOpacity']) {
      gl.useProgram(prog);
      gl.uniform1f(locs['uTileOpacity'], tileOpacity);
    }
  }

  function applyGlyphOpacity(val) {
    if (isNaN(val)) return;
    glyphOpacity = val / 100;
    glyphOpacitySlider.value = val;
    glyphOpacityVal.textContent = val;
    localStorage.setItem('glyph-opacity', val);
    if (webglReady && gl && locs['uGlyphOpacity']) {
      gl.useProgram(prog);
      gl.uniform1f(locs['uGlyphOpacity'], glyphOpacity);
    }
  }

  function openSettings() {
    settingsOpen = true;
    settingsPanel.classList.add('open');
    settingsToggle.classList.add('active');
    settingsToggle.setAttribute('aria-expanded', 'true');
  }

  function closeSettings() {
    if (!settingsOpen) return;
    settingsOpen = false;
    settingsPanel.classList.remove('open');
    settingsToggle.classList.remove('active');
    settingsToggle.setAttribute('aria-expanded', 'false');
  }

  function toggleSettings() {
    if (settingsOpen) { closeSettings(); } else { openSettings(); }
  }

  // =========================================================================
  // EVENTS
  // =========================================================================

  function onMouseMove(e) {
    targetX = e.clientX;
    targetY = e.clientY;
    stampGlow();
    if (!spotlight.classList.contains('active')) {
      spotlight.classList.add('active');
    }
  }

  function onMouseLeave() {
    targetX = -500;
    targetY = -500;
    spotlight.classList.remove('active');
  }

  // ── Mobile tap ripple ──

  var rippleContainer = document.getElementById('ripple-container');

  function createRipple(x, y) {
    var ring = document.createElement('div');
    ring.className = 'ripple-ring';
    ring.style.left = x + 'px';
    ring.style.top = y + 'px';
    rippleContainer.appendChild(ring);

    ring.addEventListener('animationend', function () {
      if (ring.parentNode) ring.parentNode.removeChild(ring);
    });
  }

  function onTouchStart(e) {
    var touch = e.touches[0];
    if (!touch) return;
    targetX = touch.clientX;
    targetY = touch.clientY;
    createRipple(touch.clientX, touch.clientY);
    stampGlow();
    if (!spotlight.classList.contains('active')) {
      spotlight.classList.add('active');
    }
  }

  function onTouchMove(e) {
    var touch = e.touches[0];
    if (!touch) return;
    targetX = touch.clientX;
    targetY = touch.clientY;
    stampGlow();
  }

  function onTouchEnd() {
    targetX = -500;
    targetY = -500;
    spotlight.classList.remove('active');
  }

  // ── Boot & event wiring ──

  function fadeIn() {
    var els = document.querySelectorAll('.hero, .socials, footer, .status-line, .comlink');
    for (var i = 0; i < els.length; i++) {
      els[i].classList.add('visible');
    }
  }

  // ---- Resize ----

  function resize() {
    resizeRain();
    if (webglReady) resizeWebGLCanvas();
  }

  // =========================================================================
  // BOOT
  // =========================================================================

  function boot() {
    var savedOpacity = localStorage.getItem('video-opacity');
    var savedPlaying = localStorage.getItem('video-playing');

    if (savedPlaying === '0') {
      videoPlaying = false;
    } else {
      videoPlaying = true;
    }

    if (savedOpacity !== null) {
      var val = parseInt(savedOpacity, 10);
      videoOpacity = val;
      videoOpacitySlider.value = val;
      videoDisabled = (val === 0);
    }

    var savedCellSize = localStorage.getItem('cell-size');
    var savedTileOpacity = localStorage.getItem('tile-opacity');
    var savedGlyphOpacity = localStorage.getItem('glyph-opacity');
    if (savedCellSize !== null) {
      cellSizePx = Math.max(6, Math.min(24, parseInt(savedCellSize, 10)));
    }
    if (savedTileOpacity !== null) {
      tileOpacity = Math.max(0, Math.min(1, parseInt(savedTileOpacity, 10) / 100));
    }
    if (savedGlyphOpacity !== null) {
      glyphOpacity = Math.max(0, Math.min(1, parseInt(savedGlyphOpacity, 10) / 100));
    }
    cellSizeSlider.value = cellSizePx;
    cellSizeVal.textContent = cellSizePx;
    tileOpacitySlider.value = Math.round(tileOpacity * 100);
    tileOpacityVal.textContent = Math.round(tileOpacity * 100);
    glyphOpacitySlider.value = Math.round(glyphOpacity * 100);
    glyphOpacityVal.textContent = Math.round(glyphOpacity * 100);

    slots = [
      { fwd: document.getElementById('bg-video'), rev: document.getElementById('bg-video-rev'), clipIdx: -1 },
      { fwd: document.getElementById('bg-video-b'), rev: document.getElementById('bg-video-b-rev'), clipIdx: -1 }
    ];
    wireSlot(slots[0], 0);
    wireSlot(slots[1], 1);

    if (customVideo) {
      boomerang = false;
      slots[0].fwd.src = customVideo;
      slots[0].fwd.loop = true;
      slots[0].fwd.load();
    } else {
      var firstIdx = nextClipIdx();
      loadClip(0, firstIdx);
    }
    activeSlotIdx = 0;
    currentDirection = 'fwd';
    updateVideoPtr();

    if (videoDisabled) {
      canvasAscii.style.opacity = '';
      videoPlayPauseBtn.classList.remove('visible', 'playing');
      settingsToggle.classList.remove('visible');
      pauseAllSlots();
    } else {
      canvasAscii.style.opacity = (videoOpacity / 100).toFixed(2);
      videoPlayPauseBtn.classList.add('visible');
      settingsToggle.classList.add('visible');
      if (videoPlaying) {
        videoPlayPauseBtn.classList.add('playing');
      } else {
        videoPlayPauseBtn.classList.remove('playing');
      }
    }

    initWebGL();
    resize();
    renderLoopRaf();
    setInterval(draw, 60);
    setInterval(updateSpotlight, 50);
    setInterval(rotateTagline, 4500);
    setInterval(rotateStatus, 10000);
    setTimeout(fadeIn, 200);

    // Auto-open the bio once after the intro on every device: on touch there
    // is no hover affordance to signal the tagline is tappable, and on
    // desktop Quantum chose to show the bio by default too. Tapping the
    // tagline or anywhere else closes it; rotation resumes.
    setTimeout(openBio, 1600);

    if (video.readyState >= 2) {
      videoW = video.videoWidth;
      videoH = video.videoHeight;
      videoReady = true;
      ensureVideoRunning();
    }
    syncPlayButton();
  }

  taglineEl.addEventListener('click', toggleBio);
  taglineEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleBio(e);
    }
  });
  document.addEventListener('click', function (e) {
    if (bioOpen && !taglineEl.contains(e.target) && !bioPanel.contains(e.target)) {
      closeBio();
    }
    if (settingsOpen && !settingsPanel.contains(e.target) && !settingsToggle.contains(e.target)) {
      closeSettings();
    }
  });

  window.addEventListener('resize', resize);
  window.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseleave', onMouseLeave);
  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchmove', onTouchMove, { passive: true });
  document.addEventListener('touchend', onTouchEnd);
  videoOpacitySlider.addEventListener('input', onVideoOpacityChange);
  videoPlayPauseBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    togglePlayPause();
  });
  canvasAscii.addEventListener('click', function (e) {
    togglePlayPause();
  });
  cellSizeSlider.addEventListener('input', function () {
    applyCellSize(parseInt(cellSizeSlider.value, 10));
  });
  tileOpacitySlider.addEventListener('input', function () {
    applyTileOpacity(parseInt(tileOpacitySlider.value, 10));
  });
  glyphOpacitySlider.addEventListener('input', function () {
    applyGlyphOpacity(parseInt(glyphOpacitySlider.value, 10));
  });

  // ── Sliders: tap-to-set anywhere in the (enlarged) hit box ──
  // iOS Safari ignores taps on a range track — it only drags the thumb — so the
  // padded hit box would otherwise do nothing there. Setting the value from the
  // pointer x makes a tap behave the same on every platform; a real drag still
  // falls through to the native drag after this.
  function setSliderFromPointer(slider, clientX) {
    var rect = slider.getBoundingClientRect();
    var thumb = parseFloat(getComputedStyle(slider).getPropertyValue('--thumb')) || 14;
    var usable = rect.width - thumb;
    if (usable <= 0) return;
    var min = parseFloat(slider.min), max = parseFloat(slider.max);
    var step = parseFloat(slider.step) || 1;
    var frac = Math.max(0, Math.min(1, (clientX - rect.left - thumb / 2) / usable));
    var v = Math.round((min + frac * (max - min)) / step) * step;
    v = Math.max(min, Math.min(max, v));
    if (String(v) !== slider.value) {
      slider.value = v;
      slider.dispatchEvent(new Event('input'));
    }
  }

  [videoOpacitySlider, cellSizeSlider, tileOpacitySlider, glyphOpacitySlider].forEach(function (slider) {
    slider.addEventListener('pointerdown', function (e) {
      setSliderFromPointer(slider, e.clientX);
    });
  });

  // ── Playback retry triggers ──
  // Mobile browsers refuse automatic play() without a gesture, and pause media
  // when the page is hidden/backgrounded without ever resuming it. Re-attempt on
  // the events that can unblock playback.
  ['pointerdown', 'touchstart', 'keydown'].forEach(function (evt) {
    document.addEventListener(evt, function () {
      if (video && videoPlaying && !videoDisabled && video.paused) ensureVideoRunning();
    }, { capture: true, passive: true });
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) ensureVideoRunning();
  });
  window.addEventListener('pageshow', function () { ensureVideoRunning(); });
  window.addEventListener('focus', function () { ensureVideoRunning(); });
  settingsToggle.addEventListener('click', function (e) {
    e.stopPropagation();
    toggleSettings();
  });
  settingsPanel.addEventListener('click', function (e) {
    e.stopPropagation();
  });

  // ── Keyboard shortcuts ──
  var keyLegend = document.getElementById('key-legend');
  var keyLegendOpen = false;

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && settingsOpen) {
      closeSettings();
      return;
    }
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;

    if (e.key === ' ') {
      e.preventDefault();
      togglePlayPause();
    } else if (e.key === 'b' || e.key === 'B') {
      e.preventDefault();
      toggleBio({ stopPropagation: function () {} });
    } else if (e.key === '?') {
      e.preventDefault();
      keyLegendOpen = !keyLegendOpen;
      if (keyLegendOpen) {
        keyLegend.classList.add('open');
      } else {
        keyLegend.classList.remove('open');
      }
    } else if (e.key === 'n' || e.key === 'N') {
      e.preventDefault();
      if (videoPlaying && !videoDisabled && boomerang) skipToNext();
    }
  });

  boot();
})();
