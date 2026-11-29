/** FÁZE 10: spojka mezi cestami zařízení (Vrátit) a modulem učení, který vzniká až ve start.ts. Bez registrace nic nedělá. */
let zachytitImpl: (zarizeni: string) => void = () => {};

export const uceniHook = {
  /** zavolat PŘED smazáním přepisu (Vrátit / Nové dítě) */
  zachytit: (zarizeni: string) => { try { zachytitImpl(zarizeni); } catch { /* učení nesmí zablokovat Vrátit */ } },
};

export function registrovatUceni(f: (zarizeni: string) => void): void {
  zachytitImpl = f;
}
