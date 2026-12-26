import * as SecureStore from 'expo-secure-store';

/** Zápisy a mazání se nesmí předběhnout, ani když systém čeká na odemčení klíčenky. */
export function ulozisteTokenu(klic: string) {
  let hotovo = Promise.resolve();
  function zmenit(akce: () => Promise<void>) {
    const zapis = hotovo.then(akce);
    hotovo = zapis.catch(() => {});
    return zapis;
  }
  return {
    async nacist(server: string, vazba: string | null, puvodni = false): Promise<string | null> {
      await hotovo;
      const raw = await SecureStore.getItemAsync(klic);
      if (!raw) return null;
      // Verze 1 ukládala token bez obálky. Přijmeme ho pouze u původního záznamu.
      if (!raw.startsWith('{')) return puvodni ? raw : null;
      try {
        const t = JSON.parse(raw);
        return t.server === server && t.vazba === vazba && typeof t.token === 'string' ? t.token : null;
      } catch {
        return null;
      }
    },
    ulozit: (token: string, server: string, vazba: string, parovani?: AbortSignal) =>
      zmenit(async () => {
        if (parovani?.aborted) return;
        await SecureStore.setItemAsync(klic, JSON.stringify({ token, server, vazba }));
        // Zrušenou aktivaci odstraňujeme ještě uvnitř tohoto zápisu, před příštím připojením.
        if (parovani?.aborted) await SecureStore.deleteItemAsync(klic);
      }),
    smazat: () => zmenit(() => SecureStore.deleteItemAsync(klic)),
  };
}
