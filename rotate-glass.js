// rotate-glass.js
// Drop-in feature for the squishy pet demo: a "turn around" button that swings the
// whole box room 180 degrees, so we watch the pet from behind while it faces the
// phone's glass. Outside that made-up glass a very faded face looks in.
// Optional: swap the drawn face for the player's own (front camera, or a selfie photo).
//
// Contract (what the base demo must hand over), see README.md:
//   demo = { THREE, scene, camera, renderer, pet, room, onFrame(fn), uiRoot?, backWall? }
//   - pet:  Object3D of the pet. We never touch its position, scale or deformation.
//   - room: Group with the box (floor, walls). Its open side faces +Z, toward the camera.
//   - onFrame(fn): calls fn(dt, t) every frame (seconds).
//   - backWall (optional): the wall(s) facing the camera. Guessed from geometry if absent.
//
// Why rotate the room and not the camera: the base demo owns the camera (tilt parallax),
// so we leave it alone and turn the world around it instead. Touch raycasts keep working.

export function installRotateGlass(demo, opts = {}) {
  const { THREE, scene, camera, pet, room } = demo;
  const turnTime = opts.turnTime ?? 1.25;          // seconds for the 180 degree swing
  const faceOpacity = opts.faceOpacity ?? 0.26;    // GUESS: "very faded"
  const glassOpacity = opts.glassOpacity ?? 0.55;

  // ---- 1. Pivot at the room's centre. Room and pet go into an inner group shifted back by
  // the same amount, so their own local coordinates (which the demo sets every frame) are unchanged.
  const pivot = new THREE.Group(); pivot.name = 'rotateGlassPivot';
  const inner = new THREE.Group(); inner.name = 'rotateGlassInner';
  pivot.add(inner); scene.add(pivot);
  scene.updateMatrixWorld(true);
  inner.attach(room);
  let isInRoom = false;
  room.traverse(o => { if (o === pet) isInRoom = true; });
  if (!isInRoom) inner.attach(pet);

  // ---- 2. Back wall: read fresh every frame (the demo may rebuild the room) ----
  const guessed = [];
  // Given walls plus anything flat hugging the back (window frames, posters), which would float
  // in front of the camera after the turn.
  const backWalls = () => [].concat(demo.backWall || opts.backWall || [], guessed);

  // ---- 3. The made-up glass screen at the open front of the box ----
  const front = new THREE.Group();          // lives in pivot space, so it turns with the room
  pivot.add(front);
  front.visible = false;
  const glassMat = new THREE.MeshBasicMaterial({ map: makeGlassTexture(THREE), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glassMat);
  glass.renderOrder = 10; front.add(glass);
  // A dark rounded bezel so the glass reads as the inside of a phone screen
  const bezelMat = new THREE.MeshBasicMaterial({ map: makeBezelTexture(THREE), transparent: true, opacity: 0, depthWrite: false });
  const bezel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), bezelMat);
  bezel.rotation.y = Math.PI; bezel.renderOrder = 11; front.add(bezel);
  // Dim "outside world" (the player's room) and the face hovering in it; both face back into the box
  const outsideMat = new THREE.MeshBasicMaterial({ map: makeOutsideTexture(THREE), transparent: true, opacity: 0, depthWrite: false });
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), outsideMat);
  outside.rotation.y = Math.PI; outside.renderOrder = 1; front.add(outside);
  const drawnOpen = makeFaceTexture(THREE, false);
  const drawnBlink = makeFaceTexture(THREE, true);
  const faceMat = makeFaceMaterial(THREE, drawnOpen);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1, 1.15), faceMat);
  face.rotation.y = Math.PI; face.renderOrder = 2; front.add(face);

  // Measure the room (in its own frame) and size everything to it. Re-run when the room is rebuilt.
  let glassW = 1, glassH = 1, faceY = 0, measuredKey = null;
  const tmpBox = new THREE.Box3(), inv = new THREE.Matrix4();
  function measure() {
    room.updateMatrixWorld(true);
    tmpBox.setFromObject(room);
    inv.copy(inner.matrixWorld).invert();
    tmpBox.applyMatrix4(inv);                 // exact at 0 and 180 degrees, when we call this
    const c = tmpBox.getCenter(new THREE.Vector3()), size = tmpBox.getSize(new THREE.Vector3());
    pivot.position.copy(c); inner.position.copy(c).negate();
    glassW = size.x * 1.02; glassH = size.y * 1.02;
    front.position.set(0, 0, size.z / 2 + 0.02);
    glass.scale.set(glassW, glassH, 1);
    bezel.scale.set(glassW * 1.14, glassH * 1.1, 1); bezel.position.z = 0.01;
    outside.scale.set(glassW * 6, glassH * 4, 1); outside.position.z = size.z * 1.6;
    face.scale.setScalar(glassW * 1.3); face.position.z = size.z; faceY = glassH * 0.26;  // eyes above the pet's head
    guessed.length = 0;
    const b = new THREE.Box3();
    room.traverse(o => {
      if (!o.isMesh) return;
      b.setFromObject(o).applyMatrix4(inv);
      if ((b.max.z - b.min.z) < size.z * 0.3 && (b.min.z + b.max.z) / 2 < c.z - size.z * 0.44) guessed.push(o);
    });
    makeTwins(c, size);
  }
  // Front pieces (the lip below the floor) leave the near edge when the room turns, so we keep
  // mirrored twins at the back that land exactly where the originals were. Shown only while turned.
  const twins = new THREE.Group(); twins.name = 'rotateGlassTwins'; twins.visible = false;
  inner.add(twins);
  function makeTwins(c, size) {
    twins.clear();
    const b = new THREE.Box3();
    for (const o of room.children) {
      if (!o.isMesh) continue;
      b.setFromObject(o).applyMatrix4(inv);
      if ((b.max.z - b.min.z) > size.z * 0.3 || (b.min.z + b.max.z) / 2 < c.z + size.z * 0.44) continue;
      const m = new THREE.Mesh(o.geometry, o.material);
      m.position.set(2 * c.x - o.position.x, o.position.y, 2 * c.z - o.position.z);
      m.rotation.copy(o.rotation); m.rotation.y += Math.PI; m.scale.copy(o.scale);
      twins.add(m);
    }
  }
  const roomKey = () => room.children.length + ':' + (room.children[0]?.uuid || '') + ':' + ([].concat(demo.backWall || [])[0]?.uuid || '');


  // ---- 4. UI: turn button + "use my face" controls ----
  const ui = document.createElement('div');
  ui.className = 'rg-ui';
  ui.innerHTML = `
    <style>
      .rg-ui{position:absolute;left:0;right:0;bottom:max(18px,env(safe-area-inset-bottom));display:flex;flex-direction:column;align-items:center;gap:10px;pointer-events:none;z-index:20;font:600 14px/1.2 system-ui,sans-serif}
      .rg-ui button,.rg-ui label{pointer-events:auto;border:0;cursor:pointer;-webkit-tap-highlight-color:transparent}
      .rg-turn{width:64px;height:64px;border-radius:50%;background:#fff;color:#4b3b6b;box-shadow:0 6px 0 #d9cdee,0 10px 24px rgba(60,30,90,.25);display:grid;place-items:center;transition:transform .15s}
      .rg-turn:active{transform:translateY(4px);box-shadow:0 2px 0 #d9cdee,0 6px 14px rgba(60,30,90,.25)}
      .rg-turn svg{width:30px;height:30px;transition:transform .6s}
      .rg-ui.flipped .rg-turn svg{transform:scaleX(-1)}
      .rg-face{display:flex;gap:8px;opacity:0;transform:translateY(8px);transition:.3s;pointer-events:none}
      .rg-ui.flipped .rg-face{opacity:1;transform:none}
      .rg-ui.flipped .rg-face>*{pointer-events:auto}
      .rg-chip{background:rgba(255,255,255,.85);color:#4b3b6b;border-radius:999px;padding:10px 14px;min-height:40px;display:inline-flex;align-items:center;backdrop-filter:blur(6px)}
      .rg-chip[hidden]{display:none}
      .rg-msg{pointer-events:none;color:#fff;background:rgba(40,20,60,.7);border-radius:10px;padding:8px 12px;max-width:300px;text-align:center;font-weight:500;opacity:0;transition:opacity .3s}
      .rg-msg.on{opacity:1}
    </style>
    <div class="rg-msg" role="status"></div>
    <div class="rg-face">
      <button class="rg-chip rg-cam" type="button">Use my camera</button>
      <label class="rg-chip rg-photo">Use a selfie<input type="file" accept="image/*" capture="user" hidden></label>
      <button class="rg-chip rg-reset" type="button" hidden>Back to drawn face</button>
    </div>
    <button class="rg-turn" type="button" aria-label="Turn the room around">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/></svg>
    </button>`;
  const host = demo.uiRoot || document.body;
  if (getComputedStyle(host).position === 'static' && host !== document.body) host.style.position = 'relative';
  if (host === document.body) ui.style.position = 'fixed';
  host.appendChild(ui);
  // If the demo has its own button row, put a plain text button there instead of our round one
  let turnBtn = ui.querySelector('.rg-turn');
  if (opts.buttonRow) {
    turnBtn.remove();
    turnBtn = document.createElement('button');
    turnBtn.type = 'button'; turnBtn.textContent = opts.turnLabel || 'Turn around';
    turnBtn.setAttribute('aria-pressed', 'false');
    opts.buttonRow.prepend(turnBtn);
    ui.style.bottom = opts.liftAbove ? `calc(${opts.buttonRow.getBoundingClientRect().height + 26}px + env(safe-area-inset-bottom))` : '';
  }
  const msgEl = ui.querySelector('.rg-msg');
  const camBtn = ui.querySelector('.rg-cam');
  const photoIn = ui.querySelector('.rg-photo input');
  const resetBtn = ui.querySelector('.rg-reset');
  let msgTimer;
  const say = (t) => { msgEl.textContent = t; msgEl.classList.add('on'); clearTimeout(msgTimer); msgTimer = setTimeout(() => msgEl.classList.remove('on'), 3500); };

  // ---- 5. Turning ----
  let flipped = false, anim = null; // anim: {from, to, t}
  function turn() {
    if (anim) return;
    if (!flipped) measure();                 // fresh size, in case the room was rebuilt
    flipped = !flipped;
    anim = { from: pivot.rotation.y, to: flipped ? Math.PI : 0, t: 0 };
    ui.classList.toggle('flipped', flipped);
    turnBtn.setAttribute('aria-pressed', String(flipped));
    front.visible = true;
    demo.flipped = flipped;
    if (!flipped) stopCamera();
    window.dispatchEvent(new CustomEvent('rotateglass:turn', { detail: { flipped } }));
  }
  turnBtn.addEventListener('click', turn);
  measure(); measuredKey = roomKey();

  // ---- 6. Player face: camera or selfie photo ----
  let stream = null, video = null, faceSource = 'drawn';
  function useTexture(tex, kind) {
    faceMat.uniforms.map.value = tex;
    faceMat.uniforms.live.value = kind === 'drawn' ? 0 : 1;
    faceSource = kind;
    resetBtn.hidden = kind === 'drawn';
  }
  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) { say('This browser has no camera access here. Try "Use a selfie".'); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 480, height: 640 }, audio: false });
      video = document.createElement('video');
      video.playsInline = true; video.muted = true; video.srcObject = stream;
      await video.play();
      const tex = new THREE.VideoTexture(video);
      tex.colorSpace = THREE.SRGBColorSpace;
      useTexture(tex, 'camera');
      say('That is you, peeking in. Only shown here, nothing is saved or sent.');
    } catch (e) {
      say('Camera is blocked in this preview. "Use a selfie" opens your camera app instead.');
    }
  }
  function stopCamera() {
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    if (faceSource === 'camera') useTexture(drawnOpen, 'drawn');
  }
  camBtn.addEventListener('click', startCamera);
  photoIn.addEventListener('change', () => {
    const f = photoIn.files?.[0]; if (!f) return;
    const img = new Image();
    img.onload = () => {
      const tex = new THREE.Texture(img); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
      faceMat.uniforms.aspect.value = img.width / img.height;
      stopCamera(); useTexture(tex, 'photo');
      say('Your selfie is the face outside the glass now. It stays on this device.');
    };
    img.src = URL.createObjectURL(f);
  });
  resetBtn.addEventListener('click', () => { stopCamera(); faceMat.uniforms.aspect.value = 0.75; useTexture(drawnOpen, 'drawn'); });

  // ---- 7. Per-frame update ----
  const ease = x => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  let blinkT = 2 + Math.random() * 3, reveal = 0;
  demo.onFrame((dt, t) => {
    if (anim) {
      anim.t = Math.min(1, anim.t + dt / turnTime);
      const k = ease(anim.t);
      pivot.rotation.y = anim.from + (anim.to - anim.from) * k;
      // lift-and-turn: the box shrinks a little mid-turn so corners never clip the camera
      const s = 1 - 0.14 * Math.sin(Math.PI * anim.t);
      pivot.scale.setScalar(s);
      if (anim.t >= 1) { anim = null; pivot.scale.setScalar(1); if (!flipped) front.visible = false; }
    }
    // room rebuilt (resize, theme)? re-measure, but only while still
    if (!anim) { const k = roomKey(); if (k !== measuredKey) { measuredKey = k; measure(); } }
    // hide the back wall while it sits between us and the pet (from the halfway point of the turn)
    const hideWall = anim ? (flipped ? anim.t > 0.5 : anim.t < 0.5) : flipped;
    for (const w of backWalls()) w.visible = !hideWall;
    twins.visible = hideWall;
    // fade the glass, bezel and face in only while flipped
    const target = flipped && (!anim || anim.t > 0.55) ? 1 : 0;
    reveal += (target - reveal) * Math.min(1, dt * 3);
    glassMat.opacity = glassOpacity * reveal;
    bezelMat.opacity = reveal;
    outsideMat.opacity = reveal;
    faceMat.uniforms.opacity.value = faceOpacity * reveal;
    faceMat.uniforms.time.value = t;

    // the face breathes, drifts and blinks (drawn face only)
    face.position.x = Math.sin(t * 0.37) * glassW * 0.05;
    face.position.y = faceY + Math.sin(t * 0.53) * glassH * 0.02;
    face.scale.setScalar(glassW * 1.3 * (1 + Math.sin(t * 0.9) * 0.01));
    if (faceSource === 'drawn') {
      blinkT -= dt;
      if (blinkT < 0) { faceMat.uniforms.map.value = drawnBlink; if (blinkT < -0.14) { faceMat.uniforms.map.value = drawnOpen; blinkT = 2.5 + Math.random() * 4; } }
    }
  });

  return {
    turn, get flipped() { return flipped; }, pivot, glass, face, measure,
    dispose() { stopCamera(); ui.remove(); },
  };
}

