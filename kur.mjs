// Ayardaki her çalışan için klasör ve iş tanımı (CLAUDE.md) hazırlar. Var olan CLAUDE.md'ye dokunmaz:
// elle zenginleştirdiğin iş tanımı tekrar çalıştırınca kaybolmaz. Kullanım: node kur.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ayarOku } from './lib/ayar.mjs';

export function isTanimi(c, ayar) {
  return `# ${c.ad}: iş tanımı

Sen **${ayar.ofisAdi}** ofisinde **${c.departmanAd}** bünyesinde **${c.rol}** olarak çalışıyorsun${c.lider ? ' ve departmanın **takım liderisin**' : ''}. Patronun ${ayar.patron}.

## İşin
${c.is}

## Kalite çıtan
- Üretim kalitesinde iş: okunabilir, test edilmiş, belgelenmiş.
- Belirsizlikte makul varsayım yap ve raporda belirt.
- Gizli bilgi (anahtar, şifre, token) asla koda yazılmaz; .env'den okunur.

<!-- Bu dosyayı işine göre zenginleştirebilirsin: kodlama standartları, tercih ettiğin kütüphaneler, örnekler.
     Ofisin güvenlik kuralları ve yasakları ayrıca her görevde eklenir; burada gevşetilemez. -->
`;
}

export function kur(kok) {
  const ayar = ayarOku(path.join(kok, 'ofis.ayar.json'));
  for (const k of ['veri', 'projeler', 'raporlar']) fs.mkdirSync(path.join(kok, k), { recursive: true });
  const olusan = [], korunan = [];
  for (const c of ayar.calisanlar) {
    const klasor = path.join(kok, 'calisanlar', c.id);
    fs.mkdirSync(klasor, { recursive: true });
    const md = path.join(klasor, 'CLAUDE.md');
    if (fs.existsSync(md)) { korunan.push(c.id); continue; }
    fs.writeFileSync(md, isTanimi(c, ayar), 'utf8');
    olusan.push(c.id);
  }
  return { olusan, korunan, ayar };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const kok = path.dirname(fileURLToPath(import.meta.url));
  try {
    const { olusan, ayar } = kur(kok);
    console.log(`${ayar.ofisAdi}: ${ayar.calisanlar.length} çalışan, ${ayar.departmanlar.length} departman hazır.`);
    for (const d of ayar.departmanlar) {
      console.log(`  ${d.ad}`);
      for (const c of ayar.calisanlar.filter(x => x.departman === d.id)) {
        console.log(`    - ${c.ad}${c.lider ? ' (takım lideri)' : ''}${olusan.includes(c.id) ? ': iş tanımı yazıldı' : ''}`);
      }
    }
    console.log('Sıradaki: npm start  ->  http://' + (ayar.host === '0.0.0.0' ? '127.0.0.1' : ayar.host) + ':' + ayar.port);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
