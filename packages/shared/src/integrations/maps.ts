/**
 * Maps/routing abstraction (ADR-003). Implementations: google | mapbox | openroute (future).
 */
export type LatLng = { lat: number; lng: number };

export type GeocodeResult = {
  coordinate: LatLng;
  formattedAddress: string;
  landmarkNote?: string;
};

export type RouteEstimate = {
  distanceMeters: number;
  durationSeconds: number;
};

export interface MapsProvider {
  readonly id: string;
  geocode(query: string, bias?: LatLng): Promise<GeocodeResult | null>;
  reverseGeocode(coordinate: LatLng): Promise<GeocodeResult | null>;
  routeEstimate(origin: LatLng, destination: LatLng): Promise<RouteEstimate>;
}