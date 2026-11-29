// Güvenlik sözleşmeleri: kim neyi yapamaz, gizli bilgi nasıl yakalanır.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { araclar, ajanArgs, planArgs, YASAK, PAKET } from '../lib/yetkiler.mjs';
import { taramaYap, metinTara, dosyaAdiTara } from '../lib/gizlilik.mjs';
import { temizOrtam } from '../lib/motor.mjs';
import { ayar } from './yardimci.mjs';

const A = ayar();
const kisi = y => A.calisanlar.find(c => c.yetki === y);

test('hiçbir çalışan git push, gh, curl ya da git commit çalıştıramaz', () => {
  for (const c of A.calisanlar) {
    for (const mod of ['is', 'toplanti', 'yayin']) {
      const a = araclar(c, { mod, kod: true, paket: true });
      for (const y of ['Bash(git push *)', 'Bash(gh *)', 'Bash(curl *)', 'Bash(git commit *)', 'Bash(git remote *)']) {
        assert.ok(a.deny.includes(y), `${c.id}/${mod}: ${y} yasak listesinde olmalı`);
        assert.ok(!a.allow.includes(y), `${c.id}/${mod}: ${y} izinli olmamalı`);
      }
    }
  }
});

test('toplantıda liderler sadece okur', () => {
  const a = araclar(kisi('gelistirici'), { mod: 'toplanti' });
  assert.deepEqual(a.tools, ['Read', 'Glob', 'Grep']);
  assert.ok(!a.allow.some(x => /Write|Edit|Bash/.test(x)));
});

test('paket kurulumu onaylanmadıysa yasak, onaylandıysa izinli', () => {
  const c = kisi('gelistirici');
  const kapali = araclar(c, { paket: false });
  assert.ok(kapali.deny.includes('Bash(python -m pip *)'));
  assert.ok(!kapali.allow.some(x => PAKET.includes(x)));
  const acik = araclar(c, { paket: true });
  assert.ok(acik.allow.includes('Bash(npm install *)'));
  assert.ok(!acik.deny.includes('Bash(npm install *)'));
  assert.ok(acik.deny.every(x => YASAK.includes(x)));
});

test('kod çalıştırma kapatılınca python/node izni yok', () => {
  const a = araclar(kisi('testci'), { kod: false });
  assert.ok(!a.allow.includes('Bash(python *)'));
  assert.ok(!a.allow.includes('Bash(node *)'));
});

test('sadece web: true olan internete çıkabilir', () => {
  assert.ok(araclar(kisi('guvenlik')).tools.includes('WebFetch'));
  assert.ok(!araclar(kisi('gelistirici')).tools.includes('WebFetch'));
});

test('çalışan argümanları kısıtlı modda ve sormadan reddeden izinle başlar', () => {
  const args = ajanArgs(kisi('gelistirici'), 'talimat', { model: 'sonnet' });
  assert.ok(args.includes('--restricted'));
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.equal(args[args.indexOf('--permission-prompts') + 1], 'none');
  const ayarlar = JSON.parse(args[args.indexOf('--settings') + 1]);
  assert.ok(ayarlar.permissions.deny.includes('Bash(git push *)'));
  const p = planArgs('s');
  assert.equal(p[p.indexOf('--tools') + 1], '');
});

test('API anahtarları alt süreçlere geçmez', () => {
  const e = temizOrtam({ ANTHROPIC_API_KEY: 'x', PATH: 'p', CLAUDE_CODE_ENTRYPOINT: 'y', CLAUDE_CODE_GIT_BASH_PATH: 'g' });
  assert.equal(e.ANTHROPIC_API_KEY, undefined);
  assert.equal(e.CLAUDE_CODE_ENTRYPOINT, undefined);
  assert.equal(e.PATH, 'p');
  assert.equal(e.CLAUDE_CODE_GIT_BASH_PATH, 'g');
});

test('gizli bilgi taraması gerçek anahtarları yakalar', () => {
  const ornekler = [
    'ANTHROPIC = "sk-ant-api03-' + 'a'.repeat(40) + '"',
    'key = "AKIA' + 'ABCDEFGHIJKLMNOP' + '"',
    'token: ghp_' + 'x'.repeat(36),
    'api_key = "gercek-deger-123456"',
    'Server=db;User Id=sa;Password=Sifre123!;',
    'postgres://admin:cokgizli@db.local/app',
    '-----BEGIN RSA PRIVATE KEY-----',
  ];
  for (const s of ornekler) assert.ok(metinTara('a.py', s).engeller.length, `yakalanmalı: ${s}`);
});

test('örnek değerler ve ortam değişkeni okumaları gizli bilgi sayılmaz', () => {
  const temiz = [
    'API_KEY=buraya_anahtarinizi_yazin',
    'api_key = os.environ["API_KEY"]',
    'password = "${DB_PASSWORD}"',
    'const token = process.env.TOKEN',
    'password = "changeme"',
    'Server=db;User Id=sa;Password=<sifre>;',
    'postgres://kullanici:sifre@localhost:5432/veritabani'.replace('sifre', '<sifre>'),
  ];
  for (const s of temiz) assert.deepEqual(metinTara('a.py', s).engeller, [], `temiz olmalı: ${s}`);
});

test('.env ve anahtar dosyaları adından engellenir; .env.example serbest', () => {
  assert.ok(dosyaAdiTara('.env').length);
  assert.ok(dosyaAdiTara('config/.env.production').length);
  assert.ok(dosyaAdiTara('cert/server.pem').length);
  assert.ok(dosyaAdiTara('data/app.db').length);
  assert.deepEqual(dosyaAdiTara('.env.example'), []);
  assert.deepEqual(dosyaAdiTara('src/environment.py'), []);
});

test('.gitignore .env kuralı içermiyorsa yayın engellenir', () => {
  assert.equal(taramaYap([{ yol: 'a.py', icerik: 'print(1)' }], { gitignore: 'node_modules/' }).temiz, false);
  assert.equal(taramaYap([{ yol: 'a.py', icerik: 'print(1)' }], { gitignore: '.env\n' }).temiz, true);
});
