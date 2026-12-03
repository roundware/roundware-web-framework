import { ApiClient } from "./api-client";
import { Asset } from "./asset";
import { ASSET_PRIORITIES } from "./assetFilters";
import { AssetPool } from "./assetPool";
import { Audiotrack } from "./audiotrack";
import { noAssetData } from "./constants/warning";
import { AssetBundle } from "./bundle";
import {
  InvalidArgumentError,
  MissingArgumentError,
  RoundwareConnectionError,
  RoundwareFrameworkError,
} from "./errors/app.errors";
import { RoundwareEvents } from "./events";
import { GeoPosition } from "./geo-position";
import { GeoListenMode, Mixer } from "./mixer";
import { Participant } from "./participant";
import { Project } from "./project";
import { Session } from "./session";
import { logger } from "./shims";
import { Speaker } from "./speaker";
import { isGlobalSpeaker } from "./speaker/speaker_utils";
import { TimedAsset } from "./timed_asset";

import {
  Coordinates,
  GeoListenModeType,
  IAudioData,
  IMixParams,
  ITimedAssetData,
  IUiConfig,
} from "./types";
import { IAssetData, IAssetFilters } from "./types/asset";
import { IAudioTrackData } from "./types/audioTrack";
import { IOptions, IRoundwareConstructorOptions } from "./types/roundware";
import { ISpeakerData, ISpeakerFilters } from "./types/speaker";
import { User } from "./user";

export * from "./assetFilters";
export { GeoListenMode, Roundware };

import bbox from "@turf/bbox";
import pointToPolygonDistance from "@turf/point-to-polygon-distance";
import type { Feature, Point } from "geojson";
import buffer from "@turf/buffer";
import { featureCollection, multiPolygon } from "@turf/helpers";
import { ListenHistory } from "./listenHistory";
import { getPlatform, setPlatform } from "./platform";

const updatedAt = (a: IAssetData): string | Date | undefined => a.updated_at ?? a.updated;

/** Merge a refresh into the known assets: a fresh copy replaces the old one
 *  with the same id (a moving asset's new position, an edit), in place; new
 *  ones are added at the end. ``changed`` is false when nothing differs, so
 *  an unchanged refresh doesn't re-render anything. */
export function mergeAssetsById(
  existing: IAssetData[],
  fetched: IAssetData[]
): { merged: IAssetData[]; changed: boolean } {
  const fresh = new Map(fetched.map((a) => [a.id, a]));
  let changed = false;
  const merged = existing.map((old) => {
    const f = fresh.get(old.id);
    if (!f) return old;
    fresh.delete(old.id);
    if (String(updatedAt(f)) !== String(updatedAt(old))) changed = true;
    return f;
  });
  if (fresh.size) changed = true;
  return { merged: merged.concat([...fresh.values()]), changed };
}

/** The newest ``updated_at`` among these assets, less a few seconds, by the
 *  server's clock; undefined when none has one. */
export function latestUpdate(assets: IAssetData[], marginMs = 5000): Date | undefined {
  let newest = -Infinity;
  for (const a of assets) {
    const t = new Date(updatedAt(a) as string).getTime();
    if (Number.isFinite(t) && t > newest) newest = t;
  }
  return Number.isFinite(newest) ? new Date(newest - marginMs) : undefined;
}

/** This class is the primary integration point between Roundware's server and your application

   @example
   var roundwareServerUrl = "http://localhost:8888/api/3";
   var roundwareProjectId = 1;

   var roundware = new Roundware(window,{
     serverUrl: roundwareServerUrl,
     projectId: roundwareProjectId
   });

   function ready() {
     console.info("Connected to Roundware Server. Ready to play.");
     // this is a good place to initialize audio player controls, etc.
   }

   // Generally we throw user-friendly messages and log a more technical message
   function handleError(userErrMsg) {
     console.error("Roundware Error: " + userErrMsg);
   }

  roundware.connect().
    then(ready).
    catch(handleError);

  function startListening(streamURL) {
    console.info("Loading " + streamURL);
    // good place to connect your audio player to the audio stream
  }

  roundware.play(startListening).catch(handleError);
**/

class Roundware {
  private _serverUrl: string;
  private _projectId: number;
  private _speakerFilters: ISpeakerFilters = {};
  private _assetFilters: IAssetFilters;
  listenerLocation: Coordinates;
  private _initialOptions: IOptions;
  private _assetUpdateInterval: number;
  apiClient: ApiClient;

  participant: Participant;
  /** @deprecated Use `participant` instead. Kept for backwards compatibility. */
  user: User;
  geoPosition: GeoPosition;
  private _session: Session;
  project: Project;
  private _speaker: Speaker;
  private _asset: Asset;
  private _timed_asset: TimedAsset;
  private _audiotrack: Audiotrack;
  mixer: Mixer;
  private _onUpdateLocation: CallableFunction = () => {};
  private _onUpdateAssets: CallableFunction = () => {};
  assetData: IAssetData[] | null = null;
  private _onPlayAssets: CallableFunction = () => {};
  private _sessionId: number | undefined;
  uiConfig: IUiConfig = {};
  private _speakerData: ISpeakerData[] = [];
  private _audioTracksData: IAudioTrackData[] | null = null;
  private _lastAssetUpdate: Date | undefined;
  private _lastFullAssetRefresh = 0;
  /** How often a refresh asks for every asset rather than only the changed
   *  ones, so that assets hidden or deleted on the server leave the map and
   *  the mix (an incremental refresh cannot see them go). */
  fullAssetRefreshMs = 10 * 60 * 1000;
  timedAssetData: ITimedAssetData[] | null = null;
  private _assetDataTimer: NodeJS.Timeout | undefined;
  listenHistory: ListenHistory;
  events?: RoundwareEvents;
  /** Initialize a new Roundware instance
   * @param {Object} windowScope - representing the context in which we are executing - provides references to window.navigator, window.console, etc.
   * @param {Object} options - Collection of parameters for configuring this Roundware instance
   * @param {String} options.serverUrl - identifies the Roundware server
   * @param {Number} options.projectId - identifies the Roundware project to connect
   * @param {number} options.geoListenMode - whether or not to attempt to initialize geolocation-based listening
   * @throws Will throw an error if serveUrl or projectId are missing
    TODO need to provide a more modern/ES6-aware architecture here vs burdening the constructor with all of these details **/

  constructor(options: IRoundwareConstructorOptions) {
    if (typeof options !== "object")
      throw new MissingArgumentError(
        `options`,
        `instantiating Roundware`,
        `IRoundwareConstructorOptions`
      );

    // Before anything else: the mixer's audio engine is made below.
    if (options?.platform) setPlatform(options.platform);

    const {
      serverUrl,
      projectId,
      speakerFilters,
      assetFilters,
      listenerLocation,
      user,
      geoPosition,
      session,
      project,
      speaker,
      asset,
      timedAsset,
      audiotrack,
      assetUpdateInterval,
    } = options;

    if (typeof serverUrl !== "string") {
      throw new InvalidArgumentError(
        `options.serverUrl`,
        `string`,
        `instantiating Roundware`
      );
    }

    if (typeof projectId !== "number") {
      throw new InvalidArgumentError(
        `options.serverUrl`,
        `string`,
        `instantiating Roundware`
      );
    }

    this._serverUrl = serverUrl;
    this._projectId = projectId;
    if (speakerFilters) this._speakerFilters = speakerFilters;
    this._assetFilters = assetFilters;
    if (
      typeof listenerLocation.longitude !== "number" &&
      typeof listenerLocation.latitude !== "number"
    )
      throw new InvalidArgumentError(
        `options.listenerLocation`,
        `Coordinates`,
        `instantiating Roundware`
      );
    this.listenerLocation = listenerLocation;
    this._initialOptions = options;
    // By default, update the asset pool every 5 minutes.
    this._assetUpdateInterval = assetUpdateInterval || 300000;

    this.apiClient = new ApiClient(this._serverUrl);
    this.apiClient.language = options.language;
    this.apiClient.site = options.site;

    const newOptions: Required<IOptions> = options as Required<IOptions>;
    newOptions.apiClient = this.apiClient;

    let navigator = getPlatform().navigator;

    // Participant replaces User for v3 API
    this.participant = new Participant({
      apiClient: newOptions.apiClient,
      clientType: newOptions.clientType,
      deviceId: newOptions.deviceId,
    });

    // Keep backwards-compatible user reference
    this.user =
      user ||
      new User({
        apiClient: newOptions.apiClient,
        clientType: newOptions.clientType,
        deviceId: newOptions.deviceId,
      });

    this.geoPosition =
      geoPosition ||
      new GeoPosition(navigator, {
        geoListenMode: newOptions.geoListenMode,
        defaultCoords: listenerLocation,
        geoSmoothingEnabled: newOptions.geoSmoothingEnabled,
        geoSmoothingAlpha: newOptions.geoSmoothingAlpha,
        geoSmoothingMinAccuracyMeters: newOptions.geoSmoothingMinAccuracyMeters,
        geoSmoothingMinEmitDeltaMeters:
          newOptions.geoSmoothingMinEmitDeltaMeters,
        geoSmoothingResetJumpMeters: newOptions.geoSmoothingResetJumpMeters,
        geoUpdateThrottleMs: newOptions.geoUpdateThrottleMs,
      });
    this._session =
      session ||
      new Session(navigator, this._projectId, this.geoPosition.isEnabled, {
        apiClient: this.apiClient,
      });

    this.project = project || new Project(this._projectId, newOptions);
    this._speaker = speaker || new Speaker(this._projectId, newOptions);
    this._asset = asset || new Asset(this._projectId, newOptions);
    if (!this._asset)
      throw new RoundwareFrameworkError(
        "Failed to connect to assets! Please try again."
      );
    this._timed_asset =
      timedAsset || new TimedAsset(this._projectId, newOptions);
    this._audiotrack =
      audiotrack || new Audiotrack(this._projectId, newOptions);
    this.uiConfig = {};

    const mixParams: IMixParams = {
      ...this.mixParams,
      ...this._initialOptions,
    };
    this.mixer = new Mixer({
      client: this,

      listenerLocation: this.listenerLocation,
      mixParams,
    });
    this.listenHistory = new ListenHistory(this._projectId);
  }

  updateLocation(listenerLocation: Coordinates): void {
    // when location is different log event
    if (
      this.listenerLocation.latitude != listenerLocation.latitude ||
      this.listenerLocation.longitude != listenerLocation.longitude
    ) {
      this.events?.logEvent(`location_update`, listenerLocation);
    }

    this.listenerLocation = listenerLocation;

    this.mixer.updateParams({ listenerLocation });

    if (this._onUpdateLocation) this._onUpdateLocation(listenerLocation);
  }

  set onUpdateLocation(callback: (lastCoords: Coordinates) => any) {
    this._onUpdateLocation = callback;

    const lastCoords = this.geoPosition.getLastCoords();
    callback(lastCoords);
  }

  set onUpdateAssets(callback: (assets?: IAssetData[]) => any) {
    this._onUpdateAssets = callback;

    if (this.assetData) {
      callback(this.assets());
    }
  }

  set onPlayAssets(callback: (currentlyPlaylingAssets?: IAssetData[]) => any) {
    this._onPlayAssets = callback;
    callback(this.currentlyPlayingAssets);
  }

  triggerOnPlayAssets() {
    if (typeof this._onPlayAssets == "function") {
      this._onPlayAssets(this.currentlyPlayingAssets);
    }
  }

  get currentlyPlayingAssets(): IAssetData[] | undefined {
    if (!this.mixer.playlist) {
      return [];
    }
    return this.mixer.playlist.currentlyPlayingAssets;
  }

  enableGeolocation(mode: GeoListenModeType): void {
    if (mode === GeoListenMode.AUTOMATIC) {
      this.geoPosition.enable();
    } else {
      this.geoPosition.disable();
    }
    this.mixer.updateParams({ geoListenMode: mode });
  }

  disableGeolocation(): void {
    this.geoPosition.disable();
    this.mixer.updateParams({ geoListenMode: GeoListenMode.DISABLED });
  }

  /** Connected without a session (connect({ withoutSession })): only the
   *  project and its questions, for recording only — an embedded recorder.
   *  No participant, session, location watch, speakers, audio tracks or
   *  asset pool until ensureSession(). */
  private _withoutSession = false;

  /** Initiate a connection to Roundware
   *
   *  `withoutSession`: fetch only what recording needs — the project and its
   *  questions — and write nothing to the server. An embedded recorder on a
   *  busy page would otherwise create a participant and a session for every
   *  visitor who loads it. Call ensureSession() before submitting.
   *  @return {Promise} - Can be resolved in order to get the audio stream URL, or rejected to get an error message; see example above **/
  async connect(options: { withoutSession?: boolean } = {}): Promise<{ uiConfig: IUiConfig }> {
    if (options.withoutSession) {
      this._withoutSession = true;
      const [, uiConfig] = await Promise.all([
        this.project.connect(),
        this.project.fetchUIConfig(),
      ]);
      this.uiConfig = uiConfig;
      return { uiConfig };
    }
    try {
      // want to start this process as soon as possible, as it can take a few seconds
      this.geoPosition.connect((newLocation: Coordinates) =>
        this.updateLocation(newLocation)
      );

      logger.info(`Initializing Roundware for project ID ${this._projectId}`);

      // v3 flow: participant.connect() → session.connect() → parallel fetches
      await this.participant.connect(this._projectId);

      // Link participant to the session
      this._session.participantId = this.participant.id;

      const sessionId = await this._session.connect();

      this._sessionId = sessionId;

      this.events = new RoundwareEvents(this._sessionId, this.apiClient, () => this.listenerLocation);

      this.events.logEvent(`start_session`);

      const promises: [
        Promise<number | undefined>,
        Promise<IUiConfig>,
        Promise<ISpeakerData[]>,
        Promise<IAudioTrackData[]>
      ] = [
        this.project.connect(sessionId),
        this.project
          .fetchUIConfig(sessionId)
          .then((uiConfig) => (this.uiConfig = uiConfig)),
        this._speaker
          .connect(this._speakerFilters)
          .then((speakerData) => (this._speakerData = speakerData)),
        this._audiotrack
          .connect()
          .then((audioTracksData) => (this._audioTracksData = audioTracksData)),
      ];

      await Promise.all(promises);
      console.info("Roundware connected");
      return { uiConfig: this.uiConfig };
    } catch {
      throw new RoundwareConnectionError();
    }
  }

  get mixParams() {
    return (this.project || {}).mixParams;
  }

  /// Requests list of assets from the server given some filters.
  async getAssets(options?: IAssetFilters): Promise<IAssetData[]> {
    // If the caller just wants all assets, pass back the preloaded list.
    if (!options && this.assetData) {
      return this.assetData;
    } else {
      return await this.apiClient.get<IAssetData[]>(`/assets/`, {
        project_id: this._projectId,
        // Override default filters with unknown passed in options.
        ...this._assetFilters,
        ...(options || {}),
      });
    }
  }

  get assetPool(): AssetPool | undefined {
    return this.mixer.assetPool;
  }

  /// Returns a reduced asset list by filtering the overall pool.
  /// Example: `getAssetsFromPool(allAssetFilter([distanceRangesFilter(), anyTagsFilter()]))`
  async getAssetsFromPool(
    assetFilter: (asset: IAssetData, mixParams: IMixParams) => boolean,
    extraParams: IMixParams = {}
  ): Promise<IAssetData[]> {
    const pool = await this.loadAssetPool();
    const mixParams = { ...this.mixParams, ...extraParams };

    return pool.filter(
      (a) => assetFilter(a, mixParams) != ASSET_PRIORITIES.DISCARD
    );
  }

  /** The session, created now if connect() went without one: the
   *  participant, the session and its start event — on the first submit,
   *  not when the page loads. Returns the session id. */
  async ensureSession(): Promise<number> {
    if (this._sessionId) return this._sessionId;
    await this.participant.connect(this._projectId);
    this._session.participantId = this.participant.id;
    this._sessionId = await this._session.connect();
    this.events = new RoundwareEvents(this._sessionId, this.apiClient, () => this.listenerLocation);
    this.events.logEvent(`start_session`);
    return this._sessionId;
  }

