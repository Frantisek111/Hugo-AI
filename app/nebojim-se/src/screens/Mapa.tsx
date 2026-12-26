/**
 * Moje cesta: stejnou zastávku otevře kolečko i spodní tlačítko. Poslední je statečný plán.
 */
import { memo, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { DrzTlacitko, Hvezdy, MaxRika, Mono, Postup, Tlacitko, ZvukTlacitko } from '../components/prvky';
import { Maskot } from '../components/Maskot';
import { PixelArt, sedePixely } from '../components/PixelArt';
import type { SpriteId } from '../components/sprites';
import { postupy } from '../content/procedures';
import { cs } from '../i18n/cs';
import { useNav } from '../navigace';
import { ulozitLekci, useStav } from '../store/store';
import { barvaVysetreni, barvy, pismo, pruzina } from '../theme';
import { hmat, zahrat } from '../audio/zvuk';
import { Obrazovka } from './spolecne';

type StavZastavky = 'hotovo' | 'ted' | 'zamceno';

const UZEL = 72;

const Zastavka = memo(function Zastavka({ stav, ikona, nazev, zNemocnice, onPress }: { stav: StavZastavky; ikona: SpriteId | 'check'; nazev: string; zNemocnice: boolean; onPress: () => void }) {
  const dolu = useSharedValue(0);
  const tvar = useAnimatedStyle(() => ({ transform: [{ translateY: dolu.value }] }));
  const [b, ret] = stav === 'hotovo' ? [barvy.mint, barvy.mintLip] : stav === 'ted' ? [barvy.lav, barvy.lavLip] : [barvy.grey, barvy.greyLip];
  return (
    <View style={{ alignItems: 'center', width: 120 }}>
      {stav === 'ted' ? (
        <View style={{ marginBottom: 8, backgroundColor: barvy.white, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 5, borderWidth: 2, borderColor: barvy.lavLight }}>
          <Text style={{ fontFamily: pismo.nadpis, fontSize: 14, color: barvy.lavText }}>{cs.mapa.ted}</Text>
          <View style={{ position: 'absolute', bottom: -7, left: '50%', marginLeft: -5, width: 10, height: 10, backgroundColor: barvy.white, borderRightWidth: 2, borderBottomWidth: 2, borderColor: barvy.lavLight, transform: [{ rotate: '45deg' }] }} />
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${nazev}, ${stav === 'hotovo' ? 'hotovo' : stav === 'ted' ? 'teď' : 'zamčeno'}${zNemocnice ? ', ' + cs.mapa.zNemocnice : ''}`}
        accessibilityHint={stav === 'zamceno' ? cs.mapa.zamceno : undefined}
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
      <Text style={{ marginTop: 6, textAlign: 'center', fontFamily: pismo.teloTucne, fontSize: 14, color: stav === 'zamceno' ? barvy.fg2 : barvy.ink }}>
        {nazev}
      </Text>
    </View>
  );
});

export function Mapa() {
  const nav = useNav();
  const { width, fontScale } = useWindowDimensions();
  const omezit = useReducedMotion();
  const rozestup = 152 + Math.max(0, fontScale - 1) * 65;
  const v = useStav((s) => s.vysetreni) ?? 'odber';
  const hotovo = useStav((s) => s.hotovo[v]);
  const zNem = useStav((s) => s.zNemocnice[v]);
  const plan = useStav((s) => s.plan);
  const navrh = useStav((s) => s.rozdelanyPlan);
  const lekce = useStav((s) => s.rozdelano[v]);
  const p = postupy[v];
  const barvaSveta = barvaVysetreni[v];
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [hlaska, setHlaska] = useState<{ id: string; text: string } | null>(null);

  const zastavky = useMemo(() => {
    const z = p.kroky.map((k) => ({ id: k.id, nazev: k.nazev, ikona: k.ikona as SpriteId, hotovo: hotovo.includes(k.id), zNemocnice: zNem.includes(k.id) }));
    z.push({ id: 'plan', nazev: 'Můj plán', ikona: 'hvezda', hotovo: !!plan && !navrh, zNemocnice: false });
    return z;
  }, [p, hotovo, zNem, plan, navrh]);
  const aktualni = zastavky.findIndex((z) => !z.hotovo);
  const vseHotovo = aktualni === -1;
  const pocet = zastavky.filter((z) => z.hotovo).length;
  const iMax = vseHotovo ? zastavky.length - 1 : aktualni;
  const dalsi = zastavky[iMax];
  const navazat = dalsi.id === lekce?.krok || (dalsi.id === 'plan' && !!navrh);
  const akce = vseHotovo ? cs.mapa.hotovyPlan
    : dalsi.id === 'plan' ? (navrh ? cs.mapa.rozdelanyPlan : cs.mapa.plan)
    : navazat || hotovo.length ? cs.mapa.pokracovat(dalsi.nazev) : cs.mapa.zacit(dalsi.nazev);

  const amplituda = Math.min(96, width * 0.22);
  const stredX = width / 2;
  const pozice = zastavky.map((_, i) => ({ x: stredX + Math.sin(i * 1.15) * amplituda, y: 40 + i * rozestup }));
  const vyskaCesty = pozice[pozice.length - 1].y + rozestup + 10;

  useEffect(() => {
    const t = setTimeout(() => scroll.current?.scrollTo({ y: iMax * rozestup, animated: !omezit }), 220);
    return () => clearTimeout(t);
  }, [iMax, rozestup, omezit, v]);

  // klikatá cesta mezi středy
  const d = pozice
    .map((b, i) => {
      if (i === 0) return `M${b.x} ${b.y + 40}`;
      const a = pozice[i - 1];
      return `C${a.x} ${a.y + 40 + rozestup * 0.5} ${b.x} ${b.y + 40 - rozestup * 0.5} ${b.x} ${b.y + 40}`;
    })
    .join(' ');

  const maxText = hlaska ?? (vseHotovo ? { id: 'mapa.hotovo', text: cs.mapa.maxHotovo }
    : navazat || (hotovo.length && dalsi.id !== 'plan') ? { id: `mapa.navazat.${v}.${dalsi.id}`, text: cs.mapa.navazat(dalsi.nazev) }
    : dalsi.id === 'plan' ? { id: 'mapa.plan', text: cs.mapa.maxPlan }
    : { id: `mapa.uvod.${v}`, text: cs.mapa.maxUvod(p.kratce) });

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
    else {
      if (!z.hotovo && lekce?.krok !== z.id) ulozitLekci(v, { krok: z.id, karta: 'co' });
      nav.jit({ jmeno: 'lekce', vysetreni: v, krok: z.id });
    }
  };

  const maxVlevo = pozice[iMax].x > stredX;

  return (
    <Obrazovka>
      {/* hlavička */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${p.nazev}, ${cs.mapa.zmenit}`}
          onPress={() => nav.jit({ jmeno: 'volba' })}
          style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 6, minHeight: 44, paddingHorizontal: 8, borderRadius: 22, backgroundColor: barvaSveta.svetla, borderWidth: 2, borderColor: barvaSveta.hlavni }}
        >
          {width / fontScale >= 350 ? <View style={{ width: 20 }}><PixelArt sprite={p.ikona} velikost={20} /></View> : null}
          <Text style={{ flexShrink: 1, fontFamily: pismo.nadpis, fontSize: 16, color: barvy.ink }}>{p.nazev}</Text>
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
        {width / fontScale >= 345 ? <Hvezdy /> : null}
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
      </ScrollView>
      <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 8, borderTopWidth: 1, borderTopColor: barvy.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Postup hodnota={pocet / zastavky.length} />
          <Mono>{cs.mapa.pokrok(pocet, zastavky.length)}</Mono>
        </View>
        {hlaska ? <Mono>{hlaska.text}</Mono> : null}
        <Tlacitko text={akce} onPress={() => otevrit(iMax)} zvuk={false} />
        <DrzTlacitko text={cs.mapa.proRodice} onHotovo={() => nav.jit({ jmeno: 'rodic' })} />
      </View>
    </Obrazovka>
  );
}
