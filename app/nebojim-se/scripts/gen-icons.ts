/**
 * Ikony a úvodní obrazovka z logo/max-app-icon.svg (krémové pozadí, levandulové srdce):
 *   npm run ikony
 * Srdce se kreslí z mřížky 7×6 (stejné jako v logu), ať jsou okraje ostré v každé velikosti.
 */
import { join } from 'node:path';
import sharp from 'sharp';

const SRDCE = ['.##.##.', '#######', '###P###', '.#####.', '..###..', '...#...'];
const out = join(__dirname, '..', 'assets');

function srdce(velikost: number, podil: number, pozadi: string | null, barva = '#8A72D8', bod = '#F59AB3', zaobleni = 0) {
  const px = (velikost * podil) / 7;
  const x0 = (velikost - px * 7) / 2;
  const y0 = (velikost - px * 6) / 2 + px * 0.2;
  let r = '';
  SRDCE.forEach((radek, y) =>
    [...radek].forEach((c, x) => {
      if (c === '.') return;
      r += `<rect x="${x0 + x * px}" y="${y0 + y * px}" width="${px + 0.5}" height="${px + 0.5}" fill="${c === 'P' ? bod : barva}"/>`;
    }),
  );
  const bg = pozadi ? `<rect width="${velikost}" height="${velikost}" rx="${zaobleni}" fill="${pozadi}"/>` : '';
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${velikost}" height="${velikost}" shape-rendering="crispEdges">${bg}${r}</svg>`);
}

async function main() {
  await sharp(srdce(1024, 0.6, '#FBF4E6')).png().toFile(join(out, 'icon.png'));
  // adaptivní ikona: popředí v bezpečné zóně (66 %), pozadí je barva v app.json
  await sharp(srdce(1024, 0.42, null)).png().toFile(join(out, 'android-icon-foreground.png'));
  // jednobarevná (Android 13+ tematické ikony): růžový pixel je díra
  await sharp(srdce(1024, 0.42, null, '#000000', 'rgba(0,0,0,0)')).png().toFile(join(out, 'android-icon-monochrome.png'));
  await sharp(srdce(1024, 0.8, null)).png().toFile(join(out, 'splash-icon.png'));
  await sharp(srdce(96, 0.8, null, '#FFFFFF', 'rgba(0,0,0,0)')).png().toFile(join(out, 'notification-icon.png'));
  await sharp(srdce(48, 0.8, '#FBF4E6')).png().toFile(join(out, 'favicon.png'));
  console.log('ikony hotové');
}
void main();