  async updateAssetPool(): Promise<void> {
    // Recording only (connect withoutSession): no pool to keep.
    if (this._withoutSession) return;
    let filters = this._assetFilters;
    const full = Date.now() - this._lastFullAssetRefresh >= this.fullAssetRefreshMs;
    const since = full ? undefined : this._lastAssetUpdate;
    if (since) {
      // Assets created *or changed* since the last refresh: moving assets
      // change position as they travel (server docs/030). A server without
      // the filter returns everything, which the merge below also handles.
      filters = { ...filters, updated__gte: since.toISOString() };
    }

    const fetched = await this._asset.connect(filters);
    let existing = this.assetData ?? [];
    let removed = false;
    if (full) {
      // Everything the server lists now: anything else has gone.
      this._lastFullAssetRefresh = Date.now();
      const ids = new Set(fetched.map((a) => a.id));
      const kept = existing.filter((a) => ids.has(a.id));
      removed = kept.length < existing.length;
      existing = kept;
    }
    const { merged, changed: updated } = mergeAssetsById(existing, fetched);
    const changed = updated || removed;
    if (changed || !this.assetData) {
      this.assetData = merged;
      if (typeof this._onUpdateAssets == "function") {
        this._onUpdateAssets(this.assetData);
      }
    }

    // also fetch timedAssetData if not available
    if (!Array.isArray(this.timedAssetData)) {
      this.timedAssetData = await this._timed_asset.connect({});
    }

    // Next time, ask from the newest change seen, by the server's clock (a
    // listener's device clock can be minutes off), less a few seconds for
    // changes saved while this refresh was being answered.
    this._lastAssetUpdate = latestUpdate(this.assetData ?? []) ?? this._lastAssetUpdate ?? new Date();

    // Update the mixer's asset pool, if any.
    const pool = this.assetPool;
    if (pool && Array.isArray(this.timedAssetData)) {
      if (removed) pool.retainOnly((this.assetData ?? []).map((a) => a.id));
      pool.updateAssets(this.assetData, this.timedAssetData);
    }

    Promise.resolve();
  }

  async loadAssetPool(): Promise<IAssetData[]> {
    // fetch timedAssetData before updating assetPool
    if (!Array.isArray(this.timedAssetData)) {
      this.timedAssetData = await this._timed_asset.connect({});
    }

    // Options passed here should only need to go into the assets/ call.
    if (!this.assetData) {
      await this.updateAssetPool();
      // Setup periodic retrieval of newly uploaded assets.
      this._assetDataTimer = setInterval(
        () => this.updateAssetPool(),
        this._assetUpdateInterval
      );
    }

    return this.assetData!; // it's alway going to be an array as we update assetPool
  }
  /**
   * Updates params with passed params, Builds playlist instance, loads assetPool
   * @param  {IMixParams} activationParams
   * @returns Mixer
   */
  async activateMixer(activationParams: IMixParams = {}): Promise<Mixer> {
    // Make sure the asset pool is loaded.
    await this.loadAssetPool();

    const allMixParams = {
      ...this._initialOptions,
      ...this.mixParams,
      // Where the listener is now, not where the options started them.
      listenerLocation: this.listenerLocation,
      ...activationParams,
      sessionId: this._sessionId,
    };

    this.mixer.initContext();
    this.mixer.updateParams(allMixParams);

    return this.mixer;
  }

  /** Create or resume the audio stream
   * @see Mixer.toogle **/
  play(firstPlayCallback: (value: Coordinates) => any = () => {}) {
    console.log("Playing...");
    return this.geoPosition.waitForInitialGeolocation().then(firstPlayCallback);
  }

  /** Tell Roundware server to pause the audio stream. You should always call this when the local audio player has been paused.
   * @see Mixer.playlist.pause **/
  pause() {
    if (this.mixer.playlist) {
      this.mixer.playlist.pause();
    }
  }

  /** Tell Roundware server to kill the audio stream.
   * @see Stream.kill **/
  kill() {}

  /** Replay the asset that most recently started, whole, on its track
   *  (Playlist.replay). */
  replay() {
    this.mixer?.playlist?.replay();
  }

  /** Skip: each track fades out what it plays and starts its next asset
   *  (Playlist.skip). Speakers carry on. */
  skip() {
    this.mixer?.playlist?.skip();
  }

  /** Update the Roundware stream with new tag IDs
   * @param {string} tagIdStr - comma-separated list of tag IDs to send to the streams API **/
  tags() {}

