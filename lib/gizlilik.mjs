// GitHub'a gidecek içerikte gizli bilgi var mı? Yayından önce ofis bunu kendisi (yapay zekaya sormadan) tarar.
// "engel" bulunan bir proje yayınlanamaz; "uyarı"lar patrona gösterilir.

// Bu adlardaki dosyalar hiçbir zaman yayınlanmaz.
export const YASAK_DOSYALAR = [
  ['.env dosyası', /(^|\/)\.env(\.(?!example$|sample$|template$)[^/]+)?$/i],
  ['özel anahtar / sertifika dosyası', /\.(pem|key|pfx|p12|jks|keystore|ppk)$/i],
  ['SSH anahtarı', /(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/i],
  ['kimlik bilgisi dosyası', /(^|\/)(credentials|secrets?|service-account)[^/]*\.json$/i],
  ['yerel ayar dosyası', /(^|\/)appsettings\.[^/]*local[^/]*\.json$/i],
  ['veritabanı dosyası', /\.(db|sqlite|sqlite3|mdf|ldf|bak)$/i],
  ['Python ortam klasörü', /(^|\/)(\.venv|venv)\//i],
];

// Değer gerçek değil de örnekse (your_key, xxx, ${VAR}, process.env...) gizli bilgi sayılmaz.
// Değerin TAMAMI bu kelimelerden biriyse örnektir ("Sifre123!" örnek değildir, "sifre" örnektir).
const ORNEK_TAM = /^(x+|\*+|\.+|-+|0+|changeme|change[_-]?me|placeholder|todo|none|null|undefined|secret|password|parola|sifre|şifre|dummy|fake|sahte|test|sample|example|ornek|örnek)$/i;
// Bu biçimlerle BAŞLAYAN değer örnek ya da ortam değişkeni okumasıdır.
const ORNEK_ON = /^(your[_-]|my[_-]|example|ornek|örnek|sample[_-]|dummy[_-]|fake[_-]|sahte[_-]|buraya|<|\$|\{\{|%|os\.environ|os\.getenv|getenv|process\.env|environment\.|configuration\[|config\[|settings\.)/i;
const ornekMi = v => {
  const s = String(v ?? '').trim().replace(/^["']|["']$/g, '');
  return ORNEK_TAM.test(s) || ORNEK_ON.test(s) || /xxxx|<[^>]+>|_buraya|your[_-]?(key|token|secret|password)/i.test(s);
};

export const DESENLER = [
  ['Anthropic API anahtarı', /sk-ant-[A-Za-z0-9_-]{20,}/g],
  ['OpenAI API anahtarı', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/g],
  ['AWS erişim anahtarı', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}/g],
  ['Google API anahtarı', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['Slack token', /\bxox[abposr]-[A-Za-z0-9-]{10,}/g],
  ['Stripe anahtarı', /\b[sr]k_live_[A-Za-z0-9]{16,}/g],
  ['Özel anahtar', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/g],
  ['JWT token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
  ['Azure bağlantı dizesi', /AccountKey=[A-Za-z0-9+/=]{20,}/g],
];

// Değeri örnek mi diye ayrıca bakılan desenler: ilk yakalanan grup değerdir.
export const DEGERLI_DESENLER = [
  ['Koda yazılmış gizli değer', /\b(?:api[_-]?key|apikey|secret[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|bearer[_-]?token|private[_-]?key|password|passwd|parola|sifre)\b["']?\s*[:=]\s*["']([^"'\s]{6,})["']/gi],
  ['Bağlantı dizesinde şifre', /\b(?:password|pwd)\s*=\s*([^;"'\s]{4,})/gi],
  ['Adres içinde kullanıcı adı ve şifre', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/"']+:([^\s@/"']{3,})@/gi],
];

export const UYARI_DESENLERI = [
  ['e-posta adresi', /\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/gi, m => /example\.(com|org)|noreply|@localhost/i.test(m)],
  ['Windows kullanıcı yolu', /\b[A-Z]:[\\/]+Users[\\/]+[^\\/\s"']+/gi, m => /[\\/](kullanici|user|username|public)$/i.test(m)],
];

const maskele = s => (s.length <= 6 ? '***' : `${s.slice(0, 4)}…(${s.length} karakter)`);

// Tek bir dosya içeriğini tarar.
export function metinTara(dosya, icerik) {
  const engeller = [], uyarilar = [];
  const satirlar = String(icerik).split(/\r?\n/);
  satirlar.forEach((satir, i) => {
    if (satir.length > 5000) return;
    for (const [tur, desen] of DESENLER) {
      for (const m of satir.matchAll(desen)) engeller.push({ dosya, satir: i + 1, tur, ornek: maskele(m[0]) });
    }
    for (const [tur, desen] of DEGERLI_DESENLER) {
      for (const m of satir.matchAll(desen)) if (!ornekMi(m[1])) engeller.push({ dosya, satir: i + 1, tur, ornek: maskele(m[1]) });
    }
    for (const [tur, desen, izin] of UYARI_DESENLERI) {
      for (const m of satir.matchAll(desen)) if (!izin(m[0])) uyarilar.push({ dosya, satir: i + 1, tur, ornek: m[0] });
    }
  });
  return { engeller, uyarilar };
}

export function dosyaAdiTara(dosya) {
  const d = dosya.replaceAll('\\', '/');
  return YASAK_DOSYALAR.filter(([, desen]) => desen.test(d)).map(([tur]) => ({ dosya, satir: 0, tur, ornek: '' }));
}

// .gitignore .env dosyalarını dışarıda bırakıyor mu?
export function gitignoreYeterliMi(icerik) {
  const satirlar = String(icerik ?? '').split(/\r?\n/).map(s => s.trim());
  return satirlar.includes('.env') || satirlar.includes('.env*') || satirlar.includes('*.env');
}

// dosyalar: [{ yol, icerik (Buffer|string) }]. İkili dosyalar (resim vb.) sadece adlarıyla denetlenir.
export function taramaYap(dosyalar, { gitignore } = {}) {
  const engeller = [], uyarilar = [];
  if (!gitignoreYeterliMi(gitignore)) engeller.push({ dosya: '.gitignore', satir: 0, tur: '.gitignore içinde ".env" kuralı yok', ornek: '' });
  for (const { yol, icerik } of dosyalar) {
    engeller.push(...dosyaAdiTara(yol));
    const buf = Buffer.isBuffer(icerik) ? icerik : Buffer.from(String(icerik ?? ''), 'utf8');
    if (buf.length > 2_000_000 || buf.subarray(0, 8000).includes(0)) continue;
    const s = metinTara(yol, buf.toString('utf8'));
    engeller.push(...s.engeller);
    uyarilar.push(...s.uyarilar);
  }
  return { temiz: engeller.length === 0, engeller: engeller.slice(0, 200), uyarilar: uyarilar.slice(0, 200) };
}
