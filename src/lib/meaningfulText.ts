export function meaningfulTextError(value: string, label = 'Leírás'): string {
  const text = value.trim();
  if (!text) return '';
  const words = text.split(/\s+/).filter((w) => /[a-záéíóöőúüű]/i.test(w));
  const letters = text.replace(/[^a-záéíóöőúüű]/gi, '');
  const vowels = (letters.match(/[aeiouáéíóöőúüű]/gi) || []).length;
  if (words.length < 3 || letters.length < 12) return `${label}: írj legalább három értelmes szót, hogy a vevők értsék.`;
  if (letters.length > 0 && vowels / letters.length < 0.18) return `${label}: ez értelmetlen szövegnek tűnik, írd le röviden, mit kínálsz.`;
  if (/(.)\1{5,}/.test(text) || /(asdf|qwer|zxcv|dsadas)/i.test(text.replace(/\s/g, ''))) return `${label}: ez értelmetlen szövegnek tűnik, írd le röviden, mit kínálsz.`;
  return '';
}
export function isMeaningfulText(value: string): boolean { return !meaningfulTextError(value); }
