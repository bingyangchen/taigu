import { fetchAllFavorites } from "../redux/slices/MemoSlice";
import type { AppStore } from "../redux/store";

export function setLoadedFavorites(store: AppStore, sids: string[]): void {
  store.dispatch(fetchAllFavorites.pending("favorites"));
  store.dispatch(fetchAllFavorites.fulfilled(sids, "favorites"));
}
