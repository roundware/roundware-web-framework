// End to end: the project's Playback Ordering, from the server's answers to
// the contribution a track gets next (2026-12-16).
//
// Everything here is the framework's own code, called in the web app's
// order: new Roundware → connect() → loadAssetPool() → startMixer() (the
// app's Listen page, shared/listening.ts) → the map's listening range →
// playlist.next(track), which a track calls for each contribution. Only the
// server (fetch) and the audio engine (the platform) are stand-ins.
//
// It is here because the ordering once got lost between those steps: the
// asset pool is made before the project's settings arrive, and they never
// reached it, so every project played in random order. Tests of each step
// on its own all passed.
import { getRandomAssetData } from "../tests/__mocks__/assetData";
import type { RoundwarePlatform } from "./platform";
import { Roundware } from "./roundware";
import { startMixer } from "./shared/listening";
import { GeoListenMode } from "./mixer";
import { IAssetData, IDecoratedAsset } from "./types/asset";

const HERE = { latitude: 42.36, longitude: -71.06 };
const SERVER = "https://server.test";

type Contribution = { id: number; likes?: number; weight?: number };

/** Answers each call the client makes as a v3 server would, for one project
 *  with these settings and contributions; every one is at HERE. */
const fakeServer = (project: Record<string, unknown>, contributions: Contribution[]) => {
  const assets: IAssetData[] = getRandomAssetData(contributions.length).map((a, i) => ({
    ...a,
    ...HERE,
    id: contributions[i].id,
    likes: contributions[i].likes ?? 0,
    weight: contributions[i].weight ?? 50,
    media_type: "audio",
    submitted: true,
    tag_ids: [],
    shape: null,
    file: `${SERVER}/media/${contributions[i].id}.mp3`,
  }));
  const answers: Record<string, unknown> = {
    "POST /participants/": { id: 1, participant_token: "pt" },
    "POST /sessions/": { id: 7 },
    "POST /events/": {},
    "GET /projects/1/": {
      id: 1,
      name: "Ordering",
      ...HERE,
      geo_listen_enabled: false,
      recording_radius: 50,
      out_of_range_distance: 0,
      max_recording_length_sec: 60,
      legal_agreement: "",
      repeat_mode: "stop",
      ordering: "random",
      ...project,
    },
    "GET /uigroups/": [],
    "GET /tags/": [],
    "GET /speakers/": [],
    "GET /timedassets/": [],
    "GET /assets/": assets,
    "GET /audiotracks/": [
      {
        id: 12,
        minvolume: 1, maxvolume: 1,
        minduration: 30, maxduration: 60,
        mindeadair: 1, maxdeadair: 2,
        minfadeintime: 0.1, maxfadeintime: 1,
        minfadeouttime: 1, maxfadeouttime: 2,
        minpanpos: 0, maxpanpos: 0,
        minpanduration: 5, maxpanduration: 10,
        repeatrecordings: false,
        active: true,
        start_with_silence: false,
        banned_duration: 600,
        fadeout_when_filtered: true,
        timed_asset_priority: "discard",
        tag_filters: [],
        project_id: 1,
      },
    ],
  };
  return jest.fn(async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname.replace(/^\/api\/3/, "");
    const key = `${init.method ?? "GET"} ${path}`;
    // The test browser (jsdom) has no Response: what ApiClient reads of one.
    const found = key in answers;
    const body = found ? JSON.stringify(answers[key]) : `no fake answer for ${key}`;
    return {
      ok: found,
      status: found ? 200 : 404,
      headers: new Headers({ "Content-Type": "application/json" }),
      json: async () => JSON.parse(body),
      text: async () => body,
    };
  });
};

/** An audio engine that does nothing: every node, call and value is another
 *  silent stand-in, and numbers read as 0. */
const silent = (): any =>
  new Proxy(function () {}, {
    get: (_t, key) => (key === Symbol.toPrimitive ? () => 0 : key === "then" ? undefined : silent()),
    apply: () => silent(),
    set: () => true,
  });

const quietPlatform: RoundwarePlatform = {
  name: "test",
  createAudioContext: () => silent(),
  createMediaElement: () => ({ element: document.createElement("audio"), source: silent() }),
  whenAudioAllowed: () => {},
  urlParam: () => null,
  navigator: {
    userAgent: "playback-ordering-test",
    geolocation: {
      getCurrentPosition: () => {},
      watchPosition: () => 0,
      clearWatch: () => {},
    },
  } as unknown as RoundwarePlatform["navigator"],
};

/** The order a track would play the contributions in, as the web app sets
 *  up listening. Each chosen one is marked played, as playing it does. */
const playOrder = async (project: Record<string, unknown>, contributions: Contribution[]) => {
  global.fetch = fakeServer(project, contributions) as unknown as typeof fetch;
  const roundware = new Roundware({
    serverUrl: `${SERVER}/api/3`,
    projectId: 1,
    listenerLocation: HERE,
    geoListenMode: GeoListenMode.MANUAL,
    speakerConfig: { mode: "stream" },
    assetFilters: {},
    platform: quietPlatform,
  } as any);
  try {
    await roundware.connect();
    await roundware.loadAssetPool();
    await startMixer(roundware, { listen: { speaker: { mode: "stream" } } } as any, {});
    // The map's listening circle (RangeCircleOverlay in the web app).
    roundware.mixer.updateParams({ recordingRadius: 1000, maxDist: 1000 });

    const playlist = roundware.mixer.playlist!;
    const [track] = [...playlist.trackMap.keys()];
    const order: number[] = [];
    for (let asset: IDecoratedAsset | undefined; (asset = playlist.next(track)); ) {
      order.push(asset.id);
      asset.playCount++;
      asset.lastListenTime = Date.now();
    }
    return order;
  } finally {
    clearInterval((roundware as any)._assetDataTimer);
  }
};

describe("Playback Ordering, from the server's answers to the next contribution", () => {
  const realFetch = global.fetch;
  afterAll(() => {
    global.fetch = realFetch;
  });

  it("By Weight plays the highest weight first", async () => {
    // Five, so a random order matches by chance only once in 120 runs.
    const order = await playOrder({ ordering: "by_weight" }, [
      { id: 1, weight: 10 },
      { id: 2, weight: 90 },
      { id: 3, weight: 50 },
      { id: 4, weight: 70 },
      { id: 5, weight: 30 },
    ]);
    expect(order).toEqual([2, 4, 3, 5, 1]);
  });

  it("By Likes plays the most liked first", async () => {
    const order = await playOrder({ ordering: "by_like" }, [
      { id: 1, likes: 0 },
      { id: 2, likes: 1 },
      { id: 3, likes: 6 },
      { id: 4, likes: 2 },
      { id: 5, likes: 4 },
    ]);
    expect(order).toEqual([3, 5, 4, 2, 1]);
  });

  it("By Likes with no likes from the server (an older one) still plays everything", async () => {
    const order = await playOrder({ ordering: "by_like" }, [{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect([...order].sort()).toEqual([1, 2, 3]);
  });
});
