// ---------------------------------------------------------------------------
// A project's Google Maps style (map.googleMapsStyle: the admin's Minimal
// preset, or rules pasted from mapstyle.withgoogle.com or snazzymaps.com)
// laid over an OpenMapTiles-based MapLibre style (OpenFreeMap's Liberty),
// for the native app's map (server docs/042, "The map"). No ready converter
// exists. Google's rules name kinds of feature (water, parks, roads,
// labels, points of interest), which map closely enough onto the tiles'
// layers: close, not pixel-exact.
//
// Each rule picks layers by its featureType, the parts of them by its
// elementType, and changes them by its stylers, in order, as Google applies
// them: visibility, color, lightness, saturation, hue, gamma,
// invert_lightness and weight.
// ---------------------------------------------------------------------------
import type { MapTypeStyle } from './configTypes';

/** The parts of a MapLibre style this reads and changes. */
export interface MapLibreLayer {
  id: string;
  type: string;
  'source-layer'?: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
  [key: string]: unknown;
}
export interface MapLibreStyle {
  layers: MapLibreLayer[];
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Which Google feature types a layer belongs to (most specific first; a rule
// for "road" matches "road.highway" too).
// ---------------------------------------------------------------------------

/** The Google feature types an OpenMapTiles layer shows. */
export function featureTypesOf(layer: MapLibreLayer): string[] {
  const id = layer.id;
  const src = layer['source-layer'] ?? '';
  if (layer.type === 'background') return ['landscape.natural'];
  if (layer.type === 'raster') return ['landscape.natural.terrain'];
  switch (src) {
    case 'water':
    case 'waterway':
    case 'water_name':
      return ['water'];
    case 'park':
      return ['poi.park'];
    case 'landcover':
      return ['landscape.natural.landcover'];
    case 'landuse':
      if (/hospital/.test(id)) return ['poi.medical'];
      if (/school/.test(id)) return ['poi.school'];
      if (/cemetery/.test(id)) return ['poi.place_of_worship'];
      if (/pitch|track/.test(id)) return ['poi.sports_complex'];
      return ['landscape.man_made'];
    case 'building':
      return ['landscape.man_made'];
    case 'aeroway':
    case 'aerodrome_label':
      return ['transit.station.airport'];
    case 'boundary':
      return /_2$|disputed/.test(id) ? ['administrative.country'] : ['administrative.province'];
    case 'place':
      if (/country/.test(id)) return ['administrative.country'];
      if (/state/.test(id)) return ['administrative.province'];
      if (/city|town|village/.test(id)) return ['administrative.locality'];
      return ['administrative.neighborhood'];
    case 'poi':
      return /transit/.test(id) ? ['transit.station'] : ['poi.business'];
    case 'transportation':
    case 'transportation_name': {
      if (/rail/.test(id)) return ['transit.line'];
      if (/motorway|trunk|shield/.test(id)) return ['road.highway'];
      if (/primary|secondary|tertiary|link|major/.test(id)) return ['road.arterial'];
      return ['road.local'];
    }
    default:
      return [];
  }
}

const matchesFeature = (rule: string | null | undefined, layerTypes: string[]) =>
  !rule || rule === 'all' || layerTypes.some((t) => t === rule || t.startsWith(rule + '.'));

// ---------------------------------------------------------------------------
// Which paint and layout properties an element type means, on a layer.
// ---------------------------------------------------------------------------

type Part = { color?: string[]; visible?: 'layer' | string[]; width?: string };

/** What a Google elementType covers on this layer: its color properties,
 *  what to hide for visibility off, and its line width. */
function partsFor(element: string, layer: MapLibreLayer): Part | null {
  const symbol = layer.type === 'symbol';
  const casing = /casing|outline/.test(layer.id);
  const all = !element || element === 'all';
  if (symbol) {
    // Road shields: their text sits on a fixed image (a white sign), which
    // no rule can recolor, so their text keeps its color, readable on it.
    if (/shield/.test(layer.id)) return all || element === 'labels' ? { visible: 'layer' } : null;
    if (all || element === 'labels') return { color: ['text-color', 'text-halo-color', 'icon-color'], visible: 'layer' };
    if (element === 'labels.text') return { color: ['text-color', 'text-halo-color'], visible: ['text-opacity'] };
    if (element === 'labels.text.fill') return { color: ['text-color'] };
    if (element === 'labels.text.stroke') return { color: ['text-halo-color'], visible: ['text-halo-width'] };
    if (element === 'labels.icon') return { color: ['icon-color'], visible: ['icon-opacity'] };
    return null;
  }
  if (!(all || element.startsWith('geometry'))) return null;
  const fillColor =
    layer.type === 'fill' ? ['fill-color'] : layer.type === 'fill-extrusion' ? ['fill-extrusion-color'] : layer.type === 'background' ? ['background-color'] : ['line-color'];
  if (element === 'geometry.stroke') {
    // Lines: only casings and outlines are strokes; fills: their outlines.
    if (layer.type === 'line') return casing || layer['source-layer'] === 'boundary' ? { color: ['line-color'], visible: 'layer', width: 'line-width' } : null;
    if (layer.type === 'fill') return { color: ['fill-outline-color'] };
    return null;
  }
  if (element === 'geometry.fill') {
    if (layer.type === 'line' && casing) return null;
    return { color: fillColor, visible: 'layer', width: layer.type === 'line' ? 'line-width' : undefined };
  }
  return {
    color: layer.type === 'fill' ? ['fill-color', 'fill-outline-color'] : fillColor,
    visible: 'layer',
    width: layer.type === 'line' ? 'line-width' : undefined,
  };
}

// ---------------------------------------------------------------------------
// Colors: parse, adjust as Google's stylers do, write back.
// ---------------------------------------------------------------------------

type HSLA = { h: number; s: number; l: number; a: number };

/** A CSS color (#rgb, #rrggbb, rgb(a), hsl(a)) as HSLA (s, l 0–1), or null. */
export function parseColor(value: string): HSLA | null {
  const v = value.trim().toLowerCase();
  let r: number, g: number, b: number;
  let a = 1;
  let m = /^#([0-9a-f]{3,8})$/.exec(v);
  if (m) {
    let hex = m[1];
    if (hex.length === 3 || hex.length === 4) hex = hex.split('').map((c) => c + c).join('');
    r = parseInt(hex.slice(0, 2), 16);
    g = parseInt(hex.slice(2, 4), 16);
    b = parseInt(hex.slice(4, 6), 16);
    if (hex.length === 8) a = parseInt(hex.slice(6, 8), 16) / 255;
    return rgbToHsl(r, g, b, a);
  }
  m = /^rgba?\(([^)]+)\)$/.exec(v);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    return rgbToHsl(p[0], p[1], p[2], p[3] ?? 1);
  }
  m = /^hsla?\(([^)]+)\)$/.exec(v);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    return { h: p[0], s: p[1] / 100, l: p[2] / 100, a: p[3] ?? 1 };
  }
  return null;
}

