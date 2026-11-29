// Görev kutusu: ofisin iş akışı.
//
//  İş emri  ->  Genel müdür planlar  ->  [PATRON ONAYI]  ->  Departmanlar sırayla çalışır (her adım yerel commit)
//           ->  Test/güvenlik bulguları varsa yeni "düzeltme" işi  ->  [PATRON ONAYI]  -> ...
//           ->  (planda varsa) Takım liderleri toplantısı -> öneriler yeni iş olur -> [PATRON ONAYI]
//  Yayın    ->  Yayın sorumlusu hazırlar -> ofis gizli bilgi taraması yapar -> [PATRON ONAYI] -> ofis GitHub'a gönderir
//
// Patronun onayı olmadan hiçbir plan çalışmaz, hiçbir şey yayınlanmaz.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { GENEL_MUDUR, idUret, GORUNURLUK } from './ayar.mjs';
import { surecBaslat, akisOku, girisIpucu } from './motor.mjs';
import { planArgs, ajanArgs } from './yetkiler.mjs';
import { planSistemi, calisanSistemi, yayinGorevi, toplantiSistemi, toplantiOzetiSistemi, EN_COK_ADIM } from './kurallar.mjs';
import * as githubVarsayilan from './github.mjs';
import { fileURLToPath } from 'node:url';
import { isTanimi } from '../kur.mjs';

// Test ekibinin siteyi gerçek tarayıcıda görmesi için ofisin ekran görüntüsü aracı (araclar/ekran-goruntusu.mjs).
export const EKRAN_ARACI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'araclar', 'ekran-goruntusu.mjs').replaceAll('\\', '/');
const baslikAnahtari = b => String(b ?? '').toLocaleLowerCase('tr').replace(/\(.*?\)/g, '').replace(/[^a-z0-9çğıöşü]+/g, ' ').trim();

const EN_COK_GOREV = 300;
const EN_COK_METIN = 20000;
const ONCEKI_RAPOR = 3500;
const EN_COK_LOG = 150;
const PLAN_SURESI = 5 * 60_000;
const ADIM_SURESI = 60 * 60_000;
const TOPLANTI_SURESI = 10 * 60_000;
const TOPLANTI_TURU = 2;
const CIDDIYET = ['kritik', 'yuksek', 'orta', 'dusuk'];

export const ONAY_BEKLEYEN = ['onay-bekliyor', 'yayin-onayi-bekliyor', 'yayin-sorusu'];
const SIRADA = ['sirada', 'onaylandi', 'yayin-onaylandi'];
const YARIM = ['planlaniyor', 'calisiyor', 'toplantida', 'taraniyor', 'yayinlaniyor'];

const CLAUDE_YOK = 'Claude Code bulunamadı. Claude Code\'u kur ve terminalde `claude` yazıp hesabınla giriş yap. '
  + 'Başka bir yere kurduysan ofis.ayar.json içine "claudeYolu" yaz.';

