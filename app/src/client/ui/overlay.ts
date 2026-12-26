import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';

/**
 * Společné chování oken a bočních panelů. Záměrně NE nativní `showModal()`: to zneklikatelní celou stránku,
 * včetně červeného pruhu naléhavých upozornění, a ten musí jít stisknout vždy.
 * Místo toho se zablokuje jen kontejner `#aplikace` (atribut `inert`), pruh i oznámení zůstanou živé.
 */

interface Okno { panel: HTMLElement; spoustec: HTMLElement | null }
const zasobnik: Okno[] = [];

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

const FOKUSOVATELNE = 'input, select, textarea, button, a[href], summary, [contenteditable="true"], [tabindex]';

function dostupne(koren: HTMLElement) {
  return [...koren.querySelectorAll<HTMLElement>(FOKUSOVATELNE)].filter((el) =>
    el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert], [hidden], [aria-hidden="true"]')
    && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
  );
}

function tabulator(e: KeyboardEvent, panel: HTMLElement) {
  const panelove = dostupne(panel);
  const pruh = document.querySelector<HTMLElement>('[data-prubeh-privolani]');
  // I nad modálním oknem zůstává dosažitelná obsluha viditelných proseb.
  const prvky = pruh ? [...panelove, ...dostupne(pruh)] : panelove;
  const prvni = prvky[0] ?? panel;
  const posledni = prvky.at(-1) ?? panel;
  const fokus = document.activeElement;
  // Uvnitř souvislého úseku necháme prohlížeči přirozené pořadí, například u přepínačů.
  const vPanelu = fokus && panel.contains(fokus);
  const vPruhu = fokus && pruh?.contains(fokus);
  if (!vPanelu && !vPruhu) {
    e.preventDefault();
    (e.shiftKey ? posledni : prvni).focus();
  } else if (e.shiftKey && (fokus === prvni || fokus === panel || fokus === panelove[0])) {
    e.preventDefault();
    posledni.focus();
  } else if (!e.shiftKey && fokus === posledni) {
    e.preventDefault();
    prvni.focus();
  } else if (pruh && !e.shiftKey && fokus === panelove.at(-1)) {
    e.preventDefault();
    (prvky[panelove.length] ?? prvni).focus();
  } else if (pruh && e.shiftKey && fokus === prvky[panelove.length]) {
    e.preventDefault();
    (panelove.at(-1) ?? posledni).focus();
  } else if (!prvky.length) {
    e.preventDefault();
    panel.focus();
  }
}

/** Escape a Tab patří jen nejvyššímu oknu. Při naléhavém přivolání má jeho vlastní ovládání přednost. */
export function useOverlay(open: boolean, onClose: () => void, panel: RefObject<HTMLElement>): void {
  const zavrit = useRef(onClose);
  zavrit.current = onClose;
  // React přesune autoFocus do nového okna ještě před jeho layout efektem.
  const spoustec = useMemo(() => open && typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
    ? document.activeElement : null, [open]);

  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    const okno = { panel: el, spoustec };
    zasobnik.at(-1)?.panel.setAttribute('inert', '');
    zasobnik.push(okno);
    const uvolnit = blokovatAplikaci();
    const aktivni = () => zasobnik.at(-1) === okno && !document.querySelector('[role="alertdialog"]');

    queueMicrotask(() => {
      if (!aktivni() || el.contains(document.activeElement)) return;
      (dostupne(el)[0] ?? el).focus();
    });

    const onKey = (e: KeyboardEvent) => {
      if (!aktivni() || e.defaultPrevented || e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        zavrit.current();
      } else if (e.key === 'Tab' && !e.altKey && !e.metaKey && !e.ctrlKey) {
        tabulator(e, el);
      }
    };
    window.addEventListener('keydown', onKey, true);

    return () => {
      window.removeEventListener('keydown', onKey, true);
      const index = zasobnik.indexOf(okno);
      const vrchni = index === zasobnik.length - 1;
      const dalsi = zasobnik[index + 1];
      if (dalsi?.spoustec && el.contains(dalsi.spoustec)) dalsi.spoustec = okno.spoustec;
      if (index >= 0) zasobnik.splice(index, 1);
      uvolnit();
      if (!vrchni) return;
      const pod = zasobnik.at(-1);
      pod?.panel.removeAttribute('inert');
      // Zavření více oken současně, přechod na jinou stránku nebo zámek mohou spouštěč odebrat.
      queueMicrotask(() => {
        if (zasobnik.at(-1) !== pod || document.querySelector('[role="alertdialog"]')) return;
        if (document.activeElement !== document.body && !el.contains(document.activeElement)) return;
        const cil = okno.spoustec;
        if (cil?.isConnected && !cil.closest('[inert]') && !cil.matches(':disabled') && cil !== document.body) cil.focus();
        else pod?.panel.focus();
      });
    };
  }, [open, panel, spoustec]);
}