  /** Update the Roundware stream with new tag IDs and or geo-position
   * @param {object} data - containing keys latitude, longitude and tagIds **/
  update(data: {
    latitude: number;
    longitude: number;
    tagIds: string[] | number[];
  }) {
    if (this.mixer.playlist) {
      this.mixer.playlist.updateParams(data);
    }
    // Object.keys(data).map(e => console.log(`key=${e}  value=${data[e]}`));
  }

  speakers(): ISpeakerData[] {
    return this._speakerData || [];
  }

  /**
   * Fetches the project's speakers again and brings the listening up to date
   * without stopping it: new speakers (a looping participant's layer just
   * submitted, or other people's) join the mix in sync with their root
   * speaker, and edited ones (a shape, volumes, whether they play
   * everywhere) take their new data in place.
   *
   * With `ids`, fetches just those speakers (e.g. one just created and the
   * parents whose shapes it changed), and counts each one already known as
   * updated. Without, fetches all of them with the speaker filters given at
   * construction, and counts as updated those whose shape, volumes or
   * reach changed. Speakers that stopped being returned stay as they are.
   *
   * `speakers()` returns the same array as before, changed in place.
   */
  async refreshSpeakers(
    ids?: number[]
  ): Promise<{ added: ISpeakerData[]; updated: ISpeakerData[] }> {
    const current = this._speakerData;
    const known = new Map(current.map((s) => [s.id, s]));
    let fetched: ISpeakerData[];
    if (ids?.length) {
      const results = await Promise.all(
        ids.map((id) =>
          this.apiClient
            .get<ISpeakerData>(`/speakers/${id}/`, { project_id: this._projectId })
            .catch((e) => {
              console.error(`Roundware: fetching speaker ${id} failed`, e);
              return null;
            })
        )
      );
      fetched = results.filter((s): s is ISpeakerData => !!s?.id);
    } else {
      fetched = (await this._speaker.connect(this._speakerFilters)).filter((s) => !!s?.id);
    }

    const changed = (a: ISpeakerData, b: ISpeakerData) =>
      (
        [
          "shape",
          "boundary",
          "attenuation_border",
          "attenuation_distance",
          "min_volume",
          "max_volume",
          "is_global",
        ] as const
      ).some((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));

    const added: ISpeakerData[] = [];
    const updated: ISpeakerData[] = [];
    for (const s of fetched) {
      const was = known.get(s.id);
      if (!was) added.push(s);
      else if (ids?.length || changed(was, s)) updated.push(s);
    }
    for (const s of updated) current[current.findIndex((c) => c.id === s.id)] = s;
    current.push(...added);

    this.mixer?.speakerEngine?.updateSpeakers(added, updated);
    return { added, updated };
  }

  /** Whether a speaker plays everywhere (server docs/027): then nowhere is
   *  out of range, and the map has no area to keep to. Every speaker counts:
   *  the server sends only those to use, the active ones, and on the test
   *  site of a project showing unreleased content the inactive ones too
   *  (server docs/021, 2026-12-03). */
  playsEverywhere(): boolean {
    return this.speakers().some((s) => isGlobalSpeaker(s));
  }

  /**
   * Whether a place is in the project's range — where recording is allowed
   * and nobody is out of range. One rule for the record button, the
   * out-of-range message and the server's hold on contributions (server
   * assets._in_range; docs/019):
   *
   * - inside an active speaker's shape, or within the project's out-of-range
   *   distance of one — leeway for jumpy GPS;
   * - anywhere, when an active speaker plays everywhere (docs/027);
   * - anywhere, when no active speaker has a shape: no range to be out of.
   *
   * A shape that can't be measured doesn't count, as one that isn't there.
   */
  isInRange(point?: Point | Feature<Point> | null): boolean {
    if (!point) return true;
    if (this.playsEverywhere()) return true;
    // Every speaker the server sent, as in playsEverywhere.
    const shaped = this.speakers().filter((s) => !isGlobalSpeaker(s) && !!s.shape);
    if (shaped.length === 0) return true;
    const leeway = Math.max(0, Number(this.project?.outOfRangeDistance) || 0);
    let measured = false;
    for (const speaker of shaped) {
      let meters: number;
      try {
        // Negative inside the shape.
        meters = pointToPolygonDistance(point, speaker.shape!, { units: "meters" });
      } catch {
        continue;
      }
      measured = true;
      if (meters <= leeway) return true;
    }
    return !measured;
  }

