/** Můj statečný plán: tři otázky po jedné, velké obrázkové dlaždice, na konci karta plánu a nálepka. */
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { FadeIn, SlideInRight, useReducedMotion } from 'react-native-reanimated';
import { Karta, MaxRika, Mono, Nadpis, Postup, Telo, Tlacitko, ZvukTlacitko } from '../components/prvky';
import { Maskot } from '../components/Maskot';
import { Oslava } from '../components/Oslava';
import { PixelArt } from '../components/PixelArt';
import { planOtazky, textPlanu, type Plan as PlanT } from '../content/procedures';
import { cs } from '../i18n/cs';
import { useNav } from '../navigace';
import { useStav, ulozitPlan } from '../store/store';
import { odeslatPripravu } from '../net/zive';
import { barvy } from '../theme';
import { umlcet } from '../audio/zvuk';
import { Obrazovka, ZavritTlacitko } from './spolecne';

type Krok = 'divat' | 'pomoc' | 'ruka' | 'shrnuti' | 'oslava';
const KROKY: Krok[] = ['divat', 'pomoc', 'ruka', 'shrnuti'];

export function PlanKarta({ plan, maly }: { plan: PlanT; maly?: boolean }) {
  const ikony = [
    planOtazky.divat.moznosti.find((m) => m.id === plan.divat)?.ikona,
    ...plan.pomoc.map((id) => planOtazky.pomoc.moznosti.find((m) => m.id === id)?.ikona),
    planOtazky.ruka.moznosti.find((m) => m.id === plan.ruka)?.ikona,
  ].filter(Boolean);
  const text = textPlanu(plan);
  return (
    <Karta barva={barvy.lavPale} style={{ borderColor: barvy.lavLight, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {maly ? null : <Maskot nalada="hrdy" velikost={60} />}
        <Nadpis velikost={maly ? 18 : 22}>{cs.plan.nadpis}</Nadpis>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {ikony.map((ik, i) => (
          <View key={i} style={{ width: maly ? 44 : 56, height: maly ? 44 : 56, borderRadius: 14, backgroundColor: barvy.white, alignItems: 'center', justifyContent: 'center' }}>
            <PixelArt sprite={ik!} velikost={maly ? 30 : 38} />
          </View>
        ))}
      </View>
      <Telo tucne velikost={maly ? 16 : 19}>
        {text.charAt(0).toUpperCase() + text.slice(1)}
      </Telo>
    </Karta>
  );
}

export function Plan() {
  const nav = useNav();
  const omezit = useReducedMotion();
  const ulozeny = useStav((s) => s.plan);
  const pripojeno = useStav((s) => !!s.navsteva);
  const [krok, setKrok] = useState<Krok>('divat');
  const [plan, setPlan] = useState<{ divat?: PlanT['divat']; pomoc: string[]; ruka?: string }>(() => ulozeny ?? { pomoc: [] });
  const [nova, setNova] = useState(false);
  const [odeslano, setOdeslano] = useState<boolean | null>(null);

  const dal = (k: Krok) => setKrok(k);
  const i = KROKY.indexOf(krok);
  const vstup = omezit ? FadeIn.duration(200) : SlideInRight.springify().damping(16);

  if (krok === 'oslava') {
    return (
      <Obrazovka>
        <Oslava
          ikona="hvezda"
          nazev={cs.sbirka.plan}
          nova={nova}
          onDal={() => nav.zpet()}
          horni={pripojeno ? <Mono barva={odeslano ? barvy.mintLip : barvy.fg2}>{odeslano ? cs.plan.odeslano : cs.plan.ceka}</Mono> : null}
        />
      </Obrazovka>
    );
  }

  return (
    <Obrazovka>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 }}>
        <ZavritTlacitko
          onPress={() => {
            umlcet();
            nav.zpet();
          }}
        />
        <Postup hodnota={i / 3} />
        <ZvukTlacitko />
      </View>
      <Animated.View key={krok} entering={vstup} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 24 }}>
          {krok === 'divat' || krok === 'pomoc' || krok === 'ruka' ? (
            <>
              <Nadpis velikost={26}>{cs.plan.nadpis}</Nadpis>
              {krok === 'divat' ? <Telo barva={barvy.fg2}>{cs.plan.max}</Telo> : null}
              <MaxRika id={`plan.${krok}`} text={planOtazky[krok].text} nalada="mluvi" velikost={72} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                {planOtazky[krok].moznosti.map((m) => {
                  const vybrano = krok === 'pomoc' ? plan.pomoc.includes(m.id) : plan[krok] === m.id;
                  return (
                    <Tlacitko
                      key={m.id}
                      varianta={vybrano ? 'lav' : 'bila'}
                      vybrane={vybrano}
                      vyska={150}
                      label={m.text}
                      style={{ width: '47.5%' }}
                      onPress={() => {
                        if (krok === 'pomoc') {
                          setPlan((p) => {
                            if (p.pomoc.includes(m.id)) return { ...p, pomoc: p.pomoc.filter((x) => x !== m.id) };
                            return { ...p, pomoc: [...p.pomoc, m.id].slice(-2) };
                          });
                        } else {
                          setPlan((p) => ({ ...p, [krok]: m.id }));
                          setTimeout(() => dal(krok === 'divat' ? 'pomoc' : 'shrnuti'), 380);
                        }
                      }}
                    >
                      <View style={{ alignItems: 'center', gap: 10, paddingVertical: 10 }}>
                        <PixelArt sprite={m.ikona} velikost={64} />
                        <Telo tucne center velikost={16} barva={vybrano ? barvy.white : barvy.ink}>
                          {m.text}
                        </Telo>
                      </View>
                    </Tlacitko>
                  );
                })}
              </View>
              {krok === 'pomoc' ? <Tlacitko text={cs.obecne.pokracovat} disabled={plan.pomoc.length === 0} onPress={() => dal('ruka')} /> : null}
            </>
          ) : null}

          {krok === 'shrnuti' && plan.divat && plan.ruka ? (
            <>
              <MaxRika id="plan.hotovo" text={cs.plan.hotovo} nalada="hrdy" />
              <PlanKarta plan={{ divat: plan.divat, pomoc: plan.pomoc, ruka: plan.ruka }} />
              <Tlacitko
                text={cs.plan.ulozit}
                varianta="mint"
                onPress={async () => {
                  const p = { divat: plan.divat!, pomoc: plan.pomoc, ruka: plan.ruka! };
                  setNova(ulozitPlan(p));
                  setKrok('oslava');
                  if (pripojeno) setOdeslano(await odeslatPripravu());
                }}
              />
              <Tlacitko text={cs.plan.upravit} varianta="bila" onPress={() => dal('divat')} />
            </>
          ) : null}
        </ScrollView>
      </Animated.View>
    </Obrazovka>
  );
}
