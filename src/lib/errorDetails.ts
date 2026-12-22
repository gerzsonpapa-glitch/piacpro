export interface ClientErrorDetails {
  name: string;
  message: string;
  code: string | null;
  stack: string | null;
}

function textValue(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/**
 * React ErrorBoundary, window error és promise rejection is kaphat
 * Error, DOMException vagy Supabase-szerű objektumot. A név, üzenet és
 * kód külön megőrzése nélkül adminban csak „Ismeretlen hiba” látszott.
 */
export function describeClientError(error: unknown): ClientErrorDetails {
  if (error instanceof Error) {
    const record = error as Error & { code?: unknown; status?: unknown };
    const code = textValue(record.code) || textValue(record.status) || null;
    return {
      name: error.name || 'Error',
      message: error.message?.trim() || error.name || 'Ismeretlen hiba',
      code,
      stack: error.stack?.trim() || null,
    };
  }

  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const name = textValue(record.name) || 'Error';
    const message = textValue(record.message) || textValue(record.error_description)
      || textValue(record.details) || textValue(record.hint) || name;
    const code = textValue(record.code) || textValue(record.status) || null;
    const stack = textValue(record.stack) || null;
    return { name, message, code, stack };
  }

  const message = textValue(error) || 'Ismeretlen hiba';
  return { name: 'Error', message, code: null, stack: null };
}

export function formatClientErrorDetail(
  details: ClientErrorDetails,
  componentStack?: string | null,
): string {
  return [
    `${details.name}: ${details.message}`,
    details.code ? `Hibakód: ${details.code}` : '',
    details.stack || '',
    componentStack?.trim() ? `Komponensverem:\n${componentStack.trim()}` : '',
  ].filter(Boolean).join('\n');
}
