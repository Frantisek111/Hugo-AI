/** Rodičovské záložky. Po návratu k dítěti se soukromá schránka znovu zamkne. */
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Logo } from '../../components/Logo';
import { cs } from '../../i18n/cs';
import type { Vysetreni } from '../../content/procedures';
import { useNav } from '../../navigace';
import { useStav, zmenit } from '../../store/store';
import { barvy, pismo } from '../../theme';
import { hmat, umlcet } from '../../audio/zvuk';
import { Obrazovka } from '../spolecne';
import { RodicPriprava } from './RodicPriprava';
import { RodicZive } from './RodicZive';
import { RodicPripojeni } from './RodicPripojeni';
import { DomovAktivace, DomovOdemknout } from './domov/DomovPrihlaseni';
import { MujHugo } from './domov/MujHugo';
import { Schranka } from './domov/Schranka';
import { NalehaveKarta } from './domov/prvky';
import { neprectene, useDomov, zamknout } from '../../net/domov';

const nazvy = {
  priprava: cs.rodic.taby.priprava,
  navsteva: cs.domov.tabNavsteva,
  hugo: cs.domov.tab,
  upozorneni: cs.domov.tabUpozorneni,
};
type Tab = keyof typeof nazvy;

export function Rodic() {
  const nav = useNav();
  const navsteva = useStav((s) => s.navsteva);
  const vysetreni = useStav((s) => s.vysetreni);
  const hugoDoma = useStav((s) => s.hugoDoma);
  const odemceno = useDomov((d) => d.odemceno);
  const pocet = useDomov(neprectene);
  const [vybrany, setTab] = useState<Tab>(navsteva ? 'navsteva' : hugoDoma ? 'hugo' : 'priprava');
  const [pripojeni, setPripojeni] = useState(false);
  const okraje = useSafeAreaInsets();
  const tab = !hugoDoma && vybrany === 'upozorneni' ? 'hugo' : vybrany;
  const taby: Tab[] = ['priprava', 'navsteva', 'hugo'];
  if (hugoDoma) taby.push('upozorneni');

  useEffect(() => {
    umlcet();
    return () => zamknout();
  }, []);

  const kDitete = (v: Vysetreni | null) => {
    zamknout();
    zmenit(() => ({ domov: 'dite', vysetreni: v }));
    nav.znovu(v ? { jmeno: 'mapa' } : { jmeno: 'volba' });
  };

  return (
    <Obrazovka barva={barvy.cream} style={{ paddingTop: 0 }}>
      <StatusBar style="light" />
      <View style={{ height: okraje.top, backgroundColor: barvy.plum }} />
      <View style={{ backgroundColor: barvy.plum, paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Logo barva={barvy.cream} vyska={21} />
        <Text style={{ fontFamily: pismo.teloTucne, fontSize: 14, color: barvy.lavPale, flex: 1 }}>{cs.mapa.proRodice}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => kDitete(vysetreni)}
          style={{ minHeight: 46, borderRadius: 16, paddingHorizontal: 12, backgroundColor: barvy.parentButton, justifyContent: 'center', flexShrink: 1 }}
        >
          <Text style={{ fontFamily: pismo.teloTucne, fontSize: 15, color: barvy.cream }}>{cs.rodic.kDitete}</Text>
        </Pressable>
      </View>
      <View style={{ flex: 1 }}>
        {tab === 'hugo' || tab === 'upozorneni' ? (
          !hugoDoma ? <DomovAktivace /> : !odemceno ? <DomovOdemknout /> : tab === 'hugo' ? <MujHugo /> : <Schranka />
        ) : tab === 'priprava' ? (
          <RodicPriprava kDitete={kDitete} />
        ) : navsteva && !pripojeni ? (
          <RodicZive kPripojeni={() => setPripojeni(true)} />
        ) : (
          <>
            {navsteva ? (
              <Pressable accessibilityRole="button" onPress={() => setPripojeni(false)} style={{ minHeight: 48, paddingHorizontal: 18, justifyContent: 'center' }}>
                <Text style={{ fontFamily: pismo.teloTucne, fontSize: 16, color: barvy.lavText }}>Zpět k návštěvě</Text>
              </Pressable>
            ) : null}
            <RodicPripojeni pripojeno={() => setPripojeni(false)} />
          </>
        )}
      </View>
      <View style={{ flexDirection: 'row', backgroundColor: barvy.white, borderTopWidth: 1, borderTopColor: barvy.line }} accessibilityRole="tablist">
        {taby.map((t) => {
          const zap = tab === t;
          const zpravy = t === 'upozorneni' && pocet > 0;
          return (
            <Pressable
              key={t}
              accessibilityRole="tab"
              accessibilityLabel={zpravy ? 'Zprávy, nepřečteno ' + pocet : nazvy[t]}
              accessibilityState={{ selected: zap }}
              onPress={() => {
                void hmat.lehce();
                setPripojeni(false);
                setTab(t);
              }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 60, paddingHorizontal: 2, paddingVertical: 10 }}
            >
              {zap ? <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: barvy.lavLip, position: 'absolute', top: 0 }} /> : null}
              {zpravy ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: barvy.chyba, position: 'absolute', top: 8, right: 6 }} /> : null}
              <Text style={{ fontFamily: pismo.teloTucne, textAlign: 'center', fontSize: 15, color: zap ? barvy.lavText : barvy.fg2 }}>{nazvy[t]}</Text>
            </Pressable>
          );
        })}
      </View>
      {hugoDoma && odemceno ? <NalehaveKarta /> : null}
    </Obrazovka>
  );
}
