import { cloneDeep } from "lodash";
import {
  sortByLikes,
  sortByProjectDefault,
  sortByWeight,
  sortRandomly,
} from "../../src/sortMethods";
import { IAssetData } from "../../src/types/asset";
import { getRandomAssetData } from "../__mocks__/assetData";
describe("sortMethods", () => {
  test("sortRandomly should return a random array", () => {
    const assets = getRandomAssetData(10);
    const testAssets = cloneDeep(assets);
    sortRandomly(assets);
    expect(testAssets.map((t) => t.id)).not.toEqual(assets.map((t) => t.id));
    expect(testAssets).toEqual(expect.arrayContaining(assets));
  });

  test(`sortByWeight should sort by weight`, () => {
    const testAssets = [{ weight: 3 }, { weight: 2 }, { weight: 1 }];
    sortByWeight(testAssets as IAssetData[]);
    expect(testAssets).toEqual([{ weight: 1 }, { weight: 2 }, { weight: 3 }]);
  });

  test(`should shift undefined weights to end`, () => {
    const testAssetsWithUndefinedWeight = [
      { weight: 3 },
      { weight: undefined },
      { weight: 1 },
      { weight: undefined },
    ];
    sortByWeight(testAssetsWithUndefinedWeight as IAssetData[]);
    expect(testAssetsWithUndefinedWeight).toEqual([
      { weight: 1 },
      { weight: 3 },
      { weight: undefined },
      { weight: undefined },
    ]);
  });

  test(`sortByLikes should sort by likes, fewest first (src/repeatModeAndLikes.test.ts has more)`, () => {
    const testAssets = [{ likes: 3 }, { likes: 1 }, { likes: 2 }];
    sortByLikes(testAssets as IAssetData[]);
    expect(testAssets).toEqual([{ likes: 1 }, { likes: 2 }, { likes: 3 }]);
  });

  test(`should return appropriate sort function from given ordering`, () => {
    expect(sortByProjectDefault("by_weight")).toBe(sortByWeight);
    expect(sortByProjectDefault("by_like")).toBe(sortByLikes);
    expect(sortByProjectDefault("by_likes")).toBe(sortByLikes);
    expect(sortByProjectDefault("random")).toBe(sortRandomly);
  });
});