function rgbToHsl(r: number, g: number, b: number, a: number): HSLA {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return { h, s, l, a };
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const css = ({ h, s, l, a }: HSLA) =>
  `hsla(${Math.round(h)}, ${Math.round(clamp(s) * 100)}%, ${Math.round(clamp(l) * 100)}%, ${+a.toFixed(3)})`;

/** A styler's number: Google takes them as numbers or strings ("-23"). */
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** One Google styler's change to a color (null: no change). */
function adjust(c: HSLA, styler: Record<string, unknown>): HSLA {
  const out = { ...c };
  if (typeof styler.color === 'string') {
    const to = parseColor(styler.color);
    if (to) return { ...to, a: c.a * to.a };
  }
  if (typeof styler.hue === 'string') {
    const to = parseColor(styler.hue);
    if (to) {
      out.h = to.h;
      out.s = Math.max(out.s, to.s * 0.5);
    }
  }
  const lightness = num(styler.lightness);
  if (lightness !== null) {
    const p = lightness / 100;
    out.l = p >= 0 ? out.l + (1 - out.l) * p : out.l * (1 + p);
  }
  const saturation = num(styler.saturation);
  if (saturation !== null) {
    const p = saturation / 100;
    out.s = p >= 0 ? out.s + (1 - out.s) * p : out.s * (1 + p);
  }
  const gamma = num(styler.gamma);
  if (gamma !== null && gamma > 0) out.l = Math.pow(out.l, 1 / gamma);
  if (styler.invert_lightness === true || styler.invert_lightness === 'true') out.l = 1 - out.l;
  return out;
}

/** Changes every color in a style value (a color, or an expression that
 *  holds colors, such as an interpolation by zoom). */
function mapColors(value: unknown, f: (c: HSLA) => HSLA): unknown {
  if (typeof value === 'string') {
    const c = parseColor(value);
    return c ? css(f(c)) : value;
  }
  if (Array.isArray(value)) return value.map((v) => mapColors(v, f));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapColors(v, f)]));
  return value;
}

