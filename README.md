# Auld

**Auld Reekie, live.** A self-hosted, living map of Edinburgh: every bus and tram gliding across the city, when to leave the house for yours, what's on tonight, picks tuned to you, and the rivers, air and weather around it all.

Light by default (dark is available), installable on your phone's home screen, and private: it runs on your own box, and anything personal stays in your data volume.

## What it does

**Live**
- Every Lothian bus and Edinburgh tram on the map, moving smoothly. Positions arrive every ~20 s, and each vehicle glides along **the real road** to its next fix (route shapes from OpenStreetMap), round corners and roundabouts rather than across rooftops, with a fading trail.
- Tap a vehicle for its service, fleet number and punctuality. Tap a stop for its live departure board.
- **Spotlight** a single service. **Favourite services** glow on the map.
- **Ghost buses:** faint pulsing outlines where your favourite services *should* be by the timetable but no vehicle is reporting.
- **Replay:** scrub back through the last 1 to 24 hours as a time-lapse with fading trails. Rush hour looks like a heartbeat.
- **Heritage whispers:** zoom into the Old or New Town and Category A listed buildings light up, with the listing a tap away (Historic Environment Scotland).
- **One O'Clock Gun:** smoke rings over the Castle at 13:00 on firing days (not Sundays, Christmas Day or Good Friday). Add `?gun` to the URL to preview it.
- **Haar, snow and rain:** when the haar comes in, fog banks roll in off the Forth and drift inland, anchored to the map so they pan and zoom with it. Snow and rain fall with the real wind direction. An icy edge appears when it's freezing. Preview with `?weather=haar`, `?weather=snow` or `?weather=rain`.
- **Hogmanay:** a countdown to the bells from 18:00 on 31 December, then fireworks over the Castle at midnight. Preview with `?fireworks`.
- **Festival month:** every August Auld puts up bunting and swaps heather for festival pink. Preview with `?season=festival`.

**Look and feel**
- **Sky light:** the map follows the real sun over Edinburgh. Golden hour washes it amber, twilight turns it violet, and after dark the streets dim while every vehicle glows in its own colour with luminous trails. Preview any of them with `?sky=night`, `?sky=golden` and so on.
- **Real 3D:** the city on its actual terrain, so Arthur's Seat, Castle Rock and Calton Hill rise out of the map, with hill shading, a sky at the horizon and buildings lit and shaded from wherever the sun really is. Buses and trams ride on the ground, up and down the hills. Elevation comes from the open Terrain Tiles and is cached on your server after first use.
- **Ride a bus or a tram:** the camera follows one through the streets (Ride a bus picks from your favourite services first). Zoom and tilt as you like and the ride keeps your view; drag to look around and it glides back. Turn on **Orbit** to circle slowly round it, or hop to the **Next** one.
- **Passing places:** while you ride, cards pop up about the buildings and places you're going past, from Wikipedia, at most one every half minute.
- **Remembers your setup:** layers, colour mode and rain radar stay as you left them, on every device.
- **Colour by service, speed or punctuality:** speed reveals where traffic is crawling; punctuality shows which buses are early or late.
- **Rain radar:** the last two hours of rain as an animated loop (RainViewer).
- **Walk rings:** 5 to 20 minute walking rings around home.
- **Today on the map:** tonight's events as pins, plus a slow ticker along the bottom.
- **Bunching:** same-route buses running nose to tail get a throbbing red link, with a live count on the City page.
- **Instant trails:** trails appear the moment you open the page, from the server's last few minutes.
- **Auld's own map:** on first start Auld cuts Edinburgh and the Lothians (about 30 MB) out of the latest [Protomaps](https://protomaps.com) OpenStreetMap build and serves it itself, drawn in its own palette (warm paper, Edinburgh greens, heather labels) with 3D buildings up close. No outside map service once it's built; until then, and if you'd rather, OpenFreeMap styles are a tap away in Settings.