const simdi = () => new Date().toISOString();
const dosyaVar = d => { try { return !!d && fs.statSync(d).isFile(); } catch { return false; } };
const kisa = (m, n = 60) => { const s = String(m ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const str = v => (typeof v === 'string' ? v.trim() : '');

const ARAC_YAZISI = {
  Read: 'Dosya okuyor', Write: 'Dosya yazıyor', Edit: 'Kod düzenliyor', Glob: 'Dosya arıyor', Grep: 'Kodda arıyor',
  WebSearch: 'İnternette arıyor', WebFetch: 'Sayfa okuyor', Bash: 'Komut çalıştırıyor',
};
function aracYazisi({ ad, girdi }) {
  if (ad === 'Bash' && girdi?.command) return kisa(`Çalıştırıyor: ${girdi.command}`);
  const dosya = girdi?.file_path ? `: ${path.basename(String(girdi.file_path))}` : '';
  return kisa((ARAC_YAZISI[ad] ?? `${ad} kullanıyor`) + dosya);
}

function jsonBul(metin) {
  const s = String(metin ?? '');
  const bas = s.indexOf('{'), son = s.lastIndexOf('}');
  if (bas < 0 || son <= bas) return null;
  try { return JSON.parse(s.slice(bas, son + 1)); } catch { return null; }
}

function adimlariAyikla(liste, ayar) {
  const idler = new Set(ayar.calisanlar.map(c => c.id));
  return (Array.isArray(liste) ? liste : [])
    .map(a => ({ birim: idUret(String(a?.birim ?? '')), gorev: str(a?.gorev) }))
    .filter(a => idler.has(a.birim) && a.gorev)
    .slice(0, EN_COK_ADIM);
}

export function planCoz(metin, ayar) {
  const o = jsonBul(metin);
  if (!o || !Array.isArray(o.adimlar)) throw new Error('Genel müdürden gelen plan okunamadı: ' + kisa(metin || '(boş cevap)', 200));
  return {
    ozet: str(o.ozet),
    paketKurulumu: o.paketKurulumu === true,
    paketler: (Array.isArray(o.paketler) ? o.paketler : []).map(str).filter(Boolean).slice(0, 40),
    liderToplantisi: o.liderToplantisi === true,
    adimlar: adimlariAyikla(o.adimlar, ayar),
  };
}

// Test ve güvenlik raporlarının sonundaki {"bulgular":[...]} bloğu. Okunamazsa null.
export function bulguCoz(metin) {
  const s = String(metin ?? '');
  const adaylar = [...s.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map(m => m[1]).reverse();
  const i = s.lastIndexOf('{"bulgular"');
  if (i >= 0) adaylar.push(s.slice(i, s.lastIndexOf('}') + 1));
  for (const a of adaylar) {
    let o;
    try { o = JSON.parse(a.trim()); } catch { continue; }
    if (!Array.isArray(o?.bulgular)) continue;
    return o.bulgular.filter(b => b && typeof b === 'object').slice(0, 50).map(b => ({
      baslik: str(b.baslik).slice(0, 200) || 'Başlıksız bulgu',
      detay: str(b.detay).slice(0, 2000),
      ciddiyet: CIDDIYET.includes(b.ciddiyet) ? b.ciddiyet : 'orta',
      duzeltildi: b.duzeltildi === true,
    }));
  }
  return null;
}

function sonucSatiri(stdout) {
  const satirlar = String(stdout).trim().split(/\r?\n/);
  for (let i = satirlar.length - 1; i >= 0; i--) {
    try { const o = JSON.parse(satirlar[i]); if (o?.type === 'result') return o; } catch {}
  }
  return null;
}

function hataMetni(r, sonucMetni = '') {
  const metin = r.zamanAsimi
    ? 'Süre doldu, görev yarıda kesildi.'
    : (String(sonucMetni || '').trim() || String(r.stderr || '').trim().slice(-600) || `Program ${r.kod} koduyla kapandı.`);
  const ipucu = girisIpucu(`${sonucMetni}\n${r.stderr}`);
  return ipucu ? `${metin} — ${ipucu}` : metin;
}

export class GorevKutusu extends EventEmitter {
  constructor({ kok, ayar, projeler, claudeYolu = null, ghYolu = null, veriDosyasi, github = githubVarsayilan, uzakUrl = null, ekDeposu = null }) {
    super();
    this.ekDeposu = ekDeposu;
    this.kok = kok;
    this.ayar = ayar;
    this.projeler = projeler;
    this.claudeYolu = claudeYolu;
    this.ghYolu = ghYolu;
    this.github = github;
    this.uzakUrl = uzakUrl; // testler için: depo adı -> yerel uzak depo adresi
    this.veriDosyasi = veriDosyasi;
    this.gorevler = [];
    this.sonId = 0;
    this.loglar = [];
    this._durum = {};
    for (const id of [GENEL_MUDUR.id, ...ayar.calisanlar.map(c => c.id)]) this._durum[id] = { durum: 'bosta', aktivite: '' };
    this._durdurulan = new Set();
    this._aktif = null;
    this._yuruyor = false;
    this._yukle();
    setImmediate(() => this._sirayiYurut());
  }

  liste() { return this.gorevler; }
  bul(id) { return this.gorevler.find(g => g.id === Number(id)); }
  durumlar() { return Object.fromEntries(Object.entries(this._durum).map(([k, v]) => [k, { ...v }])); }
  bosta() { return !this._yuruyor && !this.gorevler.some(g => SIRADA.includes(g.durum) || YARIM.includes(g.durum)); }

  // ---------- Patronun eylemleri ----------

  olustur({ metin, hedef = 'otomatik', proje, yeniProje, ekler = [] } = {}) {
    let m = str(metin);
    if (!m && ekler?.length) m = 'Eklediğim dosyaları incele.';
    if (!m) throw new Error('İş emri boş olamaz.');
    if (ekler?.length && !this.ekDeposu) throw new Error('Dosya eki desteklenmiyor.');
    if (m.length > EN_COK_METIN) throw new Error(`İş emri en çok ${EN_COK_METIN} karakter olabilir.`);
    let h = str(hedef) || 'otomatik';
    if (h === GENEL_MUDUR.id) h = 'otomatik';
    if (h !== 'otomatik' && !this._calisan(h)) throw new Error(`Bilinmeyen çalışan: ${h}.`);
    let p = null;
    if (str(yeniProje)) {
      const id = idUret(yeniProje);
      p = this.projeler.bul(id) ?? this.projeler.olustur(yeniProje);
    } else p = this.projeler.bul(proje);
    if (!p) throw new Error('Bir proje seç ya da yeni proje adı yaz.');
    const dogrudan = h !== 'otomatik';
    // Ekler önce taşınır (görev numarası sıradaki numara), sonra görev kuyruğa girer; böylece planlayan ekleri görür.
    let tasinan = [];
    if (ekler?.length) {
      tasinan = this.ekDeposu.tasi(ekler, this.projeler.klasor(p.id), this.sonId + 1);
      this.projeler.gitignoreKoru(p.id);
    }
    return this._yeni({
      ekler: tasinan,
      tur: 'is', proje: p.id, metin: m, hedef: h,
      // Patronun doğrudan bir çalışana verdiği görev, patronun kendi kararıdır: plan onayı beklemez.
      durum: dogrudan ? 'onaylandi' : 'sirada',
      plan: dogrudan ? { ozet: 'Patronun doğrudan verdiği görev.', paketKurulumu: false, paketler: [], liderToplantisi: false } : null,
      adimlar: dogrudan ? [{ birim: h, gorev: m, durum: 'sirada' }] : [],
      onay: dogrudan ? { durum: 'onaylandi', zaman: simdi(), not: 'Doğrudan görev' } : null,
    });
  }

  onayla(id, { gorunurluk, repo, paketKurulumu } = {}) {
    const g = this.bul(id);
    if (!g) throw new Error('Görev bulunamadı.');
    if (g.durum === 'yayin-sorusu') {
      // "Evet, yayınlansın": sadece hazırlık başlar; GitHub'a gönderim ayrıca onay ister.
      const y = this.yayinHazirla(g.proje, { repo });
      g.cevap = 'evet';
      g.onay = { durum: 'onaylandi', zaman: simdi() };
      g.takip = [y.id];
      g.durum = 'bitti';
      g.bitti = simdi();
      this._degisti(g);
      this._log(this.ayar.patron, `Görev ${g.id}: "evet, yayına hazırlansın" dedi`);
      return g;
    }
    if (g.durum === 'onay-bekliyor') {
      if (paketKurulumu === false && g.plan) g.plan.paketKurulumu = false;
      g.onay = { durum: 'onaylandi', zaman: simdi() };
      g.durum = 'onaylandi';
      this._degisti(g);
      this._log(this.ayar.patron, `Görev ${g.id} planını onayladı${g.plan?.paketKurulumu ? ' (paket kurulumu dahil)' : ''}`);
    } else if (g.durum === 'yayin-onayi-bekliyor') {
      const gor = str(gorunurluk) || g.yayin.gorunurluk;
      const ad = str(repo) || g.yayin.repo;
      if (!GORUNURLUK.includes(gor)) throw new Error('Görünürlük private ya da public olmalı.');
      if (!/^[A-Za-z0-9._-]{1,100}$/.test(ad)) throw new Error('Depo adı sadece harf, rakam, nokta, tire ve alt çizgi içerebilir.');
      Object.assign(g.yayin, { gorunurluk: gor, repo: ad });
      g.onay = { durum: 'onaylandi', zaman: simdi() };
      g.durum = 'yayin-onaylandi';
      this._degisti(g);
      this._log(this.ayar.patron, `Görev ${g.id}: GitHub yayınını onayladı (${ad}, ${gor === 'public' ? 'herkese açık' : 'gizli'})`);
    } else throw new Error('Bu görev onay beklemiyor.');
    setImmediate(() => this._sirayiYurut());
    return g;
  }

  reddet(id, { not, revize = false, birDahaSorma = false } = {}) {
    const g = this.bul(id);
    if (!g) throw new Error('Görev bulunamadı.');
    if (!ONAY_BEKLEYEN.includes(g.durum)) throw new Error('Bu görev onay beklemiyor.');
    const n = str(not).slice(0, 4000);
    g.oncekiDurum = g.durum; // "Geri al" ile aynı onay ekranına dönebilmek için
    if (g.durum === 'yayin-sorusu') {
      g.cevap = 'hayir';
      g.onay = { durum: 'reddedildi', zaman: simdi(), not: birDahaSorma ? 'Bu proje için bir daha sorulmayacak' : '' };
      g.durum = 'reddedildi';
      g.bitti = simdi();
      if (birDahaSorma) this.projeler.guncelle(g.proje, { yayinSorma: true });
      this._degisti(g);
      this._log(this.ayar.patron, `Görev ${g.id}: "yayınlanmasın" dedi${birDahaSorma ? ' (bu proje için bir daha sorulmayacak)' : ''}`);
      return g;
    }
    if (revize && g.durum === 'onay-bekliyor') {
      if (!n) throw new Error('Revize için planda neyin değişmesi gerektiğini yaz.');
      g.revizyonlar = [...(g.revizyonlar ?? []), { zaman: simdi(), not: n, ozet: g.plan?.ozet ?? '', adimlar: g.adimlar.map(a => ({ birim: a.birim, gorev: a.gorev })) }];
      g.plan = null;
      g.adimlar = [];
      g.hedef = 'otomatik';
      g.durum = 'sirada';
      this._degisti(g);
      this._log(this.ayar.patron, `Görev ${g.id}: planı revize istedi: ${kisa(n, 120)}`);
      setImmediate(() => this._sirayiYurut());
    } else {
      g.onay = { durum: 'reddedildi', zaman: simdi(), not: n };
      g.durum = 'reddedildi';
      g.bitti = simdi();
      this._degisti(g);
      this._log(this.ayar.patron, `Görev ${g.id}: reddetti${n ? `: ${kisa(n, 120)}` : ''}`);
    }
    return g;
  }

  durdur(id) {
    const g = this.bul(id);
    if (!g) return false;
    if (SIRADA.includes(g.durum) || ONAY_BEKLEYEN.includes(g.durum)) {
      g.durum = 'durduruldu';
      g.bitti = simdi();
      this._degisti(g);
      return true;
    }
    if (!YARIM.includes(g.durum)) return false;
    this._durdurulan.add(g.id);
    if (this._aktif?.gorevId === g.id) this._aktif.durdur();
    this._log(this.ayar.patron, `Görev ${g.id} durduruluyor`);
    return true;
  }

  // Yanlışlıkla reddedilen işi yeniden onay ekranına getirir. Kendiliğinden çalışmaz; patron yine onaylar.
  geriAl(id) {
    const g = this.bul(id);
    if (!g) throw new Error('Görev bulunamadı.');
    if (g.durum !== 'reddedildi') throw new Error('Sadece reddedilen işler geri alınabilir.');
    const durum = g.oncekiDurum
      ?? (g.tur === 'yayin-sorusu' ? 'yayin-sorusu' : g.tur === 'yayin' ? 'yayin-onayi-bekliyor' : 'onay-bekliyor');
    if (durum === 'yayin-onayi-bekliyor' && !g.yayin?.hash) throw new Error('Bu yayının hazırlığı eksik; projeden yeniden "GitHub\'a hazırla" de.');
    if (durum === 'onay-bekliyor' && !g.adimlar?.length) throw new Error('Bu işin planı yok; iş emrini yeniden ver.');
    if (g.tur === 'yayin-sorusu' && g.onay?.not && this.projeler.bul(g.proje)?.yayinSorma) this.projeler.guncelle(g.proje, { yayinSorma: false });
    for (const k of ['onay', 'bitti', 'cevap', 'oncekiDurum']) delete g[k];
    for (const a of g.adimlar ?? []) if (a.durum === 'atlandi') a.durum = 'sirada';
    g.durum = durum;
    this._degisti(g);
    this._log(this.ayar.patron, `Görev ${g.id}: reddi geri aldı, iş yeniden onayını bekliyor`);
    return g;
  }

  projeAyari(projeId, { yayinSorma } = {}) {
    if (!this.projeler.bul(projeId)) throw new Error('Proje bulunamadı.');
    return this.projeler.guncelle(projeId, { yayinSorma: yayinSorma === true });
  }

  toplantiBaslat(projeId) {
    const p = this.projeler.bul(projeId);
    if (!p) throw new Error('Proje bulunamadı.');
    if (!this.ayar.calisanlar.some(c => c.lider)) throw new Error('Ayarda takım lideri yok.');
    return this._yeni({
      tur: 'toplanti', proje: p.id, hedef: 'otomatik', durum: 'onaylandi',
      metin: `Takım liderleri toplantısı: "${p.ad}" projesinin sağlığı ve iyileştirme önerileri`,
      onay: { durum: 'onaylandi', zaman: simdi(), not: 'Patron toplantıyı başlattı' },
    });
  }

  yayinHazirla(projeId, { repo } = {}) {
    const p = this.projeler.bul(projeId);
    if (!p) throw new Error('Proje bulunamadı.');
    const c = this.ayar.calisanlar.find(x => x.yetki === 'yayinci');
    if (!c) throw new Error('Ayarda yayın sorumlusu (yetki: "yayinci") yok.');
    const ad = str(repo) || p.github?.repo || p.id;
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(ad)) throw new Error('Depo adı sadece harf, rakam, nokta, tire ve alt çizgi içerebilir.');
    if (this.gorevler.some(g => g.tur === 'yayin' && g.proje === p.id && (SIRADA.includes(g.durum) || YARIM.includes(g.durum) || g.durum === 'yayin-onayi-bekliyor'))) {
      throw new Error('Bu proje için zaten süren bir yayın var.');
    }
    // Düğmeyle başlatılan yayın, bekleyen "yayınlansın mı?" sorusunu cevaplamış sayılır.
    for (const s of this.gorevler.filter(x => x.proje === p.id && x.durum === 'yayin-sorusu')) {
      Object.assign(s, { durum: 'bitti', cevap: 'evet', bitti: simdi() });
      this._degisti(s);
    }
    return this._yeni({
      tur: 'yayin', proje: p.id, hedef: c.id, durum: 'onaylandi',
      metin: `GitHub yayını hazırlığı: ${p.ad} -> ${ad}`,
      yayin: { repo: ad, gorunurluk: this.ayar.github.gorunurluk },
      onay: { durum: 'onaylandi', zaman: simdi(), not: 'Patron yayın hazırlığını başlattı (gönderim ayrıca onaylanacak)' },
    });
  }

  // ---------- İç işler ----------

  _calisan(id) { return this.ayar.calisanlar.find(c => c.id === id); }

  // Görevin ve kaynak görevlerinin (düzeltme, öneri zinciri) ekleri.
  _ekler(g) {
    const liste = [], gorulen = new Set();
    for (let x = g; x && !gorulen.has(x.id); x = x.ustGorev ? this.bul(x.ustGorev) : null) {
      gorulen.add(x.id);
      liste.push(...(x.ekler ?? []));
    }
    return liste;
  }

  // Çalışana ya da genel müdüre verilecek ek bilgisi. Genel müdürün aracı yok: ona içerik özeti de verilir.
  _ekMetni(g, { icerikli = false } = {}) {
    const liste = this._ekler(g);
    if (!liste.length) return '';
    let s = '\n\nPatronun eklediği dosyalar (proje klasöründe; Read aracıyla aç. Resim ve PDF doğrudan okunur; Word/Excel/PowerPoint için yanındaki .metin.txt dosyasını oku):\n'
      + liste.map(e => `- ${e.yol}${e.metinYolu ? ` (metni: ${e.metinYolu})` : ''}`).join('\n');
    if (icerikli) {
      for (const e of liste) {
        let ozet = e.metinOzeti ?? '';
        if (!ozet && /\.(txt|md|csv|tsv|json|xml|ya?ml|html?|css|js|mjs|ts|py|cs|sql|java|go|php|rb|c|cpp|h)$/i.test(e.ad)) {
          try { ozet = fs.readFileSync(path.join(this.projeler.klasor(g.proje), ...e.yol.split('/')), 'utf8').slice(0, 3000); } catch {}
        }
        s += ozet ? `\n\n--- ${e.ad} (içerikten bir bölüm) ---\n${ozet}` : `\n\n--- ${e.ad}: ${/\.(png|jpe?g|gif|webp|bmp)$/i.test(e.ad) ? 'resim (ekran görüntüsü); çalışanlar açıp bakabilir' : 'içerik önizlemesi yok; çalışanlar dosyayı açabilir'} ---`;
      }
    }
    return s;
  }
  _ad(id) { return id === GENEL_MUDUR.id ? GENEL_MUDUR.ad : (this._calisan(id)?.ad ?? id); }

  _yeni(alanlar) {
    const g = { id: ++this.sonId, olustu: simdi(), adimlar: [], ...alanlar };
    this.gorevler.unshift(g);
    this._kirp();
    this._degisti(g);
    const p = this.projeler.bul(g.proje);
    const kim = g.tur === 'duzeltme' || g.ustGorev ? 'Ofis' : this.ayar.patron;
    this._log(kim, `Görev ${g.id} [${p?.ad ?? g.proje}]: ${kisa(g.metin, 120)}`);
    setImmediate(() => this._sirayiYurut());
    return g;
  }

  _yukle() {
    let veri = null;
    if (fs.existsSync(this.veriDosyasi)) {
      try { veri = JSON.parse(fs.readFileSync(this.veriDosyasi, 'utf8')); } catch {
        try { fs.copyFileSync(this.veriDosyasi, `${this.veriDosyasi}.bozuk`); } catch {}
      }
    }
    const liste = Array.isArray(veri?.gorevler) ? veri.gorevler.filter(g => g && Number.isInteger(g.id)) : [];
    let degisti = false;
    for (const g of liste) {
      if (!Array.isArray(g.adimlar)) g.adimlar = [];
      if (!YARIM.includes(g.durum)) continue;
      // Ofis kapanırken yarıda kalan iş kendiliğinden yeniden başlamaz; patron isterse yeniden verir.
      g.durum = 'yarida-kaldi';
      for (const a of g.adimlar) if (YARIM.includes(a.durum)) a.durum = 'yarida-kaldi';
      degisti = true;
    }
    liste.sort((a, b) => b.id - a.id);
    this.gorevler = liste.slice(0, EN_COK_GOREV);
    this.sonId = Math.max(Number(veri?.sonId) || 0, 0, ...this.gorevler.map(g => g.id));
    if (degisti) this._kaydet();
  }

  _kirp() {
    while (this.gorevler.length > EN_COK_GOREV) {
      const i = this.gorevler.findLastIndex(g => !YARIM.includes(g.durum) && !SIRADA.includes(g.durum) && !ONAY_BEKLEYEN.includes(g.durum));
      if (i < 0) break;
      this.gorevler.splice(i, 1);
    }
  }

  _kaydet() {
    const veri = JSON.stringify({ sonId: this.sonId, gorevler: this.gorevler }, null, 1);
    try {
      fs.mkdirSync(path.dirname(this.veriDosyasi), { recursive: true });
      const yeni = `${this.veriDosyasi}.yeni`;
      fs.writeFileSync(yeni, veri);
      try { fs.renameSync(yeni, this.veriDosyasi); } catch { fs.writeFileSync(this.veriDosyasi, veri); fs.rmSync(yeni, { force: true }); }
    } catch (e) {
      this._log('Ofis', `Görevler kaydedilemedi: ${e.message}`);
    }
  }

  _degisti(g) { this._kaydet(); this.emit('gorev', g); }

  _log(kim, metin) {
    const satir = { zaman: simdi(), kim, metin };
    this.loglar.push(satir);
    if (this.loglar.length > EN_COK_LOG) this.loglar.shift();
    this.emit('log', satir);
  }

  _durumAyarla(id, durum, aktivite = '') {
    this._durum[id] = { durum, aktivite };
    this.emit('durum', id, durum, aktivite);
  }

  _claudeVar() { return dosyaVar(this.claudeYolu); }

  _calistir(g, secenek) {
    const { sonuc, durdur } = surecBaslat(secenek);
    this._aktif = { gorevId: g.id, durdur };
    if (this._durdurulan.has(g.id)) durdur();
    return sonuc.finally(() => { this._aktif = null; });
  }

  _gorevBitir(g, durum, hata) {
    g.durum = durum;
    if (hata) g.hata = hata;
    g.bitti = simdi();
    for (const a of g.adimlar) if (a.durum === 'sirada') a.durum = 'atlandi';
    this._degisti(g);
    const yazi = { bitti: 'bitti', durduruldu: 'durduruldu', yayinlandi: 'GitHub\'a yayınlandı', engellendi: 'yayın engellendi' }[durum];
    this._log('Ofis', `Görev ${g.id}: ${yazi ?? 'hata: ' + kisa(hata, 160)}`);
    return null;
  }

  async _sirayiYurut() {
    if (this._yuruyor) return;
    this._yuruyor = true;
    try {
      for (;;) {
        const g = this.gorevler.findLast(x => SIRADA.includes(x.durum));
        if (!g) break;
        try { await this._isle(g); } catch (e) { this._gorevBitir(g, 'hata', `Beklenmeyen hata: ${e.message}`); }
        this._durdurulan.delete(g.id);
      }
    } finally {
      this._yuruyor = false;
      this.emit('bosta');
    }
  }

  _isle(g) {
    if (g.durum === 'sirada') return this._planla(g);
    if (g.durum === 'yayin-onaylandi') return this._yayinla(g);
    if (g.tur === 'toplanti') return this._toplantiGorevi(g);
    if (g.tur === 'yayin') return this._yayinHazirla(g);
    return this._calis(g);
  }

  // Genel müdüre tek seferlik JSON sorusu (araçsız).
  async _gmSor(g, sistem, girdi, aktivite) {
    const gm = GENEL_MUDUR.id;
    this._durumAyarla(gm, 'dusunuyor', aktivite);
    const r = await this._calistir(g, {
      komut: this.claudeYolu, args: planArgs(sistem, this.ayar.genelMudurModel), cwd: this.kok, girdi, zamanAsimiMs: PLAN_SURESI,
    });
    if (r.durduruldu) { this._durumAyarla(gm, 'bosta'); return { durduruldu: true }; }
    const sonuc = sonucSatiri(r.stdout);
    if (r.kod !== 0 || !sonuc || sonuc.is_error) {
      this._durumAyarla(gm, 'hata', 'Cevap veremedi');
      return { hata: hataMetni(r, sonuc?.result) };
    }
    this._durumAyarla(gm, 'bosta');
    return { metin: String(sonuc.result ?? '') };
  }

  async _planla(g) {
    if (!this._claudeVar()) return this._gorevBitir(g, 'hata', CLAUDE_YOK);
    const p = this.projeler.bul(g.proje);
    if (!p) return this._gorevBitir(g, 'hata', 'Proje bulunamadı.');
    g.durum = 'planlaniyor';
    this._degisti(g);
    let girdi = `Proje: ${p.ad}\n${this.projeler.ozet(p.id).metin}\n\nPatronun iş emri:\n${g.metin}${this._ekMetni(g, { icerikli: true })}`;
    const rev = g.revizyonlar?.at(-1);
    if (rev) girdi += `\n\nPatron önceki planı şu notla geri çevirdi; planı bu nota göre yeniden yap:\n${rev.not}\n\nÖnceki plan:\n${JSON.stringify({ ozet: rev.ozet, adimlar: rev.adimlar })}`;
    const c = await this._gmSor(g, planSistemi(this.ayar), girdi, 'Plan yapıyor');
    if (c.durduruldu) return this._gorevBitir(g, 'durduruldu');
    if (c.hata) return this._gorevBitir(g, 'hata', 'Genel müdür plan yapamadı: ' + c.hata);
    let plan;
    try { plan = planCoz(c.metin, this.ayar); } catch (e) { return this._gorevBitir(g, 'hata', e.message); }
    if (!plan.adimlar.length) return this._gorevBitir(g, 'hata', 'Genel müdür uygun çalışan bulamadı: ' + (plan.ozet || 'nedenini yazmadı'));
    const { adimlar, ...ust } = plan;
    g.plan = ust;
    g.adimlar = adimlar.map(a => ({ ...a, durum: 'sirada' }));
    g.durum = 'onay-bekliyor';
    this._degisti(g);
    this._log(GENEL_MUDUR.ad, `Görev ${g.id} planı hazır (${g.adimlar.length} adım), patronun onayını bekliyor`);
    return null;
  }

  async _calis(g) {
    const p = this.projeler.bul(g.proje);
    if (!p) return this._gorevBitir(g, 'hata', 'Proje bulunamadı.');
    g.durum = 'calisiyor';
    g.basladi = simdi();
    this._degisti(g);
    const raporlar = [];
    for (let i = 0; i < g.adimlar.length; i++) {
      if (this._durdurulan.has(g.id)) break;
      const a = g.adimlar[i];
      await this._adim(g, a, i, { proje: p, onceki: raporlar.slice(-3), mod: 'is' });
      if (a.durum !== 'bitti') break;
      raporlar.push(`### ${this._ad(a.birim)}\n${a.rapor}`);
    }
    const hatali = g.adimlar.find(a => a.durum === 'hata');
    const durdu = this._durdurulan.has(g.id) || g.adimlar.some(a => a.durum === 'durduruldu');
    if (hatali) return this._gorevBitir(g, 'hata', `${this._ad(hatali.birim)}: ${hatali.hata}`);
    if (durdu) return this._gorevBitir(g, 'durduruldu');
    if (g.plan?.liderToplantisi) await this._toplanti(g, p, `Az önce biten iş: ${g.metin}\n\nAdım raporları:\n${raporlar.join('\n\n')}`.slice(0, 12000));
    this._takipOlustur(g);
    if (this._durdurulan.has(g.id)) return this._gorevBitir(g, 'durduruldu');
    this._gorevBitir(g, 'bitti');
    this._yayinSor(g, p);
    return null;
  }

  // İş bitti ve bekleyen düzeltme yoksa patrona "GitHub'a yayınlansın mı?" diye sorar. Kendiliğinden hiçbir şey yayınlanmaz.
  _yayinSor(g, p) {
    if (g.takip?.length || g.tekrarlayanBulgu?.length) return null; // önce düzeltmeler bitsin / açık bulgu kararı patronda
    const guncel = this.projeler.bul(p.id);
    if (!guncel || guncel.yayinSorma) return null;
    if (!this.ayar.calisanlar.some(c => c.yetki === 'yayinci')) return null;
    const acik = this.gorevler.some(x => x.proje === p.id && (x.durum === 'yayin-sorusu'
      || (x.tur === 'yayin' && (SIRADA.includes(x.durum) || YARIM.includes(x.durum) || x.durum === 'yayin-onayi-bekliyor'))));
    if (acik) return null;
    const y = this._yeni({
      tur: 'yayin-sorusu', proje: p.id, ustGorev: g.id, hedef: 'otomatik', durum: 'yayin-sorusu',
      metin: guncel.github?.url
        ? `"${p.ad}" projesindeki iş tamamlandı (görev #${g.id}). GitHub'daki depo (${guncel.github.repo}) bu son hâliyle güncellensin mi?`
        : `"${p.ad}" projesindeki iş tamamlandı (görev #${g.id}). GitHub'a yayınlansın mı?`,
    });
    g.takip = [y.id];
    this._degisti(g);
    return y;
  }

  _isTanimiOku(c) {
    const d = path.join(this.kok, 'calisanlar', c.id, 'CLAUDE.md');
    if (!dosyaVar(d)) { fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, isTanimi(c, this.ayar), 'utf8'); }
    return fs.readFileSync(d, 'utf8').slice(0, 12000);
  }

  async _adim(g, a, i, { proje, onceki = [], mod = 'is' }) {
    const c = this._calisan(a.birim);
    if (!c) { a.durum = 'hata'; a.hata = `Çalışan bulunamadı: ${a.birim}`; this._degisti(g); return; }
    const raporKlasoru = path.join(this.kok, 'raporlar', proje.id, `gorev-${g.id}`);
    fs.mkdirSync(raporKlasoru, { recursive: true });

    a.durum = 'calisiyor';
    a.basladi = simdi();
    this._durumAyarla(c.id, 'calisiyor', 'Göreve başladı');
    this._degisti(g);
    this._log(c.ad, `Görev ${g.id}: ${kisa(a.gorev, 120)}`);

    let girdi = `Görev: ${a.gorev}`;
    if (g.tur !== 'yayin' && a.gorev !== g.metin) girdi += `\n\nPatronun asıl iş emri: ${g.metin}`;
    girdi += this._ekMetni(g);
    if (onceki.length) girdi += `\n\nÖnceki adımların raporları:\n${onceki.join('\n\n---\n\n')}`;
    const paket = g.plan?.paketKurulumu === true && g.onay?.durum === 'onaylandi';
    const kod = this.ayar.kodCalistirma;
    const ekranAraci = fs.existsSync(EKRAN_ARACI) ? EKRAN_ARACI : '';
    const sistem = calisanSistemi(c, this.ayar, { proje, isTanimi: this._isTanimiOku(c), paket, paketler: g.plan?.paketler ?? [], kod, ekranAraci });

    let r = null, rapor = '', hata = '';
    if (!this._claudeVar()) hata = CLAUDE_YOK;
    else {
      let sonuc = null;
      r = await this._calistir(g, {
        komut: this.claudeYolu, args: ajanArgs(c, sistem, { model: c.model || this.ayar.model, mod, kod, paket }),
        cwd: this.projeler.klasor(proje.id), girdi, zamanAsimiMs: ADIM_SURESI,
        satirGeldi: s => {
          const o = akisOku(s);
          if (o.tur === 'arac') this._durumAyarla(c.id, 'calisiyor', aracYazisi(o));
          else if (o.tur === 'sonuc') sonuc = o;
        },
      });
      rapor = sonuc?.metin ?? '';
      if (!r.durduruldu && (r.kod !== 0 || !sonuc || sonuc.hata)) hata = hataMetni(r, sonuc?.metin);
    }

    if (r?.durduruldu) {
      a.durum = 'durduruldu';
      this._durumAyarla(c.id, 'bosta');
    } else if (hata) {
      a.durum = 'hata';
      a.hata = hata;
      this._durumAyarla(c.id, 'hata', kisa(hata));
    } else {
      const dosya = `${String(i + 1).padStart(2, '0')}-${c.id}.md`;
      fs.writeFileSync(path.join(raporKlasoru, dosya), `# ${c.ad} (${c.departmanAd}): görev ${g.id}, adım ${i + 1}\n\n> ${a.gorev.replace(/\r?\n/g, '\n> ')}\n\n${rapor.trim()}\n`, 'utf8');
      a.durum = 'bitti';
      a.rapor = rapor.trim().slice(0, ONCEKI_RAPOR);
      a.raporDosyasi = `raporlar/${proje.id}/gorev-${g.id}/${dosya}`;
      if (c.yetki === 'testci' || c.yetki === 'guvenlik') {
        const b = bulguCoz(rapor);
        a.bulgular = b ?? [];
        if (!b) a.bulguOkunamadi = true;
      }
      this._durumAyarla(c.id, 'bitti', a.bulgular?.length ? `${a.bulgular.length} bulgu raporladı` : 'Raporu yazdı');
    }
    // Ne olursa olsun yapılan değişiklik yerel commit'le kayda geçer (hata/durdurma dahil).
    try {
      const h = this.projeler.commit(proje.id, `[ofis] Görev #${g.id} adım ${i + 1} - ${c.ad}: ${kisa(a.gorev, 60)}`);
      if (h) a.commit = h;
    } catch (e) { this._log('Ofis', `Commit atılamadı: ${e.message}`); }
    a.bitti = simdi();
    this._degisti(g);
  }

  // Açık kalan test / güvenlik bulgularını yazılım departmanına giden yeni bir düzeltme işine çevirir (onay bekler).
  _takipOlustur(g) {
    const acik = [];
    for (const a of g.adimlar) {
      if (a.durum !== 'bitti' || !a.bulgular) continue;
      for (const b of a.bulgular) if (!b.duzeltildi) acik.push({ ...b, kaynak: a.birim, yetki: this._calisan(a.birim)?.yetki });
    }
    if (!acik.length) return null;
    // Döngü koruması: bu bir düzeltme işiyse ve açık bulguların hepsi kaynak işte de açıktıysa (düzeltme hiçbir şeyi
    // değiştirmediyse) otomatik olarak yeni düzeltme açılmaz; patronun kararına bırakılır.
    const ust = g.tur === 'duzeltme' && g.ustGorev ? this.bul(g.ustGorev) : null;
    if (ust) {
      const onceki = new Set(ust.adimlar.flatMap(a => (a.bulgular ?? []).filter(b => !b.duzeltildi).map(b => baslikAnahtari(b.baslik))));
      if (onceki.size && acik.every(b => onceki.has(baslikAnahtari(b.baslik)))) {
        g.tekrarlayanBulgu = acik.map(b => b.baslik);
        this._log('Ofis', `Görev ${g.id}: aynı ${acik.length} bulgu düzeltmeden sonra yine açık; döngüye girmemek için yeni düzeltme işi açılmadı, karar patronda`);
        return null;
      }
    }
    acik.sort((x, y) => CIDDIYET.indexOf(x.ciddiyet) - CIDDIYET.indexOf(y.ciddiyet));
    const satir = (b, i) => `${i + 1}. [${b.ciddiyet}] ${b.baslik} (bildiren: ${this._ad(b.kaynak)})${b.detay ? `\n   ${b.detay.replace(/\n/g, '\n   ')}` : ''}`;
    const liste = acik.map(satir).join('\n');
    const gelistiriciler = this.ayar.calisanlar.filter(c => c.yetki === 'gelistirici');
    const sonGelistiren = [...g.adimlar].reverse().map(a => this._calisan(a.birim)).find(c => c?.yetki === 'gelistirici' && !c.lider);
    const dev = sonGelistiren ?? gelistiriciler.find(c => !c.lider) ?? gelistiriciler[0];
    if (!dev) { this._log('Ofis', `Görev ${g.id}: ${acik.length} açık bulgu var ama yazılım departmanında çalışan yok`); return null; }
    const adimlar = [{ birim: dev.id, gorev: `Test ve güvenlik ekiplerinin bulduğu sorunları düzelt. Her biri için önce sorunu tekrar üret, düzelt, sonra testle doğrula. Raporda her bulgu için ne yaptığını yaz.\n${liste}` }];
    const testler = acik.filter(b => b.yetki === 'testci');
    const guv = acik.filter(b => b.yetki === 'guvenlik');
    if (testler.length) adimlar.push({ birim: testler[0].kaynak, gorev: `Yazılım departmanı şu hataları düzeltti. Her birinin gerçekten düzeldiğini doğrula ve regresyon testi yap; düzelmeyenleri yine bulgu olarak raporla:\n${testler.map(satir).join('\n')}` });
    if (guv.length) adimlar.push({ birim: guv[0].kaynak, gorev: `Şu güvenlik bulgularının kapatıldığını doğrula; kapanmayanları yine bulgu olarak raporla:\n${guv.map(satir).join('\n')}` });
    const sayim = CIDDIYET.map(k => [k, acik.filter(b => b.ciddiyet === k).length]).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(', ');
    const yeni = this._yeni({
      tur: 'duzeltme', proje: g.proje, ustGorev: g.id, hedef: 'otomatik', durum: 'onay-bekliyor',
      metin: `Görev #${g.id} bulgularının düzeltilmesi: ${acik.length} açık bulgu (${sayim}).\n\n${liste}`,
      plan: {
        ozet: `Test/güvenlik ekiplerinin bulduğu ${acik.length} sorun (${sayim}) ${dev.ad}'na düzeltme için gidecek, ardından bildiren ekip yeniden doğrulayacak.`,
        paketKurulumu: g.plan?.paketKurulumu === true, paketler: g.plan?.paketler ?? [], liderToplantisi: false,
      },
      adimlar: adimlar.map(a => ({ ...a, durum: 'sirada' })),
    });
    g.takip = [...(g.takip ?? []), yeni.id];
    return yeni;
  }

  async _toplantiGorevi(g) {
    const p = this.projeler.bul(g.proje);
    if (!p) return this._gorevBitir(g, 'hata', 'Proje bulunamadı.');
    if (!this._claudeVar()) return this._gorevBitir(g, 'hata', CLAUDE_YOK);
    const gecmis = this.gorevler.filter(x => x.proje === p.id && x.id !== g.id && x.durum === 'bitti').slice(0, 5)
      .map(x => `- Görev #${x.id}: ${kisa(x.metin, 200)}\n${x.adimlar.filter(a => a.rapor).map(a => `  * ${this._ad(a.birim)}: ${kisa(a.rapor, 400)}`).join('\n')}`).join('\n');
    await this._toplanti(g, p, gecmis ? `Projede son biten işler:\n${gecmis}` : 'Projede ofis kayıtlarında biten iş yok.');
    if (this._durdurulan.has(g.id)) return this._gorevBitir(g, 'durduruldu');
    if (g.toplanti?.durum === 'hata') return this._gorevBitir(g, 'hata', g.toplanti.hata);
    return this._gorevBitir(g, 'bitti');
  }

  async _toplanti(g, p, baglam) {
    const liderler = this.ayar.calisanlar.filter(c => c.lider);
    if (!liderler.length) { g.toplanti = { durum: 'hata', hata: 'Ayarda takım lideri yok.' }; return; }
    const oncekiDurum = g.durum;
    g.toplanti = { durum: 'calisiyor', konusmalar: [] };
    g.durum = 'toplantida';
    this._degisti(g);
    this._log('Ofis', `Görev ${g.id}: takım liderleri toplantısı başladı (${liderler.map(c => c.ad).join(', ')})`);
    const ozet = this.projeler.ozet(p.id).metin;
    const tutanak = () => g.toplanti.konusmalar.map(k => `[${k.tur}. tur] ${this._ad(k.birim)}:\n${k.metin}`).join('\n\n');

    for (let tur = 1; tur <= TOPLANTI_TURU; tur++) {
      for (const c of liderler) {
        if (this._durdurulan.has(g.id)) break;
        this._durumAyarla(c.id, 'calisiyor', 'Toplantıda konuşuyor');
        const girdi = `Proje: ${p.ad}\n${ozet}\n\n${baglam}\n\nToplantının ${tur}. turu. ${tur === 1 ? 'İlk değerlendirmeni yap.' : 'Diğer liderlere cevap ver ve ortak, önceliklendirilmiş önerilerde uzlaş.'}\n\nŞimdiye kadar konuşulanlar:\n${tutanak() || '(henüz kimse konuşmadı)'}`;
        let sonuc = null;
        const r = await this._calistir(g, {
          komut: this.claudeYolu, args: ajanArgs(c, toplantiSistemi(c, this.ayar, p), { model: c.model || this.ayar.model, mod: 'toplanti' }),
          cwd: this.projeler.klasor(p.id), girdi, zamanAsimiMs: TOPLANTI_SURESI,
          satirGeldi: s => { const o = akisOku(s); if (o.tur === 'sonuc') sonuc = o; },
        });
        const ok = !r.durduruldu && r.kod === 0 && sonuc && !sonuc.hata;
        g.toplanti.konusmalar.push({ birim: c.id, tur, metin: ok ? sonuc.metin.trim() : `(konuşamadı: ${kisa(hataMetni(r, sonuc?.metin), 200)})` });
        this._durumAyarla(c.id, 'bosta');
        this._degisti(g);
      }
    }
    if (this._durdurulan.has(g.id)) { g.toplanti.durum = 'durduruldu'; g.durum = oncekiDurum; return; }

    const c = await this._gmSor(g, toplantiOzetiSistemi(this.ayar), `Proje: ${p.ad}\n\nToplantı tutanağı:\n${tutanak()}`, 'Toplantıyı özetliyor');
    const o = c.metin ? jsonBul(c.metin) : null;
    g.toplanti.saglik = ['iyi', 'orta', 'kotu'].includes(o?.saglik) ? o.saglik : 'orta';
    g.toplanti.ozet = str(o?.ozet) || (c.hata ? `Özet çıkarılamadı: ${c.hata}` : 'Özet çıkarılamadı.');
    g.toplanti.oneriler = adimlariAyikla(o?.oneriler, this.ayar).slice(0, 6);
    g.toplanti.durum = 'bitti';
    const klasor = path.join(this.kok, 'raporlar', p.id, `gorev-${g.id}`);
    fs.mkdirSync(klasor, { recursive: true });
    const md = `# Takım liderleri toplantısı: ${p.ad} (görev ${g.id})\n\n**Proje sağlığı:** ${g.toplanti.saglik}\n\n## Özet\n${g.toplanti.ozet}\n\n## Öneriler (patron onayı bekler)\n${g.toplanti.oneriler.map((x, i) => `${i + 1}. **${this._ad(x.birim)}:** ${x.gorev}`).join('\n') || '-'}\n\n## Tutanak\n${tutanak()}\n`;
    fs.writeFileSync(path.join(klasor, 'toplanti.md'), md, 'utf8');
    g.toplanti.dosya = `raporlar/${p.id}/gorev-${g.id}/toplanti.md`;
    g.durum = oncekiDurum;
    this._degisti(g);
    this._log(GENEL_MUDUR.ad, `Görev ${g.id}: toplantı bitti, proje sağlığı "${g.toplanti.saglik}", ${g.toplanti.oneriler.length} öneri`);
    if (g.toplanti.oneriler.length) {
      const yeni = this._yeni({
        tur: 'is', proje: p.id, ustGorev: g.id, hedef: 'otomatik', durum: 'onay-bekliyor',
        metin: `Takım liderleri toplantısı önerileri (görev #${g.id})`,
        plan: { ozet: `Liderler toplantısında çıkan ${g.toplanti.oneriler.length} öneri. ${g.toplanti.ozet}`, paketKurulumu: false, paketler: [], liderToplantisi: false },
        adimlar: g.toplanti.oneriler.map(x => ({ ...x, durum: 'sirada' })),
      });
      g.takip = [...(g.takip ?? []), yeni.id];
      this._degisti(g);
    }
  }

  async _yayinHazirla(g) {
    const p = this.projeler.bul(g.proje);
    if (!p) return this._gorevBitir(g, 'hata', 'Proje bulunamadı.');
    const c = this.ayar.calisanlar.find(x => x.yetki === 'yayinci');
    if (!c) return this._gorevBitir(g, 'hata', 'Yayın sorumlusu yok.');
    g.durum = 'calisiyor';
    g.adimlar = [{ birim: c.id, gorev: yayinGorevi(p, this.ayar), durum: 'sirada' }];
    this._degisti(g);
    const a = g.adimlar[0];
    await this._adim(g, a, 0, { proje: p, mod: 'yayin' });
    if (a.durum === 'durduruldu' || this._durdurulan.has(g.id)) return this._gorevBitir(g, 'durduruldu');
    if (a.durum !== 'bitti') return this._gorevBitir(g, 'hata', `${c.ad}: ${a.hata}`);

    g.durum = 'taraniyor';
    this._degisti(g);
    this._durumAyarla(c.id, 'calisiyor', 'Gizli bilgi taraması');
    try {
      const klasor = this.projeler.klasor(p.id);
      this.projeler.commit(p.id, `[ofis] Yayın hazırlığı (görev #${g.id})`);
      const hash = this.github.yayinCommitiHazirla(klasor, `${p.ad}`);
      const t = this.github.yayinTara(klasor, hash);
      const aciklama = (a.rapor.match(/Depo açıklaması:\s*(.+)/i)?.[1] ?? '').replace(/[*`]/g, '').trim().slice(0, 300);
      Object.assign(g.yayin, {
        hash, aciklama, dosyaSayisi: t.dosyalar.length, dosyalar: t.dosyalar.slice(0, 400), readme: t.dosyalar.includes('README.md'),
        tarama: { temiz: t.temiz, engeller: t.engeller, uyarilar: t.uyarilar, zaman: simdi() },
      });
      this._durumAyarla(c.id, 'bitti', t.temiz ? 'Yayın onaya hazır' : 'Yayın engellendi');
      if (!t.temiz) {
        this._engelTakibi(g, p, t.engeller);
        return this._gorevBitir(g, 'engellendi', `Gizli bilgi taraması ${t.engeller.length} sorun buldu; yayın engellendi.`);
      }
      g.durum = 'yayin-onayi-bekliyor';
      this._degisti(g);
      this._log('Ofis', `Görev ${g.id}: ${t.dosyalar.length} dosya taramadan temiz geçti, yayın patronun onayını bekliyor`);
    } catch (e) {
      this._durumAyarla(c.id, 'hata', 'Tarama yapılamadı');
      return this._gorevBitir(g, 'hata', `Yayın hazırlanamadı: ${e.message}`);
    }
    return null;
  }

  _engelTakibi(g, p, engeller) {
    const lider = this.ayar.calisanlar.find(c => c.yetki === 'guvenlik' && c.lider) ?? this.ayar.calisanlar.find(c => c.yetki === 'guvenlik');
    if (!lider) return;
    const liste = engeller.map((e, i) => `${i + 1}. ${e.dosya}${e.satir ? `:${e.satir}` : ''}: ${e.tur}${e.ornek ? ` (${e.ornek})` : ''}`).join('\n');
    const yeni = this._yeni({
      tur: 'duzeltme', proje: p.id, ustGorev: g.id, hedef: 'otomatik', durum: 'onay-bekliyor',
      metin: `GitHub yayın taraması ${engeller.length} gizli bilgi / dosya sorunu buldu, düzeltilmesi gerekiyor.\n\n${liste}`,
      plan: { ozet: `Yayın taramasında ${engeller.length} sorun çıktı. ${lider.ad} gizli değerleri .env'e taşıyacak ve yasak dosyaları .gitignore ile dışarıda bırakacak.`, paketKurulumu: false, paketler: [], liderToplantisi: false },
      adimlar: [{ birim: lider.id, durum: 'sirada', gorev: `GitHub'a yayın öncesi gizli bilgi taraması şu sorunları buldu. Her birini gider: koda yazılmış gizli değerleri ortam değişkenine (.env) taşı ve .env.example'a SAHTE örneğini yaz; yayınlanmaması gereken dosyaları .gitignore'a ekle (dosya silme). Gerçek bir anahtar bulduysan raporda patrona o anahtarı İPTAL EDİP YENİLEMESİNİ söyle.\n${liste}` }],
    });
    g.takip = [...(g.takip ?? []), yeni.id];
  }

  async _yayinla(g) {
    const p = this.projeler.bul(g.proje);
    if (!p) return this._gorevBitir(g, 'hata', 'Proje bulunamadı.');
    const c = this.ayar.calisanlar.find(x => x.yetki === 'yayinci');
    g.durum = 'yayinlaniyor';
    this._degisti(g);
    if (c) this._durumAyarla(c.id, 'calisiyor', 'GitHub\'a gönderiyor');
    try {
      const klasor = this.projeler.klasor(p.id);
      // Onaylanan commit gönderilmeden hemen önce bir kez daha taranır.
      const t = this.github.yayinTara(klasor, g.yayin.hash);
      if (!t.temiz) {
        g.yayin.tarama = { temiz: false, engeller: t.engeller, uyarilar: t.uyarilar, zaman: simdi() };
        if (c) this._durumAyarla(c.id, 'hata', 'Yayın engellendi');
        return this._gorevBitir(g, 'engellendi', 'Son kontrolde gizli bilgi bulundu; yayın yapılmadı.');
      }
      let kullanici = '';
      const uzakUrl = this.uzakUrl ? this.uzakUrl(g.yayin.repo) : null;
      if (!uzakUrl) {
        const d = await this.github.ghDurum(this.ghYolu);
        if (!d.giris) throw new Error(d.kurulu ? 'GitHub CLI\'da giriş yapılmamış. Terminalde `gh auth login` çalıştır.' : 'GitHub CLI (gh) kurulu değil.');
        kullanici = d.kullanici;
      }
      const s = await this.github.yayinla({
        ghYolu: this.ghYolu, klasor, kullanici, repo: g.yayin.repo, gorunurluk: g.yayin.gorunurluk,
        aciklama: g.yayin.aciklama, hash: g.yayin.hash, uzakUrl,
      });
      g.yayin.url = s.url;
      g.yayin.zaman = simdi();
      this.projeler.guncelle(p.id, { github: { repo: g.yayin.repo, url: s.url, gorunurluk: g.yayin.gorunurluk, sonYayin: g.yayin.zaman, hash: g.yayin.hash } });
      if (c) this._durumAyarla(c.id, 'bitti', 'Yayınlandı');
      return this._gorevBitir(g, 'yayinlandi');
    } catch (e) {
      if (c) this._durumAyarla(c.id, 'hata', 'Yayınlanamadı');
      return this._gorevBitir(g, 'hata', e.message);
    }
  }
}
