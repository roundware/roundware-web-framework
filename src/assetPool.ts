import {
  ASSET_PRIORITIES,
  AssetPriorityType,
  roundwareDefaultFilterChain,
  stillWantedFilter,
} from "./assetFilters";
import { AssetSorter } from "./assetSorter";
import { InvalidArgumentError } from "./errors/app.errors";
import { PlaylistAudiotrack } from "./playlistAudioTrack";
import { ILookupTable, IMixParams, ITimedAssetData, OrderingType } from "./types";
import { IAssetData, IDecoratedAsset } from "./types/asset";
import { cleanAudioURL, coordsToPoints } from "./utils";

/** What a refresh may change on an asset already in the pool: where it is
 *  (a moving asset moves), and what a team member can edit. Not the pool's
 *  own playback state (playCount, lastListenTime, status). */
const REFRESHED_FIELDS = [
  "latitude",
  "longitude",
  "locationPoint",
  "shape",
  "updated_at",
  "moving",
  "path",
  "volume",
  "weight",
  "likes",
  "description",
  "tag_ids",
  "submitted",
] as const;

export class AssetPool {
  assetSorter: AssetSorter;
  playingTracks: {};
  mixParams: IMixParams;
  filterChain: (
    asset: IDecoratedAsset,
    mixParams: IMixParams
  ) => AssetPriorityType;
  assets: IDecoratedAsset[] = [];
  /** Sort methods given to the constructor take the place of the project's
   *  Playback Ordering (setOrdering). */
  private sortMethodsGiven: boolean;

  constructor({
    assets = [],
    timedAssets = [],
    filterChain = roundwareDefaultFilterChain,
    sortMethods = [],
    mixParams = {},
  }: {
    assets?: IAssetData[];
    timedAssets?: ITimedAssetData[];
    filterChain?: (
      asset: IDecoratedAsset,
      mixParams: IMixParams
    ) => AssetPriorityType;
    sortMethods?: string[];
    mixParams?: IMixParams;
  }) {
    this.sortMethodsGiven = sortMethods.length > 0;
    this.assetSorter = new AssetSorter({
      sortMethods,
      ...mixParams,
    });
    this.playingTracks = {};
    this.mixParams = mixParams;
    this.filterChain = filterChain;
    this.updateAssets(assets, timedAssets);
    this.sortAssets();
  }

  updateAssets(assets: IAssetData[] = [], timedAssets: ITimedAssetData[] = []) {
    if (!Array.isArray(assets) || !Array.isArray(timedAssets)) {
      throw new InvalidArgumentError(
        "assets/timedAssets",
        "array",
        "updateAssets() in AssetPool"
      );
    }

    // Only audio can be played. Photos and text arrive here too (they are
    // assets like any other, often attached to a recording, docs/014 in
    // roundware-server-v3); now that they carry files, decorating them would
    // queue a .jpg or .txt for playback. No media_type means audio (v2 data).
    let newAssets = assets
      .filter((a) => (a.media_type ?? "audio") === "audio")
      .map(assetDecorationMapper(timedAssets));
    // New assets are added. One already in the pool keeps its playback state
    // (play count, last listen, paused) but takes the server's latest values:
    // a moving asset's position (server docs/030), and edits.
    let orderChanged = false;
    newAssets.forEach((asset) => {
      const existing = this.assets.find((a) => a.id === asset.id);
      if (!existing) {
        this.add(asset);
        return;
      }
      if ((asset.likes ?? 0) !== (existing.likes ?? 0) || asset.weight !== existing.weight) {
        orderChanged = true;
      }
      for (const key of REFRESHED_FIELDS) {
        if (key in asset) (existing as any)[key] = (asset as any)[key];
      }
    });
    // Played by likes or weight, the order follows new likes and edits.
    if (orderChanged && ["by_like", "by_likes", "by_weight"].includes(this.mixParams.ordering ?? "")) {
      this.sortAssets();
    }
  }

  /** The project's Playback Ordering. The pool is made with the mixer, when
   *  the Roundware client is, before the project's settings have arrived:
   *  they come later, through Mixer.updateParams. Until 2026-12-16 they
   *  never reached the pool, so every project played in random order. */
  setOrdering(ordering?: OrderingType) {
    if (!ordering || ordering === this.mixParams.ordering) return;
    this.mixParams = { ...this.mixParams, ordering };
    if (this.sortMethodsGiven) return;
    this.assetSorter = new AssetSorter({ ordering });
    this.sortAssets();
  }

  /** Everything the filters go by, for this track now. The listener's tags
   *  and the track's own stay apart: a track's tags narrow what the listener
   *  chose (trackTagsFilter). They were once merged into one list, so a
   *  filtered track played more, not less (2026-11-20). */
  paramsForTrack(
    track: PlaylistAudiotrack,
    { listenTagIds = [], ...stateParams }: IMixParams & { elapsedSeconds?: number }
  ): IMixParams {
    return {
      ...this.mixParams,
      ...track.mixParams,
      ...stateParams,
      ...track.trackOptions,
      listenTagIds: listenTagIds.length ? listenTagIds : this.mixParams.listenTagIds ?? [],
      listenTagGroups:
        stateParams.listenTagGroups ??
        track.mixParams?.listenTagGroups ??
        this.mixParams.listenTagGroups,
      trackTagIds: track.mixParams?.trackTagIds ?? [],
    };
  }

