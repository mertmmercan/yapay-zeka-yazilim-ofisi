// Word (.docx), Excel (.xlsx) ve PowerPoint (.pptx) dosyalarından düz metin çıkarır; ek paket gerekmez.
// Bu dosyalar aslında ZIP içinde XML'dir. Yapay zeka çalışanları ikili dosyayı okuyamaz, çıkarılan metni okur.
import zlib from 'node:zlib';

const EN_COK_ACIK = 60 * 1024 * 1024;
const EN_COK_METIN = 300_000;

// ZIP'in içindeki istenen dosyaları açar: secici(ad) true dönenler.
export function zipOku(buf, secici = () => true) {
  const sonuc = new Map();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP yapısı okunamadı.');
  const adet = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  let toplam = 0;
  for (let n = 0; n < adet && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const yontem = buf.readUInt16LE(p + 10);
    const sikisik = buf.readUInt32LE(p + 20);
    const adUz = buf.readUInt16LE(p + 28), ekUz = buf.readUInt16LE(p + 30), yorumUz = buf.readUInt16LE(p + 32);
    const yerel = buf.readUInt32LE(p + 42);
    const ad = buf.toString('utf8', p + 46, p + 46 + adUz);
    p += 46 + adUz + ekUz + yorumUz;
    if (!secici(ad) || yerel + 30 > buf.length || buf.readUInt32LE(yerel) !== 0x04034b50) continue;
    const bas = yerel + 30 + buf.readUInt16LE(yerel + 26) + buf.readUInt16LE(yerel + 28);
    const veri = buf.subarray(bas, bas + sikisik);
    let acik;
    if (yontem === 0) acik = veri;
    else if (yontem === 8) acik = zlib.inflateRawSync(veri, { maxOutputLength: EN_COK_ACIK });
    else continue;
    toplam += acik.length;
    if (toplam > EN_COK_ACIK) throw new Error('Belge çok büyük.');
    sonuc.set(ad, acik);
  }
  return sonuc;
}

const VARLIK = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const cozVarlik = s => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, v) => {
  if (v[0] !== '#') return VARLIK[v.toLowerCase()];
  const k = v[1] === 'x' || v[1] === 'X' ? parseInt(v.slice(2), 16) : parseInt(v.slice(1), 10);
  return Number.isFinite(k) ? String.fromCodePoint(k) : '';
});
const etiketsiz = s => cozVarlik(s.replace(/<[^>]+>/g, ''));
const sirala = (a, b) => Number(a.match(/(\d+)\.xml$/)?.[1] ?? 0) - Number(b.match(/(\d+)\.xml$/)?.[1] ?? 0);

function docx(dosyalar) {
  const xml = dosyalar.get('word/document.xml')?.toString('utf8') ?? '';
  return etiketsiz(xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<\/w:tc>/g, '\t'))
    .replace(/\n{3,}/g, '\n\n').trim();
}

function xlsx(dosyalar) {
  const ortak = [...(dosyalar.get('xl/sharedStrings.xml')?.toString('utf8') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map(m => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => cozVarlik(t[1])).join(''));
  const adlar = [...(dosyalar.get('xl/workbook.xml')?.toString('utf8') ?? '').matchAll(/<sheet [^>]*name="([^"]*)"/g)].map(m => cozVarlik(m[1]));
  const sayfalar = [...dosyalar.keys()].filter(a => /^xl\/worksheets\/sheet\d+\.xml$/.test(a)).sort(sirala);
  return sayfalar.map((a, i) => {
    const xml = dosyalar.get(a).toString('utf8');
    const satirlar = [...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map(r =>
      [...r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(c => {
        const tur = c[1].match(/t="([^"]+)"/)?.[1];
        const ic = c[2] ?? '';
        if (tur === 's') return ortak[Number(ic.match(/<v>([^<]*)<\/v>/)?.[1])] ?? '';
        if (tur === 'inlineStr') return etiketsiz(ic);
        return cozVarlik(ic.match(/<v>([^<]*)<\/v>/)?.[1] ?? '');
      }).join('\t'));
    return `## Sayfa: ${adlar[i] ?? `Sayfa ${i + 1}`}\n${satirlar.join('\n')}`;
  }).join('\n\n');
}

function pptx(dosyalar) {
  return [...dosyalar.keys()].filter(a => /^ppt\/slides\/slide\d+\.xml$/.test(a)).sort(sirala).map((a, i) => {
    const metin = [...dosyalar.get(a).toString('utf8').matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)]
      .map(p => [...p[1].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(t => cozVarlik(t[1])).join('')).filter(Boolean).join('\n');
    return `## Slayt ${i + 1}\n${metin}`;
  }).join('\n\n');
}

// Desteklenen bir Office belgesiyse metnini döner, değilse null.
export function belgeMetni(ad, buf) {
  const uz = String(ad).toLowerCase().match(/\.(docx|xlsx|pptx)$/)?.[1];
  if (!uz) return null;
  const istenen = { docx: a => a === 'word/document.xml', xlsx: a => a.startsWith('xl/'), pptx: a => /^ppt\/slides\/slide\d+\.xml$/.test(a) }[uz];
  const dosyalar = zipOku(buf, istenen);
  const metin = { docx, xlsx, pptx }[uz](dosyalar);
  return metin.length > EN_COK_METIN ? `${metin.slice(0, EN_COK_METIN)}\n\n…(kısaltıldı)` : metin;
}
