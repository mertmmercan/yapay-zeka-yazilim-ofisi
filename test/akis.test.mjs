// İş akışı: plan -> patron onayı -> departmanlar -> bulgular -> düzeltme işi; toplantı; yayın.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { geciciOfis, kutuKur, bosBekle, ortam } from './yardimci.mjs';
import { bulguCoz, planCoz } from '../lib/gorevler.mjs';
import { ayarDenetle } from '../lib/ayar.mjs';
import { ayar } from './yardimci.mjs';

const PLAN = JSON.stringify({
  ozet: 'API yazılacak, test edilecek, güvenlik incelenecek.', paketKurulumu: true, paketler: ['fastapi'], liderToplantisi: false,
  adimlar: [
    { birim: 'python-muhendisi', gorev: 'FastAPI ile stok API yaz' },
    { birim: 'test-muhendisi-2', gorev: 'API testlerini yaz ve çalıştır' },
    { birim: 'uygulama-guvenligi-uzmani', gorev: 'Güvenlik incele' },
  ],
});
const BUGLU = 'Testler bitti.\n```json\n{"bulgular":[{"baslik":"Negatif stok kabul ediliyor","detay":"POST /urun stok=-1","ciddiyet":"yuksek","duzeltildi":false}]}\n```';
const TEMIZ_GUVENLIK = 'İnceledim.\n```json\n{"bulgular":[{"baslik":"Parametresiz SQL","detay":"db.py:10","ciddiyet":"kritik","duzeltildi":true}]}\n```';
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' }).stdout.trim();

test('ayar dosyası geçerli: her departmanda en çok bir lider, yayın sorumlusu var', () => {
  const a = ayar();
  assert.equal(a.calisanlar.filter(c => c.departman === 'test' && !c.lider).length, 2);
  assert.ok(a.calisanlar.some(c => c.yetki === 'yayinci'));
  for (const d of ['yazilim', 'test', 'guvenlik']) assert.equal(a.calisanlar.filter(c => c.departman === d && c.lider).length, 1);
  const { hatalar } = ayarDenetle({ ofisAdi: 'x', departmanlar: [{ id: 'a', ad: 'A' }], calisanlar: [{ ad: 'b', is: 'c', departman: 'yok', yetki: 'gelistirici' }] });
  assert.ok(hatalar.some(h => h.includes('departman')));
});

test('plan ve bulgu çözümleme', () => {
  const p = planCoz('Plan:\n' + PLAN, ayar());
  assert.equal(p.adimlar.length, 3);
  assert.equal(p.paketKurulumu, true);
  assert.equal(planCoz('{"adimlar":[{"birim":"olmayan","gorev":"x"}]}', ayar()).adimlar.length, 0);
  assert.equal(bulguCoz(BUGLU)[0].ciddiyet, 'yuksek');
  assert.equal(bulguCoz('bulgu yok'), null);
});

