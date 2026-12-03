import { IDecoratedAsset } from "../types/asset";
import { random } from "../utils";
import { TrackOptions } from "./TrackOptions";

export class AssetEnvelope {
  asset: IDecoratedAsset;
  assetId: number;
  minDuration: number;
  maxDuration: number;
  duration: number;
  start: number;
  fadeInDuration: number;
  fadeOutDuration: number;
  startFadingOutSecs: number;

  /**
   * @param whole The whole recording, start_time to end_time, rather than a
   *   random length between the track's min and max: an explicit replay.
   */
  constructor(trackOptions: TrackOptions, asset: IDecoratedAsset, { whole = false }: { whole?: boolean } = {}) {
    const {
      randomFadeInDuration,
      randomFadeOutDuration,
      fadeOutMultiplier,
      durationLowerBound,
      durationUpperBound,
    } = trackOptions;

    const {
      activeRegionLowerBound,
      activeRegionUpperBound,
      activeRegionLength,
    } = asset;

    this.asset = asset;
    this.assetId = asset.id;

    this.minDuration = Math.min(durationLowerBound, Number(activeRegionLength));
    this.maxDuration = Math.min(durationUpperBound, Number(activeRegionLength));
    this.duration = whole
      ? Number(activeRegionLength)
      : random(this.minDuration, this.maxDuration);

    const latestStart = Number(activeRegionUpperBound) - this.duration;
    this.start = random(activeRegionLowerBound, latestStart);
    this.fadeInDuration = Math.min(randomFadeInDuration, this.duration / 2);
    this.fadeOutDuration =
      Math.min(randomFadeOutDuration, this.duration / 2) *
      Number(fadeOutMultiplier);
    this.startFadingOutSecs =
      this.duration - this.fadeInDuration - this.fadeOutDuration;
  }

  toString() {
    const {
      asset: { id: assetId },
    } = this;
    return `AssetEnvelope #${assetId}`;
  }
}
