// Server-side in-memory cache for Gutenberg full texts.
// Keeps the last N texts in memory to avoid repeated upstream fetches.

const textCache = new Map<number, string>();
const MAX_CACHED_TEXTS = 24;

export async function getOrLoadText(
  id: number,
  loader: () => Promise<string | null>
): Promise<string | null> {
  const cached = textCache.get(id);
  if (cached) return cached;

  const text = await loader();
  if (!text) return null;

  if (textCache.size >= MAX_CACHED_TEXTS) {
    const oldest = textCache.keys().next().value;
    if (oldest !== undefined) textCache.delete(oldest);
  }
  textCache.set(id, text);
  return text;
}