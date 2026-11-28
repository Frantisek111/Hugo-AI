import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { obnovitUcet } from '../ucty/ucet';

/**
 * Dřív se tu zadával PIN personálu. Od fáze 4 je celá aplikace za přihlášením (ucty/UcetBrana), takže tu zbyla
 * jen tenká vrstva pro starší obrazovky: obal, který nic neblokuje, a `vyprsela()`, které se zeptá serveru na stav účtu.
 */
interface GateCtx {
  /** zavolejte, když server odpoví 401 nebo 423: ověří se, jestli je uživatel pořád přihlášený a odemčený */
  vyprsela: () => void;
}
const vyprsela = () => void obnovitUcet();
const Ctx = createContext<GateCtx>({ vyprsela });
export const usePinGate = () => useContext(Ctx);

/** Obal obrazovky s citlivými údaji. Přihlášení zajišťuje UcetBrana, `titulek` se už nepoužívá. */
export function PinGate({ children }: { children: ReactNode; titulek?: string }) {
  const hodnota = useMemo<GateCtx>(() => ({ vyprsela }), []);
  return <Ctx.Provider value={hodnota}>{children}</Ctx.Provider>;
}