test('plan patron onaylamadan çalışmaz; onaylanınca çalışır, commit atar, bulgular düzeltme işine döner', async () => {
  const o = geciciOfis();
  const geri = ortam({ SAHTE_PLAN: PLAN, SAHTE_RAPOR: 'Kodu yazdım.', SAHTE_RAPOR_TESTCI: BUGLU, SAHTE_RAPOR_GUVENLIK: TEMIZ_GUVENLIK, SAHTE_YAZ: 'app.py=print("stok")' });
  try {
    const kutu = kutuKur(o);
    const g = kutu.olustur({ metin: 'Stok API yaz', yeniProje: 'Stok API' });
    await bosBekle(kutu);
    assert.equal(g.durum, 'onay-bekliyor');
    assert.equal(g.adimlar.length, 3);
    const klasor = o.projeler.klasor('stok-api');
    assert.ok(!fs.existsSync(path.join(klasor, 'app.py')), 'onaydan önce hiçbir çalışan çalışmamalı');

    kutu.onayla(g.id, { paketKurulumu: true });
    await bosBekle(kutu);
    assert.equal(g.durum, 'bitti', g.hata);
    assert.ok(g.adimlar.every(a => a.durum === 'bitti'));
    assert.ok(fs.existsSync(path.join(klasor, 'app.py')));
    assert.ok(g.adimlar[0].commit, 'ilk adım commit atmalı');
    assert.match(git(klasor, 'log', '--oneline'), /Görev #1 adım 1/);
    assert.ok(fs.existsSync(path.join(o.kok, g.adimlar[1].raporDosyasi)));

    // Test hatası açık, güvenlik bulgusu düzeltilmiş: sadece test hatası için düzeltme işi açılır ve onay bekler.
    assert.equal(g.takip.length, 1);
    const d = kutu.bul(g.takip[0]);
    assert.equal(d.tur, 'duzeltme');
    assert.equal(d.durum, 'onay-bekliyor');
    assert.equal(d.adimlar[0].birim, 'python-muhendisi');
    assert.equal(d.adimlar[1].birim, 'test-muhendisi-2');
    assert.equal(d.adimlar.length, 2);
    assert.match(d.adimlar[0].gorev, /Negatif stok/);
  } finally { geri(); o.sil(); }
});

test('revize: genel müdür patronun notuyla yeniden planlar; ret: hiçbir şey çalışmaz', async () => {
  const o = geciciOfis();
  const geri = ortam({ SAHTE_PLAN: PLAN });
  try {
    const kutu = kutuKur(o);
    const g = kutu.olustur({ metin: 'x', yeniProje: 'Deneme' });
    await bosBekle(kutu);
    assert.throws(() => kutu.reddet(g.id, { revize: true }), /neyin değişmesi/);
    kutu.reddet(g.id, { revize: true, not: 'C# ile yapılsın' });
    await bosBekle(kutu);
    assert.equal(g.durum, 'onay-bekliyor');
    assert.equal(g.revizyonlar.length, 1);
    kutu.reddet(g.id, { not: 'vazgeçtim' });
    assert.equal(g.durum, 'reddedildi');
    assert.throws(() => kutu.onayla(g.id), /onay beklemiyor/);
    assert.ok(g.adimlar.every(a => a.durum === 'sirada'));
  } finally { geri(); o.sil(); }
});

test('reddedilen iş geri alınınca aynı planla tekrar onaya gelir, kendiliğinden çalışmaz', async () => {
  const o = geciciOfis();
  const geri = ortam({ SAHTE_PLAN: PLAN, SAHTE_RAPOR: 'tamam', SAHTE_YAZ: undefined });
  try {
    const kutu = kutuKur(o);
    const g = kutu.olustur({ metin: 'x', yeniProje: 'Geri' });
    await bosBekle(kutu);
    const adimlar = JSON.stringify(g.adimlar);
    kutu.reddet(g.id);
    assert.throws(() => kutu.geriAl(999), /bulunamadı/);
    kutu.geriAl(g.id);
    assert.equal(g.durum, 'onay-bekliyor');
    assert.equal(JSON.stringify(g.adimlar), adimlar);
    await bosBekle(kutu);
    assert.equal(g.durum, 'onay-bekliyor', 'geri alınca çalışmamalı, onay beklemeli');
    kutu.onayla(g.id);
    await bosBekle(kutu);
    assert.equal(g.durum, 'bitti', g.hata);
    assert.throws(() => kutu.geriAl(g.id), /Sadece reddedilen/);
  } finally { geri(); o.sil(); }
});

test('aynı bulgu düzeltmeden sonra yine çıkarsa döngüye girilmez', async () => {
  const o = geciciOfis();
  const AYNI = 'x\n```json\n{"bulgular":[{"baslik":"Tarayıcı doğrulaması yapılamadı (izin yok)","detay":"d","ciddiyet":"yuksek","duzeltildi":false}]}\n```';
  const geri = ortam({ SAHTE_PLAN: PLAN, SAHTE_RAPOR: 'tamam', SAHTE_RAPOR_TESTCI: AYNI, SAHTE_RAPOR_GUVENLIK: 'yok\n```json\n{"bulgular":[]}\n```', SAHTE_YAZ: undefined });
  try {
    const kutu = kutuKur(o);
    const g = kutu.olustur({ metin: 'x', yeniProje: 'Dongu' });
    await bosBekle(kutu);
    kutu.onayla(g.id);
    await bosBekle(kutu);
    const d = kutu.bul(g.takip[0]);
    assert.equal(d.tur, 'duzeltme');
    kutu.onayla(d.id);
    await bosBekle(kutu);
    assert.equal(d.durum, 'bitti', d.hata);
    assert.equal(d.takip, undefined, 'aynı bulgu için ikinci düzeltme açılmamalı (yayın sorusu da gelmemeli)');
    assert.deepEqual(d.tekrarlayanBulgu, ['Tarayıcı doğrulaması yapılamadı (izin yok)']);
  } finally { geri(); o.sil(); }
});

test('test çalışanına ekran görüntüsü aracı ve "doğrulanamadı hata değildir" kuralı verilir', async () => {
  const o = geciciOfis();
  const geri = ortam({ ARGS_YAZ: '1' });
  try {
    const kutu = kutuKur(o);
    const g = kutu.olustur({ metin: 'test et', hedef: 'test-muhendisi-1', yeniProje: 'Arac' });
    await bosBekle(kutu);
    const tam = fs.readFileSync(path.join(o.kok, g.adimlar[0].raporDosyasi), 'utf8');
    const { args } = JSON.parse(tam.slice(tam.indexOf('{"args"')).trim());
    const sistem = args[args.indexOf('--append-system-prompt') + 1];
    assert.match(sistem, /ekran-goruntusu\.mjs/);
    assert.match(sistem, /HATA \(bulgu\) DEĞİLDİR/);
    assert.match(fs.readFileSync(path.join(o.projeler.klasor('arac'), '.gitignore'), 'utf8'), /^\.ekran\/$/m);
  } finally { geri(); o.sil(); }
});

test('doğrudan bir çalışana verilen görev plansız çalışır', async () => {
  const o = geciciOfis();
  const geri = ortam({ SAHTE_RAPOR: 'tamam', SAHTE_YAZ: undefined });
  try {
    const kutu = kutuKur(o);
    const g = kutu.olustur({ metin: 'README düzelt', hedef: 'full-stack-muhendisi', yeniProje: 'Web' });
    await bosBekle(kutu);
    assert.equal(g.durum, 'bitti', g.hata);
    assert.equal(g.adimlar[0].birim, 'full-stack-muhendisi');
  } finally { geri(); o.sil(); }
});

test('iş bitince yayın kendiliğinden başlamaz, patrona sorulur; hayır / bir daha sorma / evet', async () => {
  const o = geciciOfis();
  const geri = ortam({ SAHTE_RAPOR: 'tamam', SAHTE_YAZ: undefined });
  try {
    const kutu = kutuKur(o);
    const g1 = kutu.olustur({ metin: 'a', hedef: 'python-muhendisi', yeniProje: 'Soru' });
    await bosBekle(kutu);
    const s1 = kutu.bul(g1.takip[0]);
    assert.equal(s1.tur, 'yayin-sorusu');
    assert.equal(s1.durum, 'yayin-sorusu');
    assert.ok(!kutu.liste().some(x => x.tur === 'yayin'), 'sormadan yayın hazırlığı başlamamalı');

    kutu.reddet(s1.id);
    assert.equal(s1.cevap, 'hayir');
    const g2 = kutu.olustur({ metin: 'b', hedef: 'python-muhendisi', proje: 'soru' });
    await bosBekle(kutu);
    const s2 = kutu.bul(g2.takip[0]);
    assert.equal(s2.durum, 'yayin-sorusu', '"hayır" sonrası bir sonraki işte yine sorulur');

    // Soru beklerken yeni iş biterse ikinci soru açılmaz.
    const g3 = kutu.olustur({ metin: 'c', hedef: 'python-muhendisi', proje: 'soru' });
    await bosBekle(kutu);
    assert.equal(g3.takip, undefined);

    kutu.reddet(s2.id, { birDahaSorma: true });
    assert.equal(o.projeler.bul('soru').yayinSorma, true);
    const g4 = kutu.olustur({ metin: 'd', hedef: 'python-muhendisi', proje: 'soru' });
    await bosBekle(kutu);
    assert.equal(g4.takip, undefined, '"bir daha sorma" sonrası sorulmaz');

    kutu.projeAyari('soru', { yayinSorma: false });
    const g5 = kutu.olustur({ metin: 'e', hedef: 'python-muhendisi', proje: 'soru' });
    await bosBekle(kutu);
    const s5 = kutu.bul(g5.takip[0]);
    kutu.onayla(s5.id, { repo: 'soru-repo' });
    assert.equal(s5.cevap, 'evet');
    const y = kutu.bul(s5.takip[0]);
    assert.equal(y.tur, 'yayin');
    assert.equal(y.yayin.repo, 'soru-repo');
    await bosBekle(kutu);
    assert.equal(y.durum, 'yayin-onayi-bekliyor', 'evet sonrası da GitHub\'a gönderim ayrıca onay bekler');
  } finally { geri(); o.sil(); }
});

test('liderler toplantısı: liderler iki tur konuşur, öneriler onay bekleyen işe döner', async () => {
  const o = geciciOfis();
  const geri = ortam({ SAHTE_TOPLANTI: 'Testler eksik.', SAHTE_OZET: '{"saglik":"orta","ozet":"Test kapsamı düşük.","oneriler":[{"birim":"test-lideri","gorev":"Test kapsamını %80e çıkar"}]}' });
  try {
    o.projeler.olustur('Toplanti Projesi');
    const kutu = kutuKur(o);
    const g = kutu.toplantiBaslat('toplanti-projesi');
    await bosBekle(kutu);
    assert.equal(g.durum, 'bitti', g.hata);
    assert.equal(g.toplanti.konusmalar.length, 6); // 3 lider x 2 tur
    assert.equal(g.toplanti.saglik, 'orta');
    assert.ok(fs.existsSync(path.join(o.kok, g.toplanti.dosya)));
    const yeni = kutu.bul(g.takip[0]);
    assert.equal(yeni.durum, 'onay-bekliyor');
    assert.equal(yeni.adimlar[0].birim, 'test-lideri');
  } finally { geri(); o.sil(); }
});

test('yayın: hazırlık -> tarama -> patron onayı -> tam o commit gönderilir; geçmiş gitmez', async () => {
  const o = geciciOfis();
  const uzak = path.join(o.kok, 'uzak.git');
  spawnSync('git', ['init', '--bare', '-q', uzak]);
  const geri = ortam({ SAHTE_RAPOR: 'README hazır.\nDepo açıklaması: Stok takip API', SAHTE_YAZ: 'README.md=# Stok API' });
  try {
    const p = o.projeler.olustur('Yayin Projesi');
    const klasor = o.projeler.klasor(p.id);
    // Geçmişe bir anahtar girmiş, sonra silinmiş olsun: yayına gitmemeli.
    fs.writeFileSync(path.join(klasor, 'eski.py'), 'api_key = "gercek-deger-123456"');
    o.projeler.commit(p.id, 'eski');
    fs.rmSync(path.join(klasor, 'eski.py'));
    o.projeler.commit(p.id, 'temizlik');

    const kutu = kutuKur(o, { uzakUrl: () => uzak });
    const g = kutu.yayinHazirla(p.id, { repo: 'stok-api' });
    await bosBekle(kutu);
    assert.equal(g.durum, 'yayin-onayi-bekliyor', g.hata);
    assert.equal(g.yayin.tarama.temiz, true);
    assert.ok(g.yayin.dosyalar.includes('README.md'));
    assert.equal(g.yayin.aciklama, 'Stok takip API');
    assert.equal(git(uzak, 'branch', '--list'), '', 'onaydan önce hiçbir şey gönderilmemeli');

    kutu.onayla(g.id, { repo: 'stok-api', gorunurluk: 'private' });
    await bosBekle(kutu);
    assert.equal(g.durum, 'yayinlandi', g.hata);
    assert.equal(git(uzak, 'rev-list', '--count', 'main'), '1', 'tek commit, geçmiş yok');
    assert.doesNotMatch(git(uzak, 'log', '-p', 'main'), /gercek-deger/);
    assert.equal(o.projeler.bul(p.id).github.repo, 'stok-api');
  } finally { geri(); o.sil(); }
});

test('yayın: gizli bilgi varsa engellenir ve güvenliğe düzeltme işi açılır', async () => {
  const o = geciciOfis();
  const geri = ortam({ SAHTE_RAPOR: 'hazır', SAHTE_YAZ: 'config.py=OPENAI_KEY = "sk-' + 'a'.repeat(40) + '"' });
  try {
    const p = o.projeler.olustur('Sizinti');
    const kutu = kutuKur(o, { uzakUrl: () => path.join(o.kok, 'yok.git') });
    const g = kutu.yayinHazirla(p.id);
    await bosBekle(kutu);
    assert.equal(g.durum, 'engellendi');
    assert.ok(g.yayin.tarama.engeller.some(e => e.dosya === 'config.py'));
    assert.doesNotMatch(JSON.stringify(g.yayin.tarama), /aaaaaaaaaaaaaaaaaaaa/, 'anahtar maskelenmeli');
    const d = kutu.bul(g.takip[0]);
    assert.equal(d.durum, 'onay-bekliyor');
    assert.equal(d.adimlar[0].birim, 'guvenlik-lideri');
    assert.throws(() => kutu.onayla(g.id), /onay beklemiyor/);
  } finally { geri(); o.sil(); }
});

test('.env dosyası asla commit edilmez, sonradan takibe girmişse çıkarılır', () => {
  const o = geciciOfis();
  try {
    const p = o.projeler.olustur('Env');
    const k = o.projeler.klasor(p.id);
    fs.writeFileSync(path.join(k, '.env'), 'GIZLI=1');
    o.projeler.commit(p.id, 'env');
    assert.doesNotMatch(git(k, 'ls-files'), /^\.env$/m);
    // .gitignore bozulsa bile geri gelir.
    fs.writeFileSync(path.join(k, '.gitignore'), 'node_modules/\n');
    o.projeler.commit(p.id, 'bozuk');
    assert.doesNotMatch(git(k, 'ls-files'), /^\.env$/m);
    assert.match(fs.readFileSync(path.join(k, '.gitignore'), 'utf8'), /^\.env$/m);
  } finally { o.sil(); }
});

test('Claude girişi yoksa anlaşılır hata', async () => {
  const o = geciciOfis();
  const geri = ortam({ SAHTE_HATA: 'giris' });
  try {
    const kutu = kutuKur(o);
    const g = kutu.olustur({ metin: 'x', yeniProje: 'Giris' });
    await bosBekle(kutu);
    assert.equal(g.durum, 'hata');
    assert.match(g.hata, /claude/);
  } finally { geri(); o.sil(); }
});
