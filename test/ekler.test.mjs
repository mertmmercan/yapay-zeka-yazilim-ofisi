// Dosya ekleri: Office metni çıkarma, güvenli depolama, çalışana iletilme, GitHub'a gitmeme.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { belgeMetni } from '../lib/belge.mjs';
import { EkDeposu, dosyaAdiTemizle } from '../lib/ekler.mjs';
import { ofisSunucusu } from '../sunucu.mjs';
import { geciciOfis, kutuKur, bosBekle, ortam, ayar } from './yardimci.mjs';

// Testler için küçük bir ZIP yazıcı (sıkıştırılmış ve sıkıştırılmamış girdiler).
function zip(dosyalar) {
  const yerel = [], merkez = [];
  let ofset = 0;
  for (const [ad, icerik] of Object.entries(dosyalar)) {
    const veri = Buffer.from(icerik, 'utf8');
    const sikisik = zlib.deflateRawSync(veri);
    const adB = Buffer.from(ad, 'utf8');
    const crc = zlib.crc32(veri);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(8, 8);
    l.writeUInt32LE(crc, 14); l.writeUInt32LE(sikisik.length, 18); l.writeUInt32LE(veri.length, 22); l.writeUInt16LE(adB.length, 26);
    const m = Buffer.alloc(46);
    m.writeUInt32LE(0x02014b50, 0); m.writeUInt16LE(20, 4); m.writeUInt16LE(20, 6); m.writeUInt16LE(8, 10);
    m.writeUInt32LE(crc, 16); m.writeUInt32LE(sikisik.length, 20); m.writeUInt32LE(veri.length, 24); m.writeUInt16LE(adB.length, 28); m.writeUInt32LE(ofset, 42);
    yerel.push(l, adB, sikisik);
    merkez.push(m, adB);
    ofset += 30 + adB.length + sikisik.length;
  }
  const mb = Buffer.concat(merkez);
  const son = Buffer.alloc(22);
  son.writeUInt32LE(0x06054b50, 0); son.writeUInt16LE(Object.keys(dosyalar).length, 8); son.writeUInt16LE(Object.keys(dosyalar).length, 10);
  son.writeUInt32LE(mb.length, 12); son.writeUInt32LE(ofset, 16);
  return Buffer.concat([...yerel, mb, son]);
}

const DOCX = zip({ 'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>Müşteri listesi &amp; stok</w:t></w:r></w:p><w:p><w:r><w:t>İkinci paragraf</w:t></w:r></w:p></w:body></w:document>' });
const XLSX = zip({
  'xl/workbook.xml': '<workbook><sheets><sheet name="Ürünler" sheetId="1"/></sheets></workbook>',
  'xl/sharedStrings.xml': '<sst><si><t>Ad</t></si><si><t>Fiyat</t></si><si><t>Kalem</t></si></sst>',
  'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>12.5</v></c></row></sheetData></worksheet>',
});
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a48c0000000049454e44ae426082', 'hex');

