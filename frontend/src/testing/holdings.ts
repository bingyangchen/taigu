import type { InventoryLot } from "../types";

/**
 * The inventory and the share counts of holdings, each given as its lots of
 * [shares, price], as `makeAccountLedger` gives them.
 */
export function makeHoldings(sidToLots: {
  [sid: string]: [quantity: number, price: number][];
}): {
  sidInventoryMap: { [sid: string]: InventoryLot[] };
  sidSharesMap: { [sid: string]: number };
} {
  const sidInventoryMap: { [sid: string]: InventoryLot[] } = {};
  const sidSharesMap: { [sid: string]: number } = {};
  for (const [sid, lots] of Object.entries(sidToLots)) {
    sidInventoryMap[sid] = lots.map(([quantity, price]) => ({ quantity, price }));
    sidSharesMap[sid] = lots.reduce((sum, [quantity]) => sum + quantity, 0);
  }
  return { sidInventoryMap, sidSharesMap };
}
