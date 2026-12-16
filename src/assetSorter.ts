import { sortByProjectDefault } from "./sortMethods";
import type { OrderingType } from "./types";
import { IAssetData } from "./types/asset";

function mapSortMethods(
  sortMethodNames: (OrderingType | string)[]
): ((assetData: IAssetData[]) => unknown)[] {
  return sortMethodNames.map((name) =>
    sortByProjectDefault(name as OrderingType)
  );
}

export class AssetSorter {
  sortMethods: ((assetsArray: IAssetData[]) => void)[];
  constructor({
    sortMethods,
    ordering = "random",
  }: {
    sortMethods?: (OrderingType | string)[];
    ordering?: OrderingType;
  }) {
    if (!sortMethods?.length) {
      this.sortMethods = [sortByProjectDefault(ordering)];
    } else {
      this.sortMethods = mapSortMethods(sortMethods);
    }
  }

  sort(assets: IAssetData[]): void {
    this.sortMethods.forEach((sortMethod) => sortMethod(assets));
  }
}
