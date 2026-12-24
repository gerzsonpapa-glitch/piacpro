/** Csak megjelenítési normalizálás: tárolt adatot sosem ír át. */
const GRAVE: Record<string,string> = {à:'á',è:'é',ì:'í',ò:'ó',ù:'ú',À:'Á',È:'É',Ì:'Í',Ò:'Ó',Ù:'Ú'};
export function repairHungarianAccents(value: string): string {
  return value.normalize('NFC').replace(/[àèìòùÀÈÌÒÙ]/g,(c)=>GRAVE[c]??c);
}
function titleToken(token:string):string{
  if(!token) return token;
  const letters=token.replace(/[^\p{L}]/gu,'');
  if(!letters) return token;
  const uniform=letters===letters.toLocaleLowerCase('hu-HU')||letters===letters.toLocaleUpperCase('hu-HU');
  if(!uniform) return token;
  return token.toLocaleLowerCase('hu-HU').replace(/^\p{L}/u,(c)=>c.toLocaleUpperCase('hu-HU'));
}
/** Személynév: „juhász katalin” -> „Juhász Katalin”, vegyes írásmód marad. */
export function formatPersonName(value?:string|null):string{
  if(!value) return '';
  return repairHungarianAccents(value).trim().replace(/\s+/g,' ')
    .split(' ').map((w)=>w.split('-').map(titleToken).join('-')).join(' ');
}
export function formatPlaceName(value?:string|null):string{return formatPersonName(value);}
export function formatBusinessName(value?:string|null):string{
  if(!value) return '';
  const repaired=repairHungarianAccents(value).trim().replace(/\s+/g,' ');
  // Csak egyértelmű személynév-szerű, csupa kisbetűs nevet nagybetűsítünk;
  // márkanevet (vegyes írásmód) nem alakítunk át.
  return repaired===repaired.toLocaleLowerCase('hu-HU')?formatPersonName(repaired):repaired;
}

/**
 * Szóközhibák javítása csak megjelenítéskor (jogi szöveg, profil):
 * dupla szóköz összevonása, írásjel előtti szóköz törlése, hiányzó
 * szóköz pótlása mondatvégi írásjel után. URL-t, e-mailt és
 * tizedesszámot nem bánt; tárolt adatot sosem ír át.
 */
export function normalizeDisplayText(value?: string | null): string {
  if (!value) return '';
  return repairHungarianAccents(value)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ +([.,;:!?%])/g, '$1')
    .replace(/([.!?])([A-ZÁÉÍÓÖŐÚÜŰ])/g, '$1 $2')
    .replace(/,(?=[A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű])/g, ', ')
    .replace(/\( +/g, '(')
    .replace(/ +\)/g, ')')
    .trim();
}
