import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Compass,
  Copy,
  Crosshair,
  Download,
  Gauge,
  Info,
  Map as MapIcon,
  MapPin,
  Mountain,
  Navigation,
  Radio,
  Satellite,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  CoordinateFormat,
  EnrichmentData,
  GeoFix,
  MapLayer,
  SignalTone,
  Waypoint,
} from './types';
import {
  bearingToCardinal,
  buildCsv,
  buildGeoJson,
  buildGpx,
  classifyFix,
  downloadTextFile,
  formatCoordinateByType,
  formatDD,
  formatDistance,
  haversineDistanceMeters,
  initialBearingDegrees,
  metersToFeet,
} from './utils/coordinates';
import { PrecisionScope } from './components/PrecisionScope';
import { SatelliteMap } from './components/SatelliteMap';

const FORMAT_OPTIONS: CoordinateFormat[] = ['DD', 'DMS', 'DDM', 'UTM', 'GEO'];

const GEO_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 0,
  timeout: 25000,
};

const LOOKUP_COOLDOWN_MS = 1200;

function createFixFromPosition(pos: GeolocationPosition): GeoFix {
  const { coords, timestamp } = pos;
  return {
    id: `${timestamp}-${Math.random().toString(36).slice(2, 7)}`,
    lat: coords.latitude,
    lng: coords.longitude,
    accuracy: coords.accuracy,
    altitude: coords.altitude,
    altitudeAccuracy: coords.altitudeAccuracy,
    heading: coords.heading,
    speed: coords.speed,
    timestamp,
  };
}

function describeGeolocationError(err: GeolocationPositionError): string {
  switch (err.code) {
    case err.PERMISSION_DENIED:
      return 'Location permission was denied. Allow location access in your browser site settings and retry.';
    case err.POSITION_UNAVAILABLE:
      return 'Position unavailable. Ensure GPS/Location Services are enabled on your device and move toward an open sky view.';
    case err.TIMEOUT:
      return 'Satellite fix timed out before reaching a position lock. Try again outdoors or away from dense roofs.';
    default:
      return err.message || 'Unable to acquire coordinates from your device receiver.';
  }
}

