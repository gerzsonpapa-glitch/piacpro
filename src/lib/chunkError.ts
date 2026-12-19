export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
  return /ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk .* failed|Failed to load module script|is not a valid JavaScript MIME type|MIME type of 'text\/html'|Unable to preload CSS|Loading CSS chunk/i.test(message);
}

export async function importWithRetry<T>(load: () => Promise<T>, attempts = 3, onFinalChunkError?: () => void): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try { return await load(); } catch (error) {
      lastError = error;
      if (!isChunkLoadError(error) || attempt === attempts - 1) break;
      await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
    }
  }
  if (isChunkLoadError(lastError)) onFinalChunkError?.();
  throw lastError;
}