  /** Whether any speaker has an area of its own on the map: a shape, and
   *  not global. Without one, getMapBounds is just the project's location. */
  hasSpeakerArea(): boolean {
    return this.speakers().some((s) => !!s.shape && !isGlobalSpeaker(s));
  }

  assets(): IAssetData[] {
    if (!this.assetData) console.warn(noAssetData);
    return this.assetData || [];
  }

  timedAssets(): ITimedAssetData[] | [] {
    if (!this.timedAssetData) console.warn(noAssetData);
    return this.timedAssetData || [];
  }

  audiotracks(): IAudioTrackData[] {
    return this._audioTracksData || [];
  }

  /** Save a single asset as a new contribution.
   * @param {Object} audioData - the binary data from a recording to be saved as an asset
   * @param {string} fileName - name of the file
   * @return {promise} - the created asset
   * @see AssetBundle.upload */
  async saveAsset(audioData: IAudioData, fileName: string, data: object) {
    const bundle = await this.makeBundle();
    return bundle.upload(audioData, fileName, data);
  }

  /** Start a new contribution. The first `upload()` becomes its main asset;
   later uploads — a photo, some text — attach to it. Nothing is sent to the
   server until the first upload. */
  async makeBundle(): Promise<AssetBundle> {
    if (!this._sessionId) {
      throw new Error(
        "can't save assets without first connecting to the server"
      );
    }
    return new AssetBundle(this._sessionId, this.apiClient, this.geoPosition, this);
  }

  findTagDescription(tagId: number, tagType = "listen") {
    const tagGroups = this.uiConfig[tagType]!;
    for (const group of tagGroups) {
      for (const item of group.display_items) {
        if (item.tag_id == tagId) {
          return item.tag_display_text;
        }
      }
    }
    return undefined;
  }

  /** Submit a vote on an asset.
   * v3 uses top-level POST /votes/ instead of nested POST /assets/{id}/votes/
   */
  async vote(
    assetId: number,
    voteType: string,
    value?: unknown
  ): Promise<void> {
    return this.apiClient.post(`/votes/`, {
      session_id: this._sessionId,
      asset_id: assetId,
      type: voteType,
      value,
    });
  }

  /// @return Detailed information about a particular asset.
  async getAsset(id: number): Promise<IAssetData> {
    // Check for this asset in any already loaded asset pool.
    if (this.assetData) {
      for (const asset of this.assetData) {
        if (asset.id === id) {
          return asset;
        }
      }
    }
    // Otherwise, ask the server for the asset details.
    return this.apiClient.get<IAssetData>(`/assets/${id}/`, {
      session_id: this._sessionId,
    });
  }

  /**
   *
   * Calculates bounds for the map based on Speakers
   * @memberof Roundware
   */
  getMapBounds(): {
    southwest: Coordinates;
    northeast: Coordinates;
  } {
    // A global speaker has no area: it plays everywhere (docs/027).
    const speakersHavingShape = this.speakers().filter(
      (speaker) => !!speaker.shape && !isGlobalSpeaker(speaker)
    ) as (ISpeakerData & Required<Pick<ISpeakerData, `shape`>>)[];
    if (speakersHavingShape.length === 0) {
      const { latitude, longitude } = this.project?.location ?? { latitude: 0, longitude: 0 };
      return {
        southwest: { latitude, longitude },
        northeast: { latitude, longitude },
      };
    }
    // get polygons from all speakers
    const polygons = speakersHavingShape.map((s) =>
      multiPolygon(s.shape.coordinates)
    );
    let polygonCollection = featureCollection(polygons);

    // add buffer
    this.project.outOfRangeDistance &&
      (polygonCollection = buffer(
        polygonCollection,
        this.project.outOfRangeDistance,
        { units: "meters" }
      ));

    // order - [minX, minY, maxX, maxY]
    const [swLng, swLat, neLng, neLat] = bbox(polygonCollection);

    return {
      southwest: {
        latitude: swLat,
        longitude: swLng,
      },
      northeast: {
        latitude: neLat,
        longitude: neLng,
      },
    };
  }
}
