/** Hugo domů se odemyká samostatným PINem, i na společném telefonu. */
import { useEffect, useState } from 'react';
import { Alert, AppState, Pressable, ScrollView, View } from 'react-native';
import { Nadpis, Telo, Tlacitko } from '../../../components/prvky';
import { Maskot } from '../../../components/Maskot';
import { cs } from '../../../i18n/cs';
import { aktivovat, odemknout, popisChyby, useDomov, zapomenout, zrusitPrihlaseni } from '../../../net/domov';
import { VYCHOZI_SERVER } from '../../../store/store';
import { barvy } from '../../../theme';
import { PripojovaciKod } from '../RodicPripojeni';
import { PinPad } from './prvky';

export function DomovOdemknout() {
  const [chyba, setChyba] = useState<string | null>(null);
  const zprava = useDomov((s) => s.chyba);
  const [busy, setBusy] = useState(false);
  useEffect(() => zrusitPrihlaseni, []);
  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 14, alignItems: 'center' }}>
      <Maskot nalada="klid" velikost={72} />
      <Nadpis velikost={25} center>{cs.domov.odemknoutNadpis}</Nadpis>
      <Telo center barva={barvy.fg2}>{cs.domov.odemknoutPopis}</Telo>
      <PinPad
        chyba={chyba ?? zprava}
        zaneprazdneno={busy}
        onHotovo={async (pin) => {
          setBusy(true);
          setChyba(null);
          try { await odemknout(pin); } catch (e) { setChyba(popisChyby(e)); } finally { setBusy(false); }
        }}
      />
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={{ minHeight: 48, justifyContent: 'center' }}
        onPress={() => Alert.alert(cs.domov.jinyTelefon, cs.domov.jinyTelefonPotvrdit, [
          { text: cs.obecne.zpet, style: 'cancel' },
          { text: cs.domov.jinyTelefon, style: 'destructive', onPress: async () => {
            if (!(await zapomenout())) Alert.alert('Uložené přihlášení se nepodařilo smazat.', 'Zkuste telefon znovu aktivovat.');
          } },
        ])}
      >
        <Telo tucne velikost={15} barva={barvy.lavText}>{cs.domov.jinyTelefon}</Telo>
      </Pressable>
    </ScrollView>
  );
}

export function DomovAktivace() {
  const [krok, setKrok] = useState<'kod' | 'pin' | 'pin2'>('kod');
  const [kod, setKod] = useState('');
  const [server, setServer] = useState(VYCHOZI_SERVER);
  const [pin, setPin] = useState('');
  const [chyba, setChyba] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => zrusitPrihlaseni, []);

  // Během druhého zadání je první PIN ještě v paměti. Při odchodu zrušíme i potvrzení.
  useEffect(() => {
    if (krok === 'kod') return;
    const odber = AppState.addEventListener('change', (s) => {
      if (s === 'active') return;
      setPin('');
      setKod('');
      setChyba(null);
      setKrok('kod');
    });
    return () => odber.remove();
  }, [krok]);

  if (krok !== 'kod') {
    return (
      <ScrollView contentContainerStyle={{ padding: 18, gap: 14, alignItems: 'center' }}>
        <Nadpis velikost={25} center>{krok === 'pin' ? cs.domov.pinNadpis : cs.domov.pinZnovu}</Nadpis>
        {krok === 'pin' ? <Telo center barva={barvy.fg2}>{cs.domov.pinPopis}</Telo> : null}
        <Telo velikost={14} center barva={barvy.fg2}>{server}</Telo>
        <PinPad
          key={krok}
          chyba={chyba}
          zaneprazdneno={busy}
          onHotovo={async (p) => {
            if (krok === 'pin') { setPin(p); setChyba(null); setKrok('pin2'); return; }
            setPin('');
            if (p !== pin) { setChyba(cs.domov.pinNesedi); setKrok('pin'); return; }
            setBusy(true);
            try {
              await aktivovat(server, kod, p);
            } catch (e) {
              setChyba(popisChyby(e));
              setKrok('kod');
            } finally {
              setBusy(false);
            }
          }}
        />
        <Tlacitko text={cs.obecne.zpet} disabled={busy} varianta="bila" vyska={46}
          onPress={() => { setPin(''); setKrok('kod'); setChyba(null); }} />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Maskot nalada="klid" velikost={68} />
        <Nadpis velikost={26} style={{ flex: 1 }}>{cs.domov.pripojitNadpis}</Nadpis>
      </View>
      <Telo velikost={16} barva={barvy.fg2}>{cs.domov.pripojitPopis}</Telo>
      <PripojovaciKod
        druh="domov" adresa={server} kod={kod} chyba={chyba}
        onZmena={(a, k, ch) => { setServer(a); setKod(k); setChyba(ch ?? null); }}
        onPokracovat={(a) => { setServer(a); setChyba(null); setKrok('pin'); }}
      />
    </ScrollView>
  );
}