test('Word ve Excel belgelerinden metin çıkarılır', () => {
  assert.match(belgeMetni('a.docx', DOCX), /Müşteri listesi & stok\nİkinci paragraf/);
  const x = belgeMetni('fiyat.xlsx', XLSX);
  assert.match(x, /## Sayfa: Ürünler/);
  assert.match(x, /Ad\tFiyat\nKalem\t12\.5/);
  assert.equal(belgeMetni('resim.png', PNG), null);
});

test('ek deposu: çalıştırılabilir dosyaları reddeder, adları temizler, Office metnini yanına yazar', () => {
  const o = geciciOfis();
  try {
    const d = new EkDeposu({ kok: o.kok });
    assert.throws(() => d.kaydet('virus.exe', Buffer.from('x')), /kabul edilmiyor/);
    assert.throws(() => d.kaydet('a.ps1', Buffer.from('x')), /kabul edilmiyor/);
    assert.throws(() => d.kaydet('bos.txt', Buffer.alloc(0)), /boş/);
    assert.equal(dosyaAdiTemizle('..\\..\\Windows\\gizli.txt'), 'gizli.txt');
    assert.equal(dosyaAdiTemizle('../.env'), 'env');
    const a = d.kaydet('rapor.docx', DOCX);
    const b = d.kaydet('rapor.docx', DOCX);
    const hedef = path.join(o.kok, 'proje');
    const tasinan = d.tasi([a.id, b.id], hedef, 7);
    assert.deepEqual(tasinan.map(e => e.yol), ['.ofis-ekler/gorev-7/rapor.docx', '.ofis-ekler/gorev-7/rapor-2.docx']);
    assert.match(fs.readFileSync(path.join(hedef, '.ofis-ekler', 'gorev-7', 'rapor.docx.metin.txt'), 'utf8'), /Müşteri listesi/);
    assert.throws(() => d.tasi([a.id], hedef, 8), /bulunamadı/, 'aynı ek iki kez taşınamaz');
  } finally { o.sil(); }
});

test('ekli iş emri: ek projeye gider, çalışana ve genel müdüre bildirilir, GitHub\'a giden commit\'e girmez', async () => {
  const o = geciciOfis();
  const geri = ortam({ ARGS_YAZ: '1' });
  try {
    const depo = new EkDeposu({ kok: o.kok });
    const kutu = kutuKur(o, { ekDeposu: depo });
    const e1 = depo.kaydet('ekran.png', PNG);
    const e2 = depo.kaydet('fiyatlar.xlsx', XLSX);
    const g = kutu.olustur({ metin: '', hedef: 'python-muhendisi', yeniProje: 'Ekli', ekler: [e1.id, e2.id] });
    assert.equal(g.metin, 'Eklediğim dosyaları incele.');
    await bosBekle(kutu);
    const k = o.projeler.klasor('ekli');
    assert.ok(fs.existsSync(path.join(k, '.ofis-ekler', `gorev-${g.id}`, 'ekran.png')));
    const tam = fs.readFileSync(path.join(o.kok, g.adimlar[0].raporDosyasi), 'utf8');
    const { girdi } = JSON.parse(tam.slice(tam.indexOf('{"args"')).trim());
    assert.match(girdi, new RegExp(`\\.ofis-ekler/gorev-${g.id}/ekran\\.png`));
    assert.match(girdi, /fiyatlar\.xlsx\.metin\.txt/);
    const izlenen = spawnSync('git', ['ls-files'], { cwd: k, encoding: 'utf8' }).stdout;
    assert.doesNotMatch(izlenen, /ofis-ekler/, 'ekler commit edilmemeli');
    // Genel müdür planlarken içerik özetini görür.
    assert.match(kutu._ekMetni(g, { icerikli: true }), /Kalem\t12\.5/);
  } finally { geri(); o.sil(); }
});

test('sunucu: dosya yükleme, sadece kendi eklerini gösterme, başka siteden yüklemeyi reddetme', async () => {
  const o = geciciOfis();
  const geri = ortam({ SAHTE_RAPOR: 'tamam' });
  const depo = new EkDeposu({ kok: o.kok });
  const kutu = kutuKur(o, { ekDeposu: depo });
  const s = ofisSunucusu({ kok: o.kok, ayar: ayar(), kutu, projeler: o.projeler, github: { ghDurum: async () => ({}), commitDosyasi: () => null } });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const taban = `http://127.0.0.1:${s.address().port}`;
  try {
    const yukle = (ad, govde, ek = {}) => fetch(`${taban}/api/ek`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-dosya-adi': encodeURIComponent(ad), ...ek }, body: govde });
    assert.equal((await yukle('a.png', PNG, { origin: 'https://kotu.site' })).status, 403);
    assert.equal((await yukle('kotu.exe', Buffer.from('MZ'))).status, 400);
    const r = await yukle('Ekran Görüntüsü.png', PNG);
    assert.equal(r.status, 201);
    const { id } = await r.json();
    const gr = await fetch(`${taban}/api/gorev`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ metin: 'bak', hedef: 'test-lideri', yeniProje: 'Web', ekler: [id] }) });
    const g = await gr.json();
    assert.equal(g.ekler[0].ad, 'Ekran Görüntüsü.png');
    const dosya = await fetch(`${taban}/api/gorev/${g.id}/ek/0`);
    assert.equal(dosya.status, 200);
    assert.equal(dosya.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await dosya.arrayBuffer()), PNG);
    assert.equal((await fetch(`${taban}/api/gorev/${g.id}/ek/5`)).status, 404);
    await bosBekle(kutu);
  } finally { await new Promise(r => { s.closeAllConnections?.(); s.close(r); }); geri(); o.sil(); }
});
