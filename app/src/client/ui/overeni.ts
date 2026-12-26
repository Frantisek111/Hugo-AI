import type { ZodIssue } from 'zod';
import { cz } from '@shared/fields';

/** Výchozí zprávy schématu jsou anglicky. Číselné meze bereme ze stejného schématu jako server. */
export function chybaPole(issue: ZodIssue): string {
  switch (issue.code) {
    case 'too_small':
      if (issue.type === 'number') return `Zadejte alespoň ${cz(Number(issue.minimum))}.`;
      if (issue.type === 'string' && issue.minimum === 1) return 'Vyplňte toto pole.';
      if (issue.type === 'string' && issue.path[0] === 'jmeno') return 'Zadejte jméno a příjmení.';
      if (issue.type === 'string') return `Zadejte alespoň ${issue.minimum} znaků.`;
      break;
    case 'too_big':
      if (issue.type === 'number') return `Zadejte nejvýše ${cz(Number(issue.maximum))}.`;
      if (issue.type === 'string') return `Zadejte nejvýše ${issue.maximum} znaků.`;
      break;
    case 'invalid_type':
      if (issue.expected === 'integer') return 'Zadejte celé číslo.';
      if (issue.expected === 'number') return 'Zadejte číslo.';
      return 'Zkontrolujte zadanou hodnotu.';
    case 'invalid_enum_value':
      return 'Vyberte platnou možnost.';
    case 'invalid_string':
      if (issue.validation === 'url') return 'Zadejte úplnou adresu serveru včetně https:// nebo http://.';
      if (issue.path[0] === 'pin') return 'Zadejte čtyřmístný PIN.';
      if (issue.path[0] === 'osobni_cislo') return 'Použijte 2 až 30 znaků. Povolená jsou písmena bez diakritiky, číslice, tečka, pomlčka a podtržítko.';
      break;
    case 'custom':
    case 'invalid_union':
      // Schémata účtů a firmwaru používají pro tyto kontroly vlastní české zprávy.
      return issue.message;
  }
  return 'Zkontrolujte zadanou hodnotu.';
}

/** Pevná adresa brány musí být samotná adresa serveru, bez hesla, cesty a parametrů. */
export function platnaAdresaBrany(text: string): boolean {
  if (!/^https?:\/\/[^\s/?#@\\]+\/?$/.test(text)) return false;
  try {
    const url = new URL(text);
    return url.port !== '0' && !text.replace(/\/$/, '').endsWith(':');
  } catch {
    return false;
  }
}
