// Ofisin sunucusu: 3D ofisi ve paneli sunar, iş emirlerini ve patron onaylarını alır, canlı akışla panele haber verir.
// Kullanım: npm start  (ya da node sunucu.mjs)
import http from 'node:http';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GENEL_MUDUR } from './lib/ayar.mjs';
import { claudeBul } from './lib/motor.mjs';
import { GorevKutusu } from './lib/gorevler.mjs';
import { Projeler } from './lib/projeler.mjs';
import { dosyaAdiTara } from './lib/gizlilik.mjs';
import * as githubVarsayilan from './lib/github.mjs';
import { EkDeposu, EN_COK_BOYUT, TURLER } from './lib/ekler.mjs';
import { kur } from './kur.mjs';

const BURADA = path.dirname(fileURLToPath(import.meta.url));
const EN_COK_GOVDE = 64 * 1024;
const CANLI_TUT_MS = 25_000;
const JS = 'text/javascript; charset=utf-8';

// Sadece bu adresler dosya olarak verilir. Listede olmayan her şey 404: ayar, veri ve kod dışarı açılmaz.
export const STATIK = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/panel.js': ['panel.js', JS],
  '/ofis3d.js': ['ofis3d.js', JS],
  '/ofis3d.css': ['ofis3d.css', 'text/css; charset=utf-8'],
  '/vendor/three.module.min.js': ['vendor/three.module.min.js', JS],
  '/vendor/OrbitControls.js': ['vendor/OrbitControls.js', JS],
};

const dosyaVar = d => { try { return !!d && fs.statSync(d).isFile(); } catch { return false; } };
const yerelMi = h => h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.localhost');

