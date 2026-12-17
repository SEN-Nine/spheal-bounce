(() => {
  const PRESETS = {
    bouncy: {
      name: "超弹",
      restitution: 0.90,
      friction: 0.994,
      gravityMag: 1850,
      squashPower: 0.52,
      dentPower: 0.45,
      springK: 230,
      springDamp: 12.5
    },
    ice: {
      name: "冰面",
      restitution: 0.85,
      friction: 0.9985,
      gravityMag: 1650,
      squashPower: 0.42,
      dentPower: 0.36,
      springK: 260,
      springDamp: 14.0
    },
    mochi: {
      name: "软糯",
      restitution: 0.72,
      friction: 0.986,
      gravityMag: 1500,
      squashPower: 0.72,
      dentPower: 0.65,
      springK: 155,
      springDamp: 9.5
    }
  };

  const POP_WORDS = ["咚!", "弹!", "咕噜~", "Duang!", "啵唧!", "Q弹!", "噗叽!"];
  const MAX_SPHEALS = 8;

  // DOM Elements
  const arenaWrap = document.getElementById("arenaWrap");
  const canvas = document.getElementById("arenaCanvas");
  const ctx = canvas.getContext("2d");

  const bounceCounterEl = document.getElementById("bounceCounter").querySelector("strong");
  const gyroBtn = document.getElementById("gyroBtn");
  const gyroIcon = document.getElementById("gyroIcon");
  const gyroText = document.getElementById("gyroText");
  const soundBtn = document.getElementById("soundBtn");
  const soundIcon = document.getElementById("soundIcon");

  const gravityDial = document.getElementById("gravityDial");
  const dialDot = document.getElementById("dialDot");
  const dialLabel = document.getElementById("dialLabel");

  const introBanner = document.getElementById("introBanner");
  const introSphealImg = document.getElementById("introSphealImg");
  const startGyroBtn = document.getElementById("startGyroBtn");
  const startTouchBtn = document.getElementById("startTouchBtn");
  const toastEl = document.getElementById("toast");

  const presetBtns = Array.from(document.querySelectorAll(".preset-btn"));
  const rollModeBtn = document.getElementById("rollModeBtn");
  const burstBtn = document.getElementById("burstBtn");
  const addSphealBtn = document.getElementById("addSphealBtn");
  const sphealCountEl = document.getElementById("sphealCount");
  const resetBtn = document.getElementById("resetBtn");

  // Reusable offscreen buffer for crisp 16-strip contact-normal soft-body warping
  const WARP_BUF_SIZE = 256;
  const warpCanvas = document.createElement("canvas");
  warpCanvas.width = WARP_BUF_SIZE;
  warpCanvas.height = WARP_BUF_SIZE;
  const warpCtx = warpCanvas.getContext("2d");

  // Audio & Static HD Spheal Sprite (largest-volume round upright pose)
  const audio = new window.SphealAudio();
  const staticUrl = window.SPHEAL_STATIC_DATA_URL || "assets/spheal-static.png";
  const sphealImg = new Image();
  if (introSphealImg) {
    introSphealImg.src = staticUrl;
  }

  // Arena & Runtime State
  let width = 420;
  let height = 560;
  let dpr = Math.min(window.devicePixelRatio || 1, 3);
  let presetKey = "bouncy";
  let preset = PRESETS.bouncy;
  let rollMode = "roll"; // "roll" | "upright"
  let totalBounces = 0;
  let hasUserGestured = false;

  function safeVibrate(pattern) {
    if (!hasUserGestured || !navigator.vibrate) return;
    try { navigator.vibrate(pattern); } catch (e) {}
  }
  window.addEventListener("pointerdown", () => { hasUserGestured = true; }, { once: true, capture: true });

  // Gravity vector (normalized -1..1 in X and Y)
  const gravity = {
    nx: 0,
    ny: 0.72,
    targetNx: 0,
    targetNy: 0.72
  };

  // Gyroscope & Shake state
  let gyroEnabled = false;
  let gyroHasEvent = false;
  let lastShakeAt = 0;

  // Keyboard tilt & Gravity Dial drag state
  const keys = { left: false, right: false, up: false, down: false };
  let draggingDial = false;

  // Wall flash timers
  const wallGlow = { left: 0, right: 0, top: 0, bottom: 0 };

  // Entities & Visual FX
  const spheals = [];
  const rings = [];
  const particles = [];
  const texts = [];
  const snowflakes = [];

  // Drag-and-fling state
  const drag = {
    active: false,
    pointerId: null,
    spheal: null,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    lastTime: 0
  };

  let toastTimer = null;
  function showToast(msg, duration = 2200) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), duration);
  }

  function initSnowflakes() {
    snowflakes.length = 0;
    for (let i = 0; i < 24; i++) {
      snowflakes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 2 + Math.random() * 3.5,
        vy: 14 + Math.random() * 24,
        vx: (Math.random() - 0.5) * 14,
        alpha: 0.25 + Math.random() * 0.45
      });
    }
  }

  function computeSphealRadius() {
    return Math.max(38, Math.min(width * 0.145, height * 0.115, 62));
  }

  function resize() {
    const rect = arenaWrap.getBoundingClientRect();
    width = Math.max(240, rect.width || arenaWrap.clientWidth || 360);
    height = Math.max(260, rect.height || arenaWrap.clientHeight || 480);
    dpr = Math.min(window.devicePixelRatio || 1, 3);

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const baseR = computeSphealRadius();
    for (const s of spheals) {
      s.r = baseR * s.scaleMul;
      s.x = Math.max(s.r, Math.min(width - s.r, s.x));
      s.y = Math.max(s.r, Math.min(height - s.r, s.y));
    }
    if (snowflakes.length === 0) initSnowflakes();
  }

  function createSpheal(x, y, vx = 0, vy = 0, scaleMul = 1.0) {
    const r = computeSphealRadius() * scaleMul;
    return {
      x: Math.max(r + 4, Math.min(width - r - 4, x)),
      y: Math.max(r + 4, Math.min(height - r - 4, y)),
      vx,
      vy,
      r,
      scaleMul,
      angle: 0,
      angVel: 0,
      // Soft-body collision deformation oscillators:
      // 1) squash: volume-preserving elastic compression (<0) / stretch (>0) along squashAngle
      squash: 0,
      vSquash: 0,
      // 2) dent: asymmetric contact-side flattening (>0 flattens the +X side facing squashAngle!)
      dent: 0,
      vDent: 0,
      // 3) skew: lateral jelly shear wobble on glancing hits
      skew: 0,
      vSkew: 0,
      // Direction pointing TOWARD the collision surface (wall or other Spheal)
      squashAngle: Math.PI * 0.5,
      // Resting gravity wall-press squish targets (updated each physics step)
      restSquash: 0,
      restDent: 0,
      restAngle: Math.PI * 0.5,
      restingContact: false,
      trailTimer: 0
    };
  }

  function updateSphealCountUI() {
    sphealCountEl.textContent = String(spheals.length);
    addSphealBtn.disabled = spheals.length >= MAX_SPHEALS;
    addSphealBtn.style.opacity = spheals.length >= MAX_SPHEALS ? "0.55" : "1";
  }

  function addSpheal(playPop = true) {
    if (spheals.length >= MAX_SPHEALS) {
      showToast("冰场已经有 8 只圆滚滚海豹球啦！");
      return;
    }
    const scaleMul = spheals.length === 0 ? 1.0 : (0.86 + Math.random() * 0.24);
    const cx = width * (0.25 + Math.random() * 0.5);
    const cy = height * (0.2 + Math.random() * 0.35);
    const vx = (Math.random() - 0.5) * 420;
    const vy = -120 - Math.random() * 220;
    const s = createSpheal(cx, cy, vx, vy, scaleMul);
    s.vSquash = -2.2;
    s.vDent = 1.5;
    s.squashAngle = Math.PI * 0.5;
    spheals.push(s);
    updateSphealCountUI();
    if (playPop) {
      audio.playSpawnPop();
      spawnImpactFX(s.x, s.y, 1.0, "啵!");
    }
  }

  function resetToOne() {
    spheals.length = 0;
    const s = createSpheal(width * 0.5, height * 0.38, 180, -140, 1.0);
    spheals.push(s);
    updateSphealCountUI();
    audio.playSpawnPop();
  }

  function triggerBurst(reasonText = "弹飞!") {
    audio.playBurst();
    safeVibrate([18, 25, 22]);
    for (const s of spheals) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 760 + Math.random() * 380;
      s.vx += Math.cos(ang) * spd;
      s.vy += Math.sin(ang) * spd - 240;
      s.angVel += (Math.random() - 0.5) * 13;
      s.squashAngle = ang;
      s.vSquash = 2.0 * preset.squashPower;
      s.vDent = -0.5;
      s.vSkew = (Math.random() - 0.5) * 0.9;
      spawnImpactFX(s.x, s.y, 1.15, reasonText);
    }
  }

  // Visual FX spawners
  function spawnImpactFX(x, y, intensity = 1.0, customWord = null) {
    rings.push({
      x,
      y,
      r: 10,
      maxR: 34 + intensity * 30,
      life: 1.0
    });

    const count = Math.round(4 + intensity * 5);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (75 + Math.random() * 145) * Math.min(1.4, intensity);
      particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 3.5 + Math.random() * 4.5,
        life: 1.0,
        shape: i % 3 === 0 ? "snow" : "dot",
        color: i % 3 === 0 ? "#ffffff" : (i % 2 === 0 ? "#8dc4f5" : "#ffe37a")
      });
    }

    if (customWord || (intensity > 0.45 && texts.length < 7)) {
      const word = customWord || POP_WORDS[Math.floor(Math.random() * POP_WORDS.length)];
      const safeX = Math.max(42, Math.min(width - 42, x));
      const safeY = Math.max(30, Math.min(height - 30, y));
      texts.push({
        x: safeX,
        y: safeY,
        vx: (Math.random() - 0.5) * 40,
        vy: -62 - Math.random() * 24,
        text: word,
        rot: (Math.random() - 0.5) * 0.25,
        life: 1.0
      });
    }
  }

  function recordBounce(speed) {
    if (speed < 110) return;
    totalBounces += 1;
    bounceCounterEl.textContent = String(totalBounces);
  }

  // === Gyroscope & Accelerometer Integration ===
  function getScreenAngle() {
    if (screen.orientation && typeof screen.orientation.angle === "number") {
      return screen.orientation.angle;
    }
    if (typeof window.orientation === "number") {
      return window.orientation;
    }
    return 0;
  }

  function onDeviceOrientation(e) {
    if (e.gamma == null || e.beta == null) return;
    gyroHasEvent = true;

    let gx = e.gamma;
    let gy = e.beta;
    const angle = getScreenAngle();
    let rx = gx;
    let ry = gy;
    if (angle === 90) {
      rx = gy;
      ry = -gx;
    } else if (angle === -90 || angle === 270) {
      rx = -gy;
      ry = gx;
    } else if (angle === 180) {
      rx = -gx;
      ry = -gy;
    }

    const maxTilt = 42;
    let nx = Math.max(-1, Math.min(1, rx / maxTilt));
    let ny = Math.max(-1, Math.min(1, ry / maxTilt));
    const mag = Math.hypot(nx, ny);
    if (mag > 1.05) {
      nx = (nx / mag) * 1.05;
      ny = (ny / mag) * 1.05;
    }
    gravity.targetNx = nx;
    gravity.targetNy = ny;
  }

  function onDeviceMotion(e) {
    const acc = e.accelerationIncludingGravity || e.acceleration;
    if (!acc) return;

    if (!gyroHasEvent && acc.x != null && acc.y != null) {
      const gx = Math.max(-1, Math.min(1, (acc.x || 0) / 7.5));
      const gy = Math.max(-1, Math.min(1, -(acc.y || 0) / 7.5));
      gravity.targetNx = gx;
      gravity.targetNy = gy;
    }

    const a = e.acceleration;
    const totalAcc = a && a.x != null
      ? Math.hypot(a.x || 0, a.y || 0, a.z || 0)
      : Math.abs(Math.hypot(acc.x || 0, acc.y || 0, acc.z || 0) - 9.8);

    const now = performance.now();
    if (totalAcc > 17 && now - lastShakeAt > 750) {
      lastShakeAt = now;
      triggerBurst("摇摇大弹跳!");
    }
  }

  async function enableGyroscope() {
    audio.ensureContext();
    if (typeof window.DeviceOrientationEvent === "undefined") {
      showToast("当前设备不支持陀螺仪，可直接拖甩海豹球或拖动右上角重力球！");
      introBanner.classList.add("hidden");
      return false;
    }

    try {
      if (typeof DeviceOrientationEvent.requestPermission === "function") {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== "granted") {
          showToast("未授予陀螺仪权限，你也可以直接滑屏甩海豹球玩～");
          introBanner.classList.add("hidden");
          return false;
        }
      }
      if (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function") {
        try { await DeviceMotionEvent.requestPermission(); } catch (e) {}
      }
    } catch (err) {
      showToast("请在 HTTPS 网页中授权陀螺仪（当前已开启触摸拖甩模式）");
      introBanner.classList.add("hidden");
      return false;
    }

    if (!gyroEnabled) {
      window.addEventListener("deviceorientation", onDeviceOrientation, true);
      window.addEventListener("devicemotion", onDeviceMotion, true);
      gyroEnabled = true;
    }

    gyroBtn.classList.add("active");
    gyroIcon.textContent = "🧭";
    gyroText.textContent = "陀螺仪已开";
    dialLabel.textContent = "陀螺仪";
    introBanner.classList.add("hidden");

    triggerBurst("滚起来!");

    setTimeout(() => {
      if (!gyroHasEvent) {
        showToast("电脑端无陀螺仪，可拖甩海豹球 / 拖动右上角重力球 / 按方向键！", 3200);
        dialLabel.textContent = "拖我倾斜";
      }
    }, 1500);
    return true;
  }

  function disableGyroscope() {
    window.removeEventListener("deviceorientation", onDeviceOrientation, true);
    window.removeEventListener("devicemotion", onDeviceMotion, true);
    gyroEnabled = false;
    gyroHasEvent = false;
    gyroBtn.classList.remove("active");
    gyroIcon.textContent = "📱";
    gyroText.textContent = "开启陀螺仪";
    dialLabel.textContent = "重力";
    gravity.targetNx = 0;
    gravity.targetNy = 0.72;
    showToast("已关闭陀螺仪，切换回默认重力");
  }

  gyroBtn.addEventListener("click", () => {
    if (gyroEnabled) disableGyroscope();
    else enableGyroscope();
  });

  startGyroBtn.addEventListener("click", () => enableGyroscope());

  startTouchBtn.addEventListener("click", () => {
    audio.ensureContext();
    introBanner.classList.add("hidden");
    dialLabel.textContent = "拖我倾斜";
    triggerBurst("Duang!");
  });

  // === Interactive Gravity Compass Dial ===
  function updateDialFromEvent(e) {
    const rect = gravityDial.querySelector(".dial-ring").getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.42;
    let dx = (e.clientX - cx) / maxR;
    let dy = (e.clientY - cy) / maxR;
    const m = Math.hypot(dx, dy);
    if (m > 1) {
      dx /= m;
      dy /= m;
    }
    gravity.targetNx = dx;
    gravity.targetNy = dy;
  }

  gravityDial.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    audio.ensureContext();
    draggingDial = true;
    gravityDial.setPointerCapture(e.pointerId);
    updateDialFromEvent(e);
  });

  gravityDial.addEventListener("pointermove", (e) => {
    if (!draggingDial) return;
    e.stopPropagation();
    updateDialFromEvent(e);
  });

  const stopDialDrag = () => { draggingDial = false; };
  gravityDial.addEventListener("pointerup", stopDialDrag);
  gravityDial.addEventListener("pointercancel", stopDialDrag);

  // === Arena Pointer Interaction ===
  function getArenaPt(e) {
    const rect = arenaWrap.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  arenaWrap.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".intro-banner") || e.target.closest(".gravity-dial")) return;
    audio.ensureContext();
    const pt = getArenaPt(e);

    for (let i = spheals.length - 1; i >= 0; i--) {
      const s = spheals[i];
      if (Math.hypot(pt.x - s.x, pt.y - s.y) <= s.r * 1.18) {
        drag.active = true;
        drag.pointerId = e.pointerId;
        drag.spheal = s;
        drag.x = pt.x;
        drag.y = pt.y;
        drag.vx = 0;
        drag.vy = 0;
        drag.lastTime = performance.now();
        s.squashAngle = Math.atan2(pt.y - s.y, pt.x - s.x);
        s.vSquash = -2.0;
        s.vDent = 1.6;
        arenaWrap.setPointerCapture(e.pointerId);
        arenaWrap.classList.add("dragging");
        audio.playSphealBump(240);
        return;
      }
    }

    spawnImpactFX(pt.x, pt.y, 0.85, null);
    audio.playWallBounce(320, presetKey);
    for (const s of spheals) {
      const dx = s.x - pt.x;
      const dy = s.y - pt.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < 280) {
        const push = (1 - dist / 280) * 680 + 180;
        s.vx += (dx / dist) * push;
        s.vy += (dy / dist) * push - 140;
        // Contact side faces the tap shockwave origin
        s.squashAngle = Math.atan2(-dy, -dx);
        s.vSquash = -2.4 * preset.squashPower;
        s.vDent = 2.5 * preset.dentPower;
      }
    }
  });

  arenaWrap.addEventListener("pointermove", (e) => {
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    const pt = getArenaPt(e);
    const now = performance.now();
    const dt = Math.max(0.008, (now - drag.lastTime) / 1000);
    const instVx = (pt.x - drag.x) / dt;
    const instVy = (pt.y - drag.y) / dt;
    drag.vx = drag.vx * 0.45 + instVx * 0.55;
    drag.vy = drag.vy * 0.45 + instVy * 0.55;
    drag.x = pt.x;
    drag.y = pt.y;
    drag.lastTime = now;

    if (drag.spheal) {
      const s = drag.spheal;
      s.x = Math.max(s.r, Math.min(width - s.r, pt.x));
      s.y = Math.max(s.r, Math.min(height - s.r, pt.y));
      s.vx = 0;
      s.vy = 0;
      const spd = Math.hypot(drag.vx, drag.vy);
      if (spd > 140) {
        s.squashAngle = Math.atan2(drag.vy, drag.vx);
        s.squash = Math.min(0.09, spd / 8500);
      }
    }
  });

  function finishDrag(e) {
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    const s = drag.spheal;
    if (s) {
      const maxFling = 1750;
      const mag = Math.hypot(drag.vx, drag.vy);
      const scale = mag > maxFling ? maxFling / mag : 1;
      s.vx = drag.vx * scale;
      s.vy = drag.vy * scale;
      s.angVel = (s.vx / s.r) * 0.55;
      if (mag > 320) {
        s.squashAngle = Math.atan2(s.vy, s.vx);
        s.vSquash = 2.4;
      }
    }
    drag.active = false;
    drag.spheal = null;
    drag.pointerId = null;
    arenaWrap.classList.remove("dragging");
  }

  arenaWrap.addEventListener("pointerup", finishDrag);
  arenaWrap.addEventListener("pointercancel", finishDrag);

  // Keyboard tilt & Space burst
  window.addEventListener("keydown", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = true;
    if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = true;
    if (e.code === "ArrowUp" || e.code === "KeyW") keys.up = true;
    if (e.code === "ArrowDown" || e.code === "KeyS") keys.down = true;
    if (e.code === "Space" && !e.repeat) {
      e.preventDefault();
      if (!introBanner.classList.contains("hidden")) {
        introBanner.classList.add("hidden");
      }
      triggerBurst("Duang!");
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
    if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
    if (e.code === "ArrowUp" || e.code === "KeyW") keys.up = false;
    if (e.code === "ArrowDown" || e.code === "KeyS") keys.down = false;
  });

  // UI Buttons
  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.preset;
      if (!PRESETS[key]) return;
      presetKey = key;
      preset = PRESETS[key];
      presetBtns.forEach((b) => b.classList.toggle("active", b === btn));
      audio.playSpawnPop();
      showToast(`已切换为「${preset.name}」手感`);
    });
  });

  rollModeBtn.addEventListener("click", () => {
    rollMode = rollMode === "roll" ? "upright" : "roll";
    rollModeBtn.textContent = rollMode === "roll" ? "🌀 滚滚" : "🐣 不倒翁";
    rollModeBtn.classList.toggle("toggled", rollMode === "upright");
    audio.playSpawnPop();
  });

  burstBtn.addEventListener("click", () => triggerBurst("弹飞!"));
  addSphealBtn.addEventListener("click", () => addSpheal(true));
  resetBtn.addEventListener("click", () => {
    resetToOne();
    showToast("已重置为 1 只海豹球");
  });

  soundBtn.addEventListener("click", () => {
    const nextMuted = !audio.muted;
    audio.setMuted(nextMuted);
    soundBtn.classList.toggle("muted", nextMuted);
    soundIcon.textContent = nextMuted ? "🔇" : "🔊";
  });

  // === Collision Deformation Trigger (subtle on walls, extra juicy on Spheal-to-Spheal bumps!) ===
  // normalToContact points FROM Spheal center TOWARD the wall or other Spheal!
  function applyCollisionDeform(s, impactSpeed, tangentSpeed, normalToContact, boost = 1.0) {
    if (impactSpeed < 55) return;
    const norm = Math.min(1.25, impactSpeed / 580);

    s.squashAngle = normalToContact;
    s.squash = Math.min(s.squash, -(0.025 + norm * 0.068) * preset.squashPower * boost);
    s.vSquash -= (1.45 + norm * 2.9) * preset.squashPower * boost;

    s.dent = Math.max(s.dent, (0.045 + norm * 0.115) * preset.dentPower * boost);
    s.vDent += (1.4 + norm * 2.8) * preset.dentPower * boost;

    if (Math.abs(tangentSpeed) > 90) {
      s.vSkew += Math.max(-1.3, Math.min(1.3, tangentSpeed * 0.0018 * boost));
    }
  }

  function applyWallHit(s, impactSpeed, tangentSpeed, normalToWall, wallName, hitX, hitY) {
    applyCollisionDeform(s, impactSpeed, tangentSpeed, normalToWall);

    if (impactSpeed > 85) {
      const strength = Math.min(1.4, impactSpeed / 520);
      wallGlow[wallName] = Math.min(1.0, wallGlow[wallName] + 0.38 + strength * 0.55);

      if (impactSpeed > 155) {
        recordBounce(impactSpeed);
        audio.playWallBounce(impactSpeed, presetKey);
        spawnImpactFX(hitX, hitY, strength);
        if (impactSpeed > 300) safeVibrate(14);
      }
    }
  }

  // === Physics Step ===
  function stepPhysics(dt) {
    if (keys.left || keys.right || keys.up || keys.down) {
      let kx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      let ky = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
      const km = Math.hypot(kx, ky) || 1;
      gravity.targetNx = kx / km;
      gravity.targetNy = ky / km;
    }

    const gLerp = Math.min(1, dt * 12);
    gravity.nx += (gravity.targetNx - gravity.nx) * gLerp;
    gravity.ny += (gravity.targetNy - gravity.ny) * gLerp;

    const dialMax = 16;
    dialDot.style.transform = `translate3d(${(gravity.nx * dialMax).toFixed(1)}px, ${(gravity.ny * dialMax).toFixed(1)}px, 0)`;

    const gx = gravity.nx * preset.gravityMag;
    const gy = gravity.ny * preset.gravityMag;
    const subSteps = 2;
    const subDt = dt / subSteps;
    const dampPerSub = Math.pow(preset.friction, subDt * 60);

    // Reset continuous resting contact detectors before substeps
    for (const s of spheals) {
      s.restSquash = 0;
      s.restDent = 0;
      s.restingContact = false;
    }

    for (let step = 0; step < subSteps; step++) {
      // 1) Integrate & Wall Collisions
      for (const s of spheals) {
        if (drag.active && drag.spheal === s) continue;

        s.vx = (s.vx + gx * subDt) * dampPerSub;
        s.vy = (s.vy + gy * subDt) * dampPerSub;
        s.x += s.vx * subDt;
        s.y += s.vy * subDt;

        const speed = Math.hypot(s.vx, s.vy);
        if (rollMode === "roll") {
          const targetAngVel = (s.vx / s.r) * 0.85;
          s.angVel += (targetAngVel - s.angVel) * Math.min(1, subDt * 6);
          s.angle += s.angVel * subDt;
          if (speed < 90) {
            const normA = ((s.angle + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
            s.angle -= normA * Math.min(1, subDt * 3.0);
          }
        } else {
          const targetTilt = Math.max(-0.42, Math.min(0.42, s.vx * 0.00055));
          s.angVel += ((targetTilt - s.angle) * 42 - s.angVel * 6.5) * subDt;
          s.angle += s.angVel * subDt;
        }

        const e = preset.restitution;

        // Left wall (normal pointing toward wall = PI)
        if (s.x - s.r <= 0) {
          const imp = Math.max(0, -s.vx);
          s.x = s.r;
          if (imp > 0) {
            s.vx = imp * e;
            if (presetKey === "bouncy" && imp > 180) s.vx = Math.max(s.vx, 220);
            s.angVel -= s.vy * 0.004;
            applyWallHit(s, imp, s.vy, Math.PI, "left", 4, s.y);
          }
          if (gravity.nx < -0.15) {
            s.restingContact = true;
            s.restAngle = Math.PI;
            s.restSquash = -0.075 * Math.abs(gravity.nx) * preset.squashPower;
            s.restDent = 0.22 * Math.abs(gravity.nx) * preset.dentPower;
          }
        }
        // Right wall (normal pointing toward wall = 0)
        else if (s.x + s.r >= width) {
          const imp = Math.max(0, s.vx);
          s.x = width - s.r;
          if (imp > 0) {
            s.vx = -imp * e;
            if (presetKey === "bouncy" && imp > 180) s.vx = Math.min(s.vx, -220);
            s.angVel += s.vy * 0.004;
            applyWallHit(s, imp, -s.vy, 0, "right", width - 4, s.y);
          }
          if (gravity.nx > 0.15) {
            s.restingContact = true;
            s.restAngle = 0;
            s.restSquash = -0.075 * Math.abs(gravity.nx) * preset.squashPower;
            s.restDent = 0.22 * Math.abs(gravity.nx) * preset.dentPower;
          }
        }

        // Top wall (normal pointing toward wall = -PI/2)
        if (s.y - s.r <= 0) {
          const imp = Math.max(0, -s.vy);
          s.y = s.r;
          if (imp > 0) {
            s.vy = imp * e;
            if (presetKey === "bouncy" && imp > 180) s.vy = Math.max(s.vy, 220);
            applyWallHit(s, imp, -s.vx, -Math.PI * 0.5, "top", s.x, 4);
          }
          if (gravity.ny < -0.15) {
            s.restingContact = true;
            s.restAngle = -Math.PI * 0.5;
            s.restSquash = -0.075 * Math.abs(gravity.ny) * preset.squashPower;
            s.restDent = 0.22 * Math.abs(gravity.ny) * preset.dentPower;
          }
        }
        // Bottom wall (normal pointing toward wall = +PI/2)
        else if (s.y + s.r >= height) {
          const imp = Math.max(0, s.vy);
          s.y = height - s.r;
          if (imp > 0) {
            s.vy = -imp * e;
            if (presetKey === "bouncy" && imp > 180) s.vy = Math.min(s.vy, -220);
            applyWallHit(s, imp, s.vx, Math.PI * 0.5, "bottom", s.x, height - 4);
          }
          if (gravity.ny > 0.15) {
            s.restingContact = true;
            s.restAngle = Math.PI * 0.5;
            s.restSquash = -0.075 * Math.abs(gravity.ny) * preset.squashPower;
            s.restDent = 0.22 * Math.abs(gravity.ny) * preset.dentPower;
          }
        }
      }

      // 2) Spheal-to-Spheal Soft-Body Elastic Collisions!
      for (let i = 0; i < spheals.length; i++) {
        for (let j = i + 1; j < spheals.length; j++) {
          const a = spheals[i];
          const b = spheals[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          const minDist = (a.r + b.r) * 0.96;

          if (dist < minDist && dist > 0.001) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = minDist - dist;

            const aFixed = drag.active && drag.spheal === a;
            const bFixed = drag.active && drag.spheal === b;

            if (!aFixed && !bFixed) {
              a.x -= nx * overlap * 0.5;
              a.y -= ny * overlap * 0.5;
              b.x += nx * overlap * 0.5;
              b.y += ny * overlap * 0.5;
            } else if (aFixed) {
              b.x += nx * overlap;
              b.y += ny * overlap;
            } else if (bFixed) {
              a.x -= nx * overlap;
              a.y -= ny * overlap;
            }

            // Angle from A toward B, and from B toward A (each flattens on its OWN touching face!)
            const angAtoB = Math.atan2(ny, nx);
            const angBtoA = angAtoB + Math.PI;

            // Continuous mutual squish when pressed together (stronger & squishier between two Spheals!)
            if (overlap > 1.0) {
              const press = Math.min(0.65, overlap / (a.r * 0.42));
              a.restingContact = true;
              a.restAngle = angAtoB;
              a.restDent = Math.max(a.restDent, press * 0.42 * preset.dentPower);
              a.restSquash = Math.min(a.restSquash, -press * 0.16 * preset.squashPower);

              b.restingContact = true;
              b.restAngle = angBtoA;
              b.restDent = Math.max(b.restDent, press * 0.42 * preset.dentPower);
              b.restSquash = Math.min(b.restSquash, -press * 0.16 * preset.squashPower);
            }

            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const velAlongNormal = rvx * nx + rvy * ny;
            const velTangent = -rvx * ny + rvy * nx;

            if (velAlongNormal < 0) {
              const e = Math.min(0.94, preset.restitution + 0.03);
              const imp = -(1 + e) * velAlongNormal * 0.5;
              if (!aFixed) {
                a.vx -= imp * nx;
                a.vy -= imp * ny;
              }
              if (!bFixed) {
                b.vx += imp * nx;
                b.vy += imp * ny;
              }

              const hitSpeed = Math.abs(velAlongNormal);
              if (hitSpeed > 45) {
                // 1.75x stronger mutual squish when Spheals bump each other!
                applyCollisionDeform(a, hitSpeed, velTangent, angAtoB, 1.75);
                applyCollisionDeform(b, hitSpeed, -velTangent, angBtoA, 1.75);

                if (hitSpeed > 140) {
                  recordBounce(hitSpeed);
                  audio.playSphealBump(hitSpeed);
                  const mx = (a.x + b.x) * 0.5;
                  const my = (a.y + b.y) * 0.5;
                  const strength = Math.min(1.25, hitSpeed / 440);
                  spawnImpactFX(mx, my, strength * 0.9, hitSpeed > 340 ? "啵唧!" : null);
                }
              }
            }
          }
        }
      }
    }

    // 3) Integrate Soft-Body Spring Oscillators + Motion Bubbles
    for (const s of spheals) {
      // Gently steer squashAngle toward resting contact wall when pressed gently at low speed
      if (s.restingContact && Math.abs(s.vSquash) < 1.8 && Math.abs(s.vDent) < 1.8) {
        let diff = ((s.restAngle - s.squashAngle + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        s.squashAngle += diff * Math.min(1, dt * 10);
      }

      // Subtle wall squish (~10-12%), with headroom up to ~19% for mutual Spheal-to-Spheal collisions!
      const targetSq = s.restingContact ? s.restSquash : 0;
      s.vSquash += ((targetSq - s.squash) * preset.springK - s.vSquash * preset.springDamp) * dt;
      s.squash = Math.max(-0.19, Math.min(0.15, s.squash + s.vSquash * dt));

      const targetDent = s.restingContact ? s.restDent : 0;
      s.vDent += ((targetDent - s.dent) * (preset.springK * 1.25) - s.vDent * (preset.springDamp * 1.25)) * dt;
      s.dent = Math.max(-0.06, Math.min(0.26, s.dent + s.vDent * dt));

      s.vSkew += (-s.skew * (preset.springK * 1.1) - s.vSkew * (preset.springDamp * 1.2)) * dt;
      s.skew = Math.max(-0.08, Math.min(0.08, s.skew + s.vSkew * dt));

      const spd = Math.hypot(s.vx, s.vy);
      if (spd > 360) {
        s.trailTimer += dt;
        if (s.trailTimer > 0.055) {
          s.trailTimer = 0;
          particles.push({
            x: s.x - (s.vx / spd) * s.r * 0.65 + (Math.random() - 0.5) * 14,
            y: s.y - (s.vy / spd) * s.r * 0.65 + (Math.random() - 0.5) * 14,
            vx: (Math.random() - 0.5) * 28,
            vy: (Math.random() - 0.5) * 28,
            size: 3 + Math.random() * 3.5,
            life: 0.75,
            shape: "dot",
            color: "#bfe0fb"
          });
        }
      }
    }

    for (const k of ["left", "right", "top", "bottom"]) {
      if (wallGlow[k] > 0) wallGlow[k] = Math.max(0, wallGlow[k] - dt * 2.6);
    }
  }

  // === Soft-Body 24-Strip Collision-Aligned Renderer ===
  function drawDeformedSpheal(s) {
    const drawSize = s.r * 2.34;
    const baseSx = Math.max(0.81, Math.min(1.16, 1 + s.squash));
    const baseSy = Math.max(0.86, Math.min(1.20, Math.pow(1 / baseSx, 0.80)));
    const dent = Math.max(-0.06, Math.min(0.26, s.dent));
    const skew = Math.max(-0.08, Math.min(0.08, s.skew));

    // Fast path when virtually undeformed (zero wobble)
    if (Math.abs(dent) < 0.008 && Math.abs(skew) < 0.008 && Math.abs(s.squash) < 0.006) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.drawImage(sphealImg, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      ctx.restore();
      return;
    }

    const B = WARP_BUF_SIZE;
    const padRatio = 0.88;
    const bufDraw = B * padRatio;
    warpCtx.clearRect(0, 0, B, B);
    warpCtx.save();
    warpCtx.translate(B * 0.5, B * 0.5);
    warpCtx.rotate(s.angle - s.squashAngle);
    warpCtx.drawImage(sphealImg, -bufDraw * 0.5, -bufDraw * 0.5, bufDraw, bufDraw);
    warpCtx.restore();

    const N = 24;
    const halfOut = (drawSize / padRatio) * 0.5;
    const wallHugShift = Math.max(0, dent) * s.r * 0.12 - Math.min(0, s.squash) * s.r * 0.22;

    const mapX = (u) => {
      let x = u * baseSx;
      if (u > 0) {
        x -= dent * u * u * 0.21;
      }
      return x;
    };

    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.squashAngle);
    ctx.translate(wallHugShift, 0);
    if (Math.abs(skew) > 0.004) {
      ctx.transform(1, skew, 0, 1, 0, 0);
    }

    const srcStep = B / N;
    for (let i = 0; i < N; i++) {
      const u0 = -1 + (2 * i) / N;
      const u1 = -1 + (2 * (i + 1)) / N;
      const x0 = mapX(u0) * halfOut;
      const x1 = mapX(u1) * halfOut;
      const dstW = Math.max(0.8, x1 - x0);

      const du = (u1 - u0) * halfOut;
      const localComp = Math.max(0.76, Math.min(1.22, dstW / du));
      const stripSy = Math.min(1.16, baseSy * Math.pow(1 / localComp, 0.20));
      const dstH = (halfOut * 2) * stripSy;

      ctx.drawImage(
        warpCanvas,
        i * srcStep, 0, srcStep, B,
        x0 - 0.4, -dstH * 0.5, dstW + 0.85, dstH
      );
    }
    ctx.restore();
  }

  // === Render Loop ===
  function drawSnowflake(x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.stroke();
  }

  function render(dt) {
    ctx.clearRect(0, 0, width, height);

    // 1) Ambient drifting snowflakes
    for (const sf of snowflakes) {
      sf.x += (sf.vx + gravity.nx * 24) * dt;
      sf.y += (sf.vy + gravity.ny * 24) * dt;
      if (sf.x < -8) sf.x = width + 8;
      if (sf.x > width + 8) sf.x = -8;
      if (sf.y < -8) sf.y = height + 8;
      if (sf.y > height + 8) sf.y = -8;

      ctx.fillStyle = `rgba(255, 255, 255, ${sf.alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sf.x, sf.y, sf.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2) Wall bounce glow strips
    const drawWallGlow = (x, y, w, h, alpha) => {
      if (alpha <= 0.01) return;
      ctx.fillStyle = `rgba(125, 194, 248, ${(alpha * 0.45).toFixed(2)})`;
      ctx.fillRect(x, y, w, h);
    };
    drawWallGlow(0, 0, 10, height, wallGlow.left);
    drawWallGlow(width - 10, 0, 10, height, wallGlow.right);
    drawWallGlow(0, 0, width, 10, wallGlow.top);
    drawWallGlow(0, height - 10, width, 10, wallGlow.bottom);

    // 3) Draw each static HD Spheal with soft contact shadow + 16-strip collision deformation!
    for (const s of spheals) {
      if (!sphealImg.complete || !(sphealImg.naturalWidth || sphealImg.width)) continue;

      ctx.save();
      ctx.fillStyle = "rgba(23, 39, 54, 0.11)";
      ctx.beginPath();
      ctx.ellipse(
        s.x + gravity.nx * 7,
        s.y + gravity.ny * 7 + s.r * 0.14,
        s.r * 0.88 * (1 - s.squash * 0.25),
        s.r * 0.68 * (1 + s.squash * 0.25),
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();

      drawDeformedSpheal(s);
    }

    // 4) Expanding icy impact rings
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.life -= dt * 3.2;
      if (r.life <= 0) {
        rings.splice(i, 1);
        continue;
      }
      const p = 1 - r.life;
      const rad = r.r + (r.maxR - r.r) * (1 - Math.pow(1 - p, 3));
      ctx.save();
      ctx.globalAlpha = r.life * 0.78;
      ctx.strokeStyle = "#5ba8eb";
      ctx.lineWidth = 2.5 * r.life + 1;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 5) Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt * 2.1;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;

      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life * 1.4);
      if (p.shape === "snow") {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        drawSnowflake(p.x, p.y, p.size * (0.6 + 0.5 * p.life));
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * p.life), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 6) Floating comic bounce words
    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i];
      t.life -= dt * 1.65;
      if (t.life <= 0) {
        texts.splice(i, 1);
        continue;
      }
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.vy *= 0.94;

      const pop = t.life > 0.82 ? 0.72 + ((1 - t.life) / 0.18) * 0.42 : 1.0;
      ctx.save();
      ctx.globalAlpha = Math.min(1, t.life * 1.6);
      ctx.translate(t.x, t.y);
      ctx.rotate(t.rot);
      ctx.scale(pop, pop);
      ctx.font = '900 18px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = "#ffffff";
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = "#172736";
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
  }

  // === Bootstrapping ===
  let started = false;
  function startGame() {
    if (started) return;
    started = true;
    resize();
    requestAnimationFrame(resize);
    resetToOne();

    let lastTime = performance.now();
    function loop(now) {
      const dt = Math.min((now - lastTime) / 1000, 0.045);
      lastTime = now;
      stepPhysics(dt);
      render(dt);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }

  window.addEventListener("resize", resize);
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => resize()).observe(arenaWrap);
  }

  sphealImg.onload = () => startGame();
  sphealImg.onerror = () => {
    if (sphealImg.src !== "assets/spheal-static.png") {
      sphealImg.src = "assets/spheal-static.png";
    }
  };
  sphealImg.src = staticUrl;
  if (sphealImg.complete && sphealImg.naturalWidth > 0) {
    startGame();
  }
})();
