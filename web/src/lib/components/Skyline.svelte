<script>
  // A stylised Edinburgh skyline (castle on its rock, a Gothic spire, a
  // station clock tower, Calton Hill's columns, then the long rise of the
  // Crags and Arthur's Seat). Drawn for Auld, not traced from anything.
  let { height = 62 } = $props();
</script>

<svg class="skyline" viewBox="0 0 1200 120" preserveAspectRatio="xMidYMax slice" style:height="{height}px" aria-hidden="true">
  <defs>
    <linearGradient id="sky-fade" x1="0" x2="0" y1="0" y2="1">
      <stop offset="0" stop-color="var(--accent)" stop-opacity="0.16" />
      <stop offset="1" stop-color="var(--accent)" stop-opacity="0.04" />
    </linearGradient>
  </defs>
  <!-- far hills -->
  <path d="M0 104 C120 96 220 100 330 98 C430 96 520 102 640 100 C760 98 820 90 900 80 C960 70 1000 52 1040 48 C1070 45 1090 60 1110 66 C1140 74 1170 82 1200 86 L1200 120 L0 120 Z" fill="url(#sky-fade)" />
  <g fill="var(--accent)" opacity="0.22">
    <!-- castle rock and castle -->
    <path d="M40 120 C60 100 80 92 110 88 L230 86 C260 88 280 96 300 120 Z" />
    <path d="M118 88 V66 h8 v-6 h6 v6 h10 V54 h6 v-5 h5 v5 h6 V66 h14 V60 h6 v-6 h5 v6 h6 v28 h14 V70 h8 v-5 h5 v5 h8 V88 Z" />
    <!-- tenements of the Old Town -->
    <path d="M300 120 V92 h18 V84 h14 v8 h12 V80 h16 v12 h10 V88 h16 v32 Z" />
    <!-- Gothic spire -->
    <path d="M400 120 V92 h10 V76 l6 -8 l6 8 V60 l5 -10 l3 -14 l3 14 l5 10 V76 l6 -8 l6 8 V92 h10 V120 Z" />
    <!-- station clock tower -->
    <path d="M490 120 V82 h8 V58 h4 v-8 h12 v8 h4 V82 h8 V120 Z" />
    <circle cx="508" cy="68" r="4" fill="var(--bg)" />
    <!-- New Town terraces -->
    <path d="M530 120 V96 h70 V92 h40 v4 h30 V120 Z" />
    <!-- Calton Hill: the unfinished columns and the telescope tower -->
    <path d="M690 120 C710 104 740 98 780 96 C820 98 840 106 860 120 Z" />
    <path d="M722 98 V80 h52 V98 Z M726 80 V84 M736 80 v18 M746 80 v18 M756 80 v18 M766 80 v18" stroke="var(--accent)" stroke-width="3" />
    <path d="M800 97 V66 l4 -4 l4 4 V97 Z M796 66 h16 v-4 h-16 Z" />
  </g>
  <!-- Salisbury Crags and Arthur's Seat -->
  <path d="M860 120 C890 104 920 96 950 92 L980 86 C1000 76 1018 60 1034 50 C1046 43 1058 46 1068 56 C1084 70 1104 78 1130 86 C1160 94 1180 100 1200 104 L1200 120 Z" fill="var(--accent)" opacity="0.18" />
</svg>

<style>
  .skyline { display: block; width: 100%; position: absolute; left: 0; right: 0; bottom: 0; pointer-events: none; }
</style>
