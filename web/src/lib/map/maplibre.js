// MapLibre 6 runs its tile parsing in a separate module worker. Bundlers do not
// discover it on their own, so hand Vite the file and tell MapLibre where it is.
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

maplibregl.setWorkerUrl(workerUrl);

export default maplibregl;
