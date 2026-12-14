import type { InventoryLot } from "../../types";
import { MAX_PRICE_DECIMALS } from "../../utils/recordEditor";

export type InventoryBin = {
  /** The lowest price in the bin. */
  low: number;
  /** The price where the next bin starts; equal to `low` when every share has one price. */
  high: number;
  shares: number;
};

// A nice step is 1, 2 or 5 times a power of ten, so the bin edges read as round prices.
const NICE_STEP_FACTORS = [1, 2, 5, 10];

// Prices are binned as whole units of their smallest decimal (REC-R1), so a price on a
// bin's edge cannot fall into the bin below through a floating-point remainder.
const PRICE_UNITS_PER_DOLLAR = 10 ** MAX_PRICE_DECIMALS;

/**
 * Groups the shares of `lots` into bins of equal price range (STOCK-R7). Each bin
 * starts at a multiple of the step and holds the prices from its start up to, but not
 * including, the next bin's start, so the first and the last bin always hold shares.
 */
export function makeInventoryBins(lots: InventoryLot[]): InventoryBin[] {
  if (lots.length === 0) return [];
  const prices = lots.map((lot) => lot.price);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  if (minPrice === maxPrice) {
    const shares = lots.reduce((sum, lot) => sum + lot.quantity, 0);
    return [{ low: minPrice, high: maxPrice, shares }];
  }

  const totalShares = lots.reduce((sum, lot) => sum + lot.quantity, 0);
  const stepUnits = getNiceStepUnits(
    (toPriceUnits(maxPrice) - toPriceUnits(minPrice)) / getSturgesBinCount(totalShares),
  );
  const getIndex = (price: number) => Math.floor(toPriceUnits(price) / stepUnits);
  const getEdge = (index: number) => (index * stepUnits) / PRICE_UNITS_PER_DOLLAR;
  const firstIndex = getIndex(minPrice);
  const bins = Array.from({ length: getIndex(maxPrice) - firstIndex + 1 }, (_, i) => ({
    low: getEdge(firstIndex + i),
    high: getEdge(firstIndex + i + 1),
    shares: 0,
  }));
  for (const lot of lots) bins[getIndex(lot.price) - firstIndex].shares += lot.quantity;
  return bins;
}

function toPriceUnits(price: number): number {
  return Math.round(price * PRICE_UNITS_PER_DOLLAR);
}

// Sturges' rule counts every share as one sample, as a histogram of the shares would.
function getSturgesBinCount(sampleCount: number): number {
  return Math.ceil(Math.log2(sampleCount)) + 1;
}

// At least one unit: a bin narrower than the smallest price step could hold no price.
function getNiceStepUnits(roughStepUnits: number): number {
  const exponent = Math.max(0, Math.floor(Math.log10(roughStepUnits)));
  const factor = NICE_STEP_FACTORS.find(
    (candidate) => candidate * 10 ** exponent >= roughStepUnits,
  ) as number;
  return factor * 10 ** exponent;
}