export default function App() {
  const [fix, setFix] = useState<GeoFix | null>(null);
  const [track, setTrack] = useState<GeoFix[]>([]);
  const [waypoints, setWaypoints] = useState<Waypoint[]>([]);
  const [coordFormat, setCoordFormat] = useState<CoordinateFormat>('DD');
  const [useImperial, setUseImperial] = useState(false);
  const [viewMode, setViewMode] = useState<'map' | 'scope'>('map');
  const [mapLayer, setMapLayer] = useState<MapLayer>('hybrid');

  const [isTracking, setIsTracking] = useState(false);
  const [isAcquiring, setIsAcquiring] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pinLabel, setPinLabel] = useState('');
  const [enrichment, setEnrichment] = useState<EnrichmentData>({
    address: null,
    addressSource: null,
    mslElevation: null,
    elevationSource: null,
    status: 'idle',
    errorMessage: null,
  });

  const watchIdRef = useRef<number | null>(null);
  const acquireStartRef = useRef<number | null>(null);
  const lastLookupRef = useRef<number>(0);

  const isSupported = typeof navigator !== 'undefined' && 'geolocation' in navigator;
  const isSecure = typeof window === 'undefined' ? true : window.isSecureContext;

  // Elapsed acquisition timer
  useEffect(() => {
    if (!isAcquiring) {
      acquireStartRef.current = null;
      return;
    }
    acquireStartRef.current = Date.now();
    setElapsedSec(0);
    const id = window.setInterval(() => {
      if (acquireStartRef.current !== null) {
        setElapsedSec((Date.now() - acquireStartRef.current) / 1000);
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [isAcquiring]);

  // Clean up watch on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const recordFix = useCallback((position: GeolocationPosition) => {
    const next = createFixFromPosition(position);
    setFix(next);
    setTrack((prev) => [...prev.slice(-199), next]);
    setIsAcquiring(false);
    setErrorMsg(null);
    setEnrichment((prev) =>
      prev.status === 'ready'
        ? { ...prev, status: 'idle', errorMessage: null }
        : prev
    );
  }, []);

  const handleStopTracking = useCallback(() => {
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsTracking(false);
    setIsAcquiring(false);
  }, []);

  const handleAcquireOnce = useCallback(() => {
    if (!isSupported) {
      setErrorMsg('This browser does not support the Geolocation API.');
      return;
    }
    setErrorMsg(null);
    setIsAcquiring(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => recordFix(pos),
      (err) => {
        setIsAcquiring(false);
        setErrorMsg(describeGeolocationError(err));
      },
      GEO_OPTIONS
    );
  }, [isSupported, recordFix]);

  const handleStartTracking = useCallback(() => {
    if (!isSupported) {
      setErrorMsg('This browser does not support the Geolocation API.');
      return;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    setErrorMsg(null);
    setIsTracking(true);
    setIsAcquiring(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => recordFix(pos),
      (err) => {
        setIsAcquiring(false);
        setErrorMsg(describeGeolocationError(err));
        if (err.code === err.PERMISSION_DENIED) {
          handleStopTracking();
        }
      },
      GEO_OPTIONS
    );
  }, [isSupported, recordFix, handleStopTracking]);

  // Free reverse geocoding (OpenStreetMap Nominatim) and elevation (Open-Meteo DEM)
  const handleLookupDetails = useCallback(async () => {
    if (!fix) return;

    const now = Date.now();
    if (now - lastLookupRef.current < LOOKUP_COOLDOWN_MS) {
      setEnrichment((prev) => ({
        ...prev,
        errorMessage: 'Please wait a moment before looking up again (public rate limit: 1 req/sec).',
      }));
      return;
    }
    lastLookupRef.current = now;

    setEnrichment((prev) => ({ ...prev, status: 'loading', errorMessage: null }));

    const nominatimUrl = new URL('https://nominatim.openstreetmap.org/reverse');
    nominatimUrl.searchParams.set('format', 'jsonv2');
    nominatimUrl.searchParams.set('lat', String(fix.lat));
    nominatimUrl.searchParams.set('lon', String(fix.lng));
    nominatimUrl.searchParams.set('zoom', '18');
    nominatimUrl.searchParams.set('addressdetails', '1');

    const elevationUrl = new URL('https://api.open-meteo.com/v1/elevation');
    elevationUrl.searchParams.set('latitude', String(fix.lat));
    elevationUrl.searchParams.set('longitude', String(fix.lng));

    const [geoOutcome, elevOutcome] = await Promise.allSettled([
      fetch(nominatimUrl.toString(), {
        headers: { 'Accept-Language': 'en' },
      }),
      fetch(elevationUrl.toString()),
    ]);

    let address: string | null = null;
    let addressSource: string | null = null;
    let mslElevation: number | null = null;
    let elevationSource: string | null = null;
    const errors: string[] = [];

    if (geoOutcome.status === 'fulfilled' && geoOutcome.value.ok) {
      const data = await geoOutcome.value.json().catch(() => null);
      if (typeof data?.display_name === 'string' && data.display_name.trim()) {
        address = data.display_name;
        addressSource = 'OpenStreetMap Nominatim';
      } else if (data?.error) {
        errors.push(`Address lookup: ${data.error}`);
      } else {
        address = 'No street address found at these coordinates.';
        addressSource = 'OpenStreetMap Nominatim';
      }
    } else {
      errors.push('Street address lookup is temporarily unavailable (rate limit or network).');
    }

    if (elevOutcome.status === 'fulfilled' && elevOutcome.value.ok) {
      const data = await elevOutcome.value.json().catch(() => null);
      const val = Array.isArray(data?.elevation) ? data.elevation[0] : data?.elevation;
      if (typeof val === 'number' && Number.isFinite(val)) {
        mslElevation = val;
        elevationSource = 'Open-Meteo DEM (~90 m)';
      } else {
        errors.push('Elevation lookup returned no reading for this point.');
      }
    } else {
      errors.push('Sea-level elevation lookup is temporarily unavailable.');
    }

    setEnrichment({
      address,
      addressSource,
      mslElevation,
      elevationSource,
      status: address !== null || mslElevation !== null ? 'ready' : 'error',
      errorMessage: errors.length > 0 ? errors.join(' ') : null,
    });
  }, [fix]);

  const handleCopy = useCallback(async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      setErrorMsg('Clipboard access was blocked. Select and copy the coordinates manually.');
    }
  }, []);

  const handlePinWaypoint = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!fix) return;
      const label = pinLabel.trim() || `Waypoint ${waypoints.length + 1}`;
      const newWp: Waypoint = {
        ...fix,
        id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        address: enrichment.address,
        mslElevation: enrichment.mslElevation,
      };
      setWaypoints((prev) => [newWp, ...prev]);
      setPinLabel('');
    },
    [fix, pinLabel, waypoints.length, enrichment.address, enrichment.mslElevation]
  );

  const handleDeleteWaypoint = useCallback((id: string) => {
    setWaypoints((prev) => prev.filter((wp) => wp.id !== id));
  }, []);

  const quality = useMemo(() => (fix ? classifyFix(fix.accuracy) : null), [fix]);

  const statusTone: SignalTone = errorMsg
    ? 'error'
    : isAcquiring && !fix
    ? 'acquiring'
    : quality
    ? quality.tone
    : isTracking
    ? 'acquiring'
    : 'idle';

  const statusLabel = errorMsg
    ? 'Signal Error'
    : isAcquiring && !fix
    ? `Acquiring Fix (${elapsedSec.toFixed(1)}s)`
    : quality
    ? isTracking
      ? `${quality.label} · Live`
      : quality.label
    : 'Receiver Idle';

  const formattedPrimary = fix ? formatCoordinateByType(fix, coordFormat) : 'Awaiting satellite fix…';

  const formatDistVal = (meters: number) =>
    useImperial ? `${metersToFeet(meters).toFixed(1)} ft` : `${meters.toFixed(1)} m`;

  const formatSpeedVal = (mps: number) =>
    useImperial ? `${(mps * 2.236936).toFixed(1)} mph` : `${(mps * 3.6).toFixed(1)} km/h`;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-bar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <Satellite size={20} />
            </div>
            <div>
              <h1 className="brand-title">SatFix</h1>
              <p className="brand-subtitle">High-accuracy satellite coordinate locator</p>
            </div>
          </div>

          <div className="top-bar-status">
            <div className="status-chip" data-tone={statusTone} role="status" aria-live="polite">
              <span className="status-dot" />
              <span>{statusLabel}</span>
            </div>

            <button
              id="btn-toggle-units"
              type="button"
              className="btn btn-sm"
              onClick={() => setUseImperial((prev) => !prev)}
            >
              {useImperial ? 'Imperial (ft / mph)' : 'Metric (m / km/h)'}
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        {!isSecure && (
          <div className="alert-banner" data-variant="warning" role="alert">
            <AlertCircle size={18} />
            <div className="alert-body">
              <p className="alert-title">Insecure Connection</p>
              <p className="alert-text">
                Browsers require HTTPS (or localhost) to access satellite geolocation sensors.
              </p>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="alert-banner" role="alert">
            <AlertCircle size={18} />
            <div className="alert-body">
              <p className="alert-title">Positioning Error</p>
              <p className="alert-text">{errorMsg}</p>
            </div>
          </div>
        )}

        <section className="instrument-grid" aria-label="Coordinate instrument">
          {/* Left Panel: Live Coordinate Readout & Telemetry */}
          <div className="panel readout-panel">
            <div className="coord-header">
              <p className="section-label">Coordinates (WGS84)</p>
              <div className="format-tabs" role="tablist" aria-label="Coordinate format">
                {FORMAT_OPTIONS.map((fmt) => (
                  <button
                    key={fmt}
                    id={`tab-format-${fmt.toLowerCase()}`}
                    type="button"
                    role="tab"
                    className="format-tab"
                    aria-selected={coordFormat === fmt}
                    onClick={() => setCoordFormat(fmt)}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            <div className="coord-display">
              <div className="coord-value-row">
                <span
                  id="coord-primary-readout"
                  className="coord-primary"
                  data-placeholder={!fix}
                >
                  {formattedPrimary}
                </span>
                <button
                  id="btn-copy-primary"
                  type="button"
                  className="btn btn-sm"
                  disabled={!fix}
                  onClick={() => fix && handleCopy(formattedPrimary, 'primary')}
                >
                  {copiedKey === 'primary' ? <Check size={15} /> : <Copy size={15} />}
                  <span>{copiedKey === 'primary' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="coord-subline">
                <span>
                  {quality
                    ? quality.summary
                    : 'Requests high-accuracy hardware GNSS lock via your device.'}
                </span>
                <span className="coord-mono-meta">
                  {fix
                    ? new Date(fix.timestamp).toLocaleTimeString([], {
                        hour12: false,
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })
                    : '--:--:--'}
                </span>
              </div>
            </div>

            <div className="action-row">
              <button
                id="btn-acquire-fix"
                type="button"
                className="btn btn-primary"
                disabled={!isSupported || isAcquiring}
                onClick={handleAcquireOnce}
              >
                <Crosshair size={16} />
                <span>{isAcquiring && !isTracking ? 'Acquiring…' : 'Get Fix Now'}</span>
              </button>

              {isTracking ? (
                <button
                  id="btn-stop-tracking"
                  type="button"
                  className="btn btn-danger"
                  onClick={handleStopTracking}
                >
                  <Square size={14} fill="currentColor" />
                  <span>Stop Tracking</span>
                </button>
              ) : (
                <button
                  id="btn-start-tracking"
                  type="button"
                  className="btn"
                  disabled={!isSupported}
                  onClick={handleStartTracking}
                >
                  <Radio size={16} />
                  <span>Live Track</span>
                </button>
              )}

              <button
                id="btn-lookup-details"
                type="button"
                className="btn"
                disabled={!fix || enrichment.status === 'loading'}
                onClick={handleLookupDetails}
                title="Look up street address and mean sea level elevation"
              >
                <MapPin size={16} />
                <span>{enrichment.status === 'loading' ? 'Looking up…' : 'Address & MSL'}</span>
              </button>
            </div>

            <div className="telemetry-grid">
              <div className="metric-cell">
                <span className="metric-label">
                  <Crosshair size={13} /> Horizontal Accuracy
                </span>
                <span className="metric-value">
                  {fix ? `±${formatDistVal(fix.accuracy)}` : '—'}
                </span>
                <span className="metric-sub">
                  {fix
                    ? `${track.length} sample${track.length === 1 ? '' : 's'} this session`
                    : '68% confidence radius'}
                </span>
              </div>

              <div className="metric-cell">
                <span className="metric-label">
                  <Mountain size={13} /> Altitude (Ellipsoid)
                </span>
                <span className="metric-value">
                  {fix && fix.altitude !== null ? formatDistVal(fix.altitude) : '—'}
                </span>
                <span className="metric-sub">
                  {fix && fix.altitudeAccuracy !== null
                    ? `±${formatDistVal(fix.altitudeAccuracy)}`
                    : 'Not reported by device'}
                </span>
              </div>

              <div className="metric-cell">
                <span className="metric-label">
                  <Compass size={13} /> Heading / Bearing
                </span>
                <span className="metric-value">
                  {fix && fix.heading !== null && Number.isFinite(fix.heading)
                    ? `${Math.round(fix.heading)}° ${bearingToCardinal(fix.heading)}`
                    : '—'}
                </span>
                <span className="metric-sub">Degrees clockwise from true north</span>
              </div>

              <div className="metric-cell">
                <span className="metric-label">
                  <Gauge size={13} /> Ground Speed
                </span>
                <span className="metric-value">
                  {fix && fix.speed !== null && Number.isFinite(fix.speed)
                    ? formatSpeedVal(fix.speed)
                    : '—'}
                </span>
                <span className="metric-sub">
                  {fix && fix.speed !== null ? `${fix.speed.toFixed(2)} m/s` : 'Available while moving'}
                </span>
              </div>
            </div>

            <div className="context-row">
              <div className="context-item">
                <span className="context-key">Decimal Degrees</span>
                <span className="context-val context-val-mono">
                  {fix ? formatDD(fix.lat, fix.lng, 7) : '—'}
                </span>
              </div>
              <div className="context-item">
                <span className="context-key">UTC Timestamp</span>
                <span className="context-val context-val-mono">
                  {fix
                    ? new Date(fix.timestamp).toISOString().replace('T', ' ').slice(0, 19) + 'Z'
                    : '—'}
                </span>
              </div>
              <div className="context-item">
                <span className="context-key">Street Address</span>
                <span className="context-val">
                  {enrichment.address ? (
                    <>
                      {enrichment.address}
                      {enrichment.addressSource && (
                        <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                          © {enrichment.addressSource}
                        </div>
                      )}
                    </>
                  ) : (
                    'Click "Address & MSL" after acquiring a fix'
                  )}
                </span>
              </div>
              <div className="context-item">
                <span className="context-key">Sea-Level Elevation</span>
                <span className="context-val context-val-mono">
                  {enrichment.mslElevation !== null ? (
                    <>
                      {formatDistVal(enrichment.mslElevation)}
                      {enrichment.elevationSource && (
                        <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)', fontFamily: 'var(--font-sans)' }}>
                          {enrichment.elevationSource}
                        </div>
                      )}
                    </>
                  ) : (
                    '—'
                  )}
                </span>
              </div>
              {enrichment.errorMessage && (
                <div className="alert-banner" data-variant="warning" role="alert">
                  <Info size={16} />
                  <div className="alert-body">
                    <p className="alert-text">{enrichment.errorMessage}</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Panel: Satellite Map & Precision Scope */}
          <div className="panel visual-panel">
            <div className="visual-toolbar">
              <div className="segmented" role="group" aria-label="Visualization mode">
                <button
                  id="btn-view-map"
                  type="button"
                  aria-pressed={viewMode === 'map'}
                  onClick={() => setViewMode('map')}
                >
                  <MapIcon size={14} />
                  <span>Satellite Map</span>
                </button>
                <button
                  id="btn-view-scope"
                  type="button"
                  aria-pressed={viewMode === 'scope'}
                  onClick={() => setViewMode('scope')}
                >
                  <Navigation size={14} />
                  <span>Precision Scope</span>
                </button>
              </div>

              {viewMode === 'map' && (
                <select
                  id="select-map-layer"
                  className="layer-select"
                  value={mapLayer}
                  onChange={(e) => setMapLayer(e.target.value as MapLayer)}
                  aria-label="Map layer"
                >
                  <option value="hybrid">Satellite + Labels</option>
                  <option value="satellite">Satellite Only</option>
                  <option value="terrain">Terrain (Topo)</option>
                  <option value="roadmap">Street Map</option>
                </select>
              )}
            </div>

            <div className="visual-stage">
              {viewMode === 'map' ? (
                <SatelliteMap fix={fix} track={track} waypoints={waypoints} mapLayer={mapLayer} />
              ) : (
                <PrecisionScope fix={fix} track={track} isAcquiring={isAcquiring} />
              )}
            </div>

            <div className="visual-footer">
              <span>
                {track.length > 0
                  ? `Session track: ${track.length} point${track.length === 1 ? '' : 's'}`
                  : 'Pin waypoints or start Live Track to build a session trail'}
              </span>
              {track.length > 0 && (
                <button
                  id="btn-clear-track"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setTrack(fix ? [fix] : [])}
                >
                  Reset Trail
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Session Waypoints & Export */}
        <section className="panel waypoints-panel" aria-label="Pinned waypoints">
          <div className="waypoints-header">
            <h2>Session Waypoints ({waypoints.length})</h2>
            <div className="waypoints-actions">
              <button
                id="btn-export-gpx"
                type="button"
                className="btn btn-sm"
                disabled={waypoints.length === 0 && track.length < 2}
                onClick={() =>
                  downloadTextFile(
                    `satfix-${new Date().toISOString().slice(0, 10)}.gpx`,
                    buildGpx(waypoints, track),
                    'application/gpx+xml'
                  )
                }
              >
                <Download size={14} /> GPX
              </button>
              <button
                id="btn-export-geojson"
                type="button"
                className="btn btn-sm"
                disabled={waypoints.length === 0 && track.length < 2}
                onClick={() =>
                  downloadTextFile(
                    `satfix-${new Date().toISOString().slice(0, 10)}.geojson`,
                    buildGeoJson(waypoints, track),
                    'application/geo+json'
                  )
                }
              >
                <Download size={14} /> GeoJSON
              </button>
              <button
                id="btn-export-csv"
                type="button"
                className="btn btn-sm"
                disabled={waypoints.length === 0}
                onClick={() =>
                  downloadTextFile(
                    `satfix-${new Date().toISOString().slice(0, 10)}.csv`,
                    buildCsv(waypoints),
                    'text/csv'
                  )
                }
              >
                <Download size={14} /> CSV
              </button>
            </div>
          </div>

          <form className="pin-form" onSubmit={handlePinWaypoint}>
            <input
              id="input-waypoint-label"
              type="text"
              className="text-input"
              placeholder="Optional waypoint label (e.g. Trailhead, Survey Marker A)"
              value={pinLabel}
              onChange={(e) => setPinLabel(e.target.value)}
              maxLength={80}
            />
            <button
              id="btn-pin-waypoint"
              type="submit"
              className="btn btn-primary"
              disabled={!fix}
            >
              <MapPin size={16} />
              <span>Pin Current Fix</span>
            </button>
          </form>

          {waypoints.length === 0 ? (
            <div className="empty-state">
              No waypoints pinned yet. Acquire a satellite fix and click &ldquo;Pin Current Fix&rdquo; to record coordinates, compare distance and bearing from your live position, and export GPX, GeoJSON, or CSV.
            </div>
          ) : (
            <div className="table-scroll">
              <table className="waypoint-table">
                <thead>
                  <tr>
                    <th>Label</th>
                    <th>Coordinates ({coordFormat})</th>
                    <th>Accuracy</th>
                    <th>From Current Fix</th>
                    <th>Captured</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {waypoints.map((wp) => {
                    const dist = fix ? haversineDistanceMeters(fix, wp) : null;
                    const brg = fix ? initialBearingDegrees(fix, wp) : null;
                    const display = formatCoordinateByType(wp, coordFormat);
                    return (
                      <tr key={wp.id}>
                        <td>
                          <strong>{wp.label}</strong>
                          {wp.address && (
                            <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                              {wp.address}
                            </div>
                          )}
                        </td>
                        <td className="mono">{display}</td>
                        <td className="mono">±{formatDistVal(wp.accuracy)}</td>
                        <td className="mono">
                          {dist !== null && brg !== null
                            ? `${formatDistance(dist)} · ${Math.round(brg)}° ${bearingToCardinal(brg)}`
                            : '—'}
                        </td>
                        <td className="mono" style={{ color: 'var(--ink-muted)' }}>
                          {new Date(wp.timestamp).toLocaleTimeString([], {
                            hour12: false,
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              aria-label={`Copy ${wp.label} coordinates`}
                              onClick={() => handleCopy(display, wp.id)}
                            >
                              {copiedKey === wp.id ? <Check size={13} /> : <Copy size={13} />}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              aria-label={`Delete ${wp.label}`}
                              onClick={() => handleDeleteWaypoint(wp.id)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="notes-bar" aria-label="Satellite positioning notes">
          <Info size={16} />
          <span>
            This app requests high-accuracy positioning (<code>enableHighAccuracy: true</code>) so
            phones and GNSS-equipped devices prioritize GPS/Galileo/GLONASS/BeiDou satellite
            signals over Wi-Fi or IP estimates. Standard web browsers do not expose raw NMEA
            sentences, satellite PRN counts, or per-satellite signal-to-noise (C/N₀) data. For
            strongest lock, move outdoors with a clear sky view. Map tiles, street addresses, and
            sea-level elevation use free public services with attribution and fair-use rate limits.
          </span>
        </aside>
      </main>
    </div>
  );
}
