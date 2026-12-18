/** Start of the current day in IST, as epoch ms. */
export function istDayStart(d: Date): number {
  const IST = 5.5 * 3600000;
  const shifted = d.getTime() + IST;
  return shifted - (shifted % 86400000) - IST;
}
