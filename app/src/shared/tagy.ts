/**
 * Port parseru skrytých značek z firmwaru (hugo_arduino.ino → extractFacts) do TypeScriptu.
 * Je to SPUSTITELNÁ SPECIFIKACE: firmware musí na stejných řetězcích dát stejný výsledek
 * (testy v tagy.test.ts). Používá ho i simulace a server.
 *
 * Pravidla (shodná s C++):
 *  - značka začíná "{{" a končí "}}"; chybí-li "}}", značka sahá do konce textu (useknutá odpověď)
 *  - klíč = text před první ":" (bez ":" celý obsah), ořezaný, malá písmena jen ASCII (jako String::toLowerCase)
 *  - "pamatuj"            → fakt (hodnota ořezaná; kratší než 3 znaky se zahodí)
 *  - "pribeh"/"příběh…"   → příznak pohádky
 *  - "upozorneni"/"upozornění" → hodnota "uroven | popis":
 *        uroven začíná "nal" → nalehave, "inf" → info, cokoli jiného → dulezite (radši víc než míň)
 *        bez "|" → když hodnota sama je úroveň, popis je prázdný; jinak úroveň dulezite a popis = hodnota
 *  - neznámé značky se jen odstraní
 *  - výsledný text je ořezaný (trim)
 */
import type { Uroven } from './udalosti';

export interface ZnackaUpozorneni {
  uroven: Uroven;
  popis: string;
}

export interface Znacky {
  /** text na přečtení nahlas – bez značek */
  text: string;
  pamatuj: string[];
  upozorneni: ZnackaUpozorneni[];
  pribeh: boolean;
}

/** String::toLowerCase v Arduinu mění jen ASCII. */
const asciiLower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
/** String::trim v Arduinu ořezává bílé znaky ASCII. */
const cTrim = (s: string) => s.replace(/^[\s]+|[\s]+$/g, '');

export function urovenZTextu(s: string): Uroven {
  const v = asciiLower(cTrim(s));
  if (v.startsWith('nal')) return 'nalehave';
  if (v.startsWith('inf')) return 'info';
  return 'dulezite';
}

function parseUpozorneni(value: string): ZnackaUpozorneni {
  const bar = value.indexOf('|');
  if (bar >= 0) {
    return { uroven: urovenZTextu(value.slice(0, bar)), popis: cTrim(value.slice(bar + 1)) };
  }
  const v = asciiLower(cTrim(value));
  const jeUroven = /^(nal|inf|dul|dů)/.test(v) && v.split(/\s+/).length === 1;
  return jeUroven ? { uroven: urovenZTextu(v), popis: '' } : { uroven: 'dulezite', popis: cTrim(value) };
}

export function extractTags(reply: string): Znacky {
  let r = reply;
  const out: Znacky = { text: '', pamatuj: [], upozorneni: [], pribeh: false };
  let a: number;
  while ((a = r.indexOf('{{')) >= 0) {
    const b = r.indexOf('}}', a);
    const end = b >= 0 ? b + 2 : r.length;
    let tag = r.slice(a + 2, b >= 0 ? b : r.length);
    r = r.slice(0, a) + r.slice(end);
    tag = cTrim(tag);
    const c = tag.indexOf(':');
    const key = asciiLower(cTrim(c > 0 ? tag.slice(0, c) : tag));
    const value = c > 0 ? tag.slice(c + 1) : '';
    if (key === 'pamatuj') {
      const f = cTrim(value);
      if (f.length >= 3) out.pamatuj.push(f);
    } else if (key.startsWith('pribeh') || key.startsWith('příběh')) {
      out.pribeh = true;
    } else if (key.startsWith('upozorneni') || key.startsWith('upozornění')) {
      out.upozorneni.push(parseUpozorneni(value));
    }
  }
  out.text = cTrim(r);
  return out;
}
