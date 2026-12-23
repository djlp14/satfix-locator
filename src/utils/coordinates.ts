import type { CoordinateFormat, FixQuality, GeoFix, Waypoint } from '../types';

const EARTH_RADIUS_M = 6371008.8;
const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = WGS84_F * (2 - WGS84_F);
const WGS84_EP2 = WGS84_E2 / (1 - WGS84_E2);
const UTM_K0 = 0.9996;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function classifyFix(accuracy: number): FixQuality {
  if (accuracy <= 15) {
    return {
      tone: 'lock',
      label: 'High-Precision Fix',
      summary: 'Strong accuracy consistent with direct satellite (GNSS) lock.',
    };
  }
  if (accuracy <= 50) {
    return {
      tone: 'assisted',
      label: 'Assisted Fix',
      summary: 'Moderate accuracy typical of sky-obstructed GNSS or Wi-Fi assistance.',
    };
  }
  return {
    tone: 'coarse',
    label: 'Coarse Fix',
    summary: 'Low accuracy typical of indoors, cell tower, or IP triangulation.',
  };
}

export function formatDD(lat: number, lng: number, decimals = 6): string {
  return `${lat.toFixed(decimals)}, ${lng.toFixed(decimals)}`;
}

function toDMSParts(value: number, positive: string, negative: string): string {
  const hemisphere = value >= 0 ? positive : negative;
  const abs = Math.abs(value);
  const degrees = Math.floor(abs);
  const minutesFloat = (abs - degrees) * 60;
  const minutes = Math.floor(minutesFloat);
  const seconds = (minutesFloat - minutes) * 60;
  return `${degrees}° ${String(minutes).padStart(2, '0')}' ${seconds.toFixed(2).padStart(5, '0')}" ${hemisphere}`;
}

export function formatDMS(lat: number, lng: number): string {
  return `${toDMSParts(lat, 'N', 'S')}  ${toDMSParts(lng, 'E', 'W')}`;
}

function toDDMParts(value: number, positive: string, negative: string): string {
  const hemisphere = value >= 0 ? positive : negative;
  const abs = Math.abs(value);
  const degrees = Math.floor(abs);
  const minutes = (abs - degrees) * 60;
  return `${degrees}° ${minutes.toFixed(4).padStart(7, '0')}' ${hemisphere}`;
}

export function formatDDM(lat: number, lng: number): string {
  return `${toDDMParts(lat, 'N', 'S')}  ${toDDMParts(lng, 'E', 'W')}`;
}

function utmLatitudeBand(lat: number): string {
  const bands = 'CDEFGHJKLMNPQRSTUVWX';
  if (lat < -80 || lat > 84) return '';
  const idx = Math.min(Math.floor((lat + 80) / 8), bands.length - 1);
  return bands[idx] ?? '';
}

export function formatUTM(lat: number, lng: number): string {
  if (lat < -80 || lat > 84) {
    return 'Outside UTM range (polar region)';
  }

  let zone = Math.floor((lng + 180) / 6) + 1;
  // Standard Svalbard / Norway exceptions
  if (lat >= 56 && lat < 64 && lng >= 3 && lng < 12) zone = 32;
  if (lat >= 72 && lat < 84) {
    if (lng >= 0 && lng < 9) zone = 31;
    else if (lng >= 9 && lng < 21) zone = 33;
    else if (lng >= 21 && lng < 33) zone = 35;
    else if (lng >= 33 && lng < 42) zone = 37;
  }

  const lonOrigin = (zone - 1) * 6 - 180 + 3;
  const phi = lat * DEG_TO_RAD;
  const lam = (lng - lonOrigin) * DEG_TO_RAD;

  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const tanPhi = Math.tan(phi);

  const N = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinPhi * sinPhi);
  const T = tanPhi * tanPhi;
  const C = WGS84_EP2 * cosPhi * cosPhi;
  const A = cosPhi * lam;

  const e4 = WGS84_E2 * WGS84_E2;
  const e6 = e4 * WGS84_E2;

  const M =
    WGS84_A *
    ((1 - WGS84_E2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi -
      ((3 * WGS84_E2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) -
      ((35 * e6) / 3072) * Math.sin(6 * phi));

  const easting =
    UTM_K0 *
      N *
      (A +
        ((1 - T + C) * A ** 3) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * WGS84_EP2) * A ** 5) / 120) +
    500000.0;

  let northing =
    UTM_K0 *
    (M +
      N *
        tanPhi *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * WGS84_EP2) * A ** 6) / 720));

  if (lat < 0) northing += 10000000.0;

  const band = utmLatitudeBand(lat);
  return `${zone}${band}  ${Math.round(easting)}E  ${Math.round(northing)}N`;
}

export function formatGeoUri(lat: number, lng: number, accuracy?: number): string {
  const base = `geo:${lat.toFixed(6)},${lng.toFixed(6)}`;
  return accuracy !== undefined && Number.isFinite(accuracy)
    ? `${base};u=${Math.round(accuracy)}`
    : base;
}

