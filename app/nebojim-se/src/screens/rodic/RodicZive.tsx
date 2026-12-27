/** Návštěva ukazuje jen povolené zprávy centra. Sdílení domácí přípravy vyžaduje souhlas pro tuto návštěvu. */
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { Karta, Mono, Nadpis, Telo, Tlacitko } from '../../components/prvky';
import { Maskot, type Nalada } from '../../components/Maskot';
import { PixelArt } from '../../components/PixelArt';
import { postupy, textPlanu, type Vysetreni } from '../../content/procedures';
import { cs } from '../../i18n/cs';
import { jeVysetreni, nazevNavstevy } from '../../store/obnova';
import { useStav } from '../../store/store';
import { obnovitSpojeni, sdiletPripravu, useZive, zastavitSdileni, type Udalost, type Zive } from '../../net/zive';
import { barvy, pismo } from '../../theme';
import { Stepper } from './Stepper';
import { casNedostupny, hodinaNaOddeleni, terminNavstevy } from './termin';

const c = cs.rodic.zive;

function nazevKroku(v: Vysetreni | null, krok: string) {
  return v ? postupy[v].kroky.find((k) => k.id === krok)?.nazev ?? 'Vyšetření'
    : krok === 'priprava' ? 'Příprava' : krok === 'hotovo' ? 'Hotovo' : 'Zákrok';
}

function popisUdalosti(u: Udalost, v: Vysetreni | null, bezVysetreni: boolean) {
  switch (u.typ) {
    case 'krok':
      return nazevKroku(v, u.krok);
    case 'strach':
      if (bezVysetreni) return `Strach – ${u.hodnota} z 5`;
      return `Strach ${u.kdy === 'po' ? 'po vyšetření' : u.kdy === 'pred' ? 'před vyšetřením' : 'během vyšetření'} – ${u.hodnota} z 5`;
    case 'pruvodce':
      return (u.jak === 'zkouska' ? 'Vyzkoušeno nanečisto – ' : 'Vysvětleno – ') + nazevKroku(v, u.krok);
    case 'plan':
      return 'Plán – ' + u.text;
    case 'prosba':
      return 'Prosba – ' + u.text + (u.vyrizeno ? ' (vyřízeno)' : '');
    case 'hotovo':
      return bezVysetreni ? 'Návštěva je za vámi' : c.hotovoNadpis;
    default:
      return null;
  }
}

function Strach({ pred, po }: { pred: number | null; po: number | null }) {
  if (pred === null && po === null) return null;
  return (
    <Karta style={{ gap: 12 }}>
      <Telo tucne>{c.strach}</Telo>
      {([['Před', pred], ['Po', po]] as const).map(([kdy, hodnota]) => (
        <View key={kdy} accessible accessibilityLabel={kdy + (hodnota === null ? ', bez údaje' : ', ' + hodnota + ' z 5')}
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
          <Telo velikost={15}>{kdy}</Telo>
          <View style={{ flexDirection: 'row', gap: 5, alignItems: 'flex-end' }}>
            {[16, 23, 26, 23, 18].map((vyska, i) => (
              <View key={i} style={{ width: 12, height: vyska, borderRadius: 6, backgroundColor: hodnota !== null && i < hodnota ? barvy.lavLip : barvy.grey }} />
            ))}
          </View>
          <Telo velikost={15} barva={barvy.fg2}>{hodnota === null ? 'Bez údaje' : hodnota + ' z 5'}</Telo>
        </View>
      ))}
    </Karta>
  );
}

function StavHuga({ z, bezVysetreni }: { z: Zive; bezVysetreni: boolean }) {
  const { max, stav } = z;
  const nalada: Nalada = stav === 'hotovo' ? 'hrdy' : max?.online === false ? 'spi'
    : max?.cinnost === 'dycha' ? 'dych' : max?.cinnost === 'povida' ? 'mluvi' : 'klid';
  const poNavsteve = bezVysetreni ? 'Návštěva je za vámi' : c.hotovoNadpis;
  const text = stav === 'hotovo' ? poNavsteve : !max ? (stav === 'ceka' ? c.cekame : 'Návštěva probíhá')
    : !max.online ? 'Hugo není připojený' : max.cinnost === 'dycha' ? 'Hugo s dítětem dýchá'
    : max.cinnost === 'povida' ? 'Hugo si s dítětem povídá' : 'Hugo je připojený';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Maskot nalada={nalada} velikost={66} />
      <View style={{ flex: 1, gap: 4 }} accessibilityLiveRegion="polite">
        <Nadpis velikost={21}>{text}</Nadpis>
        {stav === 'hotovo' ? <Telo velikost={15}>{z.hotovo?.text || c.pochvalte}</Telo> : null}
      </View>
    </View>
  );
}

