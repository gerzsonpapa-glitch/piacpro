import type { MouseEvent } from 'react';

/** Kártya valódi <a href> link: kereső követheti, Ctrl/Cmd/középső
 *  kattintás új lapot nyit. Sima bal kattintásnál SPA-navigáció marad. */
export function spaLinkClick(
  event: MouseEvent<HTMLAnchorElement>,
  navigate: (href: string) => void,
  href: string,
) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(href);
}
