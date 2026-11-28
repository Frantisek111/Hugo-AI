/** Moje nálepky: jedna za každý dokončený krok, plán a „Statečný pacient“ po skutečné návštěvě. */
import { ScrollView, Text, View } from 'react-native';
import { Hvezdy, MaxRika, Mono, Nadpis } from '../components/prvky';
import type { SpriteId } from '../components/sprites';
import { postupy, poradiVysetreni } from '../content/procedures';
import { cs } from '../i18n/cs';
import { useNav } from '../navigace';
import { nalepkaKroku, useStav } from '../store/store';
import { barvaVysetreni, barvy, pismo } from '../theme';
import { Nalepka, Obrazovka, ZpetTlacitko } from './spolecne';

function Polozka({ ikona, nazev, ma, i, barva }: { ikona: SpriteId; nazev: string; ma: boolean; i: number; barva?: string }) {
  return (
    <View style={{ width: '33.3%', alignItems: 'center', paddingVertical: 10, gap: 6 }} accessibilityLabel={ma ? nazev : `${nazev}, ${cs.sbirka.zamcena}`}>
      <Nalepka ikona={ikona} zamcena={!ma} natoceni={ma ? [-6, 4, -2, 7][i % 4] : 0} barva={barva} />
      <Text style={{ fontFamily: pismo.teloTucne, fontSize: 13, color: ma ? barvy.ink : barvy.greyText, textAlign: 'center' }} numberOfLines={2}>
        {ma ? nazev : cs.sbirka.zamcena}
      </Text>
    </View>
  );
}

export function Sbirka() {
  const nav = useNav();
  const nalepky = useStav((s) => s.nalepky);
  const vybrane = useStav((s) => s.vysetreni) ?? 'odber';
  const poradi = [vybrane, ...poradiVysetreni.filter((v) => v !== vybrane)];
  const pocet = nalepky.length;
  return (
    <Obrazovka>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, gap: 8 }}>
        <ZpetTlacitko onPress={nav.zpet} />
        <Nadpis velikost={24} style={{ flex: 1 }}>
          {cs.sbirka.nadpis}
        </Nadpis>
        <Hvezdy />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }}>
        <MaxRika id="sbirka.max" text={cs.sbirka.max(pocet)} nalada={pocet ? 'hrdy' : 'klid'} velikost={70} />

        <View style={{ backgroundColor: barvy.white, borderRadius: 20, borderWidth: 2, borderColor: barvy.line, paddingVertical: 8 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Polozka ikona="hvezda" nazev={cs.sbirka.plan} ma={nalepky.includes('plan')} i={0} barva={barvy.lavPale} />
            <Polozka ikona="medvidek" nazev={cs.sbirka.statecny} ma={nalepky.includes('statecny')} i={1} barva={barvy.pinkLight} />
          </View>
          {!nalepky.includes('statecny') ? (
            <Mono style={{ paddingHorizontal: 16, paddingBottom: 8 }}>{cs.sbirka.statecnyPopis}</Mono>
          ) : null}
        </View>

        {poradi.map((v) => {
          const p = postupy[v];
          const b = barvaVysetreni[v];
          return (
            <View key={v} style={{ gap: 6 }}>
              <Nadpis velikost={19}>{p.nazev}</Nadpis>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', backgroundColor: b.svetla, borderRadius: 20, paddingVertical: 6 }}>
                {p.kroky.map((k, i) => (
                  <Polozka key={k.id} ikona={k.nalepka.ikona} nazev={k.nalepka.nazev} ma={nalepky.includes(nalepkaKroku(v, k.id))} i={i} />
                ))}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </Obrazovka>
  );
}
