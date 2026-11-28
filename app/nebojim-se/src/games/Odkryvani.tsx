/* eslint-disable react-hooks/refs, react-hooks/purity -- PanResponder: obsluha gest čte refy a čas, nevolá se při vykreslení */
/**
 * Hry s „mazáním“ prstem po ploše: ultrazvuk (pod bříškem se objeví šedý obrázek Maxova srdce)
 * a utírání gelu (gel mizí, bříško je suché). Mřížka políček, prst odkrývá kolečko kolem sebe.
 */
import { useMemo, useRef, useState } from 'react';
import { PanResponder, Text, View } from 'react-native';
import Animated, { FadeOut, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { PixelArt } from '../components/PixelArt';
import { hmat, zahrat } from '../audio/zvuk';
import { cs } from '../i18n/cs';
import { barvy, pismo } from '../theme';
import { Plocha, Pokyn, type HraProps } from './spolecne';
import { Bricho } from './Tukani';

const SL = 10;
const RA = 12;
const HOTOVO = 0.62;

/** Ultrazvukové srdce: měkké šedé odstíny, jako snímek z přístroje. */
const SRDCE_UZV = ['.ab.ba.', 'abcccba', 'bccwccb', '.bcccb.', '..bcb..', '...b...'];
const uzvBarvy = { a: '#6e6878', b: '#8d8796', c: '#b3adb9', w: '#e8e3ec' };

function Mrizka({ w, h, onPodil, vrstva, nastroj }: { w: number; h: number; onPodil: (p: number) => void; vrstva: (i: number, j: number, cw: number, ch: number) => string | null; nastroj: 'mys' | 'rucnik' }) {
  const cw = w / SL;
  const ch = h / RA;
  const [odkryto, setOdkryto] = useState<Set<number>>(() => new Set());
  const ref = useRef(odkryto);
  const nx = useSharedValue(-100);
  const ny = useSharedValue(-100);
  const posledniZvuk = useRef(0);

  const bunky = useMemo(() => {
    const b: { k: number; c: string }[] = [];
    for (let j = 0; j < RA; j++) for (let i = 0; i < SL; i++) {
      const c = vrstva(i, j, cw, ch);
      if (c) b.push({ k: j * SL + i, c });
    }
    return b;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, h]);

  const dotknout = (x: number, y: number) => {
    nx.set(x);
    ny.set(y);
    const r = Math.min(w, h) * 0.13;
    let zmena = false;
    const n = new Set(ref.current);
    for (const { k } of bunky) {
      if (n.has(k)) continue;
      const cx = (k % SL) * cw + cw / 2;
      const cy = Math.floor(k / SL) * ch + ch / 2;
      if (Math.hypot(cx - x, cy - y) < r) {
        n.add(k);
        zmena = true;
      }
    }
    if (!zmena) return;
    ref.current = n;
    setOdkryto(n);
    if (Date.now() - posledniZvuk.current > 180) {
      posledniZvuk.current = Date.now();
      void hmat.lehce();
    }
    onPodil(n.size / Math.max(1, bunky.length));
  };

  const pr = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => dotknout(e.nativeEvent.locationX, e.nativeEvent.locationY),
        onPanResponderMove: (e) => dotknout(e.nativeEvent.locationX, e.nativeEvent.locationY),
        onPanResponderRelease: () => {
          nx.set(-100);
          ny.set(-100);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bunky],
  );
  const styl = useAnimatedStyle(() => ({ transform: [{ translateX: nx.value - 30 }, { translateY: ny.value - 50 }] }));

  return (
    <View style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }} {...pr.panHandlers}>
      {bunky.map(({ k, c }) =>
        odkryto.has(k) ? null : (
          <Animated.View
            key={k}
            exiting={FadeOut.duration(220)}
            pointerEvents="none"
            style={{ position: 'absolute', left: (k % SL) * cw, top: Math.floor(k / SL) * ch, width: cw + 0.5, height: ch + 0.5, backgroundColor: c }}
          />
        ),
      )}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0 }, styl]}>
        <PixelArt sprite={nastroj} velikost={60} />
      </Animated.View>
    </View>
  );
}

