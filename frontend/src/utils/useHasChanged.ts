import { useState } from "react";

/** Whether `value` has been anything else since the component mounted. */
export function useHasChanged(value: string): boolean {
  const [firstValue] = useState(value);
  const [hasChanged, setHasChanged] = useState(false);
  if (!hasChanged && value !== firstValue) setHasChanged(true);
  return hasChanged || value !== firstValue;
}
