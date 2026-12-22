export class ChunkLoadError extends Error {
  code = 'chunk_load';

  constructor(message = 'Lazy oldalrész default export nélkül töltődött be') {
    super(message);
    this.name = 'ChunkLoadError';
  }
}

export function isChunkLoadError(error: unknown): boolean {
  const record = error && typeof error === 'object'
    ? error as { name?: unknown; message?: unknown; code?: unknown }
    : null;
  const message = error instanceof Error
    ? `${error.name} ${error.message} ${(error as Error & { code?: unknown }).code ?? ''}`
    : record
      ? `${record.name ?? ''} ${record.message ?? ''} ${record.code ?? ''}`
      : String(error ?? '');
  return /ChunkLoadError|chunk_load|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk .* failed|Failed to load module script|is not a valid JavaScript MIME type|MIME type of 'text\/html'|Unable to preload CSS|Loading CSS chunk|Cannot read properties of undefined \(reading ['"]default['"]\)|Cannot read property ['"]default['"] of undefined|undefined is not an object \(evaluating ['"][^'"]*\.default['"]\)|_result\.default|Lazy .*default export/i.test(message);
}

/**
 * Deploy közben régi HTML/chunk keveredhet újjal. Ilyenkor a dinamikus
 * import néha nem dob, hanem undefined modult vagy default nélküli
 * namespace-t ad vissza; React ezután „reading 'default'” hibával
 * omlik össze. Ezt még a lazy loaderben chunk-hibává alakítjuk, így
 * retry, cache-bust frissítés és admin chunk_load ok jár hozzá.
 */
export function assertLazyModule<T>(moduleValue: T): T {
  const candidate = moduleValue as { default?: unknown } | null | undefined;
  const component = candidate?.default;
  if (!candidate || (typeof component !== 'function' && typeof component !== 'object')) {
    throw new ChunkLoadError();
  }
  return moduleValue;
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

export async function importComponentWithRetry<T>(
  load: () => Promise<T>,
  attempts = 3,
  onFinalChunkError?: () => void,
): Promise<T> {
  return importWithRetry(async () => assertLazyModule(await load()), attempts, onFinalChunkError);
}
