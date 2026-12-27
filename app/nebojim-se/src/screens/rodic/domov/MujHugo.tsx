/** Hugo domů: velká karta stavu medvídka, Najít medvídka, nastavení (hlasitost, světlo, hlas, jazyk). */
import { useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Karta, Mono, Nadpis, Telo, Tlacitko } from '../../../components/prvky';
import { Maskot } from '../../../components/Maskot';
import { cs } from '../../../i18n/cs';
import { najit, obnovit, popisChyby, ulozitNastaveni, useDomov } from '../../../net/domov';
import type { NastaveniDomov, StavMedvidkaDomov, ZmenaNastaveni } from '../../../net/domovTypy';
import { barvy, pismo } from '../../../theme';
import { hmat } from '../../../audio/zvuk';
import { denVraceni } from './denVraceni';
import { casDomova, HlavickaDomova, Kostra, Posuvnik } from './prvky';

function Volby<T extends string>({ moznosti, hodnota, onVyber }: { moznosti: { id: T; text: string }[]; hodnota: T; onVyber: (v: T) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {moznosti.map((m) => (
        <Tlacitko key={m.id} varianta={m.id === hodnota ? 'lav' : 'bila'} vybrane={m.id === hodnota}
          style={{ minWidth: 44, maxWidth: '100%' }} vyska={48} velikostTextu={15} text={m.text} onPress={() => onVyber(m.id)} />
      ))}
    </View>
  );
}

function Nastaveni({ n, od, onZpet }: { n: NastaveniDomov; od: string; onZpet: () => void }) {
  const spojeno = useDomov((d) => d.spojeni === 'ano');
  const [zmeny, setZmeny] = useState<Partial<ZmenaNastaveni>>({});
  const [stav, setStav] = useState<{ text: string; ok: boolean } | null>(null);
  const [ukladam, setUkladam] = useState(false);
  const zapis = useRef<{ upraveno: boolean } | null>(null);
  useEffect(() => () => { zapis.current = null; }, []);
  const hodnoty = { ...n, ...zmeny };
  const zmenit = (zmena: Partial<ZmenaNastaveni>) => {
    if (zapis.current) zapis.current.upraveno = true;
    setStav(null);
    setZmeny((pred) => ({ ...pred, ...zmena }));
  };
  const ulozit = async () => {
    if (zapis.current || !spojeno || !Object.keys(zmeny).length) return;
    const pokus = { upraveno: false };
    zapis.current = pokus;
    setUkladam(true);
    setStav(null);
    try {
      const r = await ulozitNastaveni(zmeny, od);
      // Novou volbu během ukládání nesmíme smazat ani potvrdit vibrací nebo hláškou.
      if (zapis.current !== pokus || pokus.upraveno) return;
      setZmeny((pred) => pred === zmeny ? {} : pred);
      setStav({ text: r.online ? cs.domov.ulozeno : cs.domov.offlineUlozi, ok: true });
      void hmat.uspech();
    } catch (e) {
      if (zapis.current === pokus && !pokus.upraveno) setStav({ text: popisChyby(e), ok: false });
    } finally {
      if (zapis.current === pokus) {
        zapis.current = null;
        setUkladam(false);
      }
    }
  };

  const hlasy = [{ id: '', text: cs.domov.hlasVychozi }, ...n.hlasy.map((h) => ({ id: h.id, text: h.nazev }))];
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Pressable onPress={onZpet} style={{ minHeight: 46, justifyContent: 'center' }} accessibilityRole="button">
        <Text style={{ fontFamily: pismo.teloTucne, fontSize: 16, color: barvy.lavText }}>Zpět na přehled</Text>
      </Pressable>
      <HlavickaDomova nadpis={cs.domov.nastaveni} />
      <Karta style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}>
          <Telo tucne>{cs.domov.hlasitost}</Telo>
          <Mono velikost={14}>{`${hodnoty.hlasitost} %`}</Mono>
        </View>
        <Posuvnik label={cs.domov.hlasitost} hodnota={hodnoty.hlasitost}
          onZmena={(v) => zmenit({ hlasitost: v })} />
      </Karta>
      <Karta style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}>
          <Telo tucne>{cs.domov.jas}</Telo>
          <Mono velikost={14}>{`${hodnoty.jas} %`}</Mono>
        </View>
        <Posuvnik label={cs.domov.jas} hodnota={hodnoty.jas} barva={barvy.pink}
          onZmena={(v) => zmenit({ jas: v })} />
      </Karta>
      {hlasy.length > 1 ? (
        <Karta style={{ gap: 10 }}>
          <Telo tucne>{cs.domov.hlas}</Telo>
          <Volby moznosti={hlasy} hodnota={hodnoty.hlas} onVyber={(hlas) => zmenit({ hlas })} />
        </Karta>
      ) : null}
      <Karta style={{ gap: 10 }}>
        <Telo tucne>{cs.domov.jazyk}</Telo>
        <Volby
          moznosti={(['cs', 'sk', 'en', 'uk'] as const).map((j) => ({ id: j, text: cs.domov.jazyky[j] }))}
          hodnota={hodnoty.jazyk}
          onVyber={(jazyk) => zmenit({ jazyk })}
        />
      </Karta>
      <Tlacitko text={ukladam ? cs.domov.ukladam : 'Uložit nastavení'} disabled={!spojeno || ukladam || !Object.keys(zmeny).length} onPress={ulozit} />
      {stav && (!stav.ok || !Object.keys(zmeny).length) ? (
        <View accessibilityLiveRegion="polite">
          <Telo center barva={stav.ok ? barvy.potvrzeni : barvy.chyba}>{stav.text}</Telo>
        </View>
      ) : null}
    </ScrollView>
  );
}