  /** Whether the asset playing on this track would still be chosen
   *  (stillWantedFilter): if not, a track that fades out when filtered does. */
  stillWanted(
    track: PlaylistAudiotrack,
    asset: IDecoratedAsset,
    stateParams: IMixParams & { elapsedSeconds?: number }
  ): boolean {
    return stillWantedFilter(asset, this.paramsForTrack(track, stateParams)) !== ASSET_PRIORITIES.DISCARD;
  }

  nextForTrack(
    track: PlaylistAudiotrack,
    {
      elapsedSeconds,
      filterOutAssets = [],
      ...stateParams
    }: {
      elapsedSeconds: number;
      listenerPoint?: IMixParams[`listenerPoint`];
      listenTagIds?: IMixParams[`listenTagIds`];
      listenTagGroups?: IMixParams[`listenTagGroups`];
      filterOutAssets: IAssetData[];
    }
  ): IDecoratedAsset | undefined {
    const mixParams: IMixParams = this.paramsForTrack(track, stateParams);

    interface IRankedAssets {
      [rank: number]: IDecoratedAsset[];
    }
    const rank = (params: IMixParams) =>
      this.assets.reduce((rankings: IRankedAssets, asset) => {
        if (filterOutAssets.includes(asset)) return rankings;

        const rank = this.filterChain(asset, params);

        if (rank !== false) {
          rankings[rank] = rankings[rank] || [];
          rankings[rank].push(asset);
        }
        return rankings;
      }, {});

    let rankedAssets = rank(mixParams);
    // Repeat Mode "continuous" (v2's recording_collection.py): once
    // everything nearby has played, it plays again. So when the repeat rules
    // (Repeat Recordings, Banned duration) are all that leave nothing, look
    // again without them; the least played comes first, as always. "stop"
    // leaves the track waiting for something new.
    if (!Object.keys(rankedAssets).length && mixParams.repeatMode === "continuous") {
      rankedAssets = rank({ ...mixParams, ignoreRepeats: true });
    }

    const rankingGroups = Object.keys(rankedAssets).map((a) =>
      Number.parseInt(a)
    );

    if (Array.isArray(rankingGroups) && rankingGroups.length < 1) {
      console.warn("All assets filtered out");
      return;
    }

    const topPriorityRanking = rankingGroups.sort()[0];

    // play least-recently played assets first

    const priorityAssets: IDecoratedAsset[] =
      rankedAssets[topPriorityRanking] || [];

    // this.assetSorter.sort(priorityAssets);
    priorityAssets.sort((a, b) => b.playCount - a.playCount);

    const nextAsset = priorityAssets.pop();
    // if new asset is not an asset which was paused previously
    // then release all the paused assets
    if (!mixParams.keepPausedAssets) {
      if (nextAsset?.status !== "resumed") {
        this.assets.forEach((a) => {
          if (a.status === "paused" && a.pausedFromTrackId === track.trackId) {
            track.pausedAssetId = null;
            a.status = undefined;
            a.playCount++;
          }
        });
      }
    }
    return nextAsset;
  }

  sortAssets() {
    this.assetSorter.sort(this.assets);
  }

  /** Keep only these assets: the others were hidden or deleted on the server.
   *  One already playing finishes; it just isn't picked again. */
  retainOnly(ids: Iterable<number>) {
    const keep = new Set(ids);
    this.assets = this.assets.filter((a) => keep.has(a.id));
  }

  add(asset: IDecoratedAsset) {
    this.assets.push(asset);
    this.sortAssets();
  }
}

export default AssetPool;

// add new fields to assets after they have been downloaded from the API to be used by rest of the mixing code
// also rewrite .wav as .mp3
export function assetDecorationMapper(timedAssets: ITimedAssetData[]) {
  const timedAssetLookup = timedAssets.reduce(
    (lookupTable: ILookupTable, timedAsset: ITimedAssetData) => ({
      ...lookupTable,
      [timedAsset.asset_id]: timedAsset,
    }),
    {}
  );

  return (asset: IAssetData): IDecoratedAsset => {
    const {
      start_time: activeRegionLowerBound = 0,
      end_time: activeRegionUpperBound = 0,
      file: assetUrl,
    } = asset;

    const activeRegionLength = activeRegionUpperBound - activeRegionLowerBound;

    // per Halsey we should always use mp3s; also we avoid specifying http/https to avoid mixed-content warnings
    if (!assetUrl) {
      console.warn(`asset ${asset.id} has no file URL, skipping`);
      return { ...asset, playCount: 0 } as unknown as IDecoratedAsset;
    }
    const mp3Url = cleanAudioURL(assetUrl);

    const decoratedAsset: IDecoratedAsset = {
      locationPoint: coordsToPoints({
        latitude: asset.latitude!,
        longitude: asset.longitude!,
      }),
      playCount: 0,
      activeRegionLength,
      activeRegionUpperBound,
      activeRegionLowerBound,
      ...asset,
      created_at: asset.created_at ? new Date(asset.created_at) : new Date(),
      file: mp3Url,
    };

    const timedAsset = timedAssetLookup[asset.id!];

    if (timedAsset) {
      decoratedAsset.timedAssetStart = timedAsset.start_sec!;
      decoratedAsset.timedAssetEnd = timedAsset.end_sec!;
    }

    return decoratedAsset;
  };
}
