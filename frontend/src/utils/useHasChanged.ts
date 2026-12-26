import { useState } from "react";

export function useHasChanged(value: string): boolean {
  const [firstValue] = useState(value);
  const [hasChanged, setHasChanged] = useState(false);
  if (!hasChanged && value !== firstValue) setHasChanged(true);
  return hasChanged || value !== firstValue;
}