**Experimental**
- **♪ Listen:** the live network as generative music. Each bus that moves plays a note: pitch from how far north it is, stereo position from east to west, brightness from speed. Trams get their own voice and bunched buses play an uneasy pair. Six styles: **Drift** (soft plucks and a breathing drone), **Faded tape** (warped, nostalgic pads with tape crackle), **Clockwork** (glitchy blips on a ticking groove), **Music box**, **Glass** (shimmering bells) and **Night bus** (rolling drum & bass with a deep sub). The beat gets busier as the network does. The player lives in the menu bar, so the music carries on as you move between pages, and picks up again on your first tap after a reload.
- **Departure board** (`/board`): a split-flap board of your stops for an iPad or TV, with clattering flaps, the time, weather and your picks. Full screen with the screen kept awake.
- **⌘K command palette:** jump to any stop, service, event or page, or trigger party tricks (radar, 3D, ride a tram, fire the gun, preview the night).

**Stops**
- Tap any stop on the map for its live board, with **when to leave** worked out from your walking pace (*Leave in 4 min*, *Leave now*, *Too late to walk*). Star a stop to add it to the departure board.

**Events and For You**
- Hyperlocal listings from TownSpot (55 Edinburgh neighbourhoods), plus the Edinburgh Festivals if you add a key. Filter by time window, free, kids and family, category, walking distance and source.
- **For You** (it uses your name once set, e.g. "For Sam"): ranks events against your interests, says *why* each one was picked, and learns from 👍 and 👎. A small built-in thesaurus means *space* finds planetarium shows and *cycling* finds bikepacking talks. Optional: point it at a local embeddings model (e.g. Ollama) for semantic matching, all on your own network.
- **Weekly digest:** five picks for the week ahead plus a weather outlook, pushed on the day and time you choose.

**City**
- Weather with feels-like temperature, UK DAQI-style air quality, live Water of Leith and Braid Burn levels against the month's normal, rain gauges, a network pulse chart and a countdown to the gun.

## Quick start (Docker Compose)

Your server needs just two files, in the same folder:

1. [`docker-compose.yml`](docker-compose.yml)
2. `.env`: copy [`.env.example`](.env.example) and fill in what you use (everything is optional)

```bash
docker compose up -d
```

That pulls the ready-made image `ghcr.io/rorymarland/auld:latest`, which GitHub Actions builds on every push to `main` (amd64 and arm64). It works the same when pasted into a NAS Docker app (UGREEN, Synology, Portainer): put `.env` in the project folder next to it.

Open `http://<your-server>:8787`, then go to **Settings** to set your name, tap your home on the map and add a few interests.

**Updating:** `docker compose pull && docker compose up -d` (or "pull and recreate" in your NAS app). Your settings live in the `auld-data` volume and survive updates.

**Building from source instead:** clone the repo and run `docker compose -f docker-compose.build.yml up -d --build`.

With no keys at all, Auld runs in **demo mode**: simulated buses and trams move along real Edinburgh corridors, so you can see everything working straight away.

## Getting live bus and tram data

The old Transport for Edinburgh API has closed. Live data now comes from the City of Edinburgh Council's **Edinburgh Travel Tracker** Open API:

