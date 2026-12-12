<script>
  import { serviceColour, css } from '#lib/map/colours.js';
  let { service, mode = 'bus', size = 'md' } = $props();
</script>

<span class="badge {size}" style:background={css(serviceColour(service, mode))} title={mode === 'tram' ? 'Tram' : `Service ${service}`}>
  {mode === 'tram' ? 'Tram' : service}
</span>

<style>
  .sm { min-width: 28px; height: 22px; font-size: 0.75rem; border-radius: 7px; }
  .lg { min-width: 46px; height: 34px; font-size: 1.05rem; border-radius: 10px; }
</style>
