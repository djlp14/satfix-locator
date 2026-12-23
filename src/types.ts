export type CoordinateFormat = 'DD' | 'DMS' | 'DDM' | 'UTM' | 'GEO';

export type SignalTone = 'idle' | 'acquiring' | 'lock' | 'assisted' | 'coarse' | 'error';

export type MapLayer = 'hybrid' | 'satellite' | 'terrain' | 'roadmap';

export interface GeoFix {
  id: string;
  lat: number;
  lng: number;
  accuracy: number;
  altitude: number | null;
  altitudeAccuracy: number | null;
  heading: number | null;
  speed: number | null;
  timestamp: number;
}

export interface Waypoint extends GeoFix {
  label: string;
  address?: string | null;
  mslElevation?: number | null;
}

export interface EnrichmentData {
  address: string | null;
  addressSource: string | null;
  mslElevation: number | null;
  elevationSource: string | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  errorMessage: string | null;
}

export interface FixQuality {
  tone: Exclude<SignalTone, 'idle' | 'acquiring' | 'error'>;
  label: string;
  summary: string;
}
