// Calendar days are the device's local date as YYYY-MM-DD, never the UTC date:
// late in the evening or early in the morning the two differ.
export function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export const todayIso = () => isoDate(new Date())