export function Ultrazvuk({ onHotovo }: HraProps) {
  const [podil, setPodil] = useState(0);
  const hotovo = useRef(false);
  const [videt, setVidet] = useState(false);
  const nastavit = (p: number) => {
    setPodil(p);
    if (p >= HOTOVO && !hotovo.current) {
      hotovo.current = true;
      setVidet(true);
      zahrat('ding');
      void hmat.uspech();
      setTimeout(onHotovo, 1600);
    }
  };
  return (
    <View>
      <Plocha barva={barvy.plum}>
        {(w, h) => (
          <View style={{ width: w, height: h }}>
            {/* obrázek „zevnitř“: šedé srdce s jemnými kruhy jako na ultrazvuku */}
            <View style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ position: 'absolute', width: w * 0.9, height: w * 0.9, borderRadius: w, borderWidth: 18, borderColor: 'rgba(200,195,210,0.06)' }} />
              <View style={{ position: 'absolute', width: w * 0.62, height: w * 0.62, borderRadius: w, borderWidth: 12, borderColor: 'rgba(200,195,210,0.08)' }} />
              <PixelArt radky={SRDCE_UZV} velikost={Math.min(w, h) * 0.5} barvy={uzvBarvy} />
              <Text style={{ position: 'absolute', left: 12, top: 10, fontFamily: pismo.mono, fontSize: 11, color: 'rgba(251,244,230,0.5)' }}>UZV</Text>
            </View>
            {!videt ? (
              <Mrizka
                w={w}
                h={h}
                nastroj="mys"
                onPodil={nastavit}
                vrstva={(i, j, cw, ch) => {
                  // bříško: broskvová, okraje trochu tmavší
                  const dx = (i * cw + cw / 2 - w / 2) / (w / 2);
                  const dy = (j * ch + ch / 2 - h / 2) / (h / 2);
                  return dx * dx + dy * dy > 0.85 ? barvy.peachLip : barvy.peach;
                }}
              />
            ) : null}
          </View>
        )}
      </Plocha>
      <Pokyn barva={videt ? barvy.mintLip : barvy.fg2}>{videt ? cs.hry.rubNasel : `${cs.hry.rubJezdi} ${Math.round(Math.min(1, podil / HOTOVO) * 100)} %`}</Pokyn>
    </View>
  );
}

export function UtritGel({ onHotovo }: HraProps) {
  const [podil, setPodil] = useState(0);
  const hotovo = useRef(false);
  const [suche, setSuche] = useState(false);
  const nastavit = (p: number) => {
    setPodil(p);
    if (p >= HOTOVO + 0.1 && !hotovo.current) {
      hotovo.current = true;
      setSuche(true);
      zahrat('ding');
      void hmat.uspech();
      setTimeout(onHotovo, 1000);
    }
  };
  return (
    <View>
      <Plocha barva={barvy.peachLight}>
        {(w, h) => (
          <View style={{ width: w, height: h }}>
            <Bricho w={w} h={h} />
            {!suche ? (
              <Mrizka
                w={w}
                h={h}
                nastroj="rucnik"
                onPodil={nastavit}
                vrstva={(i, j, cw, ch) => {
                  const dx = (i * cw + cw / 2 - w / 2) / (w * 0.36);
                  const dy = (j * ch + ch / 2 - (h / 2 + 10)) / (h * 0.32);
                  if (dx * dx + dy * dy > 1) return null;
                  return (i + j) % 3 === 0 ? 'rgba(220,235,252,0.9)' : 'rgba(143,183,236,0.72)';
                }}
              />
            ) : null}
          </View>
        )}
      </Plocha>
      <Pokyn>{suche ? cs.lekce.hraHotova : `${cs.hry.utritJezdi} ${Math.round(Math.min(1, podil / (HOTOVO + 0.1)) * 100)} %`}</Pokyn>
    </View>
  );
}
