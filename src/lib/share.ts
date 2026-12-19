/**
 * Egységes megosztás minden tartalomtípusra: hirdetés, állás,
 * álláskereső, termelő, termék, vállalkozás, aukció, közösségi poszt.
 * A megosztott szöveg mindig tartalmazza a PiacPro nevét, így a
 * megosztás egyben az oldalt is hirdeti.
 *
 * Előnézeti korlát (SPA): a Facebook/Messenger előnézetet a szerver
 * által adott index.html metaadatai adják, a kliensoldali useSEO csak
 * a böngészőben futó crawlereknél érvényesül. Tartalomspecifikus
 * előnézethez szerveroldali meta-injektálás kellene (pl. Vercel
 * edge function vagy előrenderelés) — ez külön kör.
 */

export interface ShareTarget {
  /** Abszolút vagy relatív útvonal, pl. /listing/<id>. */
  path: string;
  title: string;
  text?: string;
}

export function shareUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://piacpro.hu';
  return `${origin}${path.startsWith('/') ? '' : '/'}${path}`;
}

export function shareText(target: ShareTarget): string {
  const base = target.text?.trim() || target.title;
  return base.includes('PiacPro') ? base : `${base} – PiacPro, a magyarok piactere, reklám nélkül`;
}

export function facebookShareUrl(target: ShareTarget): string {
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl(target.path))}`;
}

export function messengerShareUrl(target: ShareTarget): string {
  // App id nélkül a Messenger webes megosztó a linket viszi át.
  return `https://www.facebook.com/dialog/send?link=${encodeURIComponent(shareUrl(target.path))}&redirect_uri=${encodeURIComponent(shareUrl(target.path))}`;
}

export function whatsappShareUrl(target: ShareTarget): string {
  return `https://wa.me/?text=${encodeURIComponent(`${shareText(target)}\n${shareUrl(target.path)}`)}`;
}

export async function copyShareLink(target: ShareTarget): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(shareUrl(target.path));
    return true;
  } catch {
    return false;
  }
}

/** Mobil natív megosztás; false, ha nem elérhető vagy megszakították. */
export async function nativeShare(target: ShareTarget): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  try {
    await navigator.share({
      title: target.title,
      text: shareText(target),
      url: shareUrl(target.path),
    });
    return true;
  } catch {
    return false;
  }
}

export function canNativeShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}