/** A property's current color: the style's, or a default where unset. */
const DEFAULT_COLORS: Record<string, string> = {
  'text-color': '#000000',
  'text-halo-color': 'rgba(0, 0, 0, 0)',
  'icon-color': '#000000',
  'fill-outline-color': 'rgba(0, 0, 0, 0)',
};

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Google's standard palette, approximately: Google's rules adjust Google's own
// colors, so the base is repainted in them first (Liberty's warm beige land,
// lightened and desaturated by a project's rules, stayed beige where
// Google's gray turns lighter gray). Also the look of a project with no
// style of its own, where the web shows Google's standard map.
// ---------------------------------------------------------------------------

const GOOGLE_STANDARD: { test: (l: MapLibreLayer) => boolean; paint: Record<string, string> }[] = [
  { test: (l) => l.type === 'background', paint: { 'background-color': '#f1f3f4' } },
  { test: (l) => /landuse_residential/.test(l.id), paint: { 'fill-color': '#f1f3f4' } },
  { test: (l) => l['source-layer'] === 'building' && l.type === 'fill', paint: { 'fill-color': '#e8eaed', 'fill-outline-color': '#dadce0' } },
  { test: (l) => l['source-layer'] === 'water' && l.type === 'fill', paint: { 'fill-color': '#aadaff' } },
  { test: (l) => l['source-layer'] === 'waterway' && l.type === 'line', paint: { 'line-color': '#aadaff' } },
  { test: (l) => l['source-layer'] === 'park' && l.type === 'fill', paint: { 'fill-color': '#c3e6cb', 'fill-outline-color': '#c3e6cb' } },
  { test: (l) => /landcover_(wood|grass)/.test(l.id), paint: { 'fill-color': '#d4ecd5' } },
  { test: (l) => /landuse_(pitch|track|cemetery|school|hospital)/.test(l.id), paint: { 'fill-color': '#e6efe1' } },
  // Roads: white with gray edges; highways yellow with darker edges.
  { test: (l) => l['source-layer'] === 'transportation' && l.type === 'line' && /casing/.test(l.id) && /motorway|trunk/.test(l.id), paint: { 'line-color': '#f2c94c' } },
  { test: (l) => l['source-layer'] === 'transportation' && l.type === 'line' && /casing/.test(l.id), paint: { 'line-color': '#dadce0' } },
  { test: (l) => l['source-layer'] === 'transportation' && l.type === 'line' && !/rail|casing/.test(l.id) && /motorway|trunk/.test(l.id), paint: { 'line-color': '#fde293' } },
  { test: (l) => l['source-layer'] === 'transportation' && l.type === 'line' && !/rail|casing|path|pedestrian/.test(l.id), paint: { 'line-color': '#ffffff' } },
];

