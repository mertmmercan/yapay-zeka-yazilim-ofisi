// Patronun iş emrine eklediği dosyalar.
// Yükleme iki adımdır: dosya önce geçici depoya gelir (veri/ekler-gecici), iş emri verilince projenin
// .ofis-ekler/gorev-<no>/ klasörüne taşınır. Bu klasör .gitignore'dadır: ekler asla GitHub'a gitmez.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { belgeMetni } from './belge.mjs';

export const EN_COK_BOYUT = 25 * 1024 * 1024;
export const EN_COK_EK = 10;
export const EK_KLASORU = '.ofis-ekler';
const GECICI_OMUR = 24 * 60 * 60 * 1000;

// Bilgisayara zarar verebilecek çalıştırılabilir türler kabul edilmez; geri kalan belge, resim ve kod dosyaları kabul edilir.
const IZINLI = /\.(png|jpe?g|gif|webp|bmp|svg|pdf|docx|xlsx|pptx|doc|xls|ppt|csv|tsv|txt|md|json|xml|ya?ml|html?|css|js|mjs|ts|tsx|jsx|py|cs|csproj|sln|sql|java|kt|go|rs|php|rb|c|cpp|h|hpp|ini|toml|log|rtf|odt|ods|zip)$/i;
export const TURLER = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', csv: 'text/plain; charset=utf-8', json: 'text/plain; charset=utf-8',
};

export function dosyaAdiTemizle(ad) {
  const taban = path.basename(String(ad ?? '').replaceAll('\\', '/')).normalize('NFC');
  const temiz = taban.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim().slice(-120);
  return temiz || 'dosya';
}

export class EkDeposu {
  constructor({ kok }) {
    this.gecici = path.join(kok, 'veri', 'ekler-gecici');
    fs.mkdirSync(this.gecici, { recursive: true });
    this._temizle();
  }

  _temizle() {
    try {
      for (const d of fs.readdirSync(this.gecici)) {
        const y = path.join(this.gecici, d);
        if (Date.now() - fs.statSync(y).mtimeMs > GECICI_OMUR) fs.rmSync(y, { recursive: true, force: true });
      }
    } catch {}
  }

  kaydet(ad, buf) {
    const temiz = dosyaAdiTemizle(ad);
    if (!IZINLI.test(temiz)) throw new Error(`Bu dosya türü kabul edilmiyor: ${temiz}. Resim, PDF, Word, Excel, PowerPoint, metin ve kod dosyaları eklenebilir.`);
    if (!buf?.length) throw new Error('Dosya boş.');
    if (buf.length > EN_COK_BOYUT) throw new Error(`Dosya en çok ${EN_COK_BOYUT / 1024 / 1024} MB olabilir.`);
    const id = crypto.randomUUID();
    fs.mkdirSync(path.join(this.gecici, id));
    fs.writeFileSync(path.join(this.gecici, id, temiz), buf);
    return { id, ad: temiz, boyut: buf.length };
  }

  // Geçici ekleri proje klasörüne taşır, Office belgelerinin metnini yanına yazar. Proje köküne göre yollar döner.
  tasi(idler, projeKlasoru, gorevId) {
    const liste = (Array.isArray(idler) ? idler : []).filter(i => /^[0-9a-f-]{36}$/.test(String(i)));
    if (liste.length > EN_COK_EK) throw new Error(`Bir iş emrine en çok ${EN_COK_EK} dosya eklenebilir.`);
    if (!liste.length) return [];
    const hedefRel = `${EK_KLASORU}/gorev-${gorevId}`;
    const hedef = path.join(projeKlasoru, ...hedefRel.split('/'));
    fs.mkdirSync(hedef, { recursive: true });
    const kullanilan = new Set();
    const sonuc = [];
    for (const id of liste) {
      const kaynak = path.join(this.gecici, id);
      let ad;
      try { [ad] = fs.readdirSync(kaynak); } catch { throw new Error('Eklenen dosya bulunamadı (süresi dolmuş olabilir); yeniden ekle.'); }
      let son = ad;
      for (let k = 2; kullanilan.has(son.toLowerCase()); k++) son = ad.replace(/(\.[^.]*)?$/, m => `-${k}${m}`);
      kullanilan.add(son.toLowerCase());
      fs.renameSync(path.join(kaynak, ad), path.join(hedef, son));
      fs.rmSync(kaynak, { recursive: true, force: true });
      const ek = { ad: son, yol: `${hedefRel}/${son}`, boyut: fs.statSync(path.join(hedef, son)).size };
      try {
        const metin = belgeMetni(son, fs.readFileSync(path.join(hedef, son)));
        if (metin != null) {
          fs.writeFileSync(path.join(hedef, `${son}.metin.txt`), metin, 'utf8');
          ek.metinYolu = `${hedefRel}/${son}.metin.txt`;
          ek.metinOzeti = metin.slice(0, 4000);
        }
      } catch (e) { ek.metinHatasi = e.message; }
      sonuc.push(ek);
    }
    return sonuc;
  }
}