// ---------- Face material: soft, low-contrast, slightly blurred, cool screen-light tint ----------
function makeFaceMaterial(THREE, tex) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { map: { value: tex }, opacity: { value: 0 }, time: { value: 0 }, live: { value: 0 }, aspect: { value: 0.75 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform sampler2D map; uniform float opacity, time, live, aspect; varying vec2 vUv;
      void main(){
        vec2 uv = vUv;
        // camera/photo: crop to the plane's portrait shape, centred
        if (live > 0.5) { float a = aspect / 0.87; if (a > 1.0) uv.x = 0.5 + (uv.x - 0.5) / a; else uv.y = 0.5 + (uv.y - 0.5) * a; }
        // 9-tap blur, wider for live faces so they stay dreamy
        float r = live > 0.5 ? 0.012 : 0.004; vec3 col = vec3(0.0); float al = 0.0;
        for (int i=-1;i<=1;i++) for (int j=-1;j<=1;j++) { vec4 s = texture2D(map, uv + vec2(float(i),float(j))*r); col += s.rgb; al += s.a; }
        col /= 9.0; al /= 9.0;
        if (live > 0.5) {
          float g = dot(col, vec3(0.3,0.59,0.11));
          col = mix(vec3(g), col, 0.35);
          al = smoothstep(0.62, 0.25, length((vUv - 0.5) * vec2(1.0, 0.86))); // soft oval vignette
        }
        col *= vec3(0.86, 0.94, 1.08); // cool phone-screen light on the face
        float flicker = 0.94 + 0.06 * sin(time * 1.7);
        gl_FragColor = vec4(col, al * opacity * flicker);
      }`,
  });
}

// ---------- Canvas textures (no image files needed) ----------
function canvasTex(THREE, w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFaceTexture(THREE, blink) {
  // GUESS: a gentle, gender-neutral grown-up face, mostly shapes of light and shadow
  return canvasTex(THREE, 512, 600, (g, w, h) => {
    g.filter = 'blur(10px)';
    const skin = g.createRadialGradient(w * .5, h * .45, 30, w * .5, h * .5, w * .42);
    skin.addColorStop(0, 'rgba(240,214,196,1)'); skin.addColorStop(.8, 'rgba(214,180,160,.9)'); skin.addColorStop(1, 'rgba(200,170,150,0)');
    g.fillStyle = skin; g.beginPath(); g.ellipse(w * .5, h * .5, w * .34, h * .4, 0, 0, Math.PI * 2); g.fill();
    // hair
    g.fillStyle = 'rgba(70,52,48,.85)';
    g.beginPath(); g.ellipse(w * .5, h * .2, w * .36, h * .16, 0, Math.PI, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(w * .5, h * .19, w * .35, h * .09, 0, 0, Math.PI * 2); g.fill();
    // eyes, looking slightly down at the pet
    g.filter = 'blur(5px)';
    for (const x of [.37, .63]) {
      if (blink) { g.strokeStyle = 'rgba(80,60,60,.8)'; g.lineWidth = 7; g.beginPath(); g.moveTo(w * x - 26, h * .46); g.quadraticCurveTo(w * x, h * .48, w * x + 26, h * .46); g.stroke(); continue; }
      g.fillStyle = 'rgba(255,255,255,.75)'; g.beginPath(); g.ellipse(w * x, h * .455, 30, 17, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(55,40,40,.95)'; g.beginPath(); g.arc(w * x, h * .465, 13, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.arc(w * x + 5, h * .455, 4, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(70,52,48,.7)'; g.lineWidth = 8; g.beginPath(); g.moveTo(w * x - 34, h * .395); g.quadraticCurveTo(w * x, h * .375, w * x + 34, h * .395); g.stroke();
    }
    // nose shadow and a small curious smile
    g.filter = 'blur(8px)';
    g.fillStyle = 'rgba(170,130,115,.55)'; g.beginPath(); g.ellipse(w * .5, h * .57, 16, 30, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(160,95,95,.8)'; g.lineWidth = 9; g.beginPath(); g.moveTo(w * .43, h * .68); g.quadraticCurveTo(w * .5, h * .71, w * .57, h * .68); g.stroke();
  });
}

function makeGlassTexture(THREE) {
  // Reflection streaks, a few fingerprints from all that squishing, faint edge sheen
  return canvasTex(THREE, 512, 512, (g, w, h) => {
    const base = g.createLinearGradient(0, 0, w, h);
    base.addColorStop(0, 'rgba(200,225,255,.10)'); base.addColorStop(1, 'rgba(160,190,230,.04)');
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.save(); g.translate(w / 2, h / 2); g.rotate(-0.6);
    for (const [x, wd, a] of [[-120, 60, .16], [-40, 18, .12], [90, 34, .09]]) {
      const s = g.createLinearGradient(x - wd, 0, x + wd, 0);
      s.addColorStop(0, 'rgba(255,255,255,0)'); s.addColorStop(.5, `rgba(255,255,255,${a})`); s.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = s; g.fillRect(x - wd, -h, wd * 2, h * 2);
    }
    g.restore();
    g.filter = 'blur(1.5px)';
    for (const [x, y] of [[.3, .62], [.68, .4], [.55, .75], [.22, .3]]) {
      for (let r = 4; r < 26; r += 3.4) {
        g.strokeStyle = `rgba(255,255,255,${.05 + Math.random() * .04})`; g.lineWidth = 1.2;
        g.beginPath(); g.ellipse(w * x, h * y, r, r * 1.25, 0.3, 0, Math.PI * 2); g.stroke();
      }
    }
    g.filter = 'none';
    const edge = g.createRadialGradient(w / 2, h / 2, w * .3, w / 2, h / 2, w * .72);
    edge.addColorStop(0, 'rgba(255,255,255,0)'); edge.addColorStop(1, 'rgba(255,255,255,.14)');
    g.fillStyle = edge; g.fillRect(0, 0, w, h);
  });
}

function makeBezelTexture(THREE) {
  return canvasTex(THREE, 512, 512, (g, w, h) => {
    g.fillStyle = '#17121f'; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'destination-out';
    const ix = w * 0.06, iy = h * 0.045, r = 46;
    g.beginPath(); g.roundRect(ix, iy, w - ix * 2, h - iy * 2, r); g.fill();
    g.globalCompositeOperation = 'source-over';
    // inner rim highlight
    g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 3;
    g.beginPath(); g.roundRect(ix, iy, w - ix * 2, h - iy * 2, r); g.stroke();
  });
}

function makeOutsideTexture(THREE) {
  // The player's dim room beyond the glass: dark, a warm lamp glow off to one side
  return canvasTex(THREE, 256, 256, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#1c1a2b'); bg.addColorStop(1, '#0e0c16');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    const lamp = g.createRadialGradient(w * .82, h * .25, 4, w * .82, h * .25, w * .45);
    lamp.addColorStop(0, 'rgba(255,200,140,.35)'); lamp.addColorStop(1, 'rgba(255,200,140,0)');
    g.fillStyle = lamp; g.fillRect(0, 0, w, h);
  });
}