function Sdileni({ v, jmeno, vazba }: { v: Vysetreni; jmeno: string; vazba: string }) {
  const sdileni = useStav((s) => s.sdileni);
  const ceka = useStav((s) => !!s.fronta);
  const plan = useStav((s) => s.plan);
  const hotovo = useStav((s) => s.hotovo[v]);
  const odesilam = useZive((z) => z.odesilam);
  if (!jmeno && !sdileni) return null;
  const hotove = postupy[v].kroky.filter((k) => hotovo.includes(k.id)).map((k) => k.nazev);
  const cil = jmeno + ' · ' + postupy[v].nazev;
  const co = [
    hotove.length ? 'Dokončené kroky – ' + hotove.join(', ') : 'Zatím žádné dokončené kroky.',
    plan ? 'Uložený plán – ' + textPlanu(plan) : 'Plán zatím není uložený.',
  ].join('\n');
  const sdilet = () => Alert.alert('Sdílet přípravu s nemocnicí?', [
    cil, co,
    'Pošleme i další dokončené kroky tohoto vyšetření a změny plánu. Sdílení můžete kdykoli zastavit.',
  ].join('\n\n'), [
    { text: cs.obecne.zpet, style: 'cancel' },
    { text: 'Sdílet', onPress: () => sdiletPripravu(vazba) },
  ]);
  return (
    <Karta style={{ gap: 10 }}>
      <Telo tucne>{sdileni ? 'Sdílení přípravy je zapnuté' : 'Příprava v telefonu'}</Telo>
      {!sdileni ? (
        <>
          <Telo velikost={15}>{co}</Telo>
          <Telo velikost={15} barva={barvy.fg2}>Návštěvu můžete sledovat i bez sdílení.</Telo>
          <Tlacitko text="Sdílet přípravu" varianta="bila" vyska={48} onPress={sdilet} />
        </>
      ) : (
        <>
          <View accessibilityLiveRegion="polite">
            <Telo velikost={15} barva={ceka ? barvy.ink : barvy.potvrzeni}>
              {odesilam ? 'Odesílám změny…' : ceka ? 'Změny čekají na odeslání. Zkusíme to znovu po obnovení spojení.' : 'Další dokončené kroky a uložený plán se pošlou automaticky.'}
            </Telo>
          </View>
          {ceka && !odesilam ? (
            <Tlacitko text="Zkusit odeslat znovu" vyska={48} onPress={obnovitSpojeni} />
          ) : null}
          <Pressable accessibilityRole="button" onPress={zastavitSdileni} style={{ minHeight: 46, justifyContent: 'center' }}>
            <Telo tucne velikost={16} barva={barvy.lavText}>Zastavit sdílení</Telo>
          </Pressable>
        </>
      )}
    </Karta>
  );
}

