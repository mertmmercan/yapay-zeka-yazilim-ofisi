// Projeler: her proje projeler/<id>/ altında kendi git deposudur. Ofis her adımdan sonra yerel commit atar;
// böylece her çalışanın yaptığı değişiklik görülebilir ve geri alınabilir. Uzak depoya (GitHub) sadece
// patron onayıyla, lib/github.mjs üzerinden gidilir.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { idUret } from './ayar.mjs';

const KIMLIK = ['-c', 'user.name=Yazilim Ofisi', '-c', 'user.email=ofis@localhost', '-c', 'commit.gpgsign=false'];

export const GITIGNORE = `# --- Gizli bilgiler: asla GitHub'a gitmez ---
.env
.env.*
!.env.example
*.pem
*.key
*.pfx
*.p12
*.ppk
id_rsa*
id_ed25519*
secrets*.json
credentials*.json
appsettings.*local*.json

# --- Python ---
__pycache__/
*.py[cod]
.venv/
venv/
.pytest_cache/
.mypy_cache/
.coverage
htmlcov/

# --- .NET ---
bin/
obj/
*.user
*.suo
.vs/

# --- Node / web ---
node_modules/
dist/
build/
coverage/
playwright-report/
test-results/

# --- Veritabanı dosyaları ---
*.db
*.sqlite
*.sqlite3

# --- Ofisin test ekran görüntüleri ---
.ekran/

# --- Patronun iş emrine eklediği dosyalar (GitHub'a gitmez) ---
.ofis-ekler/

# --- Sistem ve editör ---
.DS_Store
Thumbs.db
.idea/
.vscode/
*.log
`;

export const ENV_ORNEK = `# Bu dosya örnektir ve GitHub'a gider. Gerçek değerleri .env dosyasına yaz (o dosya GitHub'a gitmez).
# Örnek:
# VERITABANI_URL=postgresql://kullanici:sifre@localhost:5432/veritabani
`;

