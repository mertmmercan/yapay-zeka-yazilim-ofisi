// Plaza katı ofisi: cam cephe, şehir manzarası, departman başına cam bölmeli çalışma alanı,
// camlı genel müdür odası, toplantı odası ve kafe. Her şey düz bir ızgaraya oturur; kamera tam karşıdan bakar.
//
// Panelle sözleşme (public/panel.js):
//   new OfisSahnesi(kap, { calisanlar: [{id, rol, kisa, ekip}], ekipler: [{id, ad}], ofisAdi, secildi(id) })
//   .durum(id, durum, aktivite)   durum: bosta | calisiyor | dusunuyor | bitti | hata
//   .gorev(g)                     görev değişince (zarf animasyonu, tamamlanan sayacı)
//   .gecmis(gorevler)             açılışta: eski görevler animasyonsuz sayılır
import * as THREE from 'three';
import { OrbitControls } from '/vendor/OrbitControls.js';

const AZ_HAREKET = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const KARANLIK = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

const DEP_RENK = ['#3b82f6', '#14b8a6', '#e11d48', '#8b5cf6', '#f59e0b', '#22c55e', '#0ea5e9', '#ec4899'];
const GM_RENK = '#c8a24a';
const EKRAN_RENK = { bosta: '#24324a', calisiyor: '#3b82f6', dusunuyor: '#f59e0b', bitti: '#22c55e', hata: '#ef4444' };
const DURUM_YAZI = { bosta: 'Boşta', calisiyor: 'Çalışıyor', dusunuyor: 'Düşünüyor', bitti: 'Bitti', hata: 'Hata' };
const TEN = ['#f1c9a5', '#e0ac85', '#c68863', '#f5d3b8', '#a8714f', '#eabf9b'];
const SAC = ['#2b2118', '#4a3426', '#151515', '#7a5232', '#3b3b3b', '#a8794a', '#1f1a17'];
const ONAY_DURUMLARI = new Set(['onay-bekliyor', 'yayin-onayi-bekliyor', 'yayin-sorusu']);

const P = {
  zemin: KARANLIK ? '#2a2c31' : '#ecebe8',
  zeminCizgi: KARANLIK ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.055)',
  masa: KARANLIK ? '#e9e7e2' : '#f7f6f3',
  koyu: '#24262b',
  alu: '#c3c7cd',
  ceviz: '#6b4a32',
  kumas: '#3a3f47',
  gokUst: KARANLIK ? '#0d1424' : '#7fb3e0',
  gokAlt: KARANLIK ? '#3a2f4a' : '#dcebf6',
};

// ---------- küçük yardımcılar ----------
const mat = (renk, o = {}) => new THREE.MeshStandardMaterial({ color: renk, roughness: 0.6, metalness: 0, ...o });
function kutu(g, y, d, m, golge = true) {
  const k = new THREE.Mesh(new THREE.BoxGeometry(g, y, d), m);
  k.castShadow = golge; k.receiveShadow = true;
  return k;
}
function silindir(r1, r2, h, m, seg = 24) {
  const s = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), m);
  s.castShadow = true; s.receiveShadow = true;
  return s;
}
const koy = (o, x, y, z) => { o.position.set(x, y, z); return o; };
const karistir = (a, b, t) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;

