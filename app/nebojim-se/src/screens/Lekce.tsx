/**
 * Lekce jednoho kroku: 1 Co se stane → 2 Co uvidíš / uslyšíš / ucítíš → 3 Zkusíme to nanečisto → 4 otázka → oslava.
 * Nahoře tlustý ukazatel postupu, dole zpětná vazba jako list. Po oslavě se krok uloží a pošle do centra.
 */
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInRight, SlideOutLeft, useReducedMotion } from 'react-native-reanimated';
import { MaxRika, Mono, Nadpis, Postup, Telo, Tlacitko, ZvukTlacitko } from '../components/prvky';
import { ListZdola, Oslava } from '../components/Oslava';
import { PixelArt } from '../components/PixelArt';
import type { SpriteId } from '../components/sprites';
import { postupy, type Vysetreni } from '../content/procedures';
import { hry } from '../games';
import { cs } from '../i18n/cs';
import { useNav } from '../navigace';
import { dokoncitKrok } from '../store/store';
import { odeslatPripravu } from '../net/zive';
import { idKroku, vjemText } from '../audio/texty';
import { umlcet } from '../audio/zvuk';
import { barvaVysetreni, barvy } from '../theme';
import { Obrazovka, Scena, ZavritTlacitko } from './spolecne';

type Karta = 'co' | 'vjem' | 'hra' | 'otazka' | 'oslava';
const PORADI: Karta[] = ['co', 'vjem', 'hra', 'otazka', 'oslava'];

function Vjem({ ikona, nadpis, text, barva }: { ikona: SpriteId; nadpis: string; text: string; barva: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: barvy.white, borderRadius: 20, borderWidth: 2, borderColor: barvy.line, padding: 12 }}>
      <View style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: barva, alignItems: 'center', justifyContent: 'center' }}>
        <PixelArt sprite={ikona} velikost={44} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Mono>{nadpis}</Mono>
        <Telo tucne velikost={17}>
          {text}
        </Telo>
      </View>
    </View>
  );
}

