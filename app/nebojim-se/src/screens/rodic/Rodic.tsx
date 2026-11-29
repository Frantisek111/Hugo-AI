/** Režim pro rodiče: záložky Můj Hugo (Hugo domů), Upozornění, Příprava, Návštěva (živě + připojení). Tmavá hlavička, ať je jasné, že tohle není pro dítě. */
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Logo } from '../../components/Logo';
import { cs } from '../../i18n/cs';
import { useNav } from '../../navigace';
import { useStav, zmenit } from '../../store/store';
import { useZive } from '../../net/zive';
import { barvy, pismo } from '../../theme';
import { hmat, umlcet } from '../../audio/zvuk';
import { Obrazovka } from '../spolecne';
import { RodicPriprava } from './RodicPriprava';
import { RodicZive } from './RodicZive';
import { RodicPripojeni } from './RodicPripojeni';
import { DomovAktivace, DomovOdemknout } from './domov/DomovPrihlaseni';
import { MujHugo } from './domov/MujHugo';
import { Schranka } from './domov/Schranka';
import { neprectene, useDomov } from '../../net/domov';

type Tab = 'hugo' | 'upozorneni' | 'priprava' | 'navsteva';
const TABY: Tab[] = ['hugo', 'upozorneni', 'priprava', 'navsteva'];

export function Rodic() {
  const nav = useNav();
  const navsteva = useStav((s) => s.navsteva);
  const domov = useStav((s) => s.domov);
  const vysetreni = useStav((s) => s.vysetreni);
  const bezi = useZive((z) => z.stav === 'probiha');
  const hugoDoma = useStav((s) => s.hugoDoma);
  const odemceno = useDomov((d) => d.odemceno);
  const pocet = useDomov(neprectene);
  const [tab, setTab] = useState<Tab>(navsteva ? 'navsteva' : hugoDoma ? 'hugo' : 'priprava');
  const [pripojeni, setPripojeni] = useState(false);
  const okraje = useSafeAreaInsets();

  useEffect(() => umlcet(), []);

  const kDitete = () => {
    if (domov !== 'dite') zmenit(() => ({ domov: 'dite' }));
    if (nav.hloubka > 1) nav.zpet();
    else nav.znovu(vysetreni ? { jmeno: 'mapa' } : { jmeno: 'volba' });
  };

  return (
    <Obrazovka barva={barvy.cream} style={{ paddingTop: 0 }}>
      <StatusBar style="light" />
      <View style={{ height: okraje.top, backgroundColor: barvy.plum }} />
      <View style={{ backgroundColor: barvy.plum, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomLeftRadius: 22, borderBottomRightRadius: 22 }}>
        <Logo barva={barvy.cream} vyska={22} />
        <Text style={{ fontFamily: pismo.mono, fontSize: 12, color: barvy.lavLight, flex: 1 }}>{cs.mapa.proRodice.toLowerCase()}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={kDitete}
          style={{ height: 40, borderRadius: 20, paddingHorizontal: 14, backgroundColor: 'rgba(251,244,230,0.12)', justifyContent: 'center' }}
        >
          <Text style={{ fontFamily: pismo.teloTucne, fontSize: 14, color: barvy.cream }}>{cs.rodic.kDitete}</Text>
        </Pressable>
      </View>

      <View style={{ flex: 1 }}>
        {tab === 'hugo' || tab === 'upozorneni' ? (
          !hugoDoma ? <DomovAktivace /> : !odemceno ? <DomovOdemknout /> : tab === 'hugo' ? <MujHugo /> : <Schranka />
        ) : tab === 'priprava' ? (
          <RodicPriprava />
        ) : navsteva && !pripojeni ? (
          <View style={{ flex: 1 }}>
            <RodicZive kPripojeni={() => setPripojeni(true)} />
            <Pressable onPress={() => setPripojeni(true)} style={{ alignItems: 'center', paddingVertical: 10 }} hitSlop={6}>
              <Text style={{ fontFamily: pismo.teloTucne, fontSize: 14, color: barvy.lavLip }}>{cs.rodic.taby.pripojeni}</Text>
            </Pressable>
          </View>
        ) : navsteva ? (
          <View style={{ flex: 1 }}>
            <Pressable onPress={() => setPripojeni(false)} style={{ paddingHorizontal: 16, paddingTop: 12 }} hitSlop={6}>
              <Text style={{ fontFamily: pismo.teloTucne, fontSize: 15, color: barvy.lavLip }}>‹ {cs.rodic.taby.zive}</Text>
            </Pressable>
            <RodicPripojeni />
          </View>
        ) : (
          <RodicPripojeni />
        )}
      </View>

      <View style={{ flexDirection: 'row', backgroundColor: barvy.white, borderTopWidth: 2, borderTopColor: barvy.line, paddingTop: 6, paddingBottom: 6 }} accessibilityRole="tablist">
        {TABY.map((t) => {
          const zap = tab === t;
          return (
            <Pressable
              key={t}
              accessibilityRole="tab"
              accessibilityState={{ selected: zap }}
              onPress={() => {
                void hmat.lehce();
                setTab(t);
              }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 56, gap: 4 }}
            >
              <View style={{ width: 44, height: 6, borderRadius: 3, backgroundColor: zap ? barvy.lav : 'transparent' }} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {t === 'navsteva' && (bezi || navsteva) ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: bezi ? barvy.pinkDark : barvy.mint }} /> : null}
                <Text style={{ fontFamily: zap ? pismo.nadpis : pismo.teloTucne, fontSize: 14, color: zap ? barvy.ink : barvy.fg2 }} numberOfLines={1}>
                  {t === 'hugo' ? cs.domov.tab : t === 'upozorneni' ? cs.domov.tabUpozorneni : t === 'navsteva' ? cs.domov.tabNavsteva : cs.rodic.taby.priprava}
                </Text>
                {t === 'upozorneni' && pocet > 0 ? (
                  <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: barvy.pinkDark, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontFamily: pismo.nadpis, fontSize: 12, color: barvy.white }}>{pocet > 99 ? '99+' : pocet}</Text>
                  </View>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </Obrazovka>
  );
}
