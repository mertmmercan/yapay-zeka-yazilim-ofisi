// Sunucu: sadece izinli dosyalar sunulur, başka siteden gelen onay/iş emri reddedilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ofisSunucusu } from '../sunucu.mjs';
import { geciciOfis, kutuKur, ayar, bosBekle, ortam } from './yardimci.mjs';

const sahteGithub = { ghDurum: async () => ({ kurulu: false, giris: false, kullanici: '' }), commitDosyasi: () => null };

async function ac(o, kutu) {
  const s = ofisSunucusu({ kok: o.kok, ayar: ayar(), kutu, projeler: o.projeler, github: sahteGithub });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const taban = `http://127.0.0.1:${s.address().port}`;
  return { taban, kapat: () => new Promise(r => { s.closeAllConnections?.(); s.close(r); }) };
}

test('durum, iş emri, onay ve CSRF koruması', async () => {
  const o = geciciOfis();
  const geri = ortam({ SAHTE_PLAN: '{"ozet":"x","adimlar":[{"birim":"python-muhendisi","gorev":"y"}]}', SAHTE_RAPOR: 'ok' });
  const kutu = kutuKur(o);
  const { taban, kapat } = await ac(o, kutu);
  try {
    const d = await (await fetch(`${taban}/api/durum`)).json();
    assert.equal(d.calisanlar[0].id, 'genel-mudur');
    assert.equal(d.departmanlar.length, 4);

    const post = (yol, govde, ek = {}) => fetch(taban + yol, { method: 'POST', headers: { 'content-type': 'application/json', ...ek }, body: JSON.stringify(govde) });
    assert.equal((await post('/api/gorev', { metin: 'x', yeniProje: 'A' }, { origin: 'https://kotu.site' })).status, 403);
    assert.equal((await post('/api/gorev', { metin: 'x' })).status, 400, 'proje seçilmeden iş emri olmaz');

    const g = await (await post('/api/gorev', { metin: 'Bir API yaz', yeniProje: 'Ornek' })).json();
    await bosBekle(kutu);
    assert.equal(kutu.bul(g.id).durum, 'onay-bekliyor');
    assert.equal((await post(`/api/gorev/${g.id}/onayla`, {}, { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await post(`/api/gorev/${g.id}/onayla`, {})).status, 200);
    await bosBekle(kutu);
    assert.equal(kutu.bul(g.id).durum, 'bitti');
    assert.equal((await fetch(`${taban}/api/gorev/${g.id}/rapor/0`)).status, 200);

    for (const y of ['/ofis.ayar.json', '/veri/gorevler.json', '/../sunucu.mjs', '/api/gorev/1/yayin-dosyasi?yol=.env']) {
      assert.equal((await fetch(taban + y)).status, 404, y);
    }
  } finally { await kapat(); geri(); o.sil(); }
});
