# SatFix

A free, zero-API-key web app that acquires high-accuracy satellite (GNSS/GPS) location coordinates via the browser Geolocation API.

## Features

- **High-accuracy positioning:** Single-shot **Get Fix Now** and continuous **Live Track** (`enableHighAccuracy: true`, `maximumAge: 0`) with signal quality classification.
- **Coordinate formats:** WGS84 **DD**, **DMS**, **DDM**, **UTM**, and **`geo:` URI** with one-click copy.
- **Live telemetry:** Horizontal accuracy radius, ellipsoid altitude, heading/bearing, ground speed, and UTC timestamp (Metric/Imperial toggle).
- **Interactive map & radar:**
  - **Leaflet** satellite map with toggleable **Satellite + Labels** (Esri World Imagery), **Satellite Only**, **Terrain (Topo)** (OpenTopoMap), and **Street Map** (OpenStreetMap) layers.
  - **Precision Scope** SVG compass radar showing accuracy circle, heading vector, and drift trail.
- **Free address & elevation lookup:** On-demand reverse geocoding via **OpenStreetMap Nominatim** (rate-limited with attribution) and mean sea-level elevation via **Open-Meteo Elevation API** (~90 m DEM).
- **Session waypoints & export:** Pin labeled fixes, see live Haversine distance and bearing from your current position, and export **GPX**, **GeoJSON**, or **CSV**.

## Development

```bash
npm install
npm run dev
npm run build
```

## Notes

- Standard web browsers do not expose raw NMEA sentences, satellite PRN counts, or per-satellite C/N₀ signal-to-noise values; GPS-equipped mobile devices over **HTTPS** provide the strongest satellite lock.
- Public map tiles and geocoding/elevation APIs carry attribution and fair-use rate limits.
