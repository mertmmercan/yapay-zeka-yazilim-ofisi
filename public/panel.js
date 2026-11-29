// Panel: durumu sunucudan alır, 3D ofisi çizer; iş emri formunu, onayları, projeleri, görevleri ve canlı günlüğü yönetir.

// 3D motorun beklediği çalışan biçimi: { id, rol, kisa, ekip }. İlk sıradaki genel müdürdür. Ekip = departman: her departman ayrı oda.
export function sahneCalisanlari(durum) {
  return durum.calisanlar.map(c => ({
    id: c.id,
    rol: `${c.ad}${c.lider ? ' · Takım Lideri' : ''}`,
    kisa: c.ad,
    ekip: c.ekip || '',
    lider: c.lider === true,
  }));
}

export function sahneEkipleri(durum) {
  const kullanilan = new Set(durum.calisanlar.map(c => c.ekip).filter(Boolean));
  return (durum.departmanlar || []).filter(d => kullanilan.has(d.ad)).map(d => ({ id: d.ad, ad: d.ad }));
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, h => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[h]));

export const DURUM_YAZI = {
  sirada: 'Sırada', planlaniyor: 'Planlanıyor', 'onay-bekliyor': 'Onayını bekliyor', onaylandi: 'Onaylandı, sırada', 'yayin-sorusu': 'Cevabını bekliyor',
  calisiyor: 'Çalışıyor', toplantida: 'Toplantıda', taraniyor: 'Taranıyor', 'yayin-onayi-bekliyor': 'Yayın onayını bekliyor',
  'yayin-onaylandi': 'Yayın sırada', yayinlaniyor: 'Yayınlanıyor', yayinlandi: 'Yayınlandı', engellendi: 'Engellendi',
  bitti: 'Bitti', hata: 'Hata', reddedildi: 'Reddedildi', durduruldu: 'Durduruldu', 'yarida-kaldi': 'Yarıda kaldı', atlandi: 'Atlandı',
};
const TUR_YAZI = { is: 'İş', duzeltme: 'Düzeltme', toplanti: 'Liderler toplantısı', yayin: 'GitHub yayını', 'yayin-sorusu': 'Yayın sorusu' };
const SURUYOR = new Set(['sirada', 'planlaniyor', 'onaylandi', 'calisiyor', 'toplantida', 'taraniyor', 'yayin-onaylandi', 'yayinlaniyor']);
const ONAY = new Set(['onay-bekliyor', 'yayin-onayi-bekliyor', 'yayin-sorusu']);
const saat = iso => new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const post = async (url, govde = {}) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(govde) });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(v.hata || `Sunucu ${r.status} döndü`);
  return v;
};

// Panelde beklenmeyen bir hata olursa sessizce bozulmak yerine sayfanın üstünde göster.
function hataGoster(e) {
  const m = e?.reason ?? e?.error ?? e;
  const yazi = `${m?.name ?? 'Hata'}: ${m?.message ?? String(m)}${m?.stack ? `\n${String(m.stack).split('\n').slice(1, 3).join('\n')}` : ''}`;
  let kutu = document.getElementById('panelHata');
  if (!kutu) {
    kutu = document.createElement('pre');
    kutu.id = 'panelHata';
    kutu.className = 'uyari';
    kutu.style.whiteSpace = 'pre-wrap';
    document.body.prepend(kutu);
  }
  kutu.textContent = `Panelde bir hata oluştu (sayfayı yenilemeyi dene):\n${yazi}`;
}
if (typeof window !== 'undefined') {
  window.addEventListener('error', hataGoster);
  window.addEventListener('unhandledrejection', hataGoster);
}

if (typeof document !== 'undefined') baslat().catch(hataGoster);