export function Lekce({ vysetreni, krok }: { vysetreni: Vysetreni; krok: string }) {
  const nav = useNav();
  const omezit = useReducedMotion();
  const p = postupy[vysetreni];
  const k = useMemo(() => p.kroky.find((x) => x.id === krok) ?? p.kroky[0], [p, krok]);
  const b = barvaVysetreni[vysetreni];
  const [karta, setKarta] = useState<Karta>('co');
  const [list, setList] = useState<null | { dobre: boolean; nadpis: string; text?: string }>(null);
  const [vybrana, setVybrana] = useState<number | null>(null);
  const [nova, setNova] = useState(false);

  const index = PORADI.indexOf(karta);
  const dalsi = useCallback(() => {
    setList(null);
    setVybrana(null);
    const n = PORADI[PORADI.indexOf(karta) + 1];
    if (n === 'oslava') {
      setNova(dokoncitKrok(vysetreni, k.id));
      void odeslatPripravu();
    }
    setKarta(n);
  }, [karta, vysetreni, k.id]);

  const hraHotova = useCallback(() => setList({ dobre: true, nadpis: cs.lekce.super, text: cs.lekce.hraHotova }), []);
  const Hra = hry[k.dite.hra];

  const vstup = omezit ? FadeIn.duration(220) : SlideInRight.springify().damping(16);
  const vystup = omezit ? FadeOut.duration(150) : SlideOutLeft.duration(180);

  const zavrit = () => {
    umlcet();
    nav.zpet();
  };

  return (
    <Obrazovka>
      {karta !== 'oslava' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 }}>
          <ZavritTlacitko onPress={zavrit} label={cs.lekce.opustit} />
          <Postup hodnota={index / 4} />
          <ZvukTlacitko />
        </View>
      ) : null}

      <Animated.View key={karta} entering={vstup} exiting={vystup} style={{ flex: 1 }}>
        {karta === 'co' ? (
          <ScrollView contentContainerStyle={{ padding: 20, gap: 18, paddingBottom: 24 }}>
            <Mono barva={b.ret}>{`${p.nazev}, ${cs.lekce.co.toLowerCase()}`}</Mono>
            <Nadpis velikost={30}>{k.nazev}</Nadpis>
            <Scena ikona={k.ikona} barva={b.svetla} ret={b.hlavni} />
            <MaxRika id={idKroku(vysetreni, k.id, 'co')} text={k.dite.co} nalada="mluvi" />
          </ScrollView>
        ) : null}

        {karta === 'vjem' ? (
          <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 24 }}>
            <Nadpis velikost={28}>{cs.lekce.vjem}</Nadpis>
            <Vjem ikona="oko" nadpis={cs.lekce.vidis} text={k.dite.vidis} barva={b.svetla} />
            <Vjem ikona="ucho" nadpis={cs.lekce.slysis} text={k.dite.slysis} barva={b.svetla} />
            <Vjem ikona="ruka" nadpis={cs.lekce.citis} text={k.dite.citis} barva={b.svetla} />
            <MaxRika id={idKroku(vysetreni, k.id, 'vjem')} text={vjemText(k)} nalada="mluvi" velikost={64} style={{ marginTop: 8 }} />
          </ScrollView>
        ) : null}

        {karta === 'hra' ? (
          <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 140 }} scrollEnabled={false}>
            <Nadpis velikost={26}>{cs.lekce.hra}</Nadpis>
            <MaxRika id={idKroku(vysetreni, k.id, 'hra')} text={k.dite.hraUvod} nalada="mluvi" velikost={60} />
            <Hra onHotovo={hraHotova} />
          </ScrollView>
        ) : null}

        {karta === 'otazka' ? (
          <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 200 }}>
            <Mono>{cs.lekce.otazka}</Mono>
            <MaxRika id={idKroku(vysetreni, k.id, 'otazka')} text={k.otazka.text} nalada="mluvi" />
            <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
              {k.otazka.odpovedi.map((o, i) => (
                <Tlacitko
                  key={o.text}
                  varianta={vybrana === i ? (o.spravne ? 'mint' : 'peach') : 'bila'}
                  vybrane={vybrana === i}
                  vyska={170}
                  label={o.text}
                  style={{ flex: 1, minWidth: 140 }}
                  onPress={() => {
                    if (list) return;
                    setVybrana(i);
                    setList(o.spravne ? { dobre: true, nadpis: cs.lekce.super, text: cs.lekce.spravne } : { dobre: false, nadpis: cs.lekce.znovu, text: cs.lekce.spatne });
                  }}
                >
                  <View style={{ alignItems: 'center', gap: 12, paddingVertical: 12 }}>
                    <PixelArt sprite={o.ikona} velikost={76} />
                    <Telo tucne center velikost={17}>
                      {o.text}
                    </Telo>
                  </View>
                </Tlacitko>
              ))}
            </View>
          </ScrollView>
        ) : null}

        {karta === 'oslava' ? (
          <Oslava ikona={k.nalepka.ikona} nazev={k.nalepka.nazev} nova={nova} onDal={() => nav.zpet()} />
        ) : null}
      </Animated.View>

      {(karta === 'co' || karta === 'vjem') && !list ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16 }}>
          <Tlacitko text={cs.obecne.pokracovat} varianta="lav" onPress={dalsi} />
        </View>
      ) : null}

      {list ? (
        <ListZdola
          dobre={list.dobre}
          nadpis={list.nadpis}
          text={list.text}
          tlacitko={list.dobre ? cs.obecne.pokracovat : cs.obecne.zkusitZnovu}
          onDal={() => {
            if (list.dobre) dalsi();
            else {
              setList(null);
              setVybrana(null);
            }
          }}
        />
      ) : null}
    </Obrazovka>
  );
}
