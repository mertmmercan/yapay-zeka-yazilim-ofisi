// Panel: durumu sunucudan alır, 3D ofisi çizer; iş emri formunu, onayları, projeleri, görevleri ve canlı günlüğü yönetir.

// 3D motorun beklediği çalışan biçimi: { id, rol, kisa, ekip }. İlk sıradaki genel müdürdür. Ekip = departman: her departman ayrı oda.
export function sahneCalisanlari(durum) {
  return durum.calisanlar.map(c => ({
    id: c.id,
    rol: `${c.ad}${c.lider ? ' · Takım Lideri' : ''}`,
    kisa: c.ad,
    ekip: c.ekip || '',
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

if (typeof document !== 'undefined') baslat();

async function baslat() {
  const $ = s => document.querySelector(s);
  const gorevler = new Map();
  let D, sahne = null, calisanlar = new Map(), projeler = [], gh = {};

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
  projeSecimi();
  hepsiniCiz();

  try {
    const { OfisSahnesi } = await import('/ofis3d.js');
    sahne = new OfisSahnesi($('#ofis3d'), {
      calisanlar: sahneCalisanlari(D), ekipler: sahneEkipleri(D), ofisAdi: D.ofisAdi, mesai: D.mesai, logo: null,
      secildi: id => { $('#hedef').value = id === 'genel-mudur' ? 'otomatik' : id; $('#metin').focus(); },
    });
    sahne.gecmis(D.gorevler);
    for (const [id, d] of Object.entries(D.durumlar)) sahne.durum(id, d.durum, d.aktivite);
  } catch (e) {
    console.error('3D görünüm açılamadı', e);
    $('#sahneHata').hidden = false;
  }

  const ad = id => calisanlar.get(id)?.ad ?? id;
  const dep = id => calisanlar.get(id)?.departmanAd ?? '';
  const projeAdi = id => projeler.find(p => p.id === id)?.ad ?? id;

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
      <div class="oge-ust"><span class="tur">${esc(TUR_YAZI[g.tur] ?? g.tur)}</span><span>#${esc(g.id)} · ${esc(projeAdi(g.proje))} · ${esc(saat(g.olustu))}</span><span class="durum ${esc(g.durum)}">${esc(DURUM_YAZI[g.durum] ?? g.durum)}</span></div>
      <p class="oge-metin">${esc(g.metin)}</p>
      ${g.plan?.ozet && g.tur !== 'yayin' ? `<p class="plan soluk">Plan: ${esc(g.plan.ozet)}</p>` : ''}
      ${g.tur === 'toplanti' || g.toplanti ? toplantiHtml(g) : ''}
      ${adimlarHtml(g)}
      ${g.durum === 'engellendi' ? taramaHtml(g.yayin?.tarama) : ''}
      ${ek.length ? `<div class="etiketler">${ek.join('')}</div>` : ''}
      ${g.onay?.durum === 'reddedildi' && g.onay.not ? `<p class="soluk">Ret notu: ${esc(g.onay.not)}</p>` : ''}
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

  function projeHtml(p) {
    const son = [...gorevler.values()].filter(g => g.proje === p.id).sort((a, b) => b.id - a.id)[0];
    return `<li class="oge" data-proje="${esc(p.id)}">
      <div class="oge-ust"><span class="proje-adi" style="color:var(--metin)">${esc(p.ad)}</span><code>projeler/${esc(p.id)}</code>
        ${p.github?.url ? `<a class="etiket yesil" href="${esc(p.github.url)}" target="_blank" rel="noopener">GitHub · ${esc(p.github.gorunurluk === 'public' ? 'açık' : 'gizli')}</a>` : ''}</div>
      ${son ? `<p class="soluk">Son görev #${esc(son.id)}: ${esc(DURUM_YAZI[son.durum] ?? son.durum)}</p>` : ''}
      <p class="soluk">İş bitince yayın sorusu: <b>${p.yayinSorma ? 'kapalı' : 'açık'}</b> · <a href="#" data-eylem="yayin-sorusu-degistir">${p.yayinSorma ? 'aç' : 'kapat'}</a></p>
      <div class="butonlar">
        <button type="button" class="btn" data-eylem="is-ver">İş emri ver</button>
        <button type="button" class="btn" data-eylem="toplanti">Liderler toplantısı</button>
        <button type="button" class="btn" data-eylem="yayin">GitHub'a hazırla</button>
      </div></li>`;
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
    const digerleri = liste.filter(g => !ONAY.has(g.durum)).slice(0, 40);
    $('#gorevYok').hidden = digerleri.length > 0;
    $('#gorevler').innerHTML = digerleri.map(gorevHtml).join('');
    $('#projeListesi').innerHTML = projeler.length ? projeler.map(projeHtml).join('') : '<li class="soluk">Henüz proje yok. İlk iş emrinde "+ Yeni proje" seç.</li>';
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

  const mesaj = (yazi, hata = false) => { $('#formMesaj').textContent = yazi; $('#formMesaj').classList.toggle('hata', hata); };
  $('#gorevFormu').addEventListener('submit', async e => {
    e.preventDefault();
    const metin = $('#metin').value.trim();
    if (!metin) return;
    const yeni = $('#proje').value === '__yeni__';
    if (yeni && !$('#yeniProje').value.trim()) { mesaj('Yeni projenin adını yaz.', true); $('#yeniProje').focus(); return; }
    $('#gonder').disabled = true;
    mesaj('');
    try {
      const v = await post('/api/gorev', { metin, hedef: $('#hedef').value, proje: yeni ? undefined : $('#proje').value, yeniProje: yeni ? $('#yeniProje').value.trim() : undefined });
      gorevGuncelle(v);
      if (yeni) { projeler = (await durumuAl()).projeler; projeSecimi(); $('#proje').value = v.proje; $('#yeniProjeAlan').hidden = true; $('#yeniProje').value = ''; }
      hepsiniCiz();
      $('#metin').value = '';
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
