// see https://github.com/loafofpiecrust/roundware-ios-framework-v2/blob/client-mixing/RWFramework/RWFramework/Playlist/SortMethod.swift

import type { OrderingType } from "./types";
import { IAssetData } from "./types/asset";

/**
 Sort assets destructively, in random order.
 @note This is tricky to get right, uses a Fisher-Yates (aka Knuth) Shuffle. I copied this right out of Stack Overflow.
 @see https://stackoverflow.com/a/2450976/308448
 @see http://sedition.com/perl/javascript-fy.html
 */
export function sortRandomly(assetsArray: IAssetData[]) {
  for (let i = assetsArray.length - 1; i > 0; i--) {
    const rand = Math.floor(Math.random() * (i + 1));
    [assetsArray[i], assetsArray[rand]] = [assetsArray[rand], assetsArray[i]];
  }
}

/**
 Sort assets destructively, in descending order of assigned weight.
 */

export function sortByWeight(assetsArray: IAssetData[]) {
  assetsArray
    .sort((assetA, assetB) => (assetA.weight || 0) - (assetB.weight || 0))
    // sort undefined weights to the end
    .sort(
      (assetA, assetB) =>
        (assetA.weight == undefined ? 1 : 0) -
        (assetB.weight == undefined ? 1 : 0)
    );
}

/**
 Sort assets destructively by their number of likes, fewest first, as
 sortByWeight does by weight: the pool takes its next asset from the end
 (AssetPool.nextForTrack), so the most liked play first. Assets with the
 same number of likes are shuffled among themselves, so they don't always
 play in one order. No likes from the server counts as 0.
 */
export function sortByLikes(assetsArray: IAssetData[]) {
  sortRandomly(assetsArray);
  assetsArray.sort((a, b) => (a.likes ?? 0) - (b.likes ?? 0)); // stable: ties stay shuffled
}

export function sortByProjectDefault(
  ordering: OrderingType
): (assetArray: IAssetData[]) => void {
  switch (ordering) {
    case "by_weight":
      return sortByWeight;
    case "by_like":
    case "by_likes":
      return sortByLikes;
    case "random":
    default:
      return sortRandomly;
  }
}

// swift code for 'sortByRanking':
//private var assetVotes: [Int: Int]? = nil

//func sortRanking(for asset: Asset, in playlist: Playlist) -> Double {
//if let votes = assetVotes?[asset.id] {
//return Double(-votes)
//} else {
//return 0.0
//}
//}

//func onRefreshAssets(in playlist: Playlist) -> Promise<Void> {
//let projectId = playlist.project.id
//return RWFramework.sharedInstance.apiGetVotesSummary(
//type: "like",
//projectId: projectId.description
//).then { data -> Void in
//let voteData = try JSON(data: data).array
//self.assetVotes = voteData?.reduce(into: [Int: Int]()) { acc, data in
//let assetId = data["asset_id"].int!
//let votes = data["asset_votes"].int!
//acc[assetId] = votes
//}
//}
//}
//}