export function git(cwd, args, { girdi } = {}) {
  const r = spawnSync('git', [...KIMLIK, ...args], { cwd, encoding: 'utf8', windowsHide: true, input: girdi, maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`git çalıştırılamadı: ${r.error.message}`);
  return { kod: r.status, cikti: (r.stdout ?? '').trim(), hata: (r.stderr ?? '').trim() };
}

function gitOk(cwd, args, opt) {
  const r = git(cwd, args, opt);
  if (r.kod !== 0) throw new Error(`git ${args[0]} başarısız: ${r.hata || r.cikti}`);
  return r.cikti;
}

export class Projeler {
  constructor({ kok, veriDosyasi }) {
    this.kok = kok;
    this.klasorKok = path.join(kok, 'projeler');
    this.veriDosyasi = veriDosyasi;
    fs.mkdirSync(this.klasorKok, { recursive: true });
    this._yukle();
  }

  _yukle() {
    let veri = {};
    try { veri = JSON.parse(fs.readFileSync(this.veriDosyasi, 'utf8')); } catch {}
    this.kayitlar = veri && typeof veri === 'object' && !Array.isArray(veri) ? veri : {};
    // Klasörde olup kaydı olmayan projeleri de tanı (ör. elle kopyalanmış).
    for (const g of fs.readdirSync(this.klasorKok, { withFileTypes: true })) {
      if (g.isDirectory() && !this.kayitlar[g.name]) this.kayitlar[g.name] = { id: g.name, ad: g.name, olustu: new Date().toISOString() };
    }
  }

  _kaydet() {
    fs.mkdirSync(path.dirname(this.veriDosyasi), { recursive: true });
    fs.writeFileSync(this.veriDosyasi, JSON.stringify(this.kayitlar, null, 1));
  }

  liste() {
    return Object.values(this.kayitlar).filter(p => fs.existsSync(this.klasor(p.id))).sort((a, b) => String(b.olustu).localeCompare(String(a.olustu)));
  }

  bul(id) { return this.kayitlar[id] && fs.existsSync(this.klasor(id)) ? this.kayitlar[id] : null; }
  klasor(id) { return path.join(this.klasorKok, id); }
  guncelle(id, ek) { this.kayitlar[id] = { ...this.kayitlar[id], ...ek }; this._kaydet(); return this.kayitlar[id]; }

  // Yeni proje: klasör, git deposu, gizli bilgileri dışarıda tutan .gitignore ve .env.example.
  olustur(ad) {
    const temiz = String(ad ?? '').trim();
    if (!temiz) throw new Error('Proje adı boş olamaz.');
    if (temiz.length > 60) throw new Error('Proje adı en çok 60 harf olabilir.');
    const id = idUret(temiz);
    if (this.bul(id)) throw new Error(`Bu adda bir proje zaten var: ${id}`);
    const k = this.klasor(id);
    fs.mkdirSync(k, { recursive: true });
    gitOk(k, ['init', '-q', '-b', 'main']);
    fs.writeFileSync(path.join(k, '.gitignore'), GITIGNORE, 'utf8');
    fs.writeFileSync(path.join(k, '.env.example'), ENV_ORNEK, 'utf8');
    this.commit(id, 'Proje başlatıldı: .gitignore ve .env.example');
    this.kayitlar[id] = { id, ad: temiz, olustu: new Date().toISOString() };
    this._kaydet();
    return this.kayitlar[id];
  }

  // .gitignore silinmiş ya da .env kuralı kaldırılmışsa geri koyar.
  gitignoreKoru(id) {
    const d = path.join(this.klasor(id), '.gitignore');
    let icerik = '';
    try { icerik = fs.readFileSync(d, 'utf8'); } catch {}
    if (!/^\.env$/m.test(icerik)) { icerik = `${GITIGNORE}\n${icerik}`; fs.writeFileSync(d, icerik, 'utf8'); }
    if (!/^\.ekran\/?$/m.test(icerik)) { icerik += '\n# Ofisin test ekran görüntüleri\n.ekran/\n'; fs.writeFileSync(d, icerik, 'utf8'); }
    if (!/^\.ofis-ekler\/?$/m.test(icerik)) fs.appendFileSync(d, '\n# Patronun iş emrine eklediği dosyalar (GitHub\'a gitmez)\n.ofis-ekler/\n', 'utf8');
  }

  // Değişiklik varsa yerel commit atar; hash döner, değişiklik yoksa null.
  commit(id, mesaj) {
    const k = this.klasor(id);
    this.gitignoreKoru(id);
    gitOk(k, ['add', '-A']);
    // .gitignore'a girmiş ama önceden takibe alınmış dosyalar (ör. sonradan eklenen bir .env) takipten çıkarılır.
    const yasakli = git(k, ['ls-files', '-ci', '--exclude-standard', '-z']).cikti.split('\0').filter(Boolean);
    if (yasakli.length) gitOk(k, ['rm', '--cached', '-q', '--', ...yasakli]);
    if (git(k, ['diff', '--cached', '--quiet']).kod === 0) return null;
    gitOk(k, ['commit', '-q', '--no-verify', '-m', mesaj]);
    return gitOk(k, ['rev-parse', '--short', 'HEAD']);
  }

  // Genel müdüre ve toplantıya verilecek kısa proje özeti: dosya listesi.
  ozet(id, enCok = 120) {
    const k = this.klasor(id);
    const r = git(k, ['ls-files', '-co', '--exclude-standard']);
    const dosyalar = r.kod === 0 ? r.cikti.split(/\r?\n/).filter(Boolean) : [];
    const son = git(k, ['log', '--oneline', '-n', '8']).cikti;
    return {
      dosyaSayisi: dosyalar.length,
      metin: dosyalar.length <= 2
        ? 'Yeni proje: henüz kod yok (sadece .gitignore ve .env.example).'
        : `Dosyalar (${dosyalar.length}):\n${dosyalar.slice(0, enCok).join('\n')}${dosyalar.length > enCok ? '\n…' : ''}\n\nSon değişiklikler:\n${son}`,
    };
  }
}
