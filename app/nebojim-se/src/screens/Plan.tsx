/** Můj statečný plán: tři otázky po jedné, velké obrázkové dlaždice, na konci karta plánu a nálepka. */
import { useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import Animated, { FadeInRight, useReducedMotion } from 'react-native-reanimated';
import { Karta, MaxRika, Mono, Nadpis, Postup, Telo, Tlacitko, ZvukTlacitko } from '../components/prvky';
import { Maskot } from '../components/Maskot';
import { Oslava } from '../components/Oslava';
import { PixelArt } from '../components/PixelArt';
import { planOtazky, textPlanu, type Plan as PlanT } from '../content/procedures';
import { cs } from '../i18n/cs';
import { useNav } from '../navigace';
import { useStav, ulozitPlan, zmenit } from '../store/store';
import type { RozdelanyPlan } from '../store/obnova';
import { odeslatPripravu } from '../net/zive';
import { barvy } from '../theme';
import { umlcet } from '../audio/zvuk';
import { Obrazovka, ZavritTlacitko } from './spolecne';

const KROKY: RozdelanyPlan['krok'][] = ['divat', 'pomoc', 'ruka', 'shrnuti'];
const POCET_OTAZEK = KROKY.length - 1;

export function PlanKarta({ plan, maly }: { plan: PlanT; maly?: boolean }) {
  const ikony = [
    planOtazky.divat.moznosti.find((m) => m.id === plan.divat)?.ikona,
    ...plan.pomoc.map((id) => planOtazky.pomoc.moznosti.find((m) => m.id === id)?.ikona),
    planOtazky.ruka.moznosti.find((m) => m.id === plan.ruka)?.ikona,
  ].filter(Boolean);
  return (
    <Karta barva={barvy.lavPale} style={{ borderColor: barvy.lavLight, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {maly ? null : <Maskot nalada="hrdy" velikost={60} />}
        <Nadpis velikost={maly ? 18 : 22} style={{ flex: 1 }}>{cs.plan.nadpis}</Nadpis>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {ikony.map((ik, i) => (
          <View key={i} style={{ width: maly ? 44 : 52, height: maly ? 44 : 52, borderRadius: 14, backgroundColor: barvy.white, alignItems: 'center', justifyContent: 'center' }}>
            <PixelArt sprite={ik!} velikost={maly ? 30 : 38} />
          </View>
        ))}
      </View>
      <Telo tucne velikost={maly ? 16 : 19}>
        {textPlanu(plan, true)}.
      </Telo>
    </Karta>
  );
}

export function Plan() {
  const nav = useNav();
  const omezit = useReducedMotion();
  const { width, fontScale } = useWindowDimensions();
  const radky = width / fontScale < 360;
  const ulozeny = useStav((s) => s.plan);
  const navrh = useStav((s) => s.rozdelanyPlan);
  const problem = useStav((s) => s.chybaUlozeni);
  const [nova, setNova] = useState<boolean | null>(null);
  const plan: RozdelanyPlan = navrh ?? (ulozeny ? { ...ulozeny, krok: 'shrnuti' } : { pomoc: [], krok: 'divat' });
  const { krok } = plan;
  const upravit = (zmena: Partial<RozdelanyPlan>) => zmenit(() => ({ rozdelanyPlan: { ...plan, ...zmena } }));
  const dal = (dalsi: RozdelanyPlan['krok']) => {
    umlcet();
    upravit({ krok: dalsi });
  };
  const i = KROKY.indexOf(krok);
  const shrnuti = krok === 'shrnuti';
  const cislo = Math.min(i + 1, POCET_OTAZEK);
  const vstup = omezit ? undefined : FadeInRight.duration(180);
  const nahled = !navrh && !!ulozeny;

  if (nova !== null) {
    return (
      <Obrazovka>
        <Oslava
          ikona="hvezda"
          nazev={cs.sbirka.plan}
          nova={nova}
          onDal={() => nav.zpet()}
          horni={problem ? null : <Telo center barva={barvy.potvrzeni}>{cs.plan.vTelefonu}</Telo>}
        />
      </Obrazovka>
    );
  }

  return (
    <Obrazovka>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 }}>
        <ZavritTlacitko
          label={nahled ? cs.obecne.zavrit : cs.plan.zavrit}
          barva={barvy.fg2}
          onPress={() => {
            umlcet();
            nav.zpet();
          }}
        />
        <Postup hodnota={cislo / POCET_OTAZEK} />
        <View accessibilityLiveRegion="polite">
          <Mono>{shrnuti ? 'Shrnutí' : `Otázka ${cislo} ze ${POCET_OTAZEK}`}</Mono>
        </View>
        <ZvukTlacitko />
      </View>
      <Animated.View key={krok} entering={vstup} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ alignSelf: 'center', width: '100%', maxWidth: 640, padding: 20, gap: 16, paddingBottom: 24 }}>
          {!shrnuti ? (
            <>
              <Nadpis velikost={26}>{cs.plan.nadpis}</Nadpis>
              {krok === 'divat' ? <Telo barva={barvy.fg2}>{cs.plan.max}</Telo> : null}
              <MaxRika id={`plan.${krok}`} text={planOtazky[krok].text} nalada="mluvi" velikost={72} />
              {krok === 'pomoc' ? (
                <View accessibilityLiveRegion="polite">
                  <Telo velikost={15} barva={barvy.fg2}>
                    {plan.pomoc.length === 2 ? cs.plan.jenDve : `Vybráno ${plan.pomoc.length}`}
                  </Telo>
                </View>
              ) : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                {planOtazky[krok].moznosti.map((m) => {
                  const vybrano = krok === 'pomoc' ? plan.pomoc.includes(m.id) : plan[krok] === m.id;
                  const zakazano = !vybrano && krok === 'pomoc' && plan.pomoc.length >= 2;
                  return (
                    <Tlacitko
                      key={m.id}
                      varianta={vybrano ? 'lav' : 'bila'}
                      vybrane={vybrano}
                      disabled={zakazano}
                      vyska={radky ? 72 : 136}
                      label={m.id === 'bez' ? 'Bez držení za ruku' : m.id === 'jiny' ? 'Někdo jiný, komu věřím' : m.text}
                      style={{ flexBasis: radky ? '100%' : '46%', flexGrow: 1 }}
                      onPress={() => {
                        if (krok === 'pomoc') {
                          upravit({ pomoc: vybrano ? plan.pomoc.filter((x) => x !== m.id) : [...plan.pomoc, m.id] });
                        } else upravit({ [krok]: m.id });
                      }}
                    >
                      <View style={{ flex: 1, flexDirection: radky ? 'row' : 'column', alignItems: 'center', gap: radky ? 16 : 8, paddingVertical: 10 }}>
                        <View style={{ width: radky ? 48 : 64, height: radky ? 48 : 64, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: vybrano ? barvy.white : 'transparent' }}>
                          <PixelArt sprite={m.ikona} velikost={radky ? 40 : 52} />
                          {vybrano ? (
                            <View style={{ position: 'absolute', top: -4, right: -8, width: 22, height: 22, borderRadius: 11, backgroundColor: barvy.potvrzeni, alignItems: 'center', justifyContent: 'center' }}>
                              <PixelArt sprite="check" velikost={16} />
                            </View>
                          ) : null}
                        </View>
                        <Telo tucne center={!radky} style={{ flexShrink: 1 }} velikost={16} barva={vybrano ? barvy.white : zakazano ? barvy.fg2 : barvy.ink}>
                          {m.text}
                        </Telo>
                      </View>
                    </Tlacitko>
                  );
                })}
              </View>
            </>
          ) : null}

          {shrnuti && plan.divat && plan.ruka ? (
            <>
              <MaxRika id={nahled ? 'plan.ulozeny' : 'plan.hotovo'} text={nahled ? cs.plan.ulozeny : cs.plan.hotovo} nalada="hrdy" />
              <PlanKarta plan={{ divat: plan.divat, pomoc: plan.pomoc, ruka: plan.ruka }} />
              <Tlacitko text={cs.plan.upravit} varianta="bila" onPress={() => dal('divat')} />
            </>
          ) : null}
        </ScrollView>
      </Animated.View>
      <View style={{ alignSelf: 'center', width: '100%', maxWidth: 640, padding: 16, flexDirection: 'row', gap: 10 }}>
        {i > 0 && !nahled ? <Tlacitko text={cs.obecne.zpet} varianta="bila" velikostTextu={16} onPress={() => dal(KROKY[i - 1])} /> : null}
        {shrnuti ? (
          <Tlacitko
            text={nahled ? cs.lekce.zpetNaMapu : cs.plan.ulozit}
            style={{ flex: 1 }}
            varianta="mint"
            disabled={!nahled && (!plan.divat || !plan.ruka || !plan.pomoc.length)}
            onPress={() => {
              if (nahled) return nav.zpet();
              if (!plan.divat || !plan.ruka || !plan.pomoc.length) return;
              setNova(ulozitPlan({ divat: plan.divat, pomoc: plan.pomoc, ruka: plan.ruka }));
              void odeslatPripravu();
            }}
          />
        ) : (
          <Tlacitko
            text={krok === 'ruka' ? 'Shrnutí' : radky ? 'Dál' : cs.obecne.pokracovat}
            label={krok === 'ruka' ? 'Shrnutí plánu' : undefined}
            style={{ flex: 1 }}
            disabled={!plan[krok]?.length}
            onPress={() => dal(KROKY[i + 1])}
          />
        )}
      </View>
    </Obrazovka>
  );
}
