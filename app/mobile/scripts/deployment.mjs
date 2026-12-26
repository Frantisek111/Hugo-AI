/** Veřejná adresa instalace. Žádné klíče ani hesla do aplikace nepatří. */
export function mobilniAdresa(value) {
  const raw = value ?? '';
  const match = /^https:\/\/([a-z0-9.-]+)(?::([1-9]\d{0,4}))?\/?$/i.exec(raw);
  if (!match || Number(match[2]) > 65535) return null;
  const host = match[1].toLowerCase();
  if (host.length > 253 || host === 'localhost' || host.endsWith('.localhost')) return null;
  if (!host.split('.').every(s => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))) return null;
  try {
    const url = new URL(raw);
    // Odmítnout zkrácené, osmičkové i jiné nejednoznačné zápisy IP.
    if (url.hostname !== host || /^(?:0|127)\./.test(host)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function nastaveniSestaveni(value, localTest) {
  const origin = mobilniAdresa(value);
  if (!origin && (!localTest || value?.trim())) {
    throw new Error('Nastavte HUGO_MOBIL_ORIGIN na jednu adresu HTTPS Centra bez cesty a přihlašovacích údajů.');
  }
  // V testovacím sestavení oddělit data i relace od provozní aplikace.
  return `android {
    buildFeatures { buildConfig = true }
    defaultConfig {
        buildConfigField 'String', 'HUGO_MOBIL_ORIGIN', '"${origin ?? ''}"'
        buildConfigField 'boolean', 'HUGO_LOCAL_TEST', 'false'
        manifestPlaceholders.hugoCleartext = 'false'
    }
${localTest ? `    buildTypes {
        debug {
            applicationIdSuffix '.test'
            buildConfigField 'boolean', 'HUGO_LOCAL_TEST', 'true'
            manifestPlaceholders.hugoCleartext = 'true'
        }
    }` : ''}
}
${localTest ? "androidComponents.beforeVariants(androidComponents.selector().withBuildType('release')) { variant -> variant.enable = false }" : ''}
`;
}
