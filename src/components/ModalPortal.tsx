import { cloneElement, isValidElement, useEffect, useRef, type ReactElement, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';

/**
 * Minden modal a document.body-ba kerül portálon keresztül.
 * Ok: az oldal .piac-page-shell filtere és a main z-10 rétege
 * tartalmazó blokkot/retegzési környezetet hoz létre, ezért a
 * fixed modal a ragadós fejléc (z-40) ALATT maradt telefonon,
 * bármennyire nagy volt a saját z-indexe. Portálban a modal
 * valóban a fejléc fölött nyílik.
 *
 * Fókuszkezelés: megnyitáskor a fókusz a párbeszédre kerül (ha a
 * modal saját autoFocus mezője már megkapta, azt nem vesszük el),
 * a Tab a legfelső modalon belül körbejár (fókuszcsapda), bezáráskor
 * a fókusz visszakerül a megnyitó elemre.
 */
let openCount = 0;
let savedOverflow = '';

/** Nyitott modalok gyökerei, megnyitási sorrendben; a csapdát a legfelső kezeli. */
const modalStack: HTMLElement[] = [];

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function focusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((el) => el.getClientRects().length > 0
      && getComputedStyle(el).visibility !== 'hidden');
}

export default function ModalPortal({ children: rawChildren }: { children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    // A megnyitó elem még azelőtt, hogy a fókuszt a modalba vinnénk.
    const previouslyFocused = document.activeElement instanceof HTMLElement
      && document.activeElement !== document.body
      ? document.activeElement
      : null;

    if (openCount === 0) {
      savedOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openCount += 1;
    if (root) modalStack.push(root);

    // Kezdő fókusz a párbeszédre, hogy képernyőolvasóval és
    // billentyűzettel is a modalban induljon a felhasználó. Ha a
    // modal mezője autoFocus-szal már fókuszt kapott, marad az.
    if (root && !root.contains(document.activeElement)) {
      const dialog = (root.matches('[role="dialog"]') ? root : null)
        ?? root.querySelector<HTMLElement>('[role="dialog"]')
        ?? (root.firstElementChild instanceof HTMLElement ? root.firstElementChild : root);
      if (!dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1');
      dialog.focus({ preventScroll: true });
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !root) return;
      // Egymásra nyíló modaloknál csak a legfelső csapdáz.
      if (modalStack[modalStack.length - 1] !== root) return;
      const focusable = focusableElements(root);
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !root.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !root.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      const stackIndex = root ? modalStack.indexOf(root) : -1;
      if (stackIndex >= 0) modalStack.splice(stackIndex, 1);
      openCount -= 1;
      if (openCount <= 0) {
        openCount = 0;
        document.body.style.overflow = savedOverflow;
      }
      // Fókusz vissza a megnyitó elemre, ha még létezik, és nem
      // vinne ki egy még nyitott modalból.
      const topModal = modalStack[modalStack.length - 1];
      if (previouslyFocused?.isConnected
        && (!topModal || topModal.contains(previouslyFocused))) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, []);

  // A fókuszcsapda gyökere maga a modal overlay eleme (ref a
  // gyereken), így nem kerül plusz burkoló a DOM-ba. Nem elem
  // gyerek esetén display:contents burkoló ad gyökeret.
  const children = isValidElement(rawChildren)
    ? cloneElement(rawChildren as ReactElement<{ ref?: Ref<HTMLElement> }>, { ref: rootRef })
    : <div ref={rootRef} style={{ display: 'contents' }}>{rawChildren}</div>;
  return createPortal(children, document.body);
}
