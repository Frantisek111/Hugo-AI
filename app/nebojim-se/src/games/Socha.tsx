/**
 * Socha (EKG): telefon leží v klidu 10 s (akcelerometr). Když je klid, kreslí se vlnky srdíčka, pohyb je zastaví.
 * Bez čidla (některé tablety, emulátor): drž prst na kroužku a nehýbej s ním.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { Accelerometer } from 'expo-sensors';
import Svg, { Path, Rect } from 'react-native-svg';
import { Maskot } from '../components/Maskot';
import { hmat, zahrat } from '../audio/zvuk';
import { cs } from '../i18n/cs';
import { barvy } from '../theme';
import { Plocha, Pokyn, type HraProps } from './spolecne';

const CIL = 10; // sekund
const KROK = 100; // ms

/** Body EKG křivky pro jeden úder (x 0..1, y −1..1). */
const UDER: [number, number][] = [
  [0, 0], [0.18, 0], [0.24, -0.12], [0.3, 0], [0.38, 0], [0.42, 0.2], [0.47, -0.95], [0.52, 0.45], [0.57, 0], [0.7, 0], [0.8, -0.22], [0.9, 0], [1, 0],
];

function krivka(w: number, h: number, hotovo: number) {
  const udery = 5;
  const sirka = w / udery;
  const stred = h / 2;
  const konecX = w * hotovo;
  let d = `M0 ${stred}`;
  for (let u = 0; u < udery; u++) {
    for (const [x, y] of UDER) {
      const px = u * sirka + x * sirka;
      if (px > konecX) return { d, x: konecX };
      d += ` L${px.toFixed(1)} ${(stred + y * h * 0.38).toFixed(1)}`;
    }
  }
  return { d, x: konecX };
}

export function Socha({ onHotovo }: HraProps) {
  const [cidlo, setCidlo] = useState<boolean | null>(null);
  const [cas, setCas] = useState(0); // desetiny sekundy v klidu
  const [hybe, setHybe] = useState(false);
  const [prst, setPrst] = useState(false);
  const [vPopredi, setVPopredi] = useState(AppState.currentState === 'active');
  const hotovo = cas >= CIL * 10;

  useEffect(() => {
    const stav = AppState.addEventListener('change', (novy) => {
      setVPopredi(novy === 'active');
      if (novy !== 'active') setPrst(false);
    });
    return () => stav.remove();
  }, []);

  const pridat = useCallback((klid: boolean) => {
    setHybe(!klid);
    if (klid) setCas((c) => Math.min(c + 1, CIL * 10));
  }, []);

  useEffect(() => {
    if (hotovo || !vPopredi) return;
    let aktivni = true;
    let s: ReturnType<typeof Accelerometer.addListener> | undefined;
    let posledni: { x: number; y: number; z: number } | undefined;
    void Accelerometer.isAvailableAsync().then((dostupne) => {
      if (!aktivni) return;
      setCidlo(dostupne);
      if (!dostupne) return;
      Accelerometer.setUpdateInterval(KROK);
      s = Accelerometer.addListener((a) => {
        if (!aktivni) return;
        const p = posledni;
        posledni = a;
        if (!p) return;
        const zmena = Math.abs(a.x - p.x) + Math.abs(a.y - p.y) + Math.abs(a.z - p.z);
        pridat(zmena < 0.05);
      });
    }).catch(() => {
      if (aktivni) setCidlo(false);
    });
    return () => {
      aktivni = false;
      s?.remove();
    };
  }, [hotovo, pridat, vPopredi]);

  // náhradní režim: prst na kroužku
  useEffect(() => {
    if (cidlo !== false || !prst || hotovo || !vPopredi) return;
    const t = setInterval(() => pridat(true), KROK);
    return () => clearInterval(t);
  }, [cidlo, prst, hotovo, pridat, vPopredi]);

  useEffect(() => {
    if (!hotovo || !vPopredi) return;
    zahrat('ding');
    void hmat.uspech();
    const konec = setTimeout(onHotovo, 900);
    return () => clearTimeout(konec);
  }, [hotovo, onHotovo, vPopredi]);

  // pohyb = jemné upozornění (jednou za chvíli)
  const varovano = useRef(0);
  useEffect(() => {
    if (hybe && Date.now() - varovano.current > 1500) {
      varovano.current = Date.now();
      void hmat.lehce();
    }
  }, [hybe]);

  const podil = cas / (CIL * 10);
  const zbyva = Math.ceil(CIL - cas / 10);
  const text =
    podil >= 1 ? cs.lekce.hraHotova : cidlo === false && !prst ? cs.hry.sochaBezCidla : hybe ? cs.hry.sochaPohyb : `${cs.hry.sochaDrz} ${zbyva} s`;

  return (
    <View>
      <Plocha barva={barvy.plum}>
        {(w, h) => {
          const k = krivka(w - 32, 140, podil);
          return (
            <View style={{ width: w, height: h, alignItems: 'center' }}>
              <View style={{ marginTop: 22 }}>
                <Svg width={w - 32} height={140}>
                  {/* mřížka obrazovky přístroje */}
                  {Array.from({ length: 8 }, (_, i) => (
                    <Rect key={i} x={((w - 32) / 8) * i} y={0} width={1} height={140} fill="rgba(251,244,230,0.08)" />
                  ))}
                  <Rect x={0} y={70} width={w - 32} height={1} fill="rgba(251,244,230,0.08)" />
                  <Path d={k.d} stroke={hybe ? barvy.peach : barvy.mint} strokeWidth={3} fill="none" strokeLinejoin="round" />
                  <Rect x={k.x - 3} y={0} width={6} height={140} fill={hybe ? 'rgba(247,185,138,0.25)' : 'rgba(95,201,168,0.18)'} />
                </Svg>
              </View>
              {cidlo === false ? (
                <Pressable
                  onPressIn={() => setPrst(true)}
                  onPressOut={() => {
                    setPrst(false);
                    if (!hotovo) setHybe(true);
                  }}
                  accessibilityLabel={cs.hry.sochaBezCidla}
                  style={{ marginTop: 26, width: 110, height: 110, borderRadius: 55, borderWidth: 4, borderColor: prst ? barvy.mint : barvy.lavLight, borderStyle: prst ? 'solid' : 'dashed', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Maskot nalada={podil >= 1 ? 'radost' : prst ? 'spi' : 'klid'} velikost={70} />
                </Pressable>
              ) : (
                <View style={{ marginTop: 30 }}>
                  <Maskot nalada={podil >= 1 ? 'radost' : hybe ? 'klid' : 'spi'} velikost={96} />
                </View>
              )}
            </View>
          );
        }}
      </Plocha>
      <Pokyn barva={hybe ? barvy.peachLip : barvy.ink}>{text}</Pokyn>
    </View>
  );
}
