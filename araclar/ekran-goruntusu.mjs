// Test ve yayın ekibinin siteyi gerçek tarayıcıda görebilmesi için ekran görüntüsü aracı.
// Bilgisayarda yüklü Edge ya da Chrome'u görünmez (headless) ve geçici bir profille açar; kullanıcının
// tarayıcı profiline, çerezlerine dokunmaz. Sadece proje klasöründeki dosyaları ya da localhost adreslerini açar,
// görüntüyü sadece proje klasörünün içine yazar.
//
// Kullanım (proje klasöründe):
//   node <bu dosya> <sayfa> [GENxYUK] [cikti.png] [bekleme-ms]
//   node <bu dosya> index.html 390x844 .ekran/telefon.png 4000
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [sayfa, boyut = '1366x768', cikti, beklemeHam = '4000'] = process.argv.slice(2);
const cik = (m) => { console.error(m); process.exit(1); };
if (!sayfa) cik('Kullanım: node ekran-goruntusu.mjs <sayfa.html | http://localhost:PORT/...> [GENxYUK] [cikti.png] [bekleme-ms]');

const kok = process.cwd();
const icindeMi = d => { const r = path.relative(kok, d); return r && !r.startsWith('..') && !path.isAbsolute(r); };

const m = /^(\d{2,5})x(\d{2,5})$/.exec(boyut);
if (!m) cik('Boyut GENxYUK biçiminde olmalı, ör. 1366x768');
const [gen, yuk] = [Number(m[1]), Number(m[2])];
if (gen > 4000 || yuk > 4000) cik('Boyut en çok 4000x4000 olabilir.');
const bekleme = Math.min(Math.max(Number(beklemeHam) || 0, 0), 30000);

let url;
if (/^https?:\/\//i.test(sayfa)) {
  const u = new URL(sayfa);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) cik('Sadece localhost / 127.0.0.1 adresleri açılabilir.');
  url = u.href;
} else {
  const d = path.resolve(kok, sayfa);
  if (!icindeMi(d) || !fs.existsSync(d)) cik(`Dosya proje klasöründe bulunamadı: ${sayfa}`);
  url = pathToFileURL(d).href;
}

const etiket = path.basename(sayfa).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'sayfa';
const hedef = path.resolve(kok, cikti || path.join('.ekran', `${etiket}-${gen}x${yuk}.png`));
if (!icindeMi(hedef) || !/\.png$/i.test(hedef)) cik('Çıktı proje klasörünün içinde bir .png dosyası olmalı.');
fs.mkdirSync(path.dirname(hedef), { recursive: true });

const adaylar = [
  process.env.OFIS_TARAYICI,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
].filter(Boolean);
const tarayici = adaylar.find(d => { try { return fs.statSync(d).isFile(); } catch { return false; } });
if (!tarayici) cik('Edge ya da Chrome bulunamadı.');

const profil = fs.mkdtempSync(path.join(os.tmpdir(), 'ofis-tarayici-'));
// Eski görüntü kalırsa "başarılı" sanılmasın: önce silinir, sonra gerçekten yeniden yazıldı mı bakılır.
fs.rmSync(hedef, { force: true });
try {
  const r = spawnSync(tarayici, [
    '--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-sync', '--disable-background-networking', `--user-data-dir=${profil}`,
    // Gerçek zamanlı bekleme (--timeout): canlı bağlantı (SSE / websocket) tutan sayfalarda da görüntü alınır.
    `--window-size=${gen},${yuk}`, `--timeout=${Math.max(bekleme, 1500)}`, '--enable-logging=stderr', '--v=0',
    `--screenshot=${hedef}`, url,
  ], { encoding: 'utf8', timeout: 90_000, windowsHide: true });
  if (!fs.existsSync(hedef)) cik(`Ekran görüntüsü alınamadı: ${(r.stderr || r.error?.message || '').slice(-800)}`);
  const konsol = String(r.stderr ?? '').split(/\r?\n/).filter(s => /CONSOLE|Uncaught|ERROR:.*(js|javascript)/i.test(s) && !/gpu|dbus|sandbox|chrome-extension:|edge:\/\/|chrome:\/\//i.test(s)).slice(0, 40);
  console.log(`Ekran görüntüsü (${gen}x${yuk}, ${bekleme} ms sonra): ${path.relative(kok, hedef).replaceAll('\\', '/')}`);
  console.log('Görüntüyü Read aracıyla açıp bakabilirsin.');
  console.log(konsol.length ? `Tarayıcı konsolu:\n${konsol.join('\n')}` : 'Tarayıcı konsolunda hata görülmedi.');
} finally {
  fs.rmSync(profil, { recursive: true, force: true });
}