function tuval(gen, yuk, ciz) {
  const c = document.createElement('canvas');
  c.width = gen; c.height = yuk;
  ciz(c.getContext('2d'), gen, yuk);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function zeminDokusu() {
  const t = tuval(1024, 1024, (x, g, y) => {
    x.fillStyle = P.zemin; x.fillRect(0, 0, g, y);
    // terrazzo benekleri
    for (let i = 0; i < 2600; i++) {
      x.fillStyle = `rgba(${KARANLIK ? '255,255,255' : '0,0,0'},${Math.random() * 0.05})`;
      const r = Math.random() * 2.2 + 0.4;
      x.beginPath(); x.arc(Math.random() * g, Math.random() * y, r, 0, 7); x.fill();
    }
    x.strokeStyle = P.zeminCizgi; x.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      x.beginPath(); x.moveTo(i * 256, 0); x.lineTo(i * 256, y); x.stroke();
      x.beginPath(); x.moveTo(0, i * 256); x.lineTo(g, i * 256); x.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function gokDokusu() {
  return tuval(16, 512, (x, g, y) => {
    const gr = x.createLinearGradient(0, 0, 0, y);
    gr.addColorStop(0, P.gokUst); gr.addColorStop(1, P.gokAlt);
    x.fillStyle = gr; x.fillRect(0, 0, g, y);
  });
}

function silüetDokusu() {
  return tuval(2048, 512, (x, g, y) => {
    let px = 0;
    while (px < g) {
      const gen = 40 + Math.random() * 110;
      const yuk = 120 + Math.random() * 360;
      const ton = KARANLIK ? 18 + Math.random() * 18 : 150 + Math.random() * 50;
      x.fillStyle = KARANLIK ? `rgb(${ton},${ton + 4},${ton + 14})` : `rgb(${ton - 20},${ton - 6},${ton + 18})`;
      x.fillRect(px, y - yuk, gen, yuk);
      for (let wy = y - yuk + 10; wy < y - 6; wy += 14) {
        for (let wx = px + 6; wx < px + gen - 8; wx += 11) {
          const yanik = KARANLIK ? Math.random() < 0.35 : Math.random() < 0.08;
          x.fillStyle = yanik ? (KARANLIK ? 'rgba(255,214,130,0.85)' : 'rgba(255,255,255,0.55)') : (KARANLIK ? 'rgba(60,70,95,0.6)' : 'rgba(255,255,255,0.18)');
          x.fillRect(wx, wy, 6, 8);
        }
      }
      px += gen + Math.random() * 14;
    }
  });
}

function levhaDokusu(ust, alt, renk, { gen = 1024, yuk = 220, zemin = '#16181c', yazi = '#f3f1ec' } = {}) {
  return tuval(gen, yuk, (x, g, y) => {
    x.fillStyle = zemin; x.fillRect(0, 0, g, y);
    x.fillStyle = renk; x.fillRect(0, 0, 18, y);
    x.fillStyle = yazi;
    x.font = `600 ${Math.round(y * 0.36)}px "Segoe UI", system-ui, sans-serif`;
    x.textBaseline = 'middle';
    x.fillText(ust, 52, alt ? y * 0.38 : y / 2, g - 70);
    if (alt) {
      x.globalAlpha = 0.6;
      x.font = `400 ${Math.round(y * 0.2)}px "Segoe UI", system-ui, sans-serif`;
      x.fillText(alt, 54, y * 0.74, g - 70);
    }
  });
}

function tabelaDokusu(yazi) {
  return tuval(2048, 320, (x, g, y) => {
    x.clearRect(0, 0, g, y);
    x.fillStyle = '#d9b867';
    x.shadowColor = 'rgba(0,0,0,0.35)'; x.shadowBlur = 10; x.shadowOffsetY = 4;
    x.font = `400 ${Math.round(y * 0.62)}px "Segoe UI", system-ui, sans-serif`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    const harfler = yazi.toLocaleUpperCase('tr').split('').join(String.fromCharCode(8202));
    x.fillText(harfler, g / 2, y / 2, g - 60);
  });
}

function ekranYazisi(yazi, renk) {
  return tuval(512, 288, (x, g, y) => {
    const gr = x.createLinearGradient(0, 0, g, y);
    gr.addColorStop(0, '#0b1220'); gr.addColorStop(1, '#13233d');
    x.fillStyle = gr; x.fillRect(0, 0, g, y);
    x.fillStyle = renk; x.fillRect(0, y - 10, g, 10);
    x.fillStyle = '#e8eef8';
    x.font = '600 40px "Segoe UI", system-ui, sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(yazi, g / 2, y / 2, g - 40);
  });
}

// ---------- sahne ----------
export class OfisSahnesi {
  constructor(kap, ayar) {
    this.kap = kap;
    this.ayar = ayar;
    this.calisanlar = ayar.calisanlar || [];
    this.ekipler = ayar.ekipler || [];
    this.secildi = ayar.secildi || (() => {});
    this.kisiler = new Map();
    this.zarflar = [];
    this.gorulen = new Set();
    this.tamamlanan = 0;
    this.bekleyenOnay = new Set();
    this.tiklanabilir = [];
    this.saat = new THREE.Clock();

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = KARANLIK ? 0.95 : 1.05;
    kap.append(r.domElement);
    this.katman = document.createElement('div');
    this.katman.className = 'ofis3d-etiketler';
    kap.append(this.katman);

    this.sahne = new THREE.Scene();
    this.sahne.background = gokDokusu();
    this.kamera = new THREE.PerspectiveCamera(32, 1, 0.1, 400);

    this._yerlesim();
    this._isiklar();
    this._bina();
    this._departmanlar();
    this._gmOdasi();
    this._toplantiOdasi();
    this._kafe();
    this._hud();

    this.kontrol = new OrbitControls(this.kamera, r.domElement);
    Object.assign(this.kontrol, {
      enableDamping: true, dampingFactor: 0.08, minPolarAngle: 0.25, maxPolarAngle: 1.2,
      minDistance: 8, maxDistance: 70, screenSpacePanning: false,
      minAzimuthAngle: -0.85, maxAzimuthAngle: 0.85,
    });
    this._boyutla();
    this.gorunumuSifirla();
    new ResizeObserver(() => { this._boyutla(); if (!this._kullaniciOynadi) this.gorunumuSifirla(); }).observe(kap);
    this.kontrol.addEventListener('start', () => { this._kullaniciOynadi = true; });
    this._tiklama();

    const dongu = () => {
      if (this._yok) return;
      requestAnimationFrame(dongu);
      const dt = Math.min(this.saat.getDelta(), 0.05);
      this._ilerlet(dt, this.saat.elapsedTime);
      this.kontrol.update();
      this.renderer.render(this.sahne, this.kamera);
      this._etiketleriKonumla();
    };
    dongu();
  }

  // ---------- yerleşim: her şey ızgaraya oturur ----------
  _yerlesim() {
    const gm = this.calisanlar[0];
    const isciler = this.calisanlar.slice(1);
    const adlar = this.ekipler.length ? this.ekipler.map(e => e.id) : [];
    const gruplar = adlar.map((id, i) => ({ id, ad: this.ekipler[i].ad, renk: DEP_RENK[i % DEP_RENK.length], uyeler: isciler.filter(c => c.ekip === id) }));
    const kalan = isciler.filter(c => !adlar.includes(c.ekip));
    if (kalan.length) gruplar.push({ id: '', ad: 'Ofis', renk: '#64748b', uyeler: kalan });
    this.gruplar = gruplar.filter(g => g.uyeler.length);

    const ARA = 1.4;
    for (const g of this.gruplar) {
      // Takım lideri önde (arka sırada, yüzü kameraya dönük, koridora en yakın masada).
      g.uyeler.sort((a, b) => Number(!!b.lider) - Number(!!a.lider));
      g.sutun = Math.max(1, Math.ceil(g.uyeler.length / 2));
      g.gen = g.sutun * 2.3 + 2.4;
    }
    const toplam = this.gruplar.reduce((s, g) => s + g.gen, 0) + ARA * Math.max(0, this.gruplar.length - 1);
    let x = -toplam / 2;
    for (const g of this.gruplar) { g.x0 = x; g.x1 = x + g.gen; g.cx = x + g.gen / 2; x += g.gen + ARA; }

    this.ODA = { gen: 7.2, z0: -7.4, z1: -1.6 };
    this.ODA.cz = (this.ODA.z0 + this.ODA.z1) / 2;
    this.koridorZ = -0.55;
    this.alan = { z0: 0.6, z1: 6.8 };
    this.alan.cz = 3.5;
    const odaGen = this.ODA.gen * 3 + 2 * 0.6;
    this.W = Math.max(toplam, odaGen) + 3.2;
    this.D0 = -7.9; this.D1 = 7.8;
    this.gm = gm;
  }

  _isiklar() {
    const s = this.sahne;
    s.add(new THREE.HemisphereLight(KARANLIK ? '#9fb3d9' : '#ffffff', KARANLIK ? '#2a2420' : '#cfc6b8', KARANLIK ? 0.55 : 0.85));
    const gunes = new THREE.DirectionalLight(KARANLIK ? '#ffd6a0' : '#fff4e6', KARANLIK ? 0.9 : 1.6);
    gunes.position.set(-14, 22, 12);
    gunes.castShadow = true;
    gunes.shadow.mapSize.set(2048, 2048);
    const sc = gunes.shadow.camera;
    sc.left = -this.W / 2 - 2; sc.right = this.W / 2 + 2; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 70;
    gunes.shadow.bias = -0.0004;
    gunes.shadow.normalBias = 0.02;
    s.add(gunes);
    const dolgu = new THREE.DirectionalLight(KARANLIK ? '#7c8fbf' : '#dbe8ff', KARANLIK ? 0.35 : 0.45);
    dolgu.position.set(12, 10, -6);
    s.add(dolgu);
  }

  _bina() {
    const s = this.sahne;
    const { W, D0, D1 } = this;
    const D = D1 - D0;
    const zt = zeminDokusu();
    zt.repeat.set(W / 4.8, D / 4.8);
    const zemin = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat('#ffffff', { map: zt, roughness: 0.32, metalness: 0.05 }));
    zemin.rotation.x = -Math.PI / 2;
    zemin.position.set(0, 0, (D0 + D1) / 2);
    zemin.receiveShadow = true;
    s.add(zemin);
    // Döşeme kalınlığı ve alüminyum kenar
    s.add(koy(kutu(W + 0.1, 0.35, D + 0.1, mat(KARANLIK ? '#1c1d21' : '#d8d6d1'), false), 0, -0.18, (D0 + D1) / 2));
    s.add(koy(kutu(W + 0.12, 0.06, 0.08, mat(P.alu, { metalness: 0.8, roughness: 0.3 }), false), 0, 0.01, D1));

    // Cam giydirme cephe (arka ve yanlar): ince dikmeler, üst ve alt kasa
    this.camM = new THREE.MeshPhysicalMaterial({ color: '#cfe3ee', transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false });
    const aluM = mat(P.alu, { metalness: 0.85, roughness: 0.28 });
    const H = 3.2;
    const arka = new THREE.Mesh(new THREE.PlaneGeometry(W, H), this.camM);
    s.add(koy(arka, 0, H / 2, D0));
    for (let x = -W / 2; x <= W / 2 + 0.01; x += W / Math.round(W / 1.6)) s.add(koy(kutu(0.06, H, 0.1, aluM, false), x, H / 2, D0));
    s.add(koy(kutu(W, 0.1, 0.12, aluM, false), 0, H, D0));
    s.add(koy(kutu(W, 0.12, 0.14, aluM, false), 0, 0.06, D0));
    for (const yon of [-1, 1]) {
      const yan = new THREE.Mesh(new THREE.PlaneGeometry(D, H), this.camM);
      yan.rotation.y = Math.PI / 2;
      s.add(koy(yan, yon * W / 2, H / 2, (D0 + D1) / 2));
      for (let z = D0; z <= D1 + 0.01; z += D / Math.round(D / 1.6)) s.add(koy(kutu(0.1, H, 0.06, aluM, false), yon * W / 2, H / 2, z));
      s.add(koy(kutu(0.14, 0.12, D, aluM, false), yon * W / 2, 0.06, (D0 + D1) / 2));
    }
    // Taşıyıcı kolonlar: odalar arasında
    const kolonM = mat(KARANLIK ? '#d9d6cf' : '#fbfaf7', { roughness: 0.5 });
    for (const x of [-this.ODA.gen / 2 - 0.3, this.ODA.gen / 2 + 0.3]) s.add(koy(kutu(0.5, H, 0.5, kolonM), x, H / 2, D0 + 0.3));

    // Şehir manzarası: binanın yüksek bir katındayız, silüet aşağıdan yükselir.
    const sil = silüetDokusu();
    const manzara = new THREE.Mesh(new THREE.PlaneGeometry(220, 55), new THREE.MeshBasicMaterial({ map: sil, transparent: true, fog: false }));
    s.add(koy(manzara, 0, -12, -70));
    const sil2 = silüetDokusu();
    const manzara2 = new THREE.Mesh(new THREE.PlaneGeometry(260, 40), new THREE.MeshBasicMaterial({ map: sil2, transparent: true, opacity: 0.55, fog: false }));
    s.add(koy(manzara2, 20, -6, -110));
  }

  // ---------- kişiler ve mobilya ----------
  _koltuk(yonetici = false) {
    const g = new THREE.Group();
    const koyuM = mat(P.koyu, { roughness: 0.45, metalness: 0.4 });
    const kumasM = mat(yonetici ? '#2b211b' : P.kumas, { roughness: yonetici ? 0.4 : 0.85 });
    for (let i = 0; i < 5; i++) {
      const ayak = kutu(0.32, 0.03, 0.05, koyuM);
      ayak.rotation.y = (i / 5) * Math.PI * 2;
      ayak.position.set(Math.sin(ayak.rotation.y) * 0.14, 0.05, Math.cos(ayak.rotation.y) * 0.14);
      ayak.rotation.y += Math.PI / 2;
      g.add(ayak);
    }
    g.add(koy(silindir(0.03, 0.03, 0.36, koyuM, 10), 0, 0.24, 0));
    g.add(koy(kutu(0.5, 0.08, 0.48, kumasM), 0, 0.46, 0));
    const sirt = koy(kutu(0.48, yonetici ? 0.78 : 0.56, 0.07, kumasM), 0, yonetici ? 0.92 : 0.8, -0.24);
    sirt.rotation.x = -0.08;
    g.add(sirt);
    return g;
  }

  _kisi(c, renk, { yonetici = false, lider = false } = {}) {
    const g = new THREE.Group();
    const no = [...String(c.id)].reduce((s, h) => s + h.charCodeAt(0), 0);
    const tenM = mat(TEN[no % TEN.length], { roughness: 0.75 });
    const sacM = mat(SAC[(no >> 1) % SAC.length], { roughness: 0.9 });
    const govdeRenk = yonetici ? '#1f2a44' : lider ? karistir(renk, '#111827', 0.25) : karistir(renk, '#ffffff', 0.35);
    const govdeM = mat(govdeRenk, { roughness: 0.8 });
    const pantolonM = mat(yonetici ? '#1f2a44' : '#2f3540', { roughness: 0.85 });

    const kalca = new THREE.Group();
    g.add(kalca);
    const govde = koy(new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.32, 6, 14), govdeM), 0, 0.33, 0);
    govde.castShadow = true;
    kalca.add(govde);
    if (yonetici) {
      kalca.add(koy(kutu(0.05, 0.22, 0.02, mat(GM_RENK, { metalness: 0.4, roughness: 0.4 }), false), 0, 0.4, 0.165));
    }
    const bas = new THREE.Group();
    bas.position.set(0, 0.72, 0);
    kalca.add(bas);
    const kafa = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 16), tenM);
    kafa.castShadow = true;
    bas.add(kafa);
    const sac = new THREE.Mesh(new THREE.SphereGeometry(0.137, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), sacM);
    sac.rotation.x = -0.25;
    bas.add(sac);
    const kollar = [];
    for (const yon of [-1, 1]) {
      const omuz = new THREE.Group();
      omuz.position.set(yon * 0.22, 0.52, 0);
      const kol = koy(new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.32, 4, 8), govdeM), 0, -0.2, 0);
      kol.castShadow = true;
      omuz.add(kol);
      omuz.add(koy(new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), tenM), 0, -0.42, 0));
      kalca.add(omuz);
      kollar.push(omuz);
    }
    const bacaklar = [];
    for (const yon of [-1, 1]) {
      const b = new THREE.Group();
      b.position.set(yon * 0.09, 0.02, 0);
      const ust = koy(new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.36, 4, 8), pantolonM), 0, -0.22, 0);
      ust.castShadow = true;
      b.add(ust);
      b.add(koy(kutu(0.1, 0.06, 0.22, mat('#1a1a1a', { roughness: 0.5 })), 0, -0.45, 0.05));
      kalca.add(b);
      bacaklar.push(b);
    }
    if (lider) {
      const rozet = koy(new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), mat(GM_RENK, { metalness: 0.7, roughness: 0.3, emissive: GM_RENK, emissiveIntensity: 0.2 })), 0.09, 0.47, 0.155);
      kalca.add(rozet);
    }
    return { grup: g, kalca, bas, kollar, bacaklar };
  }

  _otur(k) {
    k.ayakta = false;
    k.parca.kalca.position.y = 0.5;
    for (const b of k.parca.bacaklar) b.rotation.x = -Math.PI / 2;
    for (const o of k.parca.kollar) { o.rotation.x = -1.05; o.rotation.z = 0; }
  }

  _ayaga(k) {
    k.ayakta = true;
    k.parca.kalca.position.y = 0.95;
    for (const b of k.parca.bacaklar) b.rotation.x = 0;
    for (const o of k.parca.kollar) o.rotation.x = 0;
  }

  _monitor(renkLed) {
    const g = new THREE.Group();
    const koyuM = mat('#17181b', { roughness: 0.4, metalness: 0.5 });
    g.add(koy(kutu(0.2, 0.015, 0.14, koyuM), 0, 0.008, 0));
    g.add(koy(kutu(0.035, 0.24, 0.03, koyuM), 0, 0.13, -0.02));
    g.add(koy(kutu(0.62, 0.37, 0.025, koyuM), 0, 0.34, 0));
    const ekranM = new THREE.MeshStandardMaterial({ color: '#0b1220', emissive: EKRAN_RENK.bosta, emissiveIntensity: 0.5, roughness: 0.25 });
    const ekran = koy(new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.33), ekranM), 0, 0.34, 0.0135);
    g.add(ekran);
    const ledM = new THREE.MeshStandardMaterial({ color: '#111', emissive: renkLed, emissiveIntensity: 0.4 });
    g.add(koy(kutu(0.5, 0.025, 0.006, ledM, false), 0, 0.2, -0.016));
    return { grup: g, ekranM, ledM };
  }

  _bitki(boy = 1) {
    const g = new THREE.Group();
    g.add(koy(silindir(0.2 * boy, 0.16 * boy, 0.42 * boy, mat(KARANLIK ? '#d8d4cc' : '#efece6', { roughness: 0.5 })), 0, 0.21 * boy, 0));
    const yaprakM = mat('#3f7d4a', { roughness: 0.8 });
    const yaprakM2 = mat('#56985c', { roughness: 0.8 });
    for (let i = 0; i < 7; i++) {
      const y = new THREE.Mesh(new THREE.SphereGeometry((0.16 + Math.random() * 0.08) * boy, 10, 8), i % 2 ? yaprakM : yaprakM2);
      y.position.set((Math.random() - 0.5) * 0.32 * boy, (0.62 + Math.random() * 0.45) * boy, (Math.random() - 0.5) * 0.32 * boy);
      y.castShadow = true;
      g.add(y);
    }
    return g;
  }

  _camBolme(uzunluk, yuk, yatay = true) {
    const g = new THREE.Group();
    const aluM = mat(P.alu, { metalness: 0.85, roughness: 0.28 });
    const cam = new THREE.Mesh(new THREE.PlaneGeometry(uzunluk, yuk), this.camM);
    if (!yatay) cam.rotation.y = Math.PI / 2;
    g.add(koy(cam, 0, yuk / 2, 0));
    g.add(koy(yatay ? kutu(uzunluk, 0.04, 0.05, aluM, false) : kutu(0.05, 0.04, uzunluk, aluM, false), 0, yuk, 0));
    g.add(koy(yatay ? kutu(uzunluk, 0.06, 0.06, aluM, false) : kutu(0.06, 0.06, uzunluk, aluM, false), 0, 0.03, 0));
    return g;
  }

  _kisiEkle(c, { koltukPoz, yon, renk, yonetici = false, lider = false, masaUstu }) {
    const parca = this._kisi(c, renk, { yonetici, lider });
    const k = {
      id: c.id, c, parca, renk, yon, koltukPoz: koltukPoz.clone(), masaUstu, durum: 'bosta', aktivite: '',
      faz: Math.random() * 6, yol: [], ayakta: false, toplantida: false,
    };
    parca.grup.position.copy(koltukPoz);
    parca.grup.rotation.y = yon;
    this._otur(k);
    parca.grup.traverse(o => { if (o.isMesh) o.userData.id = c.id; });
    this.sahne.add(parca.grup);
    this.tiklanabilir.push(parca.grup);

    const e = document.createElement('button');
    e.type = 'button';
    e.className = 'ofis3d-etiket';
    e.dataset.durum = 'bosta';
    e.style.setProperty('--renk', renk);
    const ad = c.kisa || c.id;
    e.innerHTML = `<span class="o3-ad"><i></i><em>${esc(ad)}</em>${lider ? "<b>Lider</b>" : ""}</span><span class="o3-akt"></span>`;
    e.title = c.rol || ad;
    e.addEventListener('click', ev => { ev.stopPropagation(); this.secildi(c.id); this._vurgula(c.id); });
    this.katman.append(e);
    k.etiket = e;
    this.kisiler.set(c.id, k);
    return k;
  }

  _departmanlar() {
    const { alan } = this;
    for (const g of this.gruplar) {
      const gr = new THREE.Group();
      this.sahne.add(gr);
      // Halı: departman renginde, ince kenar şeridi
      const hali = new THREE.Mesh(new THREE.PlaneGeometry(g.gen - 0.2, alan.z1 - alan.z0 - 0.2), mat(karistir(P.zemin, g.renk, KARANLIK ? 0.16 : 0.1), { roughness: 0.95 }));
      hali.rotation.x = -Math.PI / 2;
      hali.receiveShadow = true;
      gr.add(koy(hali, g.cx, 0.005, alan.cz));
      const serit = new THREE.Mesh(new THREE.PlaneGeometry(g.gen - 0.2, 0.08), mat(g.renk, { roughness: 0.6 }));
      serit.rotation.x = -Math.PI / 2;
      gr.add(koy(serit, g.cx, 0.008, alan.z1 - 0.14));
      // Cam bölmeler: arkada (koridor kapısı solda), iki yanda; ön açık
      const kapiGen = 1.1, arkaUz = g.gen - kapiGen - 0.1;
      gr.add(koy(this._camBolme(arkaUz, 1.15), g.x0 + kapiGen + 0.1 + arkaUz / 2, 0, alan.z0));
      for (const x of [g.x0, g.x1]) gr.add(koy(this._camBolme(alan.z1 - alan.z0 - 1.6, 1.15, false), x, 0, alan.z0 + (alan.z1 - alan.z0 - 1.6) / 2));
      // Departman levhası: arka bölmenin üstünde
      const levhaGen = Math.min(arkaUz - 0.3, 3.6);
      const levha = new THREE.Mesh(new THREE.PlaneGeometry(levhaGen, levhaGen * 0.26), new THREE.MeshStandardMaterial({ map: levhaDokusu(g.ad, `${g.uyeler.length} kişi`, g.renk, KARANLIK ? {} : { zemin: '#ffffff', yazi: '#1f2125' }), roughness: 0.5, emissive: '#ffffff', emissiveIntensity: KARANLIK ? 0 : 0.08 }));
      levha.rotation.x = -0.35;
      gr.add(koy(levha, g.x0 + kapiGen + 0.1 + arkaUz / 2, 1.62, alan.z0 + 0.06));
      for (const dx of [-0.42, 0.42]) gr.add(koy(kutu(0.03, 0.5, 0.03, mat(P.alu, { metalness: 0.85, roughness: 0.28 }), false), g.x0 + kapiGen + 0.1 + arkaUz / 2 + dx * levhaGen, 1.35, alan.z0));
      // Köşelerde bitki
      gr.add(koy(this._bitki(1), g.x1 - 0.45, 0, alan.z0 + 0.45));
      g.koridorX = g.x0 + 0.55;

      // Bench masalar: her sütunda karşılıklı iki kişi; ortada departman renginde akustik panel
      const masaM = mat(P.masa, { roughness: 0.35 });
      const ayakM = mat('#2a2c30', { metalness: 0.6, roughness: 0.35 });
      for (let s = 0; s < g.sutun; s++) {
        const mx = g.x0 + 1.75 + s * 2.3 + 0.2;
        const masa = new THREE.Group();
        masa.add(koy(kutu(1.7, 0.04, 1.6, masaM), 0, 0.74, 0));
        for (const ax of [-0.8, 0.8]) masa.add(koy(kutu(0.05, 0.72, 1.4, ayakM), ax, 0.36, 0));
        masa.add(koy(kutu(1.66, 0.36, 0.04, mat(karistir(g.renk, '#20232a', 0.35), { roughness: 0.95 })), 0, 0.94, 0));
        masa.position.set(mx, 0, alan.cz);
        gr.add(masa);
        for (let taraf = 0; taraf < 2; taraf++) {
          const c = g.uyeler[s * 2 + taraf];
          if (!c) continue;
          const yonZ = taraf === 0 ? -1 : 1; // 0: arka sıra (yüzü kameraya), 1: ön sıra
          const mon = this._monitor(g.renk);
          mon.grup.position.set(mx, 0.76, alan.cz + yonZ * 0.42);
          mon.grup.rotation.y = taraf === 0 ? Math.PI : 0;
          gr.add(mon.grup);
          gr.add(koy(kutu(0.42, 0.015, 0.13, mat('#e5e7eb', { roughness: 0.6 }), false), mx, 0.765, alan.cz + yonZ * 0.66));
          const koltuk = this._koltuk();
          const kz = alan.cz + yonZ * 1.2;
          koltuk.position.set(mx, 0, kz);
          koltuk.rotation.y = taraf === 0 ? 0 : Math.PI;
          gr.add(koltuk);
          const lider = !!c.lider;
          const k = this._kisiEkle(c, {
            koltukPoz: new THREE.Vector3(mx, 0, kz + yonZ * -0.02), yon: taraf === 0 ? 0 : Math.PI, renk: g.renk, lider,
            masaUstu: new THREE.Vector3(mx, 0.9, alan.cz + yonZ * 0.55),
          });
          k.ekranM = mon.ekranM; k.ledM = mon.ledM;
          k.kalkisZ = alan.cz + yonZ * 1.85;
          k.koridorX = g.koridorX;
          if (lider) {
            const plaka = koy(kutu(0.22, 0.05, 0.03, mat(GM_RENK, { metalness: 0.8, roughness: 0.25 })), mx + 0.55, 0.79, alan.cz + yonZ * 0.62);
            gr.add(plaka);
          }
        }
      }
    }
  }

  _gmOdasi() {
    const { ODA } = this;
    const gr = new THREE.Group();
    this.sahne.add(gr);
    const cx = 0;
    this._oda(gr, cx, 'Genel Müdür', GM_RENK);
    // Ceviz kaplama arka duvar ve ofis adı
    gr.add(koy(kutu(4.6, 2.7, 0.08, mat(P.ceviz, { roughness: 0.55 })), cx, 1.35, ODA.z0 + 0.05));
    const tabela = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.69), new THREE.MeshStandardMaterial({ map: tabelaDokusu(this.ayar.ofisAdi || 'Ofis'), transparent: true, metalness: 0.6, roughness: 0.35 }));
    gr.add(koy(tabela, cx, 2.1, ODA.z0 + 0.1));
    // Halı
    const hali = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 3.2), mat(KARANLIK ? '#3b3530' : '#d9d0c2', { roughness: 1 }));
    hali.rotation.x = -Math.PI / 2;
    gr.add(koy(hali, cx, 0.006, ODA.cz + 0.2));
    // Yönetici masası
    const masaZ = ODA.cz - 0.5;
    const masaM = mat(P.ceviz, { roughness: 0.4 });
    gr.add(koy(kutu(2.3, 0.06, 0.95, masaM), cx, 0.76, masaZ));
    gr.add(koy(kutu(2.3, 0.7, 0.05, masaM), cx, 0.38, masaZ + 0.44));
    for (const ax of [-1.12, 1.12]) gr.add(koy(kutu(0.06, 0.73, 0.9, masaM), cx + ax, 0.365, masaZ));
    const mon = this._monitor(GM_RENK);
    mon.grup.position.set(cx - 0.35, 0.79, masaZ - 0.15);
    mon.grup.rotation.y = Math.PI;
    gr.add(mon.grup);
    gr.add(koy(silindir(0.09, 0.11, 0.05, mat(GM_RENK, { metalness: 0.8, roughness: 0.25 })), cx + 0.7, 0.815, masaZ));
    const koltuk = this._koltuk(true);
    const kz = masaZ - 0.85;
    koltuk.position.set(cx, 0, kz);
    gr.add(koltuk);
    for (const ax of [-0.55, 0.55]) {
      const z = this._koltuk(false);
      z.position.set(cx + ax, 0, masaZ + 1.15);
      z.rotation.y = Math.PI;
      gr.add(z);
    }
    gr.add(koy(this._bitki(1.25), cx - 2.9, 0, ODA.z0 + 0.55));
    gr.add(koy(this._bitki(1.1), cx + 2.9, 0, ODA.z0 + 0.55));
    if (this.gm) {
      const k = this._kisiEkle(this.gm, { koltukPoz: new THREE.Vector3(cx, 0, kz), yon: 0, renk: GM_RENK, yonetici: true, masaUstu: new THREE.Vector3(cx, 0.9, masaZ) });
      k.ekranM = mon.ekranM; k.ledM = mon.ledM;
    }
  }

  // Camlı oda kabuğu: ön cam (kapı boşluklu), yan camlar, kapı levhası.
  _oda(gr, cx, ad, renk) {
    const { ODA } = this;
    const yari = ODA.gen / 2;
    const kapi = 1.2;
    const sol = yari - kapi / 2 - 0.4;
    gr.add(koy(this._camBolme(sol, 2.6), cx - yari + sol / 2, 0, ODA.z1));
    gr.add(koy(this._camBolme(yari * 2 - sol - kapi, 2.6), cx - yari + sol + kapi + (yari * 2 - sol - kapi) / 2, 0, ODA.z1));
    for (const x of [cx - yari, cx + yari]) gr.add(koy(this._camBolme(ODA.z1 - ODA.z0, 2.6, false), x, 0, ODA.cz));
    const levha = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.36), new THREE.MeshStandardMaterial({ map: levhaDokusu(ad, '', renk, { yuk: 200 }), roughness: 0.5 }));
    gr.add(koy(levha, cx - yari + sol + kapi / 2, 2.35, ODA.z1 + 0.04));
    this.kapiX = this.kapiX || {};
    this.kapiX[ad] = cx - yari + sol + kapi / 2;
  }

  _toplantiOdasi() {
    const { ODA } = this;
    const cx = ODA.gen + 0.6;
    const gr = new THREE.Group();
    this.sahne.add(gr);
    this._oda(gr, cx, 'Toplantı Odası', '#64748b');
    this.toplantiKapiX = this.kapiX['Toplantı Odası'];
    const tz = ODA.cz - 0.2;
    const masaM = mat(KARANLIK ? '#3a3a3d' : '#2f3033', { roughness: 0.3, metalness: 0.2 });
    gr.add(koy(kutu(3.0, 0.06, 1.3, masaM), cx, 0.75, tz));
    for (const yon of [-1, 1]) gr.add(koy(silindir(0.65, 0.65, 0.06, masaM, 32), cx + yon * 1.5, 0.75, tz));
    for (const yon of [-1, 1]) gr.add(koy(silindir(0.08, 0.2, 0.72, mat('#9ca3af', { metalness: 0.8, roughness: 0.3 }), 16), cx + yon * 1.0, 0.36, tz));
    // Duvar ekranı
    this.tvM = new THREE.MeshStandardMaterial({ map: ekranYazisi('Toplantı Odası', '#64748b'), emissive: '#ffffff', emissiveMap: null, emissiveIntensity: 0, roughness: 0.3 });
    const tv = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.35), this.tvM);
    gr.add(koy(kutu(2.5, 1.43, 0.05, mat('#0e0f12', { metalness: 0.4, roughness: 0.4 })), cx, 1.55, ODA.z0 + 0.12));
    gr.add(koy(tv, cx, 1.55, ODA.z0 + 0.15));
    // Koltuklar: uzun kenarlarda üçer, uçlarda birer
    this.toplantiYerleri = [];
    const yerler = [];
    for (const dx of [-1.0, 0, 1.0]) { yerler.push([cx + dx, tz - 1.05, 0]); yerler.push([cx + dx, tz + 1.05, Math.PI]); }
    yerler.push([cx - 2.55, tz, Math.PI / 2], [cx + 2.55, tz, -Math.PI / 2]);
    for (const [x, z, ry] of yerler) {
      const k = this._koltuk();
      k.position.set(x, 0, z);
      k.rotation.y = ry;
      gr.add(k);
      this.toplantiYerleri.push({ poz: new THREE.Vector3(x, 0, z), yon: ry, dolu: null });
    }
    gr.add(koy(this._bitki(1.1), cx + ODA.gen / 2 - 0.5, 0, ODA.z0 + 0.55));
  }

  _kafe() {
    const { ODA } = this;
    const cx = -(ODA.gen + 0.6);
    const gr = new THREE.Group();
    this.sahne.add(gr);
    // Kafe açık alan: ön camı yok, sadece yan camlar ve levha
    const yari = ODA.gen / 2;
    const levha = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.36), new THREE.MeshStandardMaterial({ map: levhaDokusu('Kafe', '', '#b45309', { yuk: 200 }), roughness: 0.5 }));
    // Tezgâh
    const tezM = mat(KARANLIK ? '#e7e2da' : '#f4f1ec', { roughness: 0.3 });
    gr.add(koy(kutu(4.2, 0.95, 0.65, mat('#2b2d31', { roughness: 0.5 })), cx - 0.6, 0.475, ODA.z0 + 0.55));
    gr.add(koy(kutu(4.3, 0.05, 0.72, tezM), cx - 0.6, 0.97, ODA.z0 + 0.55));
    gr.add(koy(kutu(4.2, 0.9, 0.06, mat(P.ceviz, { roughness: 0.6 })), cx - 0.6, 1.75, ODA.z0 + 0.08));
    gr.add(koy(levha, cx - 0.6, 2.45, ODA.z0 + 0.1));
    gr.add(koy(kutu(0.42, 0.5, 0.42, mat('#1d1e22', { metalness: 0.6, roughness: 0.3 })), cx - 2.0, 1.25, ODA.z0 + 0.5));
    gr.add(koy(kutu(0.3, 0.4, 0.38, mat('#c0c4ca', { metalness: 0.8, roughness: 0.25 })), cx - 1.45, 1.2, ODA.z0 + 0.5));
    for (let i = 0; i < 4; i++) {
      const fincan = silindir(0.045, 0.035, 0.09, mat('#ffffff', { roughness: 0.3 }), 12);
      gr.add(koy(fincan, cx - 0.4 + i * 0.22, 1.04, ODA.z0 + 0.45));
    }
    // Bar tabureleri
    for (let i = 0; i < 4; i++) {
      const x = cx - 2.1 + i * 1.0;
      gr.add(koy(silindir(0.2, 0.2, 0.06, mat('#3a3f47', { roughness: 0.7 })), x, 0.72, ODA.z0 + 1.2));
      gr.add(koy(silindir(0.025, 0.025, 0.7, mat('#9ca3af', { metalness: 0.8, roughness: 0.3 }), 8), x, 0.36, ODA.z0 + 1.2));
      gr.add(koy(silindir(0.18, 0.18, 0.02, mat('#9ca3af', { metalness: 0.8, roughness: 0.3 })), x, 0.01, ODA.z0 + 1.2));
    }
    // Oturma grubu: L kanepe, sehpa, halı
    const kumasM = mat(KARANLIK ? '#5b6472' : '#8c97a8', { roughness: 0.95 });
    const sz = ODA.z1 - 1.3;
    const hali = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.0), mat(KARANLIK ? '#3a3430' : '#d8cfc0', { roughness: 1 }));
    hali.rotation.x = -Math.PI / 2;
    gr.add(koy(hali, cx + 0.3, 0.006, sz));
    gr.add(koy(kutu(2.6, 0.42, 0.8, kumasM), cx + 0.3, 0.21, sz - 0.65));
    gr.add(koy(kutu(2.6, 0.45, 0.2, kumasM), cx + 0.3, 0.6, sz - 0.95));
    gr.add(koy(kutu(0.8, 0.42, 1.4, kumasM), cx + 1.9, 0.21, sz - 0.35));
    gr.add(koy(kutu(0.2, 0.45, 1.4, kumasM), cx + 2.2, 0.6, sz - 0.35));
    gr.add(koy(silindir(0.45, 0.45, 0.04, mat(P.ceviz, { roughness: 0.4 }), 32), cx + 0.3, 0.42, sz + 0.25));
    gr.add(koy(silindir(0.04, 0.04, 0.4, mat('#2a2c30', { metalness: 0.6 }), 8), cx + 0.3, 0.2, sz + 0.25));
    gr.add(koy(this._bitki(1.3), cx - yari + 0.55, 0, ODA.z1 - 0.6));
    gr.add(koy(this._bitki(1.0), cx - yari + 0.55, 0, ODA.z0 + 1.6));
    for (const x of [cx - yari, cx + yari]) gr.add(koy(this._camBolme(ODA.z1 - ODA.z0, 2.6, false), x, 0, ODA.cz));
  }

  _hud() {
    const h = document.createElement('div');
    h.className = 'ofis3d-hud';
    h.innerHTML = `<div class="o3-lejant">${['calisiyor', 'dusunuyor', 'bitti', 'hata'].map(d => `<span data-durum="${d}"><i></i>${DURUM_YAZI[d]}</span>`).join('')}</div>
      <div class="o3-sayac"><span data-sayac="tamam">0</span> iş tamamlandı · <span data-sayac="onay">0</span> onay bekliyor</div>`;
    const sifirla = document.createElement('button');
    sifirla.type = 'button';
    sifirla.className = 'o3-sifirla';
    sifirla.textContent = 'Görünümü sıfırla';
    sifirla.addEventListener('click', () => { this._kullaniciOynadi = false; this.gorunumuSifirla(); });
    this.kap.append(h, sifirla);
    this.hud = h;
  }

  _hudGuncelle() {
    this.hud.querySelector('[data-sayac="tamam"]').textContent = String(this.tamamlanan);
    this.hud.querySelector('[data-sayac="onay"]').textContent = String(this.bekleyenOnay.size);
  }

  // ---------- kamera ----------
  _boyutla() {
    const g = this.kap.clientWidth || 800, y = this.kap.clientHeight || 500;
    this.renderer.setSize(g, y, false);
    this.kamera.aspect = g / y;
    this.kamera.updateProjectionMatrix();
  }

  gorunumuSifirla() {
    const aci = 0.92; // kameranın yatayla açısı (rad)
    const hedef = new THREE.Vector3(0, 0, (this.D0 + this.D1) / 2 - 0.9);
    const tanY = Math.tan(THREE.MathUtils.degToRad(this.kamera.fov / 2));
    const genislik = this.W * 1.0, derinlik = (this.D1 - this.D0) * 0.98;
    const d = Math.max(genislik / (2 * tanY * this.kamera.aspect), (derinlik * Math.sin(aci) + 3.2 * Math.cos(aci)) / (2 * tanY));
    this.kamera.position.set(hedef.x, hedef.y + Math.sin(aci) * d, hedef.z + Math.cos(aci) * d);
    this.kontrol.target.copy(hedef);
    this.kamera.lookAt(hedef);
    this.kontrol.update();
  }

  // ---------- etkileşim ----------
  _tiklama() {
    const ray = new THREE.Raycaster();
    const v = new THREE.Vector2();
    let bas = null;
    const el = this.renderer.domElement;
    const bul = e => {
      const r = el.getBoundingClientRect();
      v.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(v, this.kamera);
      return ray.intersectObjects(this.tiklanabilir, true).find(h => h.object.userData.id)?.object.userData.id ?? null;
    };
    el.addEventListener('pointerdown', e => { bas = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointerup', e => {
      if (!bas || Math.hypot(e.clientX - bas.x, e.clientY - bas.y) > 5) return;
      const id = bul(e);
      if (id) { this.secildi(id); this._vurgula(id); }
    });
    el.addEventListener('pointermove', e => { if (!e.buttons) el.style.cursor = bul(e) ? 'pointer' : 'grab'; });
  }

  _vurgula(id) {
    for (const k of this.kisiler.values()) k.etiket.classList.toggle('secili', k.id === id);
  }

  _balon(id, yazi, sn = 2.8) {
    const k = this.kisiler.get(id);
    if (!k) return;
    const b = document.createElement('span');
    b.className = 'o3-balon';
    b.textContent = yazi;
    k.etiket.append(b);
    setTimeout(() => b.remove(), sn * 1000);
  }

  _etiketleriKonumla() {
    const g = this.kap.clientWidth, y = this.kap.clientHeight;
    const v = new THREE.Vector3();
    for (const k of this.kisiler.values()) {
      k.parca.bas.getWorldPosition(v);
      v.y += 0.42;
      v.project(this.kamera);
      const gor = v.z < 1 && v.x > -1.1 && v.x < 1.1 && v.y > -1.1 && v.y < 1.1;
      k.etiket.style.display = gor ? '' : 'none';
      if (gor) k.etiket.style.transform = `translate(${((v.x + 1) / 2) * g}px, ${((1 - v.y) / 2) * y}px) translate(-50%, -100%)`;
    }
  }

  // ---------- durum ve görevler ----------
  durum(id, durum, aktivite = '') {
    const k = this.kisiler.get(id);
    if (!k) return;
    const onceki = k.durum;
    k.durum = durum in EKRAN_RENK ? durum : 'bosta';
    k.aktivite = aktivite || '';
    k.etiket.dataset.durum = k.durum;
    const yazi = k.durum === 'bosta' ? '' : (k.aktivite || DURUM_YAZI[k.durum]);
    k.etiket.querySelector('.o3-akt').textContent = yazi;
    k.etiket.classList.toggle('aktif', !!yazi);
    if (k.ekranM) { k.ekranM.emissive.set(EKRAN_RENK[k.durum]); k.ekranM.emissiveIntensity = k.durum === 'bosta' ? 0.5 : 1.0; }
    if (k.ledM) { k.ledM.emissive.set(k.durum === 'bosta' ? k.renk : EKRAN_RENK[k.durum]); k.ledM.emissiveIntensity = k.durum === 'bosta' ? 0.35 : 1.6; }
    if (onceki !== k.durum) {
      if (k.durum === 'bitti') this._balon(id, '✓ Bitti');
      if (k.durum === 'hata') this._balon(id, '⚠ Hata', 4);
    }
    const toplantida = k.durum === 'calisiyor' && /toplant/i.test(k.aktivite);
    if (toplantida && !k.toplantida) this._toplantiyaGit(k);
    else if (!toplantida && k.toplantida) this._masayaDon(k);
  }

  gecmis(gorevler) {
    for (const g of gorevler || []) {
      (g.adimlar || []).forEach((a, i) => this.gorulen.add(`${g.id}-${i}`));
      if (g.durum === 'bitti' || g.durum === 'yayinlandi') { this.tamamlanan++; this.gorulen.add(`${g.id}-son`); }
      if (ONAY_DURUMLARI.has(g.durum)) { this.bekleyenOnay.add(g.id); this.gorulen.add(`${g.id}-onay-${g.durum}`); }
    }
    this._hudGuncelle();
  }

  gorev(g) {
    (g.adimlar || []).forEach((a, i) => {
      const anahtar = `${g.id}-${i}`;
      if (this.gorulen.has(anahtar)) return;
      if (a.durum === 'calisiyor') {
        this.gorulen.add(anahtar);
        this._zarf(g.hedef === 'otomatik' ? this.gm?.id : null, a.birim);
      } else if (a.durum !== 'sirada') this.gorulen.add(anahtar);
    });
    if (ONAY_DURUMLARI.has(g.durum)) {
      this.bekleyenOnay.add(g.id);
      const a = `${g.id}-onay-${g.durum}`;
      if (!this.gorulen.has(a)) { this.gorulen.add(a); if (this.gm) this._balon(this.gm.id, '✋ Onayını bekliyor', 4); }
    } else this.bekleyenOnay.delete(g.id);
    if ((g.durum === 'bitti' || g.durum === 'yayinlandi') && !this.gorulen.has(`${g.id}-son`)) {
      this.gorulen.add(`${g.id}-son`);
      this.tamamlanan++;
      if (this.gm) this._balon(this.gm.id, g.durum === 'yayinlandi' ? '🚀 Yayınlandı' : '👍');
    }
    this._hudGuncelle();
  }

  _zarf(kimden, kime) {
    const hedef = this.kisiler.get(kime);
    if (!hedef) return;
    const bas = kimden && this.kisiler.get(kimden) ? this.kisiler.get(kimden).masaUstu.clone() : new THREE.Vector3(0, 0.9, this.D1 - 0.3);
    const son = hedef.masaUstu.clone();
    if (AZ_HAREKET) { this._balon(kime, '📩 Yeni görev'); return; }
    const z = new THREE.Group();
    z.add(kutu(0.3, 0.02, 0.21, mat('#ffffff', { roughness: 0.5 }), true));
    z.add(koy(kutu(0.3, 0.022, 0.05, mat(hedef.renk, { roughness: 0.5 }), false), 0, 0.001, 0));
    z.position.copy(bas);
    this.sahne.add(z);
    this.zarflar.push({ nesne: z, bas, son, t: 0, sure: 1.6, kime });
  }

  _toplantiyaGit(k) {
    const yer = this.toplantiYerleri?.find(y => !y.dolu);
    if (!yer) return;
    yer.dolu = k.id;
    k.toplantida = yer;
    const yol = this._masadanKoridora(k);
    yol.push(new THREE.Vector3(this.toplantiKapiX, 0, this.koridorZ), ...this._odaIciYol(yer));
    this._yuru(k, yol, () => this._yerles(k, yer.poz, yer.yon));
    this._tvGuncelle();
  }

  // Kapıdan koltuğa: ön sıradaki koltuklara düz, arka ve uç koltuklara masanın yanından dolaşarak.
  _odaIciYol(yer) {
    const giris = this.ODA.z1 - 0.6;
    const cx = this.ODA.gen + 0.6;
    const yol = [new THREE.Vector3(this.toplantiKapiX, 0, giris)];
    if (yer.yon === Math.PI) {
      yol.push(new THREE.Vector3(yer.poz.x, 0, giris));
    } else {
      const koridor = yer.poz.x <= cx ? cx - 3.15 : cx + 3.15;
      yol.push(new THREE.Vector3(koridor, 0, giris), new THREE.Vector3(koridor, 0, yer.poz.z));
    }
    yol.push(yer.poz.clone());
    return yol;
  }

  _masayaDon(k) {
    const yer = k.toplantida;
    if (yer && yer !== true) yer.dolu = null;
    k.toplantida = false;
    const yol = yer && yer !== true ? this._odaIciYol(yer).reverse().slice(1) : [];
    yol.push(new THREE.Vector3(this.toplantiKapiX, 0, this.koridorZ));
    yol.push(...this._masadanKoridora(k).reverse());
    yol.push(k.koltukPoz.clone());
    this._yuru(k, yol, () => this._yerles(k, k.koltukPoz, k.yon));
    this._tvGuncelle();
  }

  // Masadan koridora: koltuğun arkasına çık, departmanın koridor şeridine geç, koridora yürü.
  _masadanKoridora(k) {
    const p = k.koltukPoz;
    if (k.kalkisZ == null) return [new THREE.Vector3(p.x, 0, this.koridorZ)];
    return [new THREE.Vector3(p.x, 0, k.kalkisZ), new THREE.Vector3(k.koridorX, 0, k.kalkisZ), new THREE.Vector3(k.koridorX, 0, this.koridorZ)];
  }

  _yuru(k, noktalar, bitince) {
    if (AZ_HAREKET) { bitince(); return; }
    this._ayaga(k);
    k.yol = noktalar;
    k.yolBitti = bitince;
  }

  _yerles(k, poz, yon) {
    k.parca.grup.position.copy(poz);
    k.parca.grup.rotation.y = yon;
    k.yol = [];
    this._otur(k);
  }

  _tvGuncelle() {
    const dolu = this.toplantiYerleri.filter(y => y.dolu).length;
    this.tvM.map = ekranYazisi(dolu ? `Liderler Toplantısı · ${dolu} kişi` : 'Toplantı Odası', dolu ? '#22c55e' : '#64748b');
    this.tvM.emissiveMap = this.tvM.map;
    this.tvM.emissiveIntensity = dolu ? 0.9 : 0.25;
    this.tvM.needsUpdate = true;
  }

  // ---------- kare kare ----------
  _ilerlet(dt, t) {
    for (const k of this.kisiler.values()) {
      const p = k.parca;
      if (k.yol.length) {
        const g = p.grup.position;
        const hedef = k.yol[0];
        const fark = new THREE.Vector3(hedef.x - g.x, 0, hedef.z - g.z);
        const mesafe = fark.length();
        const adim = 1.5 * dt;
        if (mesafe <= adim) {
          g.x = hedef.x; g.z = hedef.z;
          k.yol.shift();
          if (!k.yol.length) { const f = k.yolBitti; k.yolBitti = null; f?.(); }
        } else {
          fark.multiplyScalar(adim / mesafe);
          g.add(fark);
          const hedefAci = Math.atan2(fark.x, fark.z);
          let d = hedefAci - p.grup.rotation.y;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          p.grup.rotation.y += d * Math.min(1, dt * 12);
        }
        const s = Math.sin(t * 9 + k.faz);
        p.bacaklar[0].rotation.x = s * 0.5; p.bacaklar[1].rotation.x = -s * 0.5;
        p.kollar[0].rotation.x = -s * 0.4; p.kollar[1].rotation.x = s * 0.4;
        p.kalca.position.y = 0.95 + Math.abs(Math.cos(t * 9 + k.faz)) * 0.03;
        continue;
      }
      if (AZ_HAREKET) continue;
      // Oturan kişi: duruma göre küçük hareketler
      if (k.durum === 'calisiyor' && !k.toplantida) {
        p.kollar[0].rotation.x = -1.05 + Math.sin(t * 16 + k.faz) * 0.07;
        p.kollar[1].rotation.x = -1.05 + Math.sin(t * 16 + k.faz + 1.7) * 0.07;
        p.bas.rotation.x = 0.12 + Math.sin(t * 2 + k.faz) * 0.02;
        p.bas.rotation.y = 0;
      } else if (k.toplantida) {
        p.kollar[0].rotation.x = -0.6; p.kollar[1].rotation.x = -0.6 + Math.sin(t * 3 + k.faz) * 0.15;
        p.bas.rotation.y = Math.sin(t * 0.7 + k.faz) * 0.5;
        p.bas.rotation.x = 0;
      } else if (k.durum === 'dusunuyor') {
        p.kollar[1].rotation.x = -1.9; p.kollar[0].rotation.x = -0.9;
        p.bas.rotation.x = -0.15; p.bas.rotation.z = Math.sin(t * 1.3) * 0.12;
      } else {
        p.kollar[0].rotation.x = p.kollar[1].rotation.x = -0.8;
        p.bas.rotation.x = Math.sin(t * 0.8 + k.faz) * 0.04;
        p.bas.rotation.z = 0;
        p.bas.rotation.y = Math.sin(t * 0.35 + k.faz) * 0.25;
      }
      if (k.ekranM && k.durum === 'calisiyor') k.ekranM.emissiveIntensity = 0.95 + Math.sin(t * 6 + k.faz) * 0.12;
    }
    for (let i = this.zarflar.length - 1; i >= 0; i--) {
      const z = this.zarflar[i];
      z.t += dt / z.sure;
      const u = Math.min(1, z.t);
      z.nesne.position.lerpVectors(z.bas, z.son, u);
      z.nesne.position.y += Math.sin(u * Math.PI) * (1.6 + z.bas.distanceTo(z.son) * 0.08);
      z.nesne.rotation.y = u * Math.PI * 2;
      if (u >= 1) {
        this.sahne.remove(z.nesne);
        this.zarflar.splice(i, 1);
        this._balon(z.kime, '📩 Yeni görev');
      }
    }
  }

  yokEt() {
    this._yok = true;
    this.kontrol.dispose();
    this.renderer.dispose();
    this.kap.innerHTML = '';
  }
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, h => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[h]));
}
