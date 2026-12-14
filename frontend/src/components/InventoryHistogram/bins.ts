import type { InventoryLot } from "../../types";

export type InventoryBin = {
  /** The lowest price in the bin. */
  low: number;
  /** The price where the next bin starts; equal to `low` when every share has one price. */
  high: number;
  shares: number;
};

// A nice step is 1, 2 or 5 times a power of ten, so the bin edges read as round prices.
const NICE_STEP_FACTORS = [1, 2, 5, 10];

// Drops a floating-point remainder, which is far below 1e-6, but keeps a real fraction
// of a step: prices move by at least 0.01, so that fraction is at least 0.01 / step,
// which is more than 1e-6 while the step is under 10,000.
const QUOTIENT_DECIMALS = 6;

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
  const { step, decimals } = getNiceStep(
    (maxPrice - minPrice) / getSturgesBinCount(totalShares),
  );
  // Rounding the quotients keeps a price on a bin's edge, such as 0.3 with a step of
  // 0.1, from falling into the bin below through a floating-point remainder.
  const getIndex = (price: number) =>
    Math.floor(Number((price / step).toFixed(QUOTIENT_DECIMALS)));
  const firstIndex = getIndex(minPrice);
  const bins = Array.from({ length: getIndex(maxPrice) - firstIndex + 1 }, (_, i) => ({
    low: Number(((firstIndex + i) * step).toFixed(decimals)),
    high: Number(((firstIndex + i + 1) * step).toFixed(decimals)),
    shares: 0,
  }));
  for (const lot of lots) bins[getIndex(lot.price) - firstIndex].shares += lot.quantity;
  return bins;
}

// Sturges' rule counts every share as one sample, as a histogram of the shares would.
function getSturgesBinCount(sampleCount: number): number {
  return Math.ceil(Math.log2(sampleCount)) + 1;
}

function getNiceStep(roughStep: number): { step: number; decimals: number } {
  const exponent = Math.floor(Math.log10(roughStep));
  const factor = NICE_STEP_FACTORS.find(
    (candidate) => candidate * 10 ** exponent >= roughStep,
  ) as number;
  const decimals = Math.max(0, -(factor === 10 ? exponent + 1 : exponent));
  return { step: Number((factor * 10 ** exponent).toFixed(decimals)), decimals };
}
