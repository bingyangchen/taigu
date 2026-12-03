/**
 * The year of a record's YYYY-MM-DD date. Going through `new Date()` would read the
 * date as UTC midnight and turn January 1 into the previous year west of UTC.
 */
export const getDealYear = (dealTime: string): string => dealTime.slice(0, 4);
