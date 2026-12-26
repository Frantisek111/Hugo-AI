/** Kam jdeme: tři velké obrázkové karty. Když přišlo vyšetření z kódu návštěvy, je předvybrané. */
import { ScrollView, View } from 'react-native';
import { DrzTlacitko, MaxRika, Mono, Nadpis, Telo, Tlacitko } from '../components/prvky';
import { PixelArt } from '../components/PixelArt';
import { postupy, poradiVysetreni } from '../content/procedures';
import { cs } from '../i18n/cs';
import { useNav } from '../navigace';
import { useStav, zmenit } from '../store/store';
import { barvaVysetreni, barvy } from '../theme';
import { rict } from '../audio/zvuk';
import { Obrazovka, ZpetTlacitko } from './spolecne';

export function Volba() {
  const nav = useNav();
  const vybrane = useStav((s) => s.vysetreni);
  const zNavstevy = useStav((s) => s.navsteva?.vysetreni);
  const hotovo = useStav((s) => s.hotovo);
  const rozdelano = useStav((s) => s.rozdelano);
  return (
    <Obrazovka>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }}>
        {nav.hloubka > 1 ? <ZpetTlacitko onPress={nav.zpet} /> : <View style={{ height: 16 }} />}
        <MaxRika id="volba.max" text={cs.volba.max} nalada="mluvi" />
        <Nadpis velikost={30}>{cs.volba.nadpis}</Nadpis>
        {poradiVysetreni.map((v) => {
          const p = postupy[v];
          const b = barvaVysetreni[v];
          return (
            <Tlacitko
              key={v}
              varianta="bila"
              vybrane={vybrane === v}
              vyska={124}
              label={p.nazev + '. ' + p.popisDite}
              onPress={() => {
                rict(`volba.${v}`, `${p.nazev}. ${p.popisDite}`);
                zmenit(() => ({ vysetreni: v }));
                if (nav.hloubka > 1) nav.zpet();
                else nav.nahradit({ jmeno: 'mapa' });
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 12, width: '100%' }}>
                <View style={{ width: 86, height: 86, borderRadius: 22, backgroundColor: b.svetla, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 4, borderBottomColor: b.hlavni }}>
                  <PixelArt sprite={p.ikona} velikost={62} />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Nadpis velikost={23}>{p.nazev}</Nadpis>
                  <Telo velikost={14} barva={barvy.fg2}>
                    {p.popisDite}
                  </Telo>
                  {zNavstevy === v ? <Mono barva={barvy.lavText}>{cs.volba.zKodu}</Mono> : null}
                  {hotovo[v].length || rozdelano[v] ? <Mono barva={barvy.potvrzeni}>{cs.mapa.pokrok(hotovo[v].length, p.kroky.length)}</Mono> : null}
                </View>
              </View>
            </Tlacitko>
          );
        })}
        <DrzTlacitko text={cs.mapa.proRodice} onHotovo={() => nav.jit({ jmeno: 'rodic' })} />
      </ScrollView>
    </Obrazovka>
  );
}
