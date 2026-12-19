import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Minden modal a document.body-ba kerül portálon keresztül.
 * Ok: az oldal .piac-page-shell filtere és a main z-10 rétege
 * tartalmazó blokkot/retegzési környezetet hoz létre, ezért a
 * fixed modal a ragadós fejléc (z-40) ALATT maradt telefonon,
 * bármennyire nagy volt a saját z-indexe. Portálban a modal
 * valóban a fejléc fölött nyílik.
 */
let openCount = 0;
let savedOverflow = '';

export default function ModalPortal({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (openCount === 0) {
      savedOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openCount += 1;
    return () => {
      openCount -= 1;
      if (openCount <= 0) {
        openCount = 0;
        document.body.style.overflow = savedOverflow;
      }
    };
  }, []);
  return createPortal(children, document.body);
}