function gonder(res, kod, govde, tur = 'application/json; charset=utf-8') {
  const veri = typeof govde === 'string' || Buffer.isBuffer(govde) ? govde : JSON.stringify(govde);
  res.writeHead(kod, { 'content-type': tur, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
  res.end(veri);
}
const hata = (res, kod, metin) => gonder(res, kod, { hata: metin });

function adAyikla(hostBasligi) {
  const h = String(hostBasligi ?? '').trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(1, h.indexOf(']'));
  return h.replace(/:\d+$/, '');
}

// Başka bir web sitesi tarayıcın üzerinden ofisine iş emri ya da onay gönderemesin (CSRF ve DNS rebinding koruması).
export function izinliMi(req, ayar) {
  const ad = adAyikla(req.headers.host);
  const adOk = net.isIP(ad) || yerelMi(ad) || ayar.izinliAdresler?.includes(ad) || (!yerelMi(ayar.host) && ad === String(ayar.host).toLowerCase());
  if (!adOk) return `Bu adres izinli değil: ${ad}. Gerekirse ofis.ayar.json içindeki "izinliAdresler" listesine ekle.`;
  if (req.headers.origin) {
    let kaynak = '';
    try { kaynak = new URL(req.headers.origin).host.toLowerCase(); } catch {}
    if (kaynak !== String(req.headers.host ?? '').toLowerCase()) return 'Başka bir siteden gelen istek kabul edilmez.';
  }
  if (req.method === 'POST' && req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) return 'Başka bir siteden gelen istek kabul edilmez.';
  return '';
}

function govdeOku(req, sinir = EN_COK_GOVDE, ham = false) {
  return new Promise(ok => {
    let boyut = 0, buyuk = false;
    const parcalar = [];
    req.on('data', p => {
      boyut += p.length;
      if (boyut > sinir) buyuk = true;
      else parcalar.push(p);
    });
    req.on('end', () => {
      if (buyuk) return ok({ buyuk });
      const buf = Buffer.concat(parcalar);
      ok(ham ? { buf } : { metin: buf.toString('utf8') });
    });
    req.on('error', () => ok({ buyuk: false, metin: '', buf: Buffer.alloc(0) }));
  });
}

export function ofisSunucusu({ kok, ayar, kutu, projeler, github = githubVarsayilan, ghYolu = null, publicKlasoru = path.join(BURADA, 'public') }) {
  const akislar = new Set();
  const yayinla = (olay, veri) => {
    const satir = `event: ${olay}\ndata: ${JSON.stringify(veri)}\n\n`;
    for (const res of akislar) res.write(satir);
  };
  kutu.on('gorev', g => { yayinla('gorev', g); });
  kutu.on('durum', (id, durum, aktivite) => yayinla('durum', { id, durum, aktivite }));
  kutu.on('log', l => yayinla('log', l));
  const raporKoku = path.resolve(kok, 'raporlar') + path.sep;

  let gh = { kurulu: !!ghYolu, giris: false, kullanici: '', yukleniyor: true };
  const ghYenile = async () => {
    try { gh = await github.ghDurum(ghYolu); } catch (e) { gh = { kurulu: !!ghYolu, giris: false, kullanici: '', hata: e.message }; }
    yayinla('github', gh);
    return gh;
  };
  ghYenile();

  const durum = () => ({
    ofisAdi: ayar.ofisAdi, patron: ayar.patron, kodCalistirma: ayar.kodCalistirma, varsayilanGorunurluk: ayar.github.gorunurluk,
    departmanlar: ayar.departmanlar,
    calisanlar: [GENEL_MUDUR, ...ayar.calisanlar],
    durumlar: kutu.durumlar(),
    gorevler: kutu.liste().slice(0, 250),
    loglar: kutu.loglar.slice(-40),
    projeler: projeler.liste(),
    claude: { bulundu: dosyaVar(kutu.claudeYolu) },
    github: gh,
  });

  const sunucu = http.createServer(async (req, res) => {
    try {
      const engel = izinliMi(req, ayar);
      if (engel) return hata(res, 403, engel);
      const url = new URL(req.url, 'http://ofis');
      const yol = url.pathname;

      if (req.method === 'GET' && yol === '/api/durum') return gonder(res, 200, durum());

      if (req.method === 'GET' && yol === '/api/akis') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-content-type-options': 'nosniff' });
        res.write('retry: 3000\n\n');
        akislar.add(res);
        const canli = setInterval(() => res.write(': canli\n\n'), CANLI_TUT_MS);
        req.on('close', () => { clearInterval(canli); akislar.delete(res); });
        return;
      }

      // Dosya eki yükleme: gövde dosyanın kendisidir, adı x-dosya-adi başlığındadır.
      if (req.method === 'POST' && yol === '/api/ek') {
        if (!kutu.ekDeposu) return hata(res, 404, 'Dosya eki desteklenmiyor.');
        if (!/^application\/octet-stream\b/i.test(req.headers['content-type'] ?? '')) return hata(res, 415, 'Dosya application/octet-stream olarak gönderilmeli.');
        if (Number(req.headers['content-length'] ?? 0) > EN_COK_BOYUT) return hata(res, 413, `Dosya en çok ${EN_COK_BOYUT / 1024 / 1024} MB olabilir.`);
        const g = await govdeOku(req, EN_COK_BOYUT, true);
        if (g.buyuk) return hata(res, 413, `Dosya en çok ${EN_COK_BOYUT / 1024 / 1024} MB olabilir.`);
        let ad = '';
        try { ad = decodeURIComponent(String(req.headers['x-dosya-adi'] ?? '')); } catch {}
        try { return gonder(res, 201, kutu.ekDeposu.kaydet(ad, g.buf)); } catch (e) { return hata(res, 400, e.message); }
      }

      if (req.method === 'POST' && yol.startsWith('/api/')) {
        if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return hata(res, 415, 'İstek application/json olmalı.');
        const govde = await govdeOku(req);
        if (govde.buyuk) return hata(res, 413, `İstek en çok ${EN_COK_GOVDE / 1024} KB olabilir.`);
        let v = {};
        if (govde.metin.trim()) { try { v = JSON.parse(govde.metin); } catch { return hata(res, 400, 'İstek gövdesi geçerli JSON değil.'); } }
        if (!v || typeof v !== 'object') v = {};
        const dene = (kod, f) => { try { const s = f(); yayinla('projeler', projeler.liste()); return gonder(res, kod, s); } catch (e) { return hata(res, 400, e.message); } };

        if (yol === '/api/gorev') return dene(201, () => kutu.olustur({ metin: v.metin, hedef: v.hedef, proje: v.proje, yeniProje: v.yeniProje, ekler: v.ekler }));
        if (yol === '/api/github/yenile') return gonder(res, 200, await ghYenile());
        let m = yol.match(/^\/api\/gorev\/(\d+)\/(onayla|reddet|durdur|geri-al)$/);
        if (m) {
          if (!kutu.bul(m[1])) return hata(res, 404, 'Görev bulunamadı.');
          if (m[2] === 'geri-al') return dene(200, () => kutu.geriAl(m[1]));
          if (m[2] === 'onayla') return dene(200, () => kutu.onayla(m[1], { gorunurluk: v.gorunurluk, repo: v.repo, paketKurulumu: v.paketKurulumu }));
          if (m[2] === 'reddet') return dene(200, () => kutu.reddet(m[1], { not: v.not, revize: v.revize === true, birDahaSorma: v.birDahaSorma === true }));
          return gonder(res, 200, { tamam: kutu.durdur(m[1]) });
        }
        m = yol.match(/^\/api\/proje\/([a-z0-9-]+)\/(toplanti|yayin|ayar)$/);
        if (m) {
          if (m[2] === 'toplanti') return dene(201, () => kutu.toplantiBaslat(m[1]));
          if (m[2] === 'ayar') return dene(200, () => kutu.projeAyari(m[1], { yayinSorma: v.yayinSorma }));
          return dene(201, () => kutu.yayinHazirla(m[1], { repo: v.repo }));
        }
        return hata(res, 404, 'Bulunamadı.');
      }

      if (req.method === 'GET') {
        let m = yol.match(/^\/api\/gorev\/(\d+)$/);
        if (m) { const g = kutu.bul(m[1]); return g ? gonder(res, 200, g) : hata(res, 404, 'Görev bulunamadı.'); }

        m = yol.match(/^\/api\/gorev\/(\d+)\/(rapor\/(\d+)|toplanti)$/);
        if (m) {
          const g = kutu.bul(m[1]);
          const rel = m[2] === 'toplanti' ? g?.toplanti?.dosya : g?.adimlar?.[Number(m[3])]?.raporDosyasi;
          const tam = rel ? path.resolve(kok, rel) : '';
          if (!tam.startsWith(raporKoku) || !dosyaVar(tam)) return hata(res, 404, 'Rapor bulunamadı.');
          return gonder(res, 200, fs.readFileSync(tam), 'text/plain; charset=utf-8');
        }

        // Patronun eklediği dosya: sadece görevin kendi ek listesindekiler, proje klasöründen.
        m = yol.match(/^\/api\/gorev\/(\d+)\/ek\/(\d+)$/);
        if (m) {
          const g = kutu.bul(m[1]);
          const ek = g?.ekler?.[Number(m[2])];
          const klasor = g ? path.resolve(projeler.klasor(g.proje), '.ofis-ekler') + path.sep : '';
          const tam = ek ? path.resolve(projeler.klasor(g.proje), ...ek.yol.split('/')) : '';
          if (!tam || !tam.startsWith(klasor) || !dosyaVar(tam)) return hata(res, 404, 'Dosya bulunamadı.');
          const uz = path.extname(tam).slice(1).toLowerCase();
          const tur = TURLER[uz];
          res.writeHead(200, {
            'content-type': tur ?? 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
            'content-disposition': `${tur ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(ek.ad)}`,
            'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
          });
          return fs.createReadStream(tam).pipe(res);
        }

        // Yayına gidecek dosyanın içeriği: tam olarak onaylanacak commit'ten okunur. Yasak dosyalar gösterilmez.
        m = yol.match(/^\/api\/gorev\/(\d+)\/yayin-dosyasi$/);
        if (m) {
          const g = kutu.bul(m[1]);
          const dosya = String(url.searchParams.get('yol') ?? '');
          if (!g?.yayin?.hash || !g.yayin.dosyalar?.includes(dosya)) return hata(res, 404, 'Dosya bulunamadı.');
          if (dosyaAdiTara(dosya).length) return hata(res, 403, 'Bu dosya türü gösterilmez.');
          const icerik = github.commitDosyasi(projeler.klasor(g.proje), g.yayin.hash, dosya);
          if (!icerik) return hata(res, 404, 'Dosya bulunamadı.');
          if (icerik.subarray(0, 8000).includes(0)) return gonder(res, 200, `(ikili dosya, ${icerik.length} bayt)`, 'text/plain; charset=utf-8');
          return gonder(res, 200, icerik.subarray(0, 400_000), 'text/plain; charset=utf-8');
        }

        const s = STATIK[yol];
        if (s && dosyaVar(path.join(publicKlasoru, s[0]))) {
          res.writeHead(200, { 'content-type': s[1], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' });
          return fs.createReadStream(path.join(publicKlasoru, s[0])).pipe(res);
        }
      }
      return hata(res, 404, 'Bulunamadı.');
    } catch (e) {
      if (!res.headersSent) hata(res, 500, `Sunucu hatası: ${e.message}`);
      else res.end();
    }
  });

  sunucu.on('close', () => { for (const res of akislar) res.end(); akislar.clear(); });
  return sunucu;
}

function baslat() {
  const kok = process.env.OFIS_KOK ? path.resolve(process.env.OFIS_KOK) : BURADA;
  let ayar, olusan;
  try { ({ ayar, olusan } = kur(kok)); } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  if (process.env.OFIS_PORT) ayar.port = Number(process.env.OFIS_PORT);
  if (olusan.length) console.log(`Yeni çalışan klasörleri açıldı: ${olusan.join(', ')}`);

  const claudeYolu = claudeBul({ ayarYolu: ayar.claudeYolu });
  if (!claudeYolu) console.warn('UYARI: Claude Code bulunamadı. Ofis açılıyor ama görevler çalışmaz. `npm install -g @anthropic-ai/claude-code`, sonra terminalde `claude` yazıp giriş yap.');
  const ghYolu = githubVarsayilan.ghBul({ ayarYolu: ayar.ghYolu });
  if (!ghYolu) console.warn('Bilgi: GitHub CLI (gh) bulunamadı. GitHub\'a yayın için gerekli: winget install GitHub.cli, sonra gh auth login.');

  const projeler = new Projeler({ kok, veriDosyasi: path.join(kok, 'veri', 'projeler.json') });
  const kutu = new GorevKutusu({ kok, ayar, projeler, claudeYolu, ghYolu, veriDosyasi: path.join(kok, 'veri', 'gorevler.json'), ekDeposu: new EkDeposu({ kok }) });
  const sunucu = ofisSunucusu({ kok, ayar, kutu, projeler, ghYolu });
  sunucu.on('error', e => {
    if (e.code === 'EADDRINUSE') console.error(`${ayar.port} portu dolu: ofis.ayar.json'da port'u değiştir ya da açık olan ofisi kapat.`);
    else console.error(`Sunucu açılamadı: ${e.message}`);
    process.exit(1);
  });
  sunucu.listen(ayar.port, ayar.host, () => {
    const ad = ayar.host === '0.0.0.0' || ayar.host === '::' ? '127.0.0.1' : ayar.host;
    console.log(`${ayar.ofisAdi} açıldı: http://${ad}:${ayar.port}`);
    console.log(`${ayar.calisanlar.length} çalışan + genel müdür hazır. Kapatmak için Ctrl+C.`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) baslat();
