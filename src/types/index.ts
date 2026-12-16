import { Feature, Point } from "geojson";
import { TrackOptions } from "../mixer/TrackOptions";
import { PlaylistAudiotrack } from "../playlistAudioTrack";
import { IRoundwareConstructorOptions } from "./roundware";
export type Coordinates = {
  longitude?: number;
  latitude?: number;
};
/*
 * DISABLED: 0,
 * MANUAL: 1,
 * AUTOMATIC: 2,
 */
export type GeoListenModeType = 0 | 1 | 2;

/** The project's Playback Ordering. The server and the Admin say "by_like"
 *  (as v2 did); "by_likes" is this framework's older spelling, still taken. */
export type OrderingType = "random" | "by_weight" | "by_like" | "by_likes";

export type IMixParams = {
  ordering?: OrderingType;
  /** The project's Repeat Mode (v2's recording_collection.py): once
   *  everything nearby has played, "continuous" plays it again, "stop" (the
   *  default) plays nothing more until something new is near. */
  repeatMode?: "stop" | "continuous";
  /** Set by AssetPool.nextForTrack under continuous repeat mode, for its
   *  second look: the repeat rules (timedRepeatFilter) let everything by. */
  ignoreRepeats?: boolean;
  listenerPoint?: Feature<Point>;
  timedAssetPriority?: IAudioData[`timed_asset_priority`];
  listenerLocation?: Coordinates;
  listenTagIds?: number[];
  /** Each Listen group's chosen tags (anyTagsFilter): one needed from
   *  every group. Takes the place of listenTagIds when given. */
  listenTagGroups?: number[][];
  /** The track's own tag filters (trackTagsFilter). */
  trackTagIds?: number[];
  geoListenMode?: GeoListenModeType;
  latitude?: number;
  longitude?: number;
  tagIds?: string[] | number[];
  recordingRadius?: number;
  getListenMode?: number;
  minDist?: number;
  maxDist?: number;
  startDate?: Date;
  endDate?: Date;
  sessionId?: number;
  keepPausedAssets?: boolean;
  bannedDuration?: number;
} & Partial<IRoundwareConstructorOptions> &
  Partial<TrackOptions>;

export interface IInitialParams {}

export interface ITag {
  default_state: boolean;
  id: number;
  parent_id: null | number;
  tag_display_text: string;
  tag_id: number;
}

export interface ITagGroup {
  display_items: ITag[];
  /** The UI group's id: what a filter's chosen tags are kept under. Its
   *  name comes from its tag category, so two filters of one category
   *  shared a name — and a selection. */
  id?: number;
  group_short_name?: string;
  header_display_text?: string;
  uiitem_filter?: "none" | `random-${number}`;
  /** One answer, or several (the group's select_type). Speak questions are
   *  single unless the project says otherwise; Listen filters allow several. */
  select_type?: "single" | "multi";
}
export interface IUiConfig {
  speak?: ITagGroup[];
  listen?: ITagGroup[];
  [index: string]: ITagGroup[] | undefined;
}

export type ILookupTable = object;

export type ITimedAssetData = {
  id?: number;
  asset_id: string | number;
  start_sec?: number;
  end_sec?: number;
  project_id?: number;

  /** @deprecated v2 field name — use start_sec */
  start?: number;
  /** @deprecated v2 field name — use end_sec */
  end?: number;
};

export type AssetPoolType = {};

export interface IGeoPosition extends Coordinates {
  getLastCoords(): Coordinates;
}

export interface PrefetchAudioType {}

export interface IAudioData extends Blob {
  timed_asset_priority?: any;
  id?: string | number;
}

export interface GeoPositionOptions {
  defaultCoords: Coordinates;
  geoListenMode: GeoListenModeType;
  geoSmoothingEnabled?: boolean;
  geoSmoothingAlpha?: number;
  geoSmoothingMinAccuracyMeters?: number;
  geoSmoothingMinEmitDeltaMeters?: number;
  geoSmoothingResetJumpMeters?: number;
  geoUpdateThrottleMs?: number;
}

export interface IGeoPosition {
  geolocation: Geolocation;
  isEnabled: boolean;
  updateCallback: CallableFunction;
  disable(): void;
  toString(): string;
  getLastCoords(): Coordinates;
  connect(geoUpdateCallback: CallableFunction): void;
  enable(): void;
  waitForInitialGeolocation(): Promise<Coordinates>;
}

export interface ISession {
  connect(): Promise<number | string>;
  sessionId: number | undefined;
}

export type ITrackIdMap = {
  [trackId in string | number]: PlaylistAudiotrack;
};

export * from "./api-client";
export * from "./asset";
export * from "./audioTrack";
export * from "./events";
export * from "./mixer";
export * from "./project";
export * from "./roundware";
export * from "./speaker";
export * from "./track-states";
export * from "./user";
export * from "./participant";
