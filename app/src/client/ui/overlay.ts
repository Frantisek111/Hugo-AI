import { useEffect, useRef, type RefObject } from 'react';

/**
 * Společné chování oken a bočních panelů. Záměrně NE nativní `showModal()`: to zneklikatelní celou stránku,
 * včetně červeného pruhu naléhavých upozornění, a ten musí jít stisknout vždy.
 * Místo toho se zablokuje jen kontejner `#aplikace` (atribut `inert`), pruh i oznámení zůstanou živé.
 */

const zasobnik: number[] = [];
let dalsiId = 1;

/**
 * Zablokuje stránku pod oknem (`inert` na #aplikace, bez posouvání). Počítá se: stránka se uvolní, až když
 * zmizí poslední okno, přivolání nebo zámek obrazovky. Vrací funkci, která své zablokování zruší.
 */
let blokace = 0;
export function blokovatAplikaci(): () => void {
  blokace++;
  document.getElementById('aplikace')?.setAttribute('inert', '');
  document.body.style.overflow = 'hidden';
  let zruseno = false;
  return () => {
    if (zruseno) return;
    zruseno = true;
    blokace--;
    if (blokace <= 0) {
      blokace = 0;
      document.getElementById('aplikace')?.removeAttribute('inert');
      document.body.style.overflow = '';
    }
  };
}

const FOKUSOVATELNE = 'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** Zablokuje stránku pod oknem, zachytí Escape (jen nejhornější okno) a po zavření vrátí fokus. */
export function useOverlay(open: boolean, onClose: () => void, panel: RefObject<HTMLElement>): void {
  const zavrit = useRef(onClose);
  zavrit.current = onClose;

  useEffect(() => {
    if (!open) return;
    const id = dalsiId++;
    zasobnik.push(id);
    const predchozi = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const uvolnit = blokovatAplikaci();

    // Fokus do okna, pokud tam ještě není (autoFocus ho tam dá sám)
    queueMicrotask(() => {
      const el = panel.current;
      if (!el || el.contains(document.activeElement)) return;
      (el.querySelector<HTMLElement>(FOKUSOVATELNE) ?? el).focus();
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && zasobnik[zasobnik.length - 1] === id) {
        e.preventDefault();
        e.stopPropagation();
        zavrit.current();
      }
    };
    window.addEventListener('keydown', onKey, true);

    return () => {
      window.removeEventListener('keydown', onKey, true);
      zasobnik.splice(zasobnik.indexOf(id), 1);
      uvolnit();
      predchozi?.focus?.();
    };
  }, [open, panel]);
}