1. Go to [edinburghtraveltracker.com](https://www.edinburghtraveltracker.com), click **API Keys** in the footer, read the API guide and terms, and request a key.
2. Put the key in `.env` as `TRACKER_API_KEY` and restart: `docker compose up -d`.

The demo pill disappears and real vehicles take over. `TRACKER_OPERATORS` defaults to `LOTH,EDTR`. `LOTH` is Lothian Buses; `EDTR` is a best guess for the trams. Auld skips any operator code the API rejects and retries it hourly, backs off politely if it's rate limited (honouring `Retry-After`), and never puts the key in a URL.

**Settings → Diagnostics** shows every data source at a glance: when it last worked, the last error, whether the tracker is rate limited, and which operator codes were accepted. That's the first place to look when you add the key. The server tests run against recorded API responses (`server/test/fixtures`), so a format change is quick to spot.

## Privacy: what lives where

| What | Where | In git? |
|---|---|---|
| Your name, home location, interests, favourites, map choices | In-app Settings, stored in the `auld-data` volume (SQLite) | Never |
| API keys, ntfy topic, Home Assistant token, SMTP2GO key, password | `.env` | Never (git-ignored) |
| Replay history and feedback | `auld-data` volume | Never |
| Code and defaults | This repo | Yes: nothing personal |

The public city centre is the only built-in location. Set `APP_PASSWORD` if Auld is reachable from outside your network (or keep it behind your VPN).

## Configuration

Everything is in [`.env.example`](.env.example) with comments. The highlights:

| Variable | What it does |
|---|---|
| `TRACKER_API_KEY` | Edinburgh Travel Tracker key. Empty means demo mode |
| `APP_PASSWORD` | Browser login (user `auld`) for the whole app |
| `NTFY_TOPIC` | ntfy topic for the weekly digest. Use a long random name, since anyone with the topic can read it |
| `SMTP2GO_API_KEY`, `SMTP2GO_SENDER`, `SMTP2GO_TO` | Email via SMTP2GO: an API key allowed to use `/email/send`, a verified sender, and one or more recipients (comma-separated) |
| `HA_URL`, `HA_TOKEN` | Home Assistant. Add `HA_NOTIFY_SERVICE` for phone notifications, and/or `HA_TTS_ENTITY` + `HA_MEDIA_PLAYER` to have it spoken |
| `FESTIVALS_API_KEY`, `FESTIVALS_API_SECRET` | Edinburgh Festivals Listings API (free account). Fringe data needs separate approval: `FESTIVALS_INCLUDE_FRINGE` |
| `LLM_BASE_URL` | Optional OpenAI-compatible embeddings endpoint, e.g. `http://ollama:11434/v1` |
| `WAQI_TOKEN` | Optional air-quality station markers |
| `ROUTES_ENABLED` | Fetch route shapes from OpenStreetMap so vehicles follow the roads (default on, refreshed weekly) |
| `LOCAL_TILES` | Build and serve Auld's own Edinburgh map (default on). The map automatically covers every route Auld knows about (out to Bathgate and Dunbar); `TILES_BBOX` adds to that area and `TILES_MAXZOOM` sets the detail |

## Development

```bash
# terminal 1: API on :8787 (reads ../.env if present)
cd server && npm install && npm run dev

# terminal 2: web app with hot reload, proxying /api to :8787
cd web && npm install && npm run dev

# tests
cd server && npm test
```

**Stack:** Node 22 with Hono and built-in SQLite (`node:sqlite`) on the server, which polls, caches and streams updates over Server-Sent Events. SvelteKit 3 (static SPA) on the front, with MapLibre GL for the map (OpenFreeMap vector tiles, no key) and deck.gl for everything that moves. One container.

**How the smooth motion works:** each vehicle interpolates from where it's drawn to its newest reported fix over one polling interval. Its trail is a deck.gl `TripsLayer` path whose last point is that same fix, timestamped at the end of the glide, so the trail head and the vehicle always move together. Teleports (depot moves, bad GPS) are detected and never drawn as streaks.

## Data sources and credits

- **Buses and trams:** Edinburgh Travel Tracker Open API, City of Edinburgh Council. Used under its API terms.
- **Events:** [TownSpot](https://www.townspot.co) public API. Their terms allow personal, non-commercial use, so Auld links every event back to TownSpot. Ask them before using it anywhere public.
- **Festivals:** data provided courtesy of the Edinburgh Festivals Listings API.
- **Rivers and rain:** SEPA time series API (Open Government Licence).
- **Heritage:** Historic Environment Scotland (OGL). Contains HES and Ordnance Survey data © Crown copyright and database right.
- **Weather and air:** [Open-Meteo](https://open-meteo.com) (CC BY 4.0), with air quality from CAMS. The DAQI score is indicative, not official.
- **Rain radar:** weather data by [RainViewer](https://www.rainviewer.com) (free for personal use).
- **Map:** [Protomaps](https://protomaps.com) basemap, built from © OpenStreetMap contributors (ODbL), with Noto Sans fonts (SIL OFL) and icons derived from tangrams/icons (MIT). OpenFreeMap styles as an alternative.
- **Route shapes:** © OpenStreetMap contributors (ODbL), via the Overpass API.
- **Terrain:** [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS Open Data (Mapzen/Tilezen), which include data from SRTM and, for Great Britain, Ordnance Survey (© Crown copyright and database right).
- **Passing places:** text and images from [Wikipedia](https://en.wikipedia.org), CC BY-SA 4.0; each card links to its article.

Auld is an independent personal project and is not affiliated with or endorsed by any of the above.

## Ideas for later

- Gritting routes in frost mode (Spatial Hub WFS)
- Air quality ribbons along bus routes

## Licence

MIT