export function RodicZive({ kPripojeni }: { kPripojeni: () => void }) {
  const navsteva = useStav((s) => s.navsteva);
  const demo = useStav((s) => s.demo);
  const vazba = useStav((s) => s.vazba);
  const z = useZive((s) => s);
  useKeepAwake('rodic-zive');
  if (!navsteva) return null;

  const bezVysetreni = navsteva.vysetreni === '';
  const v = jeVysetreni(navsteva.vysetreni) ? navsteva.vysetreni : null;
  const jmeno = navsteva.jmeno || 'Návštěva';
  const zive = z.spojeni === 'ano';
  const probiha = z.spojeni === 'pripojuji';
  const termin = terminNavstevy(navsteva.cas);
  const aktualizace = !zive && z.aktualni ? hodinaNaOddeleni(z.aktualni) : null;
  const udalosti = [...z.udalosti].reverse()
    .map((u) => ({ ts: u.ts, text: popisUdalosti(u, v, bezVysetreni) }))
    .filter((u) => u.text).slice(0, 30)
    .map(({ ts, text }) => ({ cas: ts ? hodinaNaOddeleni(ts * 1000) : null, text }));
  const casy = [termin, aktualizace, ...udalosti.map((u) => u.cas)];
  const maCas = casy.some((cas) => cas && cas !== casNedostupny);
  const pripraveno = z.pripraveno.map((k) => nazevKroku(v, k)).join(', ');

  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 36 }}>
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Nadpis velikost={28}>{jmeno}</Nadpis>
            <Telo velikost={16} barva={barvy.fg2}>{nazevNavstevy(navsteva.vysetreni)}{demo ? ' · Ukázka' : ''}</Telo>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Připojení a nastavení" onPress={kPripojeni} style={{ minHeight: 48, justifyContent: 'center', maxWidth: '40%' }}>
            <Telo velikost={15} tucne barva={barvy.lavText}>{cs.rodic.pripojeni.nastaveni}</Telo>
          </Pressable>
        </View>
        {termin && termin !== casNedostupny ? <Telo velikost={16} tucne>{termin}</Telo> : null}
        {maCas ? <Telo velikost={15} barva={barvy.fg2}>Časy podle hodin na oddělení v Česku</Telo> : null}
        {casy.includes(casNedostupny) ? (
          <Telo velikost={15} barva={barvy.fg2}>{maCas ? 'Některé časy nelze zobrazit' : casNedostupny}</Telo>
        ) : null}
      </View>
      {!zive ? (
        <View accessibilityLiveRegion="polite" style={{ backgroundColor: barvy.peachLight, padding: 14, gap: 8, borderRadius: 16 }}>
          <Telo tucne>{probiha ? 'Připojuji k návštěvě…' : z.chyba === 'uloziste' ? 'Telefon nemá přístup k přihlášení.' : 'Obnovuji spojení s centrem…'}</Telo>
          {aktualizace ? (
            <Telo velikost={15}>{aktualizace === casNedostupny ? 'Poslední údaje už nemusí platit.' : `Poslední údaje z ${aktualizace} už nemusí platit.`}</Telo>
          ) : null}
          {!probiha ? <Tlacitko text={cs.obecne.zkusitZnovu} varianta="bila" vyska={46} onPress={obnovitSpojeni} /> : null}
        </View>
      ) : null}
      {z.aktualni || demo ? (
        <Karta barva={barvy.lavPale} style={{ gap: 14 }}>
          {zive ? <StavHuga z={z} bezVysetreni={bezVysetreni} /> : null}
          {z.krok && z.stav !== 'hotovo' ? (
            <Telo tucne>{(zive ? 'Právě teď – ' : 'Poslední krok – ') + nazevKroku(v, z.krok)}</Telo>
          ) : null}
          {v ? <Stepper vysetreni={v} hotovo={[]} ted={z.stav === 'hotovo' ? 'hotovo' : z.krok} /> : null}
          {pripraveno ? <Telo velikost={15}>{'Připravené kroky – ' + pripraveno}</Telo> : null}
          {z.plan ? <Telo velikost={16} tucne>{'Plán v nemocnici – ' + z.plan}</Telo> : null}
          {z.pozdniZmena ? (
            <View accessibilityLiveRegion="polite">
              <Telo velikost={15} barva={barvy.fg2}>{c.pozdniZmena}</Telo>
            </View>
          ) : null}
        </Karta>
      ) : null}
      {z.prosby.length ? (
        <View style={{ gap: 8 }}>
          <Nadpis velikost={19}>{c.prosby}</Nadpis>
          {z.prosby.map((p, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: p.vyrizeno ? barvy.mintLight : barvy.peachLight, borderRadius: 14, padding: 12 }}>
              <PixelArt sprite={p.vyrizeno ? 'check' : 'ruka'} velikost={24} barvy={p.vyrizeno ? { w: barvy.potvrzeni } : undefined} />
              <Telo velikost={16} style={{ flex: 1 }}>
                {p.text}
                <Text style={{ color: barvy.fg2 }}>{' – ' + (p.vyrizeno ? c.prosbaVyrizeno : c.prosbaVi)}</Text>
              </Telo>
            </View>
          ))}
        </View>
      ) : null}
      <Strach pred={z.strachPred} po={z.strachPo} />
      {v && vazba && !demo && z.stav !== 'hotovo' ? <Sdileni v={v} jmeno={navsteva.jmeno} vazba={vazba} /> : null}
      <View style={{ gap: 8 }}>
        <Nadpis velikost={20}>{c.udalosti}</Nadpis>
        {udalosti.length ? udalosti.map(({ cas, text }, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: barvy.line }}>
            {cas && cas !== casNedostupny ? <Mono velikost={14}>{cas}</Mono> : null}
            <Text style={{ fontFamily: pismo.telo, fontSize: 16, color: barvy.ink, flex: 1 }}>{text}</Text>
          </View>
        )) : (
          <Telo velikost={15} barva={barvy.fg2}>Jakmile přijde první zpráva o průběhu návštěvy, uvidíte ji tady.</Telo>
        )}
      </View>
    </ScrollView>
  );
}