/** OpenMapTiles styles draw trunk and primary roads in one layer; Google
 *  counts trunk roads as highways and primary roads as arterials, so each
 *  such layer is split in two by the road's class. */
function splitTrunkPrimary(layer: MapLibreLayer): MapLibreLayer[] {
  if (!/trunk_primary/.test(layer.id) || !Array.isArray(layer.filter)) return [layer];
  return (['trunk', 'primary'] as const).map((cls) => ({
    ...layer,
    id: layer.id.replace('trunk_primary', cls),
    filter: ['all', layer.filter, ['==', ['get', 'class'], cls]],
  }));
}

/** The base in Google's standard colors, with its layers arranged as
 *  Google's kinds of feature: trunk and primary roads apart, and no
 *  hatched pattern over pedestrian areas (an image no rule can recolor,
 *  which Google doesn't draw). */
export function googleStandardBase(base: MapLibreStyle): MapLibreStyle {
  return {
    ...base,
    layers: base.layers
      .filter((layer) => !layer.paint?.['fill-pattern'])
      .flatMap(splitTrunkPrimary)
      .map((layer) => {
        const match = GOOGLE_STANDARD.find((g) => g.test(layer));
        return match ? { ...layer, paint: { ...(layer.paint ?? {}), ...match.paint } } : layer;
      }),
  };
}

/** The base style with a project's Google style rules laid over it. The
 *  base is left as it was; with no rules it's returned unchanged. */
export function applyGoogleStyle(base: MapLibreStyle, rules: MapTypeStyle[] | null | undefined): MapLibreStyle {
  if (!rules?.length) return base;
  const style: MapLibreStyle = JSON.parse(JSON.stringify(base));
  const types = new Map(style.layers.map((l) => [l.id, featureTypesOf(l)]));
  for (const rule of rules) {
    const stylers = rule.stylers ?? [];
    for (const layer of style.layers) {
      if (!matchesFeature(rule.featureType, types.get(layer.id) ?? [])) continue;
      const part = partsFor(rule.elementType ?? 'all', layer);
      if (!part) continue;
      for (const styler of stylers) {
        if (typeof styler.visibility === 'string') {
          const show = styler.visibility !== 'off';
          if (part.visible === 'layer') {
            layer.layout = { ...(layer.layout ?? {}), visibility: show ? 'visible' : 'none' };
          } else if (part.visible) {
            for (const prop of part.visible) {
              layer.paint = { ...(layer.paint ?? {}) };
              if (show) delete layer.paint[prop];
              else layer.paint[prop] = 0;
            }
          }
          // "simplified" keeps the layer but drops its icons, as Google
          // thins a feature out.
          if (styler.visibility === 'simplified' && layer.type === 'symbol') {
            layer.paint = { ...(layer.paint ?? {}), 'icon-opacity': 0 };
          }
        }
        const weight = num(styler.weight);
        if (weight !== null && part.width) {
          layer.paint = { ...(layer.paint ?? {}), [part.width]: weight };
        }
        const recolor = ['color', 'hue', 'lightness', 'saturation', 'gamma', 'invert_lightness'].some((k) => k in styler);
        if (recolor && part.color) {
          layer.paint = { ...(layer.paint ?? {}) };
          for (const prop of part.color) {
            // A color sets the color outright, as given (over any zoom
            // expression), as Google's does.
            if (typeof styler.color === 'string' && parseColor(styler.color)) {
              layer.paint[prop] = styler.color;
              continue;
            }
            const current = layer.paint[prop] ?? DEFAULT_COLORS[prop];
            if (current === undefined) continue;
            layer.paint[prop] = mapColors(current, (c) => adjust(c, styler));
          }
        }
      }
    }
  }
  return style;
}
