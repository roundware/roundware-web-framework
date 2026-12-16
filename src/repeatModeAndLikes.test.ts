// The project's Repeat Mode and its Playback Ordering, through
// the default filter chain (2026-12-16). Both were stored and sent by the
// server, and shown in the Admin, but nothing here acted on them: every
// project behaved as "stop", and "by_like" (the Admin's value) fell through
// to random.
import { getRandomAssetData } from "../tests/__mocks__/assetData";
import { ASSET_PRIORITIES, timedRepeatFilter } from "./assetFilters";
import AssetPool, { assetDecorationMapper } from "./assetPool";
import { GeoListenMode } from "./mixer";
import { PlaylistAudiotrack } from "./playlistAudioTrack";
import { sortByLikes, sortByProjectDefault } from "./sortMethods";
import { IMixParams } from "./types";
import { IAssetData, IDecoratedAsset } from "./types/asset";
import { coordsToPoints } from "./utils";

const HERE = { latitude: 42.36, longitude: -71.06 };
const LISTENING: IMixParams = {
  listenerPoint: coordsToPoints(HERE),
  geoListenMode: GeoListenMode.MANUAL,
  recordingRadius: 1000,
};

const assets = (likes: (number | undefined)[], weights: number[] = []): IAssetData[] =>
  getRandomAssetData(likes.length).map((a, i) => ({
    ...a,
    id: i + 1,
    ...HERE,
    tag_ids: [],
    likes: likes[i],
    weight: weights[i] ?? 50,
  }));

/** Only what nextForTrack reads of a track. */
const track = (repeatRecordings = false) =>
  ({ trackId: 1, mixParams: {}, trackOptions: { repeatRecordings } } as unknown as PlaylistAudiotrack);

/** What playing does to an asset, as far as the repeat rules go. */
const play = (asset?: IDecoratedAsset) => {
  if (!asset) return undefined;
  asset.playCount++;
  asset.lastListenTime = new Date();
  return asset.id;
};

const next = (pool: AssetPool, t: PlaylistAudiotrack) =>
  play(pool.nextForTrack(t, { elapsedSeconds: 0, filterOutAssets: [] }));

describe("Repeat Mode", () => {
  const pool = (repeatMode?: "stop" | "continuous") =>
    new AssetPool({
      assets: assets([0, 0, 0]),
      mixParams: { ...LISTENING, ordering: "random", repeatMode },
    });

  it("stop: once everything nearby has played, nothing more plays", () => {
    const p = pool("stop");
    const t = track();
    expect([next(p, t), next(p, t), next(p, t)].sort()).toEqual([1, 2, 3]);
    expect(next(p, t)).toBeUndefined();
  });

  it("stop is what a project without a Repeat Mode gets", () => {
    const p = pool(undefined);
    const t = track();
    [1, 2, 3].forEach(() => next(p, t));
    expect(next(p, t)).toBeUndefined();
  });

  it("continuous: once everything nearby has played, it plays again, least played first", () => {
    const p = pool("continuous");
    const t = track();
    const first = [next(p, t), next(p, t), next(p, t)];
    expect([...first].sort()).toEqual([1, 2, 3]);
    // A second round, each once, before any plays a third time.
    const second = [next(p, t), next(p, t), next(p, t)];
    expect([...second].sort()).toEqual([1, 2, 3]);
    expect(p.assets.every((a) => a.playCount === 2)).toBe(true);
  });

  it("continuous also lets a recording through inside its Banned duration, once nothing else is left", () => {
    const p = new AssetPool({
      assets: assets([0]),
      mixParams: { ...LISTENING, repeatMode: "continuous", bannedDuration: 600 },
    });
    const t = track(true); // Repeat Recordings on: only the banned duration holds it back
    expect(next(p, t)).toBe(1);
    expect(next(p, t)).toBe(1);
  });

  it("continuous still plays only what's near", () => {
    const far = { latitude: 43.36, longitude: -71.06 }; // ~111 km north
    const p = new AssetPool({
      assets: assets([0, 0]).map((a, i) => (i === 1 ? { ...a, ...far } : a)),
      mixParams: { ...LISTENING, repeatMode: "continuous" },
    });
    const t = track();
    expect([next(p, t), next(p, t), next(p, t)]).toEqual([1, 1, 1]);
  });

  it("the repeat rules step aside only when asked", () => {
    const asset = assetDecorationMapper([])(assets([0])[0]);
    asset.playCount = 1;
    expect(timedRepeatFilter()(asset, { repeatRecordings: false })).toBe(ASSET_PRIORITIES.DISCARD);
    expect(timedRepeatFilter()(asset, { repeatRecordings: false, ignoreRepeats: true })).toBe(
      ASSET_PRIORITIES.LOWEST
    );
  });
});