export function formatCoordinateByType(
  fix: Pick<GeoFix, 'lat' | 'lng' | 'accuracy'>,
  format: CoordinateFormat
): string {
  switch (format) {
    case 'DD':
      return formatDD(fix.lat, fix.lng);
    case 'DMS':
      return formatDMS(fix.lat, fix.lng);
    case 'DDM':
      return formatDDM(fix.lat, fix.lng);
    case 'UTM':
      return formatUTM(fix.lat, fix.lng);
    case 'GEO':
      return formatGeoUri(fix.lat, fix.lng, fix.accuracy);
  }
}

export function haversineDistanceMeters(
  a: Pick<GeoFix, 'lat' | 'lng'>,
  b: Pick<GeoFix, 'lat' | 'lng'>
): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function initialBearingDegrees(
  a: Pick<GeoFix, 'lat' | 'lng'>,
  b: Pick<GeoFix, 'lat' | 'lng'>
): number {
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

export function bearingToCardinal(deg: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const normalized = ((deg % 360) + 360) % 360;
  return dirs[Math.round(normalized / 22.5) % 16];
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${meters.toFixed(meters < 100 ? 1 : 0)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

export function metersToFeet(meters: number): number {
  return meters * 3.280839895;
}

export function projectLocalOffsetMeters(
  origin: Pick<GeoFix, 'lat' | 'lng'>,
  target: Pick<GeoFix, 'lat' | 'lng'>
): { dx: number; dy: number } {
  const dLat = (target.lat - origin.lat) * DEG_TO_RAD;
  const dLng = (target.lng - origin.lng) * DEG_TO_RAD;
  const meanLat = ((origin.lat + target.lat) / 2) * DEG_TO_RAD;
  return {
    dx: dLng * Math.cos(meanLat) * EARTH_RADIUS_M,
    dy: dLat * EARTH_RADIUS_M,
  };
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function buildGpx(waypoints: Waypoint[], track: GeoFix[]): string {
  const wptXml = waypoints
    .map((w) => {
      const ele = w.mslElevation ?? w.altitude;
      const eleTag = ele !== null && ele !== undefined ? `\n    <ele>${ele.toFixed(2)}</ele>` : '';
      const desc = w.address
        ? `\n    <desc>${escapeXml(w.address)} (±${Math.round(w.accuracy)} m)</desc>`
        : `\n    <desc>Accuracy ±${Math.round(w.accuracy)} m</desc>`;
      return `  <wpt lat="${w.lat.toFixed(7)}" lon="${w.lng.toFixed(7)}">${eleTag}\n    <time>${new Date(w.timestamp).toISOString()}</time>\n    <name>${escapeXml(w.label)}</name>${desc}\n  </wpt>`;
    })
    .join('\n');

  const trkXml =
    track.length > 1
      ? `\n  <trk>\n    <name>SatFix Session Track</name>\n    <trkseg>\n${track
          .map((p) => {
            const eleTag = p.altitude !== null ? `<ele>${p.altitude.toFixed(2)}</ele>` : '';
            return `      <trkpt lat="${p.lat.toFixed(7)}" lon="${p.lng.toFixed(7)}">${eleTag}<time>${new Date(p.timestamp).toISOString()}</time></trkpt>`;
          })
          .join('\n')}\n    </trkseg>\n  </trk>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SatFix" xmlns="http://www.topografix.com/GPX/1/1">\n${wptXml}${trkXml}\n</gpx>\n`;
}

export function buildGeoJson(waypoints: Waypoint[], track: GeoFix[]): string {
  const features: Array<Record<string, unknown>> = waypoints.map((w) => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates:
        w.mslElevation !== null && w.mslElevation !== undefined
          ? [w.lng, w.lat, w.mslElevation]
          : w.altitude !== null
          ? [w.lng, w.lat, w.altitude]
          : [w.lng, w.lat],
    },
    properties: {
      label: w.label,
      accuracyMeters: w.accuracy,
      altitudeMeters: w.altitude,
      mslElevationMeters: w.mslElevation ?? null,
      address: w.address ?? null,
      timestamp: new Date(w.timestamp).toISOString(),
    },
  }));

  if (track.length > 1) {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: track.map((p) => [p.lng, p.lat]),
      },
      properties: {
        name: 'SatFix Session Track',
        samples: track.length,
      },
    });
  }

  return JSON.stringify({ type: 'FeatureCollection', features }, null, 2);
}

function escapeCsvCell(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

export function buildCsv(waypoints: Waypoint[]): string {
  const header =
    'label,latitude,longitude,utm,accuracy_m,altitude_m,msl_elevation_m,heading_deg,speed_mps,address,timestamp_utc';
  const rows = waypoints.map((w) =>
    [
      escapeCsvCell(w.label),
      w.lat.toFixed(7),
      w.lng.toFixed(7),
      escapeCsvCell(formatUTM(w.lat, w.lng)),
      w.accuracy.toFixed(2),
      w.altitude !== null ? w.altitude.toFixed(2) : '',
      w.mslElevation !== null && w.mslElevation !== undefined ? w.mslElevation.toFixed(2) : '',
      w.heading !== null ? w.heading.toFixed(1) : '',
      w.speed !== null ? w.speed.toFixed(2) : '',
      escapeCsvCell(w.address ?? ''),
      new Date(w.timestamp).toISOString(),
    ].join(',')
  );
  return [header, ...rows].join('\n') + '\n';
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
