import { applyGoogleStyle, featureTypesOf, googleStandardBase, MapLibreStyle, parseColor } from "./mapStyle";

const base = (): MapLibreStyle => ({
  version: 8,
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#f8f4f0" } },
    { id: "water", type: "fill", "source-layer": "water", paint: { "fill-color": "rgb(158,189,255)" } },
    { id: "park", type: "fill", "source-layer": "park", paint: { "fill-color": "#d8e8c8" } },
    { id: "road_minor_casing", type: "line", "source-layer": "transportation", paint: { "line-color": "#cfcdca" } },
    { id: "road_minor", type: "line", "source-layer": "transportation", paint: { "line-color": "#fff" } },
    {
      id: "road_motorway",
      type: "line",
      "source-layer": "transportation",
      paint: { "line-color": ["interpolate", ["linear"], ["zoom"], 5, "hsl(26,87%,62%)", 6, "#fc8"] },
    },
    { id: "poi_r1", type: "symbol", "source-layer": "poi", paint: { "text-color": "#666", "text-halo-color": "#ffffff" } },
    { id: "label_city", type: "symbol", "source-layer": "place", paint: { "text-color": "#000" } },
  ],
});

const layer = (s: MapLibreStyle, id: string) => s.layers.find((l) => l.id === id)!;
const color = (s: MapLibreStyle, id: string, prop: string) => parseColor(String(layer(s, id).paint![prop]))!;

describe("featureTypesOf", () => {
  it("sorts the tiles' layers into Google's feature types", () => {
    const s = base();
    expect(featureTypesOf(layer(s, "water"))).toEqual(["water"]);
    expect(featureTypesOf(layer(s, "park"))).toEqual(["poi.park"]);
    expect(featureTypesOf(layer(s, "road_motorway"))).toEqual(["road.highway"]);
    expect(featureTypesOf(layer(s, "road_minor"))).toEqual(["road.local"]);
    expect(featureTypesOf(layer(s, "label_city"))).toEqual(["administrative.locality"]);
  });
});

describe("applyGoogleStyle", () => {
  it("leaves the base as it is with no rules", () => {
    const b = base();
    expect(applyGoogleStyle(b, null)).toBe(b);
    expect(applyGoogleStyle(b, [])).toBe(b);
  });

  it("colors a feature type, and leaves the base untouched", () => {
    const b = base();
    const s = applyGoogleStyle(b, [{ featureType: "water", stylers: [{ color: "#123456" }] }]);
    expect(color(s, "water", "fill-color")).toMatchObject(parseColor("#123456")!);
    expect(layer(b, "water").paint!["fill-color"]).toBe("rgb(158,189,255)");
  });

  it("matches a feature type's subtypes: road covers every road, road.highway only highways", () => {
    const s = applyGoogleStyle(base(), [{ featureType: "road", stylers: [{ visibility: "off" }] }]);
    expect(layer(s, "road_minor").layout?.visibility).toBe("none");
    expect(layer(s, "road_motorway").layout?.visibility).toBe("none");
    const h = applyGoogleStyle(base(), [{ featureType: "road.highway", stylers: [{ visibility: "off" }] }]);
    expect(layer(h, "road_motorway").layout?.visibility).toBe("none");
    expect(layer(h, "road_minor").layout?.visibility).toBeUndefined();
  });

  it("hides labels, or just their text color, by element type", () => {
    const off = applyGoogleStyle(base(), [{ featureType: "poi", elementType: "labels", stylers: [{ visibility: "off" }] }]);
    expect(layer(off, "poi_r1").layout?.visibility).toBe("none");
    const fill = applyGoogleStyle(base(), [{ elementType: "labels.text.fill", stylers: [{ color: "#ff0000" }] }]);
    expect(color(fill, "label_city", "text-color").h).toBe(0);
    expect(layer(fill, "poi_r1").paint!["text-halo-color"]).toBe("#ffffff");
  });

  it("strokes are casings, not the road itself", () => {
    const s = applyGoogleStyle(base(), [{ featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#000000" }] }]);
    expect(color(s, "road_minor_casing", "line-color").l).toBe(0);
    expect(layer(s, "road_minor").paint!["line-color"]).toBe("#fff");
  });

  it("lightens and desaturates, even colors inside expressions", () => {
    const s = applyGoogleStyle(base(), [{ featureType: "road.highway", stylers: [{ saturation: -100 }, { lightness: 50 }] }]);
    const expr = layer(s, "road_motorway").paint!["line-color"] as unknown[];
    const first = parseColor(String(expr[4]))!;
    expect(first.s).toBe(0);
    expect(first.l).toBeGreaterThan(0.62);
  });

  it("takes numbers written as strings, as Google's styles do", () => {
    const s = applyGoogleStyle(base(), [{ featureType: "road.highway", stylers: [{ saturation: "-100" }, { lightness: "50" }] }]);
    const expr = layer(s, "road_motorway").paint!["line-color"] as unknown[];
    expect(parseColor(String(expr[4]))!.s).toBe(0);
  });

  it("applies rules in order, later ones winning", () => {
    const s = applyGoogleStyle(base(), [
      { featureType: "all", stylers: [{ visibility: "off" }] },
      { featureType: "water", stylers: [{ visibility: "on" }] },
    ]);
    expect(layer(s, "water").layout?.visibility).toBe("visible");
    expect(layer(s, "park").layout?.visibility).toBe("none");
  });
});

describe("googleStandardBase", () => {
  it("repaints the land gray, water blue and roads white, leaving the base as it was", () => {
    const b = base();
    const g = googleStandardBase(b);
    expect(parseColor(String(layer(g, "background").paint!["background-color"]))!.s).toBeLessThan(0.2);
    expect(layer(g, "water").paint!["fill-color"]).toBe("#aadaff");
    expect(layer(g, "road_minor").paint!["line-color"]).toBe("#ffffff");
    expect(layer(g, "road_minor_casing").paint!["line-color"]).toBe("#dadce0");
    expect(layer(b, "background").paint!["background-color"]).toBe("#f8f4f0");
  });
});

describe("googleStandardBase layers", () => {
  it("splits trunk from primary roads, so rules treat them as highways and arterials", () => {
    const b: MapLibreStyle = {
      layers: [
        { id: "road_trunk_primary", type: "line", "source-layer": "transportation", filter: ["match", ["get", "class"], ["primary", "trunk"], true, false], paint: { "line-color": "#fea" } },
        { id: "road_area_pattern", type: "fill", "source-layer": "transportation", paint: { "fill-pattern": "pedestrian_polygon" } },
      ],
    };
    const g = googleStandardBase(b);
    expect(g.layers.map((l) => l.id)).toEqual(["road_trunk", "road_primary"]);
    expect(featureTypesOf(g.layers[0])).toEqual(["road.highway"]);
    expect(featureTypesOf(g.layers[1])).toEqual(["road.arterial"]);
    expect(g.layers[1].filter).toEqual(["all", b.layers[0].filter, ["==", ["get", "class"], "primary"]]);
  });
});

describe("road shields", () => {
  it("keep their text color, which sits on a fixed white sign", () => {
    const b: MapLibreStyle = { layers: [{ id: "road_shield_us", type: "symbol", "source-layer": "transportation_name", paint: { "text-color": "#000" } }] };
    const s = applyGoogleStyle(b, [{ stylers: [{ invert_lightness: true }] }]);
    expect(s.layers[0].paint!["text-color"]).toBe("#000");
    const off = applyGoogleStyle(b, [{ featureType: "road", elementType: "labels", stylers: [{ visibility: "off" }] }]);
    expect(off.layers[0].layout?.visibility).toBe("none");
  });
});
