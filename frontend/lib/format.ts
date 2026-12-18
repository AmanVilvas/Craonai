// 75.5 -> "00:01:15.500". returns null when there is no time (images, untimed transcripts)
export function formatTimestamp(seconds: number | null | undefined): string | null {
  if (seconds == null) return null;
  const millis = Math.max(0, Math.round(seconds * 1000));
  const total = Math.floor(millis / 1000);
  const pad = (value: number, size = 2) => String(value).padStart(size, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}.${pad(millis % 1000, 3)}`;
}

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}