describe("By Likes", () => {
  it("is what both spellings of the ordering choose", () => {
    expect(sortByProjectDefault("by_like")).toBe(sortByLikes);
    expect(sortByProjectDefault("by_likes")).toBe(sortByLikes);
  });

  it("sorts fewest likes first, so the most liked are taken first; none counts as 0", () => {
    const list = assets([3, undefined, 10, 1]);
    sortByLikes(list);
    expect(list.map((a) => a.likes ?? 0)).toEqual([0, 1, 3, 10]);
  });

  it("shuffles recordings with the same likes among themselves", () => {
    const orders = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const list = assets([2, 2, 2, 2, 9]);
      sortByLikes(list);
      expect(list[4].id).toBe(5);
      orders.add(list.map((a) => a.id).join());
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it("plays the most liked first", () => {
    const p = new AssetPool({
      assets: assets([1, 5, 3]),
      mixParams: { ...LISTENING, ordering: "by_like" },
    });
    const t = track();
    expect([next(p, t), next(p, t), next(p, t)]).toEqual([2, 3, 1]);
  });

  it("follows new likes when the pool refreshes", () => {
    const list = assets([1, 5, 3]);
    const p = new AssetPool({ assets: list, mixParams: { ...LISTENING, ordering: "by_like" } });
    p.updateAssets(list.map((a) => (a.id === 1 ? { ...a, likes: 20 } : a)));
    expect(next(p, track())).toBe(1);
  });
});

// As in the app: the pool is made with the mixer, before the project's
// settings arrive; its Playback Ordering comes later (Mixer.updateParams).
describe("Playback Ordering arriving after the pool is made", () => {
  it("By Weight plays the highest weight first", () => {
    const p = new AssetPool({ assets: assets([0, 0, 0], [10, 90, 50]), mixParams: { ...LISTENING } });
    p.setOrdering("by_weight");
    const t = track();
    expect([next(p, t), next(p, t), next(p, t)]).toEqual([2, 3, 1]);
  });

  it("By Likes plays the most liked first", () => {
    const p = new AssetPool({ assets: assets([1, 5, 3]), mixParams: { ...LISTENING } });
    p.setOrdering("by_like");
    const t = track();
    expect([next(p, t), next(p, t), next(p, t)]).toEqual([2, 3, 1]);
  });

  it("follows a weight edited during the session", () => {
    const list = assets([0, 0, 0], [10, 90, 50]);
    const p = new AssetPool({ assets: list, mixParams: { ...LISTENING } });
    p.setOrdering("by_weight");
    p.updateAssets(list.map((a) => (a.id === 1 ? { ...a, weight: 100 } : a)));
    expect(next(p, track())).toBe(1);
  });

  it("sort methods given to the pool win over the project's ordering", () => {
    const p = new AssetPool({
      assets: assets([0, 0, 0], [10, 90, 50]),
      mixParams: { ...LISTENING },
      sortMethods: ["by_likes"],
    });
    const before = p.assets.map((a) => a.id);
    p.setOrdering("by_weight");
    expect(p.assets.map((a) => a.id)).toEqual(before);
  });
});
