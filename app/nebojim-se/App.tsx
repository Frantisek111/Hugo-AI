/**
 * HUGO – Nebojím se: příprava dítěte a rodiče na odběr krve, EKG a ultrazvuk (Hack jak Brno, výzva 05, FN Brno).
 * Dítě: cesta s lekcemi a hrami (offline). Rodič: příprava, živé zprávy z návštěvy, připojení k HUGO Centru.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { initialWindowMetrics, SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeInLeft, FadeInRight, useReducedMotion } from 'react-native-reanimated';
import { NavProvider, useNav, type Trasa } from './src/navigace';
import { nacist, ulozitZnovu, ziskat, useStav } from './src/store/store';
import { pripravitZvuk, umlcet } from './src/audio/zvuk';
import { spustit, zastavit } from './src/net/zive';
import { zamknout } from './src/net/domov';
import { smazatTelefon, useMazani } from './src/net/soukromi';
import { barvy } from './src/theme';
import { Uvod } from './src/screens/Uvod';
import { Volba } from './src/screens/Volba';
import { Mapa } from './src/screens/Mapa';
import { Lekce } from './src/screens/Lekce';
import { Plan } from './src/screens/Plan';
import { Sbirka } from './src/screens/Sbirka';
import { Rodic } from './src/screens/rodic/Rodic';
import { Telo, Tlacitko } from './src/components/prvky';
import { Hranice, Obnova } from './src/components/Obnova';
import { cs } from './src/i18n/cs';

void SplashScreen.preventAutoHideAsync().catch(() => {});

function Obrazovky() {
  const { trasa, hloubka, smer } = useNav();
  const omezit = useReducedMotion();
  const vstup = omezit ? FadeIn.duration(200) : smer > 0 ? FadeInRight.duration(220) : FadeInLeft.duration(220);
  const klic = `${hloubka}-${trasa.jmeno}-${'krok' in trasa ? trasa.krok : ''}`;
  return (
    <Animated.View key={klic} entering={vstup} style={{ flex: 1, backgroundColor: barvy.cream }}>
      {trasa.jmeno === 'uvod' ? <Uvod /> : null}
      {trasa.jmeno === 'volba' ? <Volba /> : null}
      {trasa.jmeno === 'mapa' ? <Mapa /> : null}
      {trasa.jmeno === 'lekce' ? <Lekce vysetreni={trasa.vysetreni} krok={trasa.krok} /> : null}
      {trasa.jmeno === 'plan' ? <Plan /> : null}
      {trasa.jmeno === 'sbirka' ? <Sbirka /> : null}
      {trasa.jmeno === 'rodic' ? <Rodic /> : null}
    </Animated.View>
  );
}

function startovniTrasa(): Trasa {
  const s = ziskat();
  if (!s.domov) return { jmeno: 'uvod' };
  if (s.domov === 'rodic') return { jmeno: 'rodic' };
  return s.vysetreni ? { jmeno: 'mapa' } : { jmeno: 'volba' };
}

function zavritRelaci() {
  zamknout();
  zastavit();
  umlcet();
}

function Obsah({ chybaZapisu }: { chybaZapisu: boolean }) {
  return (
    <NavProvider start={startovniTrasa()}>
      <Obrazovky />
      {chybaZapisu ? (
        <SafeAreaView edges={['bottom']} style={{ padding: 12, gap: 8, backgroundColor: barvy.peachLight }} accessibilityLiveRegion="polite">
          <Telo velikost={15}>{cs.obecne.chybaZapisu}</Telo>
          <Tlacitko text={cs.obecne.zkusitZnovu} vyska={46} onPress={() => void ulozitZnovu()} />
        </SafeAreaView>
      ) : null}
    </NavProvider>
  );
}

function Spusteni() {
  const [pisma, chybaPisma] = useFonts({
    Geist_500Medium: require('./assets/fonts/Geist_500Medium.ttf'),
    Geist_600SemiBold: require('./assets/fonts/Geist_600SemiBold.ttf'),
    Geist_800ExtraBold: require('./assets/fonts/Geist_800ExtraBold.ttf'),
    GeistMono_500Medium: require('./assets/fonts/GeistMono_500Medium.ttf'),
  });
  const nacteno = useStav((s) => s.nacteno);
  const chyba = useStav((s) => s.chybaUlozeni);
  const mazani = useMazani();
  const [bezPisem, setBezPisem] = useState(false);
  const pripraveno = !mazani && nacteno && chyba !== 'cteni' && chyba !== 'mazani';

  useEffect(() => {
    if (pisma || chybaPisma) return;
    // Při běžném startu zobrazit první lekci rovnou v Geistu, jinak nečekat na písmo dál.
    const casovac = setTimeout(() => setBezPisem(true), 1200);
    return () => clearTimeout(casovac);
  }, [pisma, chybaPisma]);

  useEffect(() => {
    const s = ziskat();
    if (!mazani && !s.nacteno && s.chybaUlozeni !== 'mazani') void nacist();
  }, [mazani]);

  // Při opakovaném připojení komponenty uklidíme první časovač ještě před přístupem k síti.
  useEffect(() => {
    if (!pripraveno) return;
    const start = setTimeout(() => {
      const s = ziskat();
      if (!s.nacteno || s.chybaUlozeni === 'cteni' || s.chybaUlozeni === 'mazani') return;
      void pripravitZvuk();
      if (s.navsteva) spustit();
    }, 0);
    return () => {
      clearTimeout(start);
      zastavit();
    };
  }, [pripraveno]);

  const c = cs.obecne;
  if (mazani === 'mazani') return <Obnova nadpis={c.mazu} />;
  if (mazani === 'selhalo' || chyba === 'mazani') {
    return <Obnova nadpis={c.smazaniSelhalo} popis={c.chybaSmazani} akce={{ text: c.smazatZnovu, onPress: () => void smazatTelefon() }} />;
  }
  if (chyba === 'cteni') {
    return (
      <Obnova
        nadpis={c.chybaCteni}
        popis={c.opakovatCteni}
        akce={{ text: c.zkusitZnovu, onPress: () => { if (ziskat().chybaUlozeni === 'cteni') void nacist(); } }}
        smazat={() => { if (ziskat().chybaUlozeni === 'cteni') void smazatTelefon(); }}
      />
    );
  }
  if (!nacteno || !(pisma || chybaPisma || bezPisem)) return <Obnova nadpis={c.nacitam} />;
  return <Obsah chybaZapisu={chyba === 'zapis'} />;
}

export default function App() {
  const odkryto = useRef(false);
  function odkryt() {
    if (odkryto.current) return;
    odkryto.current = true;
    void SplashScreen.hideAsync().catch(() => { odkryto.current = false; });
  }
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <View style={{ flex: 1, backgroundColor: barvy.cream }} onLayout={odkryt}>
        <Hranice priChybe={zavritRelaci}>
          <StatusBar style="dark" />
          <Spusteni />
        </Hranice>
      </View>
    </SafeAreaProvider>
  );
}
