// MapLibre 6 runs its tile parsing in a separate module worker. Bundlers do not
// discover it on their own, so hand Vite the file and tell MapLibre where it is.
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

import { Protocol } from 'pmtiles';

maplibregl.setWorkerUrl(workerUrl);

// pmtiles:// lets MapLibre read Auld's self-hosted tile archive directly
// with HTTP range requests, no tile server needed.
const protocol = new Protocol();
maplibregl.addProtocol('pmtiles', protocol.tile);

export default maplibregl;