export function MujHugo() {
  const m = useDomov((d) => d.medvidek);
  const bylDoma = useRef(false);
  const [skoncila, setSkoncila] = useState(false);

  useEffect(() => {
    if (m) bylDoma.current = true;
    else if (m === null && bylDoma.current) setSkoncila(true);
  }, [m]);

  // Nová zápůjčka začíná na přehledu, bez rozpracovaných voleb předchozího medvídka.
  return <Prehled key={m?.zapujcka.od} m={m} skoncila={skoncila} />;
}

function Prehled({ m, skoncila }: { m: StavMedvidkaDomov | null | undefined; skoncila: boolean }) {
  const n = useDomov((d) => d.nastaveni);
  const nacita = useDomov((d) => d.nacita);
  const chyba = useDomov((d) => d.chyba);
  const spojeno = useDomov((d) => d.spojeni === 'ano');
  const online = spojeno && m?.online;
  const vraceni = m && denVraceni(m.zapujcka);
  const [nastaveni, setNastaveni] = useState(false);

  if (nastaveni && m && n) return <Nastaveni n={n} od={m.zapujcka.od} onZpet={() => setNastaveni(false)} />;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={nacita} onRefresh={() => void obnovit()} />}>
      <HlavickaDomova nadpis={cs.domov.tab} />

      {chyba && m === undefined ? null : m === undefined ? (
        <>
          <Kostra vyska={230} />
          <Kostra vyska={64} />
        </>
      ) : m === null ? (
        <View accessibilityLiveRegion="polite" style={{ alignItems: 'center', gap: 14, paddingTop: 30 }}>
          <Maskot nalada={skoncila ? 'hrdy' : 'spi'} velikost={120} />
          <Nadpis velikost={24} center>{skoncila ? cs.domov.skoncila : cs.domov.zadnaZapujcka}</Nadpis>
          <Telo center barva={barvy.fg2}>{skoncila ? cs.domov.vraceni : cs.domov.zadnaZapujckaPopis}</Telo>
        </View>
      ) : (
        <>
          <Karta barva={online ? barvy.lavPale : barvy.white} style={{ borderColor: online ? barvy.lavLight : barvy.line, alignItems: 'center', gap: 10, paddingVertical: 24 }}>
            <Maskot nalada={!online ? 'spi' : m.mluvi ? 'mluvi' : 'klid'} velikost={120} />
            <Nadpis velikost={28} center>{m.nazev}</Nadpis>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: online ? barvy.mint : barvy.greyLip }} />
              <Telo tucne velikost={16} style={{ flexShrink: 1 }}>{!spojeno ? cs.domov.neznamyStav : m.online ? (m.mluvi ? cs.domov.mluvi : cs.domov.online) : cs.domov.offline}</Telo>
            </View>
            {!vraceni ? (
              <Telo center velikost={15} barva={barvy.fg2} style={{ alignSelf: 'stretch' }}>{cs.domov.overitVraceni}</Telo>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
              {vraceni ? <Stitek text={cs.domov.doma(vraceni)} /> : null}
              <Stitek text={m.posledni_rozhovor ? cs.domov.posledni(casDomova(m.posledni_rozhovor)) : cs.domov.nikdy} />
              {m.baterie !== null ? <Stitek text={cs.domov.baterie(m.baterie)} /> : null}
            </View>
          </Karta>
          <Hledani key={String(spojeno)} spojeno={spojeno} od={m.zapujcka.od} />
          <Tlacitko text={cs.domov.nastaveni} varianta="bila" vyska={56} disabled={!spojeno || !n} onPress={() => setNastaveni(true)} />
        </>
      )}
    </ScrollView>
  );
}

function Hledani({ spojeno, od }: { spojeno: boolean; od: string }) {
  const [hlaska, setHlaska] = useState<string | null>(null);
  const [hleda, setHleda] = useState(false);
  const probiha = useRef(false);
  const hledat = async () => {
    if (probiha.current || !spojeno) return;
    probiha.current = true;
    setHleda(true);
    setHlaska(null);
    try {
      const r = await najit(od);
      setHlaska(!r.online ? cs.domov.najitOffline : r.ok ? cs.domov.najitOk : cs.domov.najitBezOdpovedi);
    } catch (e) {
      setHlaska(popisChyby(e));
    } finally {
      probiha.current = false;
      setHleda(false);
    }
  };
  return (
    <>
      <Tlacitko text={hleda ? 'Hledám medvídka…' : cs.domov.najit} varianta="pink" vyska={60} disabled={!spojeno || hleda} onPress={hledat} />
      {hlaska ? (
        <View accessibilityLiveRegion="polite">
          <Telo center velikost={15} barva={barvy.fg2}>{hlaska}</Telo>
        </View>
      ) : null}
    </>
  );
}

function Stitek({ text }: { text: string }) {
  return (
    <View style={{ maxWidth: '100%', flexShrink: 1, backgroundColor: barvy.white, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 2, borderColor: barvy.line }}>
      <Text style={{ fontFamily: pismo.teloTucne, fontSize: 13, textAlign: 'center', color: barvy.ink }}>{text}</Text>
    </View>
  );
}
