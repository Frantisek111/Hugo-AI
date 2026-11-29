/**
 * Moje cesta: klikatá stezka kulatých zastávek. Hotové mátové s fajfkou, aktuální levandulová se houpe
 * a má bublinu START, zamčené šedé. Hugo stojí vedle aktuální zastávky. Poslední zastávka je statečný plán.
 */
import { memo, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { DrzTlacitko, Hvezdy, MaxRika, ZvukTlacitko } from '../components/prvky';
import { Maskot } from '../components/Maskot';
import { PixelArt, sedePixely } from '../components/PixelArt';
import type { SpriteId } from '../components/sprites';
import { postupy } from '../content/procedures';
import { cs } from '../i18n/cs';
import { useNav } from '../navigace';
import { useStav } from '../store/store';
import { barvaVysetreni, barvy, pismo, pruzina } from '../theme';
import { hmat, zahrat } from '../audio/zvuk';
import { Obrazovka } from './spolecne';

type StavZastavky = 'hotovo' | 'ted' | 'zamceno';

const UZEL = 72;
const ROZESTUP = 128;

const Zastavka = memo(function Zastavka({ stav, ikona, nazev, zNemocnice, onPress }: { stav: StavZastavky; ikona: SpriteId | 'check'; nazev: string; zNemocnice: boolean; onPress: () => void }) {
  const omezit = useReducedMotion();
  const hop = useSharedValue(0);
  const dolu = useSharedValue(0);
  useEffect(() => {
    if (stav !== 'ted' || omezit) return;
    hop.set(withRepeat(withSequence(withTiming(-2, { duration: 1400, easing: Easing.inOut(Easing.sin) }), withTiming(0, { duration: 1400, easing: Easing.inOut(Easing.sin) })), -1));
  }, [stav, omezit, hop]);
  const telo = useAnimatedStyle(() => ({ transform: [{ translateY: hop.value }] }));
  const tvar = useAnimatedStyle(() => ({ transform: [{ translateY: dolu.value }] }));
  const [b, ret] = stav === 'hotovo' ? [barvy.mint, barvy.mintLip] : stav === 'ted' ? [barvy.lav, barvy.lavLip] : [barvy.grey, barvy.greyLip];
  return (
    <Animated.View style={[{ alignItems: 'center', width: 120 }, telo]}>
      {stav === 'ted' ? (
        <View style={{ marginBottom: 8, backgroundColor: barvy.white, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 5, borderWidth: 2, borderColor: barvy.lavLight }}>
          <Text style={{ fontFamily: pismo.nadpis, fontSize: 14, color: barvy.lav, letterSpacing: 0.5 }}>{cs.mapa.start}</Text>
          <View style={{ position: 'absolute', bottom: -7, left: '50%', marginLeft: -5, width: 10, height: 10, backgroundColor: barvy.white, borderRightWidth: 2, borderBottomWidth: 2, borderColor: barvy.lavLight, transform: [{ rotate: '45deg' }] }} />
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${nazev}, ${stav === 'hotovo' ? 'hotovo' : stav === 'ted' ? 'začít' : 'zamčeno'}`}
        onPressIn={() => {
          dolu.set(withTiming(6, { duration: 60 }));
          void hmat.lehce();
        }}
        onPressOut={() => {
          dolu.set(withSpring(0, pruzina));
        }}
        onPress={onPress}
        style={{ width: UZEL, height: UZEL + 6 }}
      >
        <View style={{ position: 'absolute', top: 6, width: UZEL, height: UZEL, borderRadius: UZEL / 2, backgroundColor: ret }} />
        <Animated.View style={[{ width: UZEL, height: UZEL, borderRadius: UZEL / 2, backgroundColor: b, alignItems: 'center', justifyContent: 'center' }, tvar]}>
          {stav === 'hotovo' ? (
            <PixelArt sprite="check" velikost={44} />
          ) : (
            <PixelArt sprite={ikona === 'check' ? 'hvezda' : ikona} velikost={42} barvy={stav === 'zamceno' ? sedePixely : undefined} />
          )}
        </Animated.View>
        {zNemocnice ? (
          <View style={{ position: 'absolute', right: -6, top: -4, width: 28, height: 28, borderRadius: 14, backgroundColor: barvy.white, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: barvy.pink }}>
            <PixelArt sprite="srdce" velikost={16} />
          </View>
        ) : null}
      </Pressable>
      <Text style={{ marginTop: 6, fontFamily: pismo.teloTucne, fontSize: 14, color: stav === 'zamceno' ? barvy.greyText : barvy.ink }} numberOfLines={1}>
        {nazev}
      </Text>
    </Animated.View>
  );
});

export function Mapa() {
  const nav = useNav();
  const { width } = useWindowDimensions();
  const v = useStav((s) => s.vysetreni) ?? 'odber';
  const hotovo = useStav((s) => s.hotovo[v]);
  const zNem = useStav((s) => s.zNemocnice[v]);
  const plan = useStav((s) => s.plan);
  const p = postupy[v];
  const barvaSveta = barvaVysetreni[v];
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [hlaska, setHlaska] = useState<{ id: string; text: string } | null>(null);

  const zastavky = useMemo(() => {
    const z = p.kroky.map((k) => ({ id: k.id, nazev: k.nazev, ikona: k.ikona as SpriteId, hotovo: hotovo.includes(k.id), zNemocnice: zNem.includes(k.id) }));
    z.push({ id: 'plan', nazev: 'Můj plán', ikona: 'hvezda', hotovo: !!plan, zNemocnice: false });
    return z;
  }, [p, hotovo, zNem, plan]);
  const aktualni = zastavky.findIndex((z) => !z.hotovo);
  const vseHotovo = aktualni === -1;

  const amplituda = Math.min(96, width * 0.22);
  const stredX = width / 2;
  const pozice = zastavky.map((_, i) => ({ x: stredX + Math.sin(i * 1.15) * amplituda, y: 40 + i * ROZESTUP }));
  const vyskaCesty = pozice[pozice.length - 1].y + 150;

  useEffect(() => {
    const i = aktualni < 0 ? pozice.length - 1 : aktualni;
    const t = setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, pozice[i].y + 180 - 240), animated: true }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aktualni, v]);

  // klikatá cesta mezi středy
  const d = pozice
    .map((b, i) => {
      if (i === 0) return `M${b.x} ${b.y + 40}`;
      const a = pozice[i - 1];
      return `C${a.x} ${a.y + 40 + ROZESTUP * 0.5} ${b.x} ${b.y + 40 - ROZESTUP * 0.5} ${b.x} ${b.y + 40}`;
    })
    .join(' ');

  const maxText = hlaska ?? (vseHotovo ? { id: 'mapa.hotovo', text: cs.mapa.maxHotovo } : aktualni === zastavky.length - 1 ? { id: 'mapa.plan', text: cs.mapa.maxPlan } : { id: `mapa.uvod.${v}`, text: cs.mapa.maxUvod(p.kratce) });

  const otevrit = (i: number) => {
    const z = zastavky[i];
    if (!z.hotovo && i !== aktualni) {
      zahrat('hmm');
      setHlaska({ id: 'mapa.zamceno', text: cs.mapa.zamceno });
      return;
    }
    zahrat('pop');
    setHlaska(null);
    if (z.id === 'plan') nav.jit({ jmeno: 'plan' });
    else nav.jit({ jmeno: 'lekce', vysetreni: v, krok: z.id });
  };

  const iMax = aktualni < 0 ? pozice.length - 1 : aktualni;
  const maxVlevo = pozice[iMax].x > stredX;

  return (
    <Obrazovka>
      {/* hlavička */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${p.nazev}, ${cs.mapa.zmenit}`}
          onPress={() => nav.jit({ jmeno: 'volba' })}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 12, borderRadius: 22, backgroundColor: barvaSveta.svetla, borderWidth: 2, borderColor: barvaSveta.hlavni }}
        >
          <PixelArt sprite={p.ikona} velikost={24} />
          <Text style={{ fontFamily: pismo.nadpis, fontSize: 16, color: barvy.ink }}>{p.nazev}</Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={cs.mapa.nalepky}
          onPress={() => nav.jit({ jmeno: 'sbirka' })}
          style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: barvy.white, borderWidth: 2, borderColor: barvy.line, alignItems: 'center', justifyContent: 'center' }}
        >
          <PixelArt sprite="medaile" velikost={24} />
        </Pressable>
        <Hvezdy />
        <ZvukTlacitko />
      </View>

      <ScrollView ref={scroll} contentContainerStyle={{ paddingBottom: 30 }}>
        <View style={{ paddingHorizontal: 16, paddingTop: 6 }}>
          <MaxRika id={maxText.id} text={maxText.text} nalada={vseHotovo ? 'hrdy' : 'mluvi'} velikost={76} />
        </View>
        <View style={{ height: vyskaCesty, marginTop: 10 }}>
          {/* pás v barvě vyšetření za cestou */}
          <View style={{ position: 'absolute', left: stredX - amplituda - 70, width: (amplituda + 70) * 2, top: 0, bottom: 40, borderRadius: 60, backgroundColor: barvaSveta.svetla, opacity: 0.6 }} />
          <Svg width={width} height={vyskaCesty} style={{ position: 'absolute' }}>
            <Path d={d} stroke={barvy.white} strokeWidth={16} fill="none" strokeLinecap="round" />
            <Path d={d} stroke={barvaSveta.hlavni} strokeWidth={4} strokeDasharray="2 12" fill="none" strokeLinecap="round" />
          </Svg>
          {zastavky.map((z, i) => (
            <View key={z.id} style={{ position: 'absolute', left: pozice[i].x - 60, top: pozice[i].y - (i === aktualni ? 38 : 0) }}>
              <Zastavka stav={z.hotovo ? 'hotovo' : i === aktualni ? 'ted' : 'zamceno'} ikona={z.ikona} nazev={z.nazev} zNemocnice={z.zNemocnice} onPress={() => otevrit(i)} />
            </View>
          ))}
          {/* Hugo vedle aktuální zastávky, na straně ke středu */}
          <View
            pointerEvents="none"
            style={{ position: 'absolute', top: pozice[iMax].y + 4, left: maxVlevo ? pozice[iMax].x - 150 : pozice[iMax].x + 60 }}
          >
            <Maskot nalada={vseHotovo ? 'hrdy' : 'klid'} velikost={78} />
          </View>
        </View>
        <View style={{ alignItems: 'center', paddingHorizontal: 20 }}>
          <DrzTlacitko text={cs.mapa.proRodice} onHotovo={() => nav.jit({ jmeno: 'rodic' })} style={{ minWidth: 220 }} />
        </View>
      </ScrollView>
    </Obrazovka>
  );
}
