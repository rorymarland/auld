// All configuration comes from environment variables. Anything secret or
// personal lives in .env (never committed) or in the in-app Settings, which are
// stored in the data volume. Nothing personal belongs in this file.

const env = process.env;

const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const list = (v, d) => (v === undefined || v === '' ? d : v.split(',').map((s) => s.trim()).filter(Boolean));
const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

export const config = {
  port: num(env.PORT, 8787),
  dataDir: env.DATA_DIR || './data',
  webDir: env.WEB_DIR || '../web/build',
  timezone: env.TZ || 'Europe/London',
  userAgent: env.USER_AGENT || 'Auld/0.1 (self-hosted Edinburgh dashboard; https://github.com/rorymarland/auld)',

  // Optional: protect the whole app with HTTP Basic auth (user "auld").
  appPassword: env.APP_PASSWORD || '',

  // Public city centre, used until you set your own home in Settings.
  cityCentre: { lat: 55.9533, lon: -3.1883 },

  tracker: {
    // Edinburgh Travel Tracker (City of Edinburgh Council) Open API.
    base: env.TRACKER_BASE || 'https://apim-public.trapezegroupazure.co.uk/edinburgh-cec-openapi/generic/v1.2',
    key: env.TRACKER_API_KEY || '',
    operators: list(env.TRACKER_OPERATORS, ['LOTH', 'EDTR']),
    vehicleIntervalS: Math.max(10, num(env.TRACKER_VEHICLE_INTERVAL, 20)),
    forceDemo: bool(env.DEMO_MODE, false),
  },

  townspot: {
    enabled: bool(env.TOWNSPOT_ENABLED, true),
    base: env.TOWNSPOT_BASE || 'https://www.townspot.co',
    region: env.TOWNSPOT_REGION || 'edinburgh',
    country: env.TOWNSPOT_COUNTRY || 'uk',
    intervalMin: num(env.TOWNSPOT_INTERVAL_MIN, 60),
  },

  festivals: {
    key: env.FESTIVALS_API_KEY || '',
    secret: env.FESTIVALS_API_SECRET || '',
    includeFringe: bool(env.FESTIVALS_INCLUDE_FRINGE, false),
    intervalMin: num(env.FESTIVALS_INTERVAL_MIN, 360),
  },

  waqiToken: env.WAQI_TOKEN || '',

  // Route shapes from OpenStreetMap (Overpass), for road-following motion.
  routesEnabled: bool(env.ROUTES_ENABLED, true),
  placesEnabled: bool(env.PLACES_ENABLED, true), // Wikipedia facts while riding along
  overpassUrl: env.OVERPASS_URL || '',

  // Self-hosted map tiles (Protomaps extract of Edinburgh and the Lothians).
  // elevation tiles for 3D terrain, cached in the data volume after first use
  terrainUrl: env.TERRAIN_URL || 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  tiles: {
    enabled: bool(env.LOCAL_TILES, true),
    bbox: env.TILES_BBOX || '-3.62,55.80,-2.78,56.06',
    maxzoom: num(env.TILES_MAXZOOM, 15),
    source: env.TILES_SOURCE || '', // a .pmtiles URL or path; default: newest Protomaps daily build
    pmtilesBin: env.PMTILES_BIN || 'pmtiles',
  },

  notify: {
    ntfyUrl: (env.NTFY_URL || 'https://ntfy.sh').replace(/\/$/, ''),
    ntfyTopic: env.NTFY_TOPIC || '',
    ntfyToken: env.NTFY_TOKEN || '',
    haUrl: (env.HA_URL || '').replace(/\/$/, ''),
    haToken: env.HA_TOKEN || '',
    haNotifyService: env.HA_NOTIFY_SERVICE || '', // e.g. notify.mobile_app_phone
    haTtsEntity: env.HA_TTS_ENTITY || '', // e.g. tts.home_assistant_cloud
    haMediaPlayer: env.HA_MEDIA_PLAYER || '', // e.g. media_player.kitchen
    // SMTP2GO email: API key from SMTP2GO > Sending > API Keys (with /email/send allowed)
    smtp2goKey: env.SMTP2GO_API_KEY || '',
    smtp2goSender: env.SMTP2GO_SENDER || '', // e.g. Auld <auld@yourdomain.com>, a verified sender
    smtp2goTo: (env.SMTP2GO_TO || '').split(',').map((s) => s.trim()).filter(Boolean),
  },

  llm: {
    // Any OpenAI-compatible embeddings endpoint, e.g. Ollama: http://ollama:11434/v1
    baseUrl: (env.LLM_BASE_URL || '').replace(/\/$/, ''),
    embedModel: env.LLM_EMBED_MODEL || 'nomic-embed-text',
    apiKey: env.LLM_API_KEY || '',
  },

  replay: {
    hours: num(env.REPLAY_HOURS, 24),
    sampleS: num(env.REPLAY_SAMPLE_SECONDS, 60),
  },
};

export function sourcesSummary() {
  return {
    tracker: config.tracker.key && !config.tracker.forceDemo ? 'live' : 'demo',
    townspot: config.townspot.enabled ? 'on' : 'off',
    festivals: config.festivals.key && config.festivals.secret ? 'on' : 'off',
    waqi: config.waqiToken ? 'on' : 'off',
    ntfy: config.notify.ntfyTopic ? 'on' : 'off',
    homeAssistant: config.notify.haUrl && config.notify.haToken ? 'on' : 'off',
    email: config.notify.smtp2goKey && config.notify.smtp2goSender && config.notify.smtp2goTo.length ? 'on' : 'off',
    llm: config.llm.baseUrl ? 'on' : 'off',
    auth: config.appPassword ? 'on' : 'off',
  };
}
