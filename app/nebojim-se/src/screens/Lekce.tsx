/**
 * Lekce jednoho kroku: 1 Co se stane → 2 Co uvidíš / uslyšíš / ucítíš → 3 Zkusíme to nanečisto → 4 otázka → oslava.
 * Při návratu otevřeme stejnou kartu. Samotná hra se spustí od začátku.
 */
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { FadeOut, FadeInRight, useReducedMotion } from 'react-native-reanimated';
import { MaxRika, Mono, Nadpis, Postup, Telo, Tlacitko, ZvukTlacitko } from '../components/prvky';
import { ListZdola, Oslava } from '../components/Oslava';
import { PixelArt } from '../components/PixelArt';
import type { SpriteId } from '../components/sprites';
import { postupy, type Krok, type Vysetreni } from '../content/procedures';
import { hry } from '../games';
import { cs } from '../i18n/cs';
import { useNav } from '../navigace';
import { dokoncitKrok, ulozitLekci, ziskat } from '../store/store';
import type { CastLekce } from '../store/obnova';
import { odeslatPripravu } from '../net/zive';
import { idKroku, vjemText } from '../audio/texty';
import { umlcet } from '../audio/zvuk';
import { barvaVysetreni, barvy } from '../theme';
import { Obrazovka, Scena, ZavritTlacitko } from './spolecne';

type Karta = CastLekce | 'oslava';
const PORADI: Karta[] = ['co', 'vjem', 'hra', 'otazka', 'oslava'];

// Výsledek žije jen na kartě hry. Doběhnutý časovač nesmí potvrdit následující otázku.
function Trenink({ v, k, zpet, dal }: { v: Vysetreni; k: Krok; zpet: () => void; dal: () => void }) {
  const [hotovo, setHotovo] = useState(false);
  const dokoncit = useCallback(() => setHotovo(true), []);
  const Hra = hry[k.dite.hra];
  return (
    <>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 24 }}>
        <Nadpis velikost={26}>{cs.lekce.hra}</Nadpis>
        <MaxRika id={idKroku(v, k.id, 'hra')} text={k.dite.hraUvod} nalada="mluvi" velikost={60} />
        <Hra onHotovo={dokoncit} />
      </ScrollView>
      {hotovo ? (
        <ListZdola dobre nadpis={cs.lekce.super} text={cs.lekce.hraHotova} tlacitko={cs.obecne.pokracovat} onDal={dal} />
      ) : (
        <View style={{ padding: 12, flexDirection: 'row', gap: 10 }}>
          <Tlacitko text={cs.obecne.zpet} varianta="bila" vyska={48} velikostTextu={16} onPress={zpet} />
          <Tlacitko text={cs.lekce.bezHry} varianta="bila" style={{ flex: 1 }} vyska={48} velikostTextu={15} onPress={dal} />
        </View>
      )}
    </>
  );
}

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
  const [karta, setKarta] = useState<Karta>(() => {
    const rozdelano = ziskat().rozdelano[vysetreni];
    return rozdelano?.krok === k.id ? rozdelano.karta : 'co';
  });
  const [list, setList] = useState<null | { dobre: boolean; nadpis: string; text?: string }>(null);
  const [vybrana, setVybrana] = useState<number | null>(null);
  const [nova, setNova] = useState(false);

  const index = PORADI.indexOf(karta);
  const prejit = (n: Karta) => {
    umlcet();
    setList(null);
    setVybrana(null);
    if (n === 'oslava') {
      setNova(dokoncitKrok(vysetreni, k.id));
      void odeslatPripravu();
    } else ulozitLekci(vysetreni, { krok: k.id, karta: n });
    setKarta(n);
  };
  const dalsi = () => prejit(PORADI[index + 1]);
  const zpet = () => prejit(PORADI[index - 1]);

  const vstup = omezit ? undefined : FadeInRight.duration(180);
  const vystup = omezit ? undefined : FadeOut.duration(140);

  const zavrit = () => {
    umlcet();
    nav.zpet();
  };

  return (
    <Obrazovka>
      {karta !== 'oslava' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 }}>
          <ZavritTlacitko onPress={zavrit} label={cs.lekce.pauza} barva={barvy.fg2} />
          <Postup hodnota={(index + 1) / 4} />
          <Mono>{cs.lekce.cast(index + 1)}</Mono>
          <ZvukTlacitko />
        </View>
      ) : null}

      <Animated.View key={karta} entering={vstup} exiting={vystup} style={{ flex: 1 }}>
        {karta === 'co' ? (
          <ScrollView contentContainerStyle={{ padding: 20, gap: 18, paddingBottom: 24 }}>
            <Mono>{`${p.nazev}, ${cs.lekce.co.toLowerCase()}`}</Mono>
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

        {karta === 'hra' ? <Trenink v={vysetreni} k={k} zpet={zpet} dal={dalsi} /> : null}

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
                  <View style={{ flex: 1, alignItems: 'center', gap: 12, paddingVertical: 12 }}>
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

      {karta !== 'oslava' && karta !== 'hra' && !list ? (
        <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, flexDirection: 'row', gap: 10 }}>
          {index > 0 ? <Tlacitko text={cs.obecne.zpet} varianta="bila" vyska={48} velikostTextu={16} onPress={zpet} /> : null}
          {karta !== 'otazka' ? <Tlacitko text={cs.obecne.pokracovat} style={{ flex: 1 }} onPress={dalsi} /> : null}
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
