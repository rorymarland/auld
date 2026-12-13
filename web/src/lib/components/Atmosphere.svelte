<script>
  // Weather and celebrations drawn over the live map:
  //  - snow and rain falling with the real wind,
  //  - haar: fog banks anchored to the ground that roll in off the Forth and
  //    drift inland, so they pan and zoom with the map,
  //  - Hogmanay fireworks bursting over the Castle at midnight.
  import { onMount } from 'svelte';

  let { map = null, mode = null, windKmh = 10, windFrom = 60, fireworks = false, dark = false } = $props();

  let weatherCv, fwCv;
  const CASTLE = [-3.2008, 55.9486];
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  let w = 0, h = 0, dpr = 1;
  let flakes = [], blobs = [], rockets = [], sparks = [];
  let started = 0, last = 0, raf = 0, nextLaunch = 0;
  let sprite;

  const rnd = (a, b) => a + Math.random() * (b - a);

  function resize() {
    dpr = Math.min(2, devicePixelRatio || 1);
    w = weatherCv.clientWidth;
    h = weatherCv.clientHeight;
    for (const cv of [weatherCv, fwCv]) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    seedFall();
  }

  // ---------------------------------------------------------------- snow & rain
  function seedFall() {
    const n = mode === 'snow' ? Math.round((w * h) / 5200) : mode === 'rain' ? Math.round((w * h) / 4200) : 0;
    flakes = Array.from({ length: Math.min(n, 420) }, () => ({
      x: rnd(0, w), y: rnd(0, h), r: rnd(0.9, 3.2), v: rnd(0.6, 1.4), ph: rnd(0, 6.28),
    }));
  }

  // wind as a screen-space vector (map bearing taken into account)
  function windVec(scale) {
    const toward = ((windFrom + 180) * Math.PI) / 180 - ((map?.getBearing() || 0) * Math.PI) / 180;
    return [Math.sin(toward) * scale, -Math.cos(toward) * scale];
  }

  function drawFall(ctx, dt, t) {
    const snow = mode === 'snow';
    const [wx, wy] = windVec(Math.min(windKmh, 60) * (snow ? 1.4 : 5));
    ctx.save();
    if (snow) {
      ctx.fillStyle = dark ? 'rgba(235,240,250,0.85)' : 'rgba(255,255,255,0.95)';
      ctx.shadowColor = dark ? 'rgba(0,0,0,0)' : 'rgba(90,100,120,0.35)';
      ctx.shadowBlur = 2;
    } else {
      ctx.strokeStyle = dark ? 'rgba(170,190,215,0.42)' : 'rgba(90,120,160,0.32)';
      ctx.lineCap = 'round';
    }
    for (const f of flakes) {
      if (snow) {
        f.x += (wx * f.v + Math.sin(t * 1.3 + f.ph) * 14 * f.v) * dt;
        f.y += (32 + f.r * 14 + wy * 0.25) * f.v * dt;
      } else {
        f.x += wx * dt;
        f.y += (620 + f.r * 120) * f.v * dt;
      }
      if (f.y > h + 10) { f.y = -10; f.x = rnd(-40, w + 40); }
      if (f.x > w + 40) f.x -= w + 80;
      if (f.x < -40) f.x += w + 80;
      if (snow) {
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, 6.283);
        ctx.fill();
      } else {
        const len = 10 + f.r * 5;
        const vy = 620 + f.r * 120;
        ctx.lineWidth = 0.6 + f.r * 0.35;
        ctx.beginPath();
        ctx.moveTo(f.x, f.y);
        ctx.lineTo(f.x - (wx / vy) * len, f.y - len);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- haar
  // Fog banks live in lon/lat. They are born over the Firth of Forth on the
  // upwind side and drift inland; Edinburgh's haar comes in on an easterly.
  function haarDir() {
    const from = windFrom >= 0 && windFrom <= 150 ? windFrom : 70; // onshore, from the North Sea
    return ((from + 180) * Math.PI) / 180;
  }
  function spawnBlob(initial) {
    // the Forth from Cramond to Musselburgh and out past Inchkeith
    const lon = rnd(-3.42, -2.88);
    const lat = initial ? rnd(55.975, 56.06) : rnd(56.0, 56.07);
    return { lon: lon + (initial ? 0 : rnd(0.05, 0.25)), lat, r: rnd(650, 1700), a: rnd(0.5, 1), ph: rnd(0, 6.28) };
  }
  function seedHaar() {
    blobs = Array.from({ length: 130 }, () => spawnBlob(true));
  }
  function drawHaar(ctx, dt, t) {
    if (!map) return;
    const age = (performance.now() - started) / 1000;
    // rolls in quickly when it first appears, then drifts at a walking pace
    const speed = (reduced ? 0 : age < 45 ? 150 : 16) * Math.max(1, windKmh / 12); // metres per second (exaggerated)
    const dir = haarDir();
    const dLat = (Math.cos(dir) * speed * dt) / 111320;
    const zoom = map.getZoom();
    const intro = Math.min(1, age / 18);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < blobs.length; i++) {
      const b = blobs[i];
      b.lat += dLat;
      b.lon += (Math.sin(dir) * speed * dt) / (111320 * Math.cos((b.lat * Math.PI) / 180));
      // gone past the Pentlands or well inland: start again over the water
      if (b.lat < 55.86 || b.lon < -3.55 || b.lon > -2.7) { blobs[i] = spawnBlob(false); continue; }
      const p = map.project([b.lon, b.lat]);
      const mpp = (40075016.686 * Math.cos((b.lat * Math.PI) / 180)) / (512 * 2 ** zoom);
      const r = Math.max(30, b.r / mpp) * (1 + 0.06 * Math.sin(t * 0.3 + b.ph));
      if (p.x < -r || p.y < -r || p.x > w + r || p.y > h + r) continue;
      ctx.globalAlpha = 0.34 * b.a * intro;
      ctx.drawImage(sprite, p.x - r, p.y - r, r * 2, r * 2);
    }
    ctx.restore();
    // a faint overall veil so the whole city loses its edges
    ctx.fillStyle = dark ? `rgba(120,132,148,${0.1 * intro})` : `rgba(238,241,245,${0.22 * intro})`;
    ctx.fillRect(0, 0, w, h);
  }
  function makeSprite() {
    sprite = document.createElement('canvas');
    sprite.width = sprite.height = 128;
    const g = sprite.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    const c = dark ? '150,160,175' : '246,248,251';
    grd.addColorStop(0, `rgba(${c},1)`);
    grd.addColorStop(0.45, `rgba(${c},0.75)`);
    grd.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  }

  // ---------------------------------------------------------------- fireworks
  const PALETTE = ['#c39bff', '#ffd36b', '#ff7ab6', '#6be3ff', '#ffffff', '#9dff8a', '#ff9e5e'];
  function launchOrigin() {
    const p = map ? map.project(CASTLE) : null;
    if (p && p.x > 30 && p.x < w - 30 && p.y > h * 0.25 && p.y < h + 40) return [p.x + rnd(-18, 18), Math.min(p.y, h)];
    return [rnd(w * 0.2, w * 0.8), h + 10]; // castle off screen: launch from the bottom edge
  }
  function launch() {
    const [x, y] = launchOrigin();
    const s = Math.min(1.2, Math.max(0.6, h / 850));
    rockets.push({ x, y, vx: rnd(-40, 40), vy: -rnd(330, 470) * s, col: PALETTE[(Math.random() * PALETTE.length) | 0], kind: Math.random() < 0.3 ? 'ring' : 'peony' });
  }
  function burst(r) {
    const n = r.kind === 'ring' ? 48 : Math.round(rnd(60, 95));
    const second = PALETTE[(Math.random() * PALETTE.length) | 0];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd(-0.05, 0.05);
      const sp = r.kind === 'ring' ? 150 : rnd(40, 190);
      sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rnd(1.3, 2.3), age: 0, col: Math.random() < 0.25 ? second : r.col, tw: Math.random() < 0.35 });
    }
  }
  function drawFireworks(dt, now) {
    const ctx = fwCv.getContext('2d');
    // fade the previous frame for trails
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    if (fireworks && now > nextLaunch) {
      launch();
      if (Math.random() < 0.3) launch();
      nextLaunch = now + rnd(260, 820);
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.vy += 170 * dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      ctx.fillStyle = '#ffe9b0';
      ctx.beginPath();
      ctx.arc(r.x, r.y, 1.8, 0, 6.283);
      ctx.fill();
      if (r.vy > -60) { burst(r); rockets.splice(i, 1); }
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.age += dt;
      if (s.age > s.life) { sparks.splice(i, 1); continue; }
      s.vx *= 1 - 1.4 * dt;
      s.vy = s.vy * (1 - 1.4 * dt) + 60 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const k = 1 - s.age / s.life;
      ctx.globalAlpha = s.tw ? k * (0.5 + 0.5 * Math.sin(s.age * 40)) : k;
      ctx.fillStyle = s.col;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 1.1 + k * 1.3, 0, 6.283);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- loop
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const t = now / 1000;
    const ctx = weatherCv.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    if (mode === 'haar') drawHaar(ctx, dt, t);
    else if ((mode === 'snow' || mode === 'rain') && !reduced) drawFall(ctx, dt, t);
    if (!reduced && (fireworks || rockets.length || sparks.length)) drawFireworks(dt, now);
    else if (w) fwCv.getContext('2d').clearRect(0, 0, w, h);
    const active = mode === 'haar' || ((mode === 'snow' || mode === 'rain' || fireworks || sparks.length) && !reduced);
    raf = active ? requestAnimationFrame(frame) : 0;
    if (!active) ctx.clearRect(0, 0, w, h);
  }
  function kick() {
    if (!raf && weatherCv) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }

  onMount(() => {
    const ro = new ResizeObserver(resize);
    ro.observe(weatherCv);
    resize();
    return () => { ro.disconnect(); cancelAnimationFrame(raf); raf = 0; };
  });

  $effect(() => {
    // re-seed when the weather changes
    void mode;
    void dark;
    started = performance.now();
    makeSprite();
    if (mode === 'haar') seedHaar();
    if (w) seedFall();
    kick();
  });
  $effect(() => {
    if (fireworks) kick();
  });
</script>

<canvas class="atmo" bind:this={weatherCv} aria-hidden="true"></canvas>
<canvas class="atmo fw" bind:this={fwCv} aria-hidden="true"></canvas>

<style>
  .atmo {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 1;
  }
  .fw {
    z-index: 2;
  }
</style>