async function baslat() {
  const $ = s => document.querySelector(s);
  const gorevler = new Map();
  let D, sahne = null, calisanlar = new Map(), projeler = [], gh = {};
  // Hangi proje gruplarının açık olduğu tarayıcıda hatırlanır.
  let acikProjeler;
  try { acikProjeler = new Set(JSON.parse(localStorage.getItem('ofis.acikProjeler') || '[]')); } catch { acikProjeler = new Set(); }
  const acikKaydet = () => { try { localStorage.setItem('ofis.acikProjeler', JSON.stringify([...acikProjeler])); } catch {} };

  const rozet = (yazi, hal) => { $('#baglanti').textContent = yazi; $('#baglanti').dataset.hal = hal; };
  async function durumuAl() {
    const r = await fetch('/api/durum');
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).hata || `Sunucu ${r.status} döndü`);
    return r.json();
  }

  try { D = await durumuAl(); } catch (e) { rozet(`Sunucuya ulaşılamadı: ${e.message}`, 'kopuk'); return; }
  calisanlar = new Map(D.calisanlar.map(c => [c.id, c]));
  projeler = D.projeler; gh = D.github;
  for (const g of D.gorevler) gorevler.set(g.id, g);
  document.title = D.ofisAdi;
  $('#ofisAdi').textContent = D.ofisAdi;
  $('#uyari').hidden = D.claude.bulundu;

  // "Kim yapsın": departmanlara göre gruplu.
  for (const d of D.departmanlar) {
    const grup = document.createElement('optgroup');
    grup.label = d.ad;
    for (const c of D.calisanlar.filter(x => x.departman === d.id)) grup.append(new Option(`${c.ad}${c.lider ? ' (lider)' : ''}: doğrudan görev`, c.id));
    if (grup.children.length) $('#hedef').append(grup);
  }
  for (const l of D.loglar || []) gunlugeEkle(l);
  const ad = id => calisanlar.get(id)?.ad ?? id;
  const dep = id => calisanlar.get(id)?.departmanAd ?? '';
  const projeAdi = id => projeler.find(p => p.id === id)?.ad ?? id;
  projeSecimi();
  hepsiniCiz();

  try {
    const { OfisSahnesi } = await import('/ofis3d.js');
    sahne = new OfisSahnesi($('#ofis3d'), {
      calisanlar: sahneCalisanlari(D), ekipler: sahneEkipleri(D), ofisAdi: D.ofisAdi, logo: null,
      secildi: id => { $('#hedef').value = id === 'genel-mudur' ? 'otomatik' : id; $('#metin').focus(); },
    });
    sahne.gecmis(D.gorevler);
    for (const [id, d] of Object.entries(D.durumlar)) sahne.durum(id, d.durum, d.aktivite);
  } catch (e) {
    console.error('3D görünüm açılamadı', e);
    $('#sahneHata').hidden = false;
  }


  function projeSecimi() {
    const s = $('#proje');
    const secili = s.value;
    s.innerHTML = '';
    for (const p of projeler) s.add(new Option(p.ad, p.id));
    s.add(new Option('+ Yeni proje…', '__yeni__'));
    s.value = projeler.some(p => p.id === secili) || secili === '__yeni__' ? secili : (projeler[0]?.id ?? '__yeni__');
    $('#yeniProjeAlan').hidden = s.value !== '__yeni__';
  }
  $('#proje').addEventListener('change', () => { $('#yeniProjeAlan').hidden = $('#proje').value !== '__yeni__'; if (!$('#yeniProjeAlan').hidden) $('#yeniProje').focus(); });

  function adimlarHtml(g, { acik = false } = {}) {
    if (!g.adimlar?.length) return '';
    return `<ol class="adimlar">${g.adimlar.map((a, i) => {
      const bulgu = a.bulgular?.length ? ` <span class="etiket ${a.bulgular.some(b => !b.duzeltildi) ? 'kirmizi' : 'yesil'}">${a.bulgular.length} bulgu</span>` : '';
      const rapor = a.raporDosyasi ? ` · <a href="/api/gorev/${esc(g.id)}/rapor/${i}" target="_blank" rel="noopener">Rapor</a>` : '';
      const commit = a.commit ? ` · <code title="yerel commit">${esc(a.commit)}</code>` : '';
      const yazi = esc(a.gorev);
      return `<li><span class="nokta ${esc(a.durum)}"></span><div>
        <span class="kim">${i + 1}. ${esc(ad(a.birim))}</span> <span class="dep">${esc(dep(a.birim))}</span>
        ${g.durum !== 'onay-bekliyor' ? `· ${esc(DURUM_YAZI[a.durum] ?? a.durum)}` : ''}${bulgu}${rapor}${commit}
        ${acik ? `<p class="gorev-yazi">${yazi}</p>` : `<details><summary>Görev</summary><p class="gorev-yazi">${yazi}</p></details>`}
        ${a.hata ? `<p class="hata-yazi">${esc(a.hata)}</p>` : ''}
      </div></li>`;
    }).join('')}</ol>`;
  }

  function taramaHtml(t) {
    if (!t) return '';
    const satir = e => `<li><code>${esc(e.dosya)}${e.satir ? `:${e.satir}` : ''}</code> ${esc(e.tur)}${e.ornek ? ` <span class="soluk">(${esc(e.ornek)})</span>` : ''}</li>`;
    return `<div class="kutu ${t.temiz ? 'yesil' : 'kirmizi'}"><b>${t.temiz ? '✓ Gizli bilgi taraması temiz' : `✗ Gizli bilgi taraması ${t.engeller.length} sorun buldu`}</b>
      ${t.engeller?.length ? `<ul>${t.engeller.slice(0, 30).map(satir).join('')}</ul>` : ''}
      ${t.uyarilar?.length ? `<p class="soluk" style="margin-top:6px">Uyarılar (kontrol et):</p><ul>${t.uyarilar.slice(0, 20).map(satir).join('')}</ul>` : ''}</div>`;
  }

  function onayHtml(g) {
    const ust = `<div class="oge-ust"><span class="tur">${esc(TUR_YAZI[g.tur] ?? g.tur)}</span><span>#${esc(g.id)} · ${esc(projeAdi(g.proje))}</span><span class="durum ${esc(g.durum)}">${esc(DURUM_YAZI[g.durum])}</span></div>`;
    if (g.durum === 'yayin-sorusu') {
      const p = projeler.find(x => x.id === g.proje);
      return `<li class="oge" data-id="${esc(g.id)}">${ust}
        <p class="plan" style="font-size:14.5px"><b>${esc(g.metin)}</b></p>
        <label class="alan" style="margin-top:8px"><span>Depo adı${gh.kullanici ? ` (github.com/${esc(gh.kullanici)}/…)` : ''}</span><input type="text" data-alan="repo" value="${esc(p?.github?.repo || g.proje)}"></label>
        <p class="soluk">"Evet" dersen sadece hazırlık başlar: yayın sorumlusu README ve kurulum bilgisini hazırlar, ofis gizli bilgi taraması yapar. GitHub'a göndermeden önce dosya listesini görüp ayrıca onaylarsın.</p>
        <div class="butonlar">
          <button type="button" class="btn onay" data-eylem="onayla">Evet, yayına hazırla</button>
          <button type="button" class="btn" data-eylem="yayin-hayir">Hayır</button>
          <button type="button" class="btn tehlike" data-eylem="yayin-asla">Hayır, bu proje için bir daha sorma</button>
        </div></li>`;
    }
    if (g.durum === 'yayin-onayi-bekliyor') {
      const y = g.yayin;
      const hazir = gh.giris;
      return `<li class="oge" data-id="${esc(g.id)}">${ust}
        <p class="plan">Yayın sorumlusu projeyi hazırladı. Aşağıdaki <b>${esc(y.dosyaSayisi)}</b> dosya GitHub'a gidecek. Geçmiş gitmez; tek bir temiz commit gider.</p>
        ${taramaHtml(y.tarama)}
        ${y.aciklama ? `<p class="plan"><b>Açıklama:</b> ${esc(y.aciklama)}</p>` : ''}
        <div class="kutu"><b>Gidecek dosyalar</b> ${y.readme ? `· <a href="/api/gorev/${esc(g.id)}/yayin-dosyasi?yol=README.md" target="_blank" rel="noopener">README'yi oku</a>` : '· <span class="etiket amber">README yok</span>'}
          <details><summary>Listeyi göster</summary><ul class="dosyalar">${(y.dosyalar || []).map(d => `<li><a href="/api/gorev/${esc(g.id)}/yayin-dosyasi?yol=${encodeURIComponent(d)}" target="_blank" rel="noopener">${esc(d)}</a></li>`).join('')}</ul></details></div>
        <div class="ikili" style="margin-top:10px">
          <label class="alan"><span>Depo adı${gh.kullanici ? ` (github.com/${esc(gh.kullanici)}/…)` : ''}</span><input type="text" data-alan="repo" value="${esc(y.repo)}"></label>
          <label class="alan"><span>Görünürlük</span><select data-alan="gorunurluk"><option value="private" ${y.gorunurluk === 'private' ? 'selected' : ''}>Gizli</option><option value="public" ${y.gorunurluk === 'public' ? 'selected' : ''}>Herkese açık</option></select></label>
        </div>
        ${hazir ? '' : '<p class="hata-yazi">GitHub CLI hazır değil (aşağıda Projeler kartına bak). Onaylarsan yayın hata verir.</p>'}
        <div class="butonlar">
          <button type="button" class="btn onay" data-eylem="onayla">Onayla ve GitHub'a yayınla</button>
          <button type="button" class="btn tehlike" data-eylem="reddet">Reddet</button>
        </div></li>`;
    }
    const p = g.plan || {};
    return `<li class="oge" data-id="${esc(g.id)}">${ust}
      <p class="oge-metin">${esc(g.metin)}</p>
      ${p.ozet ? `<p class="plan"><b>Genel müdürün planı:</b> ${esc(p.ozet)}</p>` : ''}
      ${adimlarHtml(g, { acik: true })}
      <div class="etiketler">
        ${p.liderToplantisi ? '<span class="etiket">Sonunda liderler toplantısı</span>' : ''}
        ${g.revizyonlar?.length ? `<span class="etiket">${g.revizyonlar.length}. revizyon</span>` : ''}
      </div>
      ${p.paketKurulumu ? `<label class="onay-satir"><input type="checkbox" data-alan="paket" checked> Paket kurulumuna izin ver${p.paketler?.length ? `: <code>${esc(p.paketler.join(', '))}</code>` : ''}</label>` : ''}
      <div class="butonlar">
        <button type="button" class="btn onay" data-eylem="onayla">Onayla ve başlat</button>
        <button type="button" class="btn" data-eylem="revize-ac">Revize iste</button>
        <button type="button" class="btn tehlike" data-eylem="reddet">Reddet</button>
      </div>
      <div class="revize" hidden><textarea data-alan="not" placeholder="Planda neyi değiştirmek istiyorsun? Genel müdür buna göre yeniden planlar."></textarea>
        <div class="butonlar"><button type="button" class="btn" data-eylem="revize">Genel müdüre geri gönder</button></div></div>
    </li>`;
  }

  function gorevHtml(g) {
    const ek = [];
    if (g.takip?.length) ek.push(`<span class="etiket amber">Takip: ${g.takip.map(t => `#${esc(t)}`).join(', ')}</span>`);
    if (g.ustGorev) ek.push(`<span class="etiket">Kaynak: #${esc(g.ustGorev)}</span>`);
    if (g.toplanti?.durum === 'bitti') ek.push(`<a class="etiket" href="/api/gorev/${esc(g.id)}/toplanti" target="_blank" rel="noopener">Toplantı tutanağı · sağlık: ${esc(g.toplanti.saglik)}</a>`);
    if (g.yayin?.url) ek.push(`<a class="etiket yesil" href="${esc(g.yayin.url)}" target="_blank" rel="noopener">GitHub'da aç</a>`);
    return `<li class="oge" data-id="${esc(g.id)}">
      <div class="oge-ust"><span class="tur">${esc(TUR_YAZI[g.tur] ?? g.tur)}</span><span>#${esc(g.id)} · ${esc(saat(g.olustu))}</span><span class="durum ${esc(g.durum)}">${esc(DURUM_YAZI[g.durum] ?? g.durum)}</span></div>
      <p class="oge-metin">${esc(g.metin)}</p>
      ${eklerHtml(g)}
      ${g.plan?.ozet && g.tur !== 'yayin' ? `<p class="plan soluk">Plan: ${esc(g.plan.ozet)}</p>` : ''}
      ${g.tur === 'toplanti' || g.toplanti ? toplantiHtml(g) : ''}
      ${adimlarHtml(g)}
      ${g.durum === 'engellendi' ? taramaHtml(g.yayin?.tarama) : ''}
      ${ek.length ? `<div class="etiketler">${ek.join('')}</div>` : ''}
      ${g.onay?.durum === 'reddedildi' && g.onay.not ? `<p class="soluk">Ret notu: ${esc(g.onay.not)}</p>` : ''}
      ${g.tekrarlayanBulgu?.length ? `<div class="kutu kirmizi"><b>Aynı bulgular düzeltmeden sonra yine açık.</b> Döngüye girmemek için otomatik düzeltme açılmadı; raporu okuyup karar ver (yeni iş emri ver ya da olduğu gibi bırak).<ul>${g.tekrarlayanBulgu.map(b => `<li>${esc(b)}</li>`).join('')}</ul></div>` : ''}
      ${g.durum === 'reddedildi' ? '<div class="butonlar"><button type="button" class="btn" data-eylem="geri-al">Reddi geri al (tekrar onayıma getir)</button></div>' : ''}
      ${g.hata ? `<p class="hata-yazi">${esc(g.hata)}</p>` : ''}
      ${SURUYOR.has(g.durum) ? '<div class="butonlar"><button type="button" class="btn tehlike" data-eylem="durdur">Durdur</button></div>' : ''}
    </li>`;
  }

  function toplantiHtml(g) {
    const t = g.toplanti;
    if (!t) return '';
    const konusan = t.konusmalar?.length ? `${t.konusmalar.length} konuşma` : '';
    return `<div class="kutu"><b>Liderler toplantısı</b> ${konusan ? `· ${esc(konusan)}` : ''}${t.ozet ? `<p style="margin:4px 0 0">${esc(t.ozet)}</p>` : ''}</div>`;
  }

  const RESIM = /\.(png|jpe?g|gif|webp|bmp)$/i;
  const boyutYazi = b => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const ekIkon = ad => (RESIM.test(ad) ? '🖼️' : /\.pdf$/i.test(ad) ? '📕' : /\.(docx?|odt|rtf)$/i.test(ad) ? '📘' : /\.(xlsx?|csv|ods|tsv)$/i.test(ad) ? '📗' : /\.pptx?$/i.test(ad) ? '📙' : '📄');

  function eklerHtml(g) {
    if (!g.ekler?.length) return '';
    return `<div class="gorev-ekleri">${g.ekler.map((e, i) => `<a href="/api/gorev/${esc(g.id)}/ek/${i}" target="_blank" rel="noopener" title="${esc(e.ad)} · ${esc(boyutYazi(e.boyut))}">${ekIkon(e.ad)} ${esc(e.ad.length > 28 ? `${e.ad.slice(0, 26)}…` : e.ad)}</a>`).join('')}</div>`;
  }

  // Her proje açılıp kapanabilen bir grup; altında sadece o projenin görevleri (en yenisi üstte).
  function projeGrupHtml(p, liste) {
    const pg = liste.filter(g => g.proje === p.id);
    const suren = pg.filter(g => SURUYOR.has(g.durum)).length;
    const onay = pg.filter(g => ONAY.has(g.durum)).length;
    const acikMi = acikProjeler.has(p.id);
    return `<details class="proje-grup" data-proje="${esc(p.id)}" ${acikMi ? 'open' : ''}>
      <summary>
        <span class="proje-adi">${esc(p.ad)}</span>
        <span class="sayilar">
          ${onay ? `<span class="etiket amber">${onay} onay</span>` : ''}
          ${suren ? `<span class="etiket" style="color:var(--mavi)">${suren} sürüyor</span>` : ''}
          <span class="etiket">${pg.length} görev</span>
          ${p.github?.url ? '<span class="etiket yesil">GitHub</span>' : ''}
        </span>
      </summary>
      <div class="proje-ic">
        <div class="proje-arac">
          <p class="soluk"><code>projeler/${esc(p.id)}</code>
            ${p.github?.url ? ` · <a href="${esc(p.github.url)}" target="_blank" rel="noopener">GitHub'da aç (${esc(p.github.gorunurluk === 'public' ? 'açık' : 'gizli')})</a>` : ''}</p>
          <p class="soluk">İş bitince yayın sorusu: <b>${p.yayinSorma ? 'kapalı' : 'açık'}</b> · <a href="#" data-eylem="yayin-sorusu-degistir">${p.yayinSorma ? 'aç' : 'kapat'}</a></p>
          <div class="butonlar">
            <button type="button" class="btn" data-eylem="is-ver">Bu projeye iş emri ver</button>
            <button type="button" class="btn" data-eylem="toplanti">Liderler toplantısı</button>
            <button type="button" class="btn" data-eylem="yayin">GitHub'a hazırla</button>
          </div>
        </div>
        ${pg.length ? `<ol class="liste">${pg.map(gorevHtml).join('')}</ol>` : '<p class="soluk" style="padding-top:8px">Bu projede henüz görev yok.</p>'}
      </div>
    </details>`;
  }

  function hepsiniCiz() {
    const liste = [...gorevler.values()].sort((a, b) => b.id - a.id);
    const bekleyen = liste.filter(g => ONAY.has(g.durum)).reverse();
    $('#onaylar').hidden = !bekleyen.length;
    // Yazı yazılırken onay kartı yeniden çizilip silinmesin.
    const odak = document.activeElement?.closest?.('#onayListesi li');
    if (!odak) $('#onayListesi').innerHTML = bekleyen.map(onayHtml).join('');
    $('#onaySayac').textContent = `${bekleyen.length} onay bekliyor`;
    $('#onaySayac').classList.toggle('var', bekleyen.length > 0);
    // Onay bekleyenler üstteki kartta; proje gruplarında da durumlarıyla görünürler.
    const sirali = [...projeler].sort((a, b) => {
      const son = p => Math.max(0, ...liste.filter(g => g.proje === p.id).map(g => g.id));
      return son(b) - son(a);
    });
    if (!acikProjeler.size && sirali[0]) acikProjeler.add(sirali[0].id);
    // Klasörü silinmiş projelerin görevleri kaybolmasın: ayrı bir grupta, araç düğmeleri olmadan gösterilir.
    const bilinen = new Set(projeler.map(p => p.id));
    const sahipsiz = liste.filter(g => !bilinen.has(g.proje));
    const digerHtml = sahipsiz.length ? `<details class="proje-grup" data-proje="__diger__" ${acikProjeler.has('__diger__') ? 'open' : ''}>
      <summary><span class="proje-adi">Diğer (projesi silinmiş)</span><span class="sayilar"><span class="etiket">${sahipsiz.length} görev</span></span></summary>
      <div class="proje-ic"><ol class="liste">${sahipsiz.map(gorevHtml).join('')}</ol></div></details>` : '';
    $('#projeGruplari').innerHTML = (sirali.length ? sirali.map(p => projeGrupHtml(p, liste)).join('') : '<p class="soluk">Henüz proje yok. İlk iş emrinde "+ Yeni proje" seç.</p>') + digerHtml;
    $('#githubDurum').innerHTML = gh.yukleniyor ? 'GitHub durumu kontrol ediliyor…'
      : gh.giris ? `GitHub: <b>${esc(gh.kullanici)}</b> olarak bağlı. Yayınlar senin onayınla bu hesaba gider.`
      : gh.kurulu ? 'GitHub CLI kurulu ama giriş yapılmamış: terminalde <code>gh auth login</code> çalıştır, sonra <a href="#" data-eylem="gh-yenile">yenile</a>.'
      : 'GitHub CLI kurulu değil: <code>winget install GitHub.cli</code>, sonra <code>gh auth login</code>, sonra ofisi yeniden başlat.';
  }

  function gunlugeEkle(l) {
    const li = document.createElement('li');
    const t = document.createElement('time');
    t.textContent = new Date(l.zaman).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    const b = document.createElement('b');
    b.textContent = `${l.kim}: `;
    li.append(t, b, document.createTextNode(l.metin));
    $('#gunluk').prepend(li);
    while ($('#gunluk').children.length > 60) $('#gunluk').lastElementChild.remove();
  }

  function gorevGuncelle(g) { gorevler.set(g.id, g); sahne?.gorev(g); }

  // Düğmeler: tek bir dinleyici.
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-eylem]');
    if (!b) return;
    const eylem = b.dataset.eylem;
    const li = b.closest('[data-id], [data-proje]');
    const id = li?.dataset.id, proje = li?.dataset.proje;
    if (b.tagName === 'A') e.preventDefault();
    if (eylem === 'revize-ac') { li.querySelector('.revize').hidden = false; li.querySelector('[data-alan="not"]').focus(); return; }
    if (eylem === 'is-ver') { $('#proje').value = proje; $('#yeniProjeAlan').hidden = true; $('#metin').focus(); return; }
    b.disabled = true;
    try {
      if (eylem === 'onayla') {
        const g = gorevler.get(Number(id));
        const govde = g.durum === 'yayin-sorusu'
          ? { repo: li.querySelector('[data-alan="repo"]').value.trim() }
          : g.durum === 'yayin-onayi-bekliyor'
          ? { repo: li.querySelector('[data-alan="repo"]').value.trim(), gorunurluk: li.querySelector('[data-alan="gorunurluk"]').value }
          : { paketKurulumu: li.querySelector('[data-alan="paket"]')?.checked ?? undefined };
        if (g.durum === 'yayin-onayi-bekliyor' && govde.gorunurluk === 'public' && !confirm(`"${govde.repo}" HERKESE AÇIK olarak yayınlanacak. Emin misin?`)) return;
        gorevGuncelle(await post(`/api/gorev/${id}/onayla`, govde));
      } else if (eylem === 'yayin-hayir' || eylem === 'yayin-asla') {
        gorevGuncelle(await post(`/api/gorev/${id}/reddet`, { birDahaSorma: eylem === 'yayin-asla' }));
      } else if (eylem === 'yayin-sorusu-degistir') {
        const p = projeler.find(x => x.id === proje);
        await post(`/api/proje/${proje}/ayar`, { yayinSorma: !p.yayinSorma });
      } else if (eylem === 'reddet') {
        const not = prompt('Ret nedeni (isteğe bağlı):') ;
        if (not === null) return;
        gorevGuncelle(await post(`/api/gorev/${id}/reddet`, { not }));
      } else if (eylem === 'revize') {
        const not = li.querySelector('[data-alan="not"]').value.trim();
        if (!not) { li.querySelector('[data-alan="not"]').focus(); return; }
        document.activeElement?.blur();
        gorevGuncelle(await post(`/api/gorev/${id}/reddet`, { not, revize: true }));
      } else if (eylem === 'geri-al') {
        gorevGuncelle(await post(`/api/gorev/${id}/geri-al`));
      } else if (eylem === 'durdur') {
        await post(`/api/gorev/${id}/durdur`);
      } else if (eylem === 'toplanti') {
        if (!confirm('Takım liderleri bu projeyi değerlendirmek için toplanacak (sadece okurlar, kod değiştirmezler). Başlatılsın mı?')) return;
        gorevGuncelle(await post(`/api/proje/${proje}/toplanti`));
      } else if (eylem === 'yayin') {
        const p = projeler.find(x => x.id === proje);
        const repo = prompt('GitHub depo adı (yayın sorumlusu hazırlayacak, göndermeden önce senin onayın istenecek):', p?.github?.repo || proje);
        if (!repo) return;
        gorevGuncelle(await post(`/api/proje/${proje}/yayin`, { repo: repo.trim() }));
      } else if (eylem === 'gh-yenile') {
        gh = await post('/api/github/yenile');
      }
      document.activeElement?.blur();
      hepsiniCiz();
    } catch (err) {
      alert(err.message);
    } finally {
      b.disabled = false;
    }
  });

  // Proje grupları açılıp kapandıkça hatırla.
  $('#projeGruplari').addEventListener('toggle', e => {
    const d = e.target.closest?.('details[data-proje]');
    if (!d) return;
    if (d.open) acikProjeler.add(d.dataset.proje); else acikProjeler.delete(d.dataset.proje);
    acikKaydet();
  }, true);
  $('#proje').addEventListener('change', () => {
    const v = $('#proje').value;
    if (v && v !== '__yeni__') { acikProjeler.add(v); acikKaydet(); hepsiniCiz(); }
  });

  // ---------- Dosya ekleri: seç, sürükle-bırak ya da Ctrl+V ile ekran görüntüsü yapıştır ----------
  let ekler = []; // { anahtar, ad, boyut, durum: 'yukleniyor' | 'hazir' | 'hata', id, hata, onizleme }
  let ekSayac = 0;
  const EN_COK_EK = 10, EN_COK_BOYUT = 25 * 1024 * 1024;

  function ekleriCiz() {
    $('#ekListesi').innerHTML = ekler.map(e => `<li class="ek-cip ${e.durum === 'hata' ? 'hata' : ''}" title="${esc(e.hata || e.ad)}">
      ${e.onizleme ? `<img src="${esc(e.onizleme)}" alt="">` : ekIkon(e.ad)}
      <span>${esc(e.ad)}</span><small>${e.durum === 'yukleniyor' ? 'yükleniyor…' : e.durum === 'hata' ? 'hata' : esc(boyutYazi(e.boyut))}</small>
      <button type="button" data-ek="${e.anahtar}" aria-label="${esc(e.ad)} ekini kaldır">×</button></li>`).join('');
  }

  async function ekEkle(dosyalar) {
    for (const f of dosyalar) {
      if (ekler.length >= EN_COK_EK) { mesaj(`Bir iş emrine en çok ${EN_COK_EK} dosya eklenebilir.`, true); break; }
      const ad = f.name && f.name !== 'image.png' ? f.name : `ekran-goruntusu-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
      const e = { anahtar: ++ekSayac, ad, boyut: f.size, durum: 'yukleniyor', onizleme: f.type?.startsWith('image/') ? URL.createObjectURL(f) : '' };
      ekler.push(e);
      ekleriCiz();
      if (f.size > EN_COK_BOYUT) { Object.assign(e, { durum: 'hata', hata: 'Dosya 25 MB\'tan büyük.' }); ekleriCiz(); continue; }
      try {
        const r = await fetch('/api/ek', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-dosya-adi': encodeURIComponent(ad) }, body: f });
        const v = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(v.hata || `Sunucu ${r.status} döndü`);
        Object.assign(e, { durum: 'hazir', id: v.id, ad: v.ad });
      } catch (err) {
        Object.assign(e, { durum: 'hata', hata: err.message });
        mesaj(`${ad}: ${err.message}`, true);
      }
      ekleriCiz();
    }
  }

  $('#ekButon').addEventListener('click', () => $('#ekSec').click());
  $('#ekSec').addEventListener('change', () => { ekEkle([...$('#ekSec').files]); $('#ekSec').value = ''; });
  $('#ekListesi').addEventListener('click', e => {
    const b = e.target.closest('button[data-ek]');
    if (!b) return;
    const k = Number(b.dataset.ek);
    const ek = ekler.find(x => x.anahtar === k);
    if (ek?.onizleme) URL.revokeObjectURL(ek.onizleme);
    ekler = ekler.filter(x => x.anahtar !== k);
    ekleriCiz();
  });
  const alan = $('#gorevFormu');
  for (const t of ['dragenter', 'dragover']) alan.addEventListener(t, e => { if ([...(e.dataTransfer?.types ?? [])].includes('Files')) { e.preventDefault(); $('#ekAlani').classList.add('surukleniyor'); } });
  for (const t of ['dragleave', 'drop']) alan.addEventListener(t, e => { if (t === 'dragleave' && alan.contains(e.relatedTarget)) return; $('#ekAlani').classList.remove('surukleniyor'); });
  alan.addEventListener('drop', e => { if (e.dataTransfer?.files?.length) { e.preventDefault(); ekEkle([...e.dataTransfer.files]); } });
  // Ekran görüntüsünü panoya alıp (Win+Shift+S) iş emri formunda Ctrl+V ile yapıştırma.
  alan.addEventListener('paste', e => {
    const dosyalar = [...(e.clipboardData?.files ?? [])];
    if (dosyalar.length) { e.preventDefault(); ekEkle(dosyalar); }
  });

  const mesaj = (yazi, hata = false) => { $('#formMesaj').textContent = yazi; $('#formMesaj').classList.toggle('hata', hata); };
  $('#gorevFormu').addEventListener('submit', async e => {
    e.preventDefault();
    const metin = $('#metin').value.trim();
    if (ekler.some(x => x.durum === 'yukleniyor')) { mesaj('Dosyalar hâlâ yükleniyor, birazdan tekrar dene.', true); return; }
    if (ekler.some(x => x.durum === 'hata')) { mesaj('Yüklenemeyen dosyaları (kırmızı) kaldırıp tekrar dene.', true); return; }
    const ekIdleri = ekler.map(x => x.id);
    if (!metin && !ekIdleri.length) { mesaj('İş emrini yaz ya da dosya ekle.', true); $('#metin').focus(); return; }
    const yeni = $('#proje').value === '__yeni__';
    if (yeni && !$('#yeniProje').value.trim()) { mesaj('Yeni projenin adını yaz.', true); $('#yeniProje').focus(); return; }
    $('#gonder').disabled = true;
    mesaj('');
    try {
      const v = await post('/api/gorev', { metin, hedef: $('#hedef').value, proje: yeni ? undefined : $('#proje').value, yeniProje: yeni ? $('#yeniProje').value.trim() : undefined, ekler: ekIdleri });
      gorevGuncelle(v);
      acikProjeler.add(v.proje);
      acikKaydet();
      if (yeni) { projeler = (await durumuAl()).projeler; projeSecimi(); $('#proje').value = v.proje; $('#yeniProjeAlan').hidden = true; $('#yeniProje').value = ''; }
      hepsiniCiz();
      $('#metin').value = '';
      for (const x of ekler) if (x.onizleme) URL.revokeObjectURL(x.onizleme);
      ekler = [];
      ekleriCiz();
      mesaj(v.hedef === 'otomatik' ? `İş emri #${v.id} genel müdüre gitti. Plan hazır olunca onayına gelecek.` : `Görev #${v.id} doğrudan ${ad(v.hedef)} çalışanına verildi.`);
    } catch (err) {
      mesaj(err.message, true);
    } finally {
      $('#gonder').disabled = false;
    }
  });
  $('#metin').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('#gorevFormu').requestSubmit(); });

  // Canlı akış: kopup geri gelince kaçan değişiklikler için durumu baştan alırız.
  let kopmustu = false;
  const akis = new EventSource('/api/akis');
  akis.onopen = async () => {
    rozet('Canlı', 'canli');
    if (!kopmustu) return;
    kopmustu = false;
    try {
      const yeni = await durumuAl();
      for (const g of yeni.gorevler) gorevGuncelle(g);
      for (const [id, d] of Object.entries(yeni.durumlar)) sahne?.durum(id, d.durum, d.aktivite);
      projeler = yeni.projeler; gh = yeni.github;
      projeSecimi();
      hepsiniCiz();
    } catch {}
  };
  akis.onerror = () => { kopmustu = true; rozet('Bağlantı koptu, yeniden deneniyor…', 'kopuk'); };
  akis.addEventListener('gorev', e => { gorevGuncelle(JSON.parse(e.data)); hepsiniCiz(); });
  akis.addEventListener('durum', e => { const d = JSON.parse(e.data); sahne?.durum(d.id, d.durum, d.aktivite); });
  akis.addEventListener('log', e => gunlugeEkle(JSON.parse(e.data)));
  akis.addEventListener('projeler', e => { projeler = JSON.parse(e.data); projeSecimi(); hepsiniCiz(); });
  akis.addEventListener('github', e => { gh = JSON.parse(e.data); hepsiniCiz(); });
}
