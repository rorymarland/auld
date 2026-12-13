<script>
  // The moon drawn at its current phase (p: 0 new, 0.5 full).
  let { p = 0.5, size = 64 } = $props();
  const r = 30;
  const d = $derived.by(() => {
    const k = Math.cos(2 * Math.PI * p); // 1 at new, -1 at full
    const waxing = p < 0.5;
    const rx = Math.abs(k) * r;
    // lit limb on the right while waxing (northern hemisphere)
    const outer = waxing ? `M32 2 A${r} ${r} 0 0 1 32 62` : `M32 2 A${r} ${r} 0 0 0 32 62`;
    const sweep = waxing ? (k > 0 ? 0 : 1) : k > 0 ? 1 : 0;
    return `${outer} A${rx} ${r} 0 0 ${sweep} 32 2 Z`;
  });
</script>

<svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
  <defs>
    <radialGradient id="moonlit" cx="0.4" cy="0.35"><stop offset="0" stop-color="#fffbe9" /><stop offset="1" stop-color="#e8dfc2" /></radialGradient>
  </defs>
  <circle cx="32" cy="32" r={r} fill="#2a2f45" />
  <path {d} fill="url(#moonlit)" />
  <circle cx="24" cy="22" r="4" fill="#000" opacity="0.06" /><circle cx="38" cy="38" r="6" fill="#000" opacity="0.05" /><circle cx="40" cy="20" r="2.5" fill="#000" opacity="0.06" />
</svg>
