import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed } from 'lucide-react';
import type { GeoFix, MapLayer, Waypoint } from '../types';

interface SatelliteMapProps {
  fix: GeoFix | null;
  track: GeoFix[];
  waypoints: Waypoint[];
  mapLayer: MapLayer;
}

const ESRI_IMAGERY_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ESRI_LABELS_URL =
  'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const OPENTOPO_URL = 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png';
const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

function createBaseLayers(layer: MapLayer): L.TileLayer[] {
  switch (layer) {
    case 'satellite':
      return [
        L.tileLayer(ESRI_IMAGERY_URL, {
          maxZoom: 19,
          attribution:
            'Tiles &copy; Esri &mdash; Esri, Maxar, Earthstar Geographics, GIS User Community',
        }),
      ];
    case 'hybrid':
      return [
        L.tileLayer(ESRI_IMAGERY_URL, {
          maxZoom: 19,
          attribution:
            'Tiles &copy; Esri &mdash; Esri, Maxar, Earthstar Geographics, GIS User Community',
        }),
        L.tileLayer(ESRI_LABELS_URL, {
          maxZoom: 19,
          opacity: 0.92,
          attribution: 'Labels &copy; Esri',
        }),
      ];
    case 'terrain':
      return [
        L.tileLayer(OPENTOPO_URL, {
          maxZoom: 17,
          attribution:
            'Map data: &copy; OpenStreetMap contributors, SRTM | Style: &copy; OpenTopoMap (CC-BY-SA)',
        }),
      ];
    case 'roadmap':
      return [
        L.tileLayer(OSM_URL, {
          maxZoom: 19,
          attribution: '&copy; OpenStreetMap contributors',
        }),
      ];
  }
}

function createFixIcon(color: string): L.DivIcon {
  return L.divIcon({
    className: 'satfix-marker-wrapper',
    html: `<span class="satfix-dot-pulse" style="background:${color}"></span><span class="satfix-dot-core" style="background:${color}"></span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

function createWaypointIcon(labelNumber: number): L.DivIcon {
  return L.divIcon({
    className: 'satfix-marker-wrapper',
    html: `<span class="satfix-wp-pin">${labelNumber}</span>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

function zoomForAccuracy(accuracy: number): number {
  if (accuracy <= 25) return 18;
  if (accuracy <= 100) return 16;
  if (accuracy <= 500) return 14;
  return 12;
}

export function SatelliteMap({ fix, track, waypoints, mapLayer }: SatelliteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const fixMarkerRef = useRef<L.Marker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const polylineRef = useRef<L.Polyline | null>(null);
  const waypointLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const hasCenteredOnFixRef = useRef(false);

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = L.map(el, {
      center: [12.8797, 121.774],
      zoom: 2,
      worldCopyJump: true,
      zoomControl: true,
    });

    tileLayerGroupRef.current = L.layerGroup().addTo(map);
    waypointLayerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    // Ensure proper layout when switching tabs/views
    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 60);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      tileLayerGroupRef.current = null;
      waypointLayerGroupRef.current = null;
      fixMarkerRef.current = null;
      accuracyCircleRef.current = null;
      polylineRef.current = null;
      hasCenteredOnFixRef.current = false;
    };
  }, []);

  // Swap tile layers cleanly when mapLayer changes
  useEffect(() => {
    const group = tileLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    for (const layer of createBaseLayers(mapLayer)) {
      layer.addTo(group);
    }
  }, [mapLayer]);

  // Update live GNSS fix marker and accuracy radius circle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!fix) {
      fixMarkerRef.current?.remove();
      fixMarkerRef.current = null;
      accuracyCircleRef.current?.remove();
      accuracyCircleRef.current = null;
      hasCenteredOnFixRef.current = false;
      return;
    }

    const color =
      fix.accuracy <= 15 ? '#0d9488' : fix.accuracy <= 50 ? '#b45309' : '#c2410c';
    const latLng: L.LatLngExpression = [fix.lat, fix.lng];

    if (!accuracyCircleRef.current) {
      accuracyCircleRef.current = L.circle(latLng, {
        radius: fix.accuracy,
        color,
        weight: 2,
        opacity: 0.9,
        fillColor: color,
        fillOpacity: 0.16,
      }).addTo(map);
    } else {
      accuracyCircleRef.current.setLatLng(latLng);
      accuracyCircleRef.current.setRadius(fix.accuracy);
      accuracyCircleRef.current.setStyle({ color, fillColor: color });
    }

    if (!fixMarkerRef.current) {
      fixMarkerRef.current = L.marker(latLng, {
        icon: createFixIcon(color),
        title: 'Current GNSS Fix',
        zIndexOffset: 1000,
      })
        .bindPopup(
          `<strong>Current Fix</strong><br/>${fix.lat.toFixed(6)}, ${fix.lng.toFixed(6)}<br/>Accuracy: ±${fix.accuracy.toFixed(1)} m`
        )
        .addTo(map);
    } else {
      fixMarkerRef.current.setLatLng(latLng);
      fixMarkerRef.current.setIcon(createFixIcon(color));
      fixMarkerRef.current.setPopupContent(
        `<strong>Current Fix</strong><br/>${fix.lat.toFixed(6)}, ${fix.lng.toFixed(6)}<br/>Accuracy: ±${fix.accuracy.toFixed(1)} m`
      );
    }

    if (!hasCenteredOnFixRef.current) {
      hasCenteredOnFixRef.current = true;
      map.setView(latLng, zoomForAccuracy(fix.accuracy), { animate: true });
    } else {
      map.panTo(latLng, { animate: true });
    }
  }, [fix]);

  // Update session track polyline
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (track.length < 2) {
      polylineRef.current?.remove();
      polylineRef.current = null;
      return;
    }

    const latLngs: L.LatLngExpression[] = track.map((pt) => [pt.lat, pt.lng]);
    if (!polylineRef.current) {
      polylineRef.current = L.polyline(latLngs, {
        color: '#14b8a6',
        weight: 3,
        opacity: 0.9,
      }).addTo(map);
    } else {
      polylineRef.current.setLatLngs(latLngs);
    }
  }, [track]);

  // Render pinned waypoint markers
  useEffect(() => {
    const group = waypointLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    waypoints.forEach((wp, idx) => {
      const marker = L.marker([wp.lat, wp.lng], {
        icon: createWaypointIcon(waypoints.length - idx),
        title: wp.label,
      });
      marker.bindPopup(
        `<strong>${wp.label.replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</strong><br/>${wp.lat.toFixed(6)}, ${wp.lng.toFixed(6)}<br/>Accuracy: ±${wp.accuracy.toFixed(1)} m`
      );
      marker.addTo(group);
    });
  }, [waypoints]);

  const handleRecenter = () => {
    if (!mapRef.current || !fix) return;
    mapRef.current.setView([fix.lat, fix.lng], zoomForAccuracy(fix.accuracy), {
      animate: true,
    });
  };

  return (
    <div className="leaflet-stage">
      <div ref={containerRef} className="map-container" aria-label="Interactive satellite map" />
      {fix && (
        <button
          id="btn-recenter-map"
          type="button"
          className="map-recenter-btn"
          onClick={handleRecenter}
          title="Center map on current fix"
          aria-label="Center map on current fix"
        >
          <LocateFixed size={16} />
          <span>Center</span>
        </button>
      )}
    </div>
  );
}
