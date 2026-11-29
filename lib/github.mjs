// GitHub'a yayın. Bu işi hiçbir yapay zeka çalışanı yapmaz; sadece patron panelde onaylayınca bu kod çalışır.
//
// Akış: proje commit'lenir -> geçmişi olmayan tek bir "yayın commit'i" üretilir (git commit-tree) ->
// o commit'in içindeki her dosya gizli bilgi için taranır -> patron dosya listesini ve taramayı görüp onaylar ->
// tam olarak o commit gönderilir. Yerel geçmişte bir anahtar kalmış olsa bile GitHub'a gitmez.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './projeler.mjs';
import { taramaYap } from './gizlilik.mjs';
import { temizOrtam } from './motor.mjs';

const YAYIN_REF = 'refs/ofis/yayin';
const dosyaVar = d => { try { return !!d && fs.statSync(d).isFile(); } catch { return false; } };

export function ghBul({ ayarYolu, path: yol = process.env.PATH, platform = process.platform } = {}) {
  if (ayarYolu && dosyaVar(ayarYolu)) return ayarYolu;
  const ad = platform === 'win32' ? 'gh.exe' : 'gh';
  for (const d of String(yol ?? '').split(platform === 'win32' ? ';' : ':').map(s => s.trim().replace(/^"|"$/g, '')).filter(Boolean)) {
    if (dosyaVar(path.join(d, ad))) return path.join(d, ad);
  }
  const adaylar = platform === 'win32'
    ? [path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'GitHub CLI', 'gh.exe'), path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'GitHub CLI', 'gh.exe')]
    : ['/usr/local/bin/gh', '/opt/homebrew/bin/gh', '/usr/bin/gh'];
  return adaylar.find(dosyaVar) ?? null;
}

function calistir(komut, args, { cwd, zamanAsimiMs = 120_000 } = {}) {
  return new Promise(ok => {
    let stdout = '', stderr = '';
    let c;
    try { c = spawn(komut, args, { cwd, env: temizOrtam(), windowsHide: true }); } catch (e) { return ok({ kod: -1, stdout, stderr: e.message }); }
    const z = setTimeout(() => c.kill(), zamanAsimiMs);
    c.stdout.on('data', p => { stdout += p; });
    c.stderr.on('data', p => { stderr += p; });
    c.on('error', e => { clearTimeout(z); ok({ kod: -1, stdout, stderr: e.message }); });
    c.on('close', kod => { clearTimeout(z); ok({ kod: kod ?? -1, stdout: stdout.trim(), stderr: stderr.trim() }); });
  });
}

// GitHub CLI kurulu mu, giriş yapılmış mı, kullanıcı adı ne?
export async function ghDurum(ghYolu) {
  if (!ghYolu) return { kurulu: false, giris: false, kullanici: '' };
  const r = await calistir(ghYolu, ['api', 'user', '--jq', '.login'], { zamanAsimiMs: 30_000 });
  return r.kod === 0 && r.stdout ? { kurulu: true, giris: true, kullanici: r.stdout.trim() } : { kurulu: true, giris: false, kullanici: '', hata: r.stderr.slice(0, 300) };
}

// Yayınlanacak commit'i üretir. Geçmiş yoktur; önceki yayın varsa onun üstüne tek commit eklenir.
export function yayinCommitiHazirla(klasor, mesaj) {
  const agac = git(klasor, ['rev-parse', 'HEAD^{tree}']);
  if (agac.kod !== 0) throw new Error('Projede henüz commit yok.');
  const onceki = git(klasor, ['rev-parse', '--verify', '-q', YAYIN_REF]);
  const args = ['commit-tree', agac.cikti, '-m', mesaj];
  if (onceki.kod === 0 && onceki.cikti) args.push('-p', onceki.cikti);
  const r = git(klasor, args);
  if (r.kod !== 0) throw new Error(`Yayın commit'i hazırlanamadı: ${r.hata}`);
  return r.cikti;
}

export function commitDosyalari(klasor, hash) {
  const r = git(klasor, ['ls-tree', '-r', '--name-only', '-z', hash]);
  if (r.kod !== 0) throw new Error(`Dosya listesi alınamadı: ${r.hata}`);
  return r.cikti.split('\0').filter(Boolean);
}

export function commitDosyasi(klasor, hash, yol) {
  const r = spawnSyncBuffer(klasor, ['show', `${hash}:${yol}`]);
  return r;
}

function spawnSyncBuffer(cwd, args) {
  const r = spawnSync('git', args, { cwd, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

// Yayın commit'inin içindeki her dosyayı tarar: GitHub'a tam olarak ne gidecekse o.
export function yayinTara(klasor, hash) {
  const yollar = commitDosyalari(klasor, hash);
  const dosyalar = yollar.map(yol => ({ yol, icerik: commitDosyasi(klasor, hash, yol) ?? Buffer.alloc(0) }));
  const gitignore = commitDosyasi(klasor, hash, '.gitignore')?.toString('utf8') ?? '';
  return { ...taramaYap(dosyalar, { gitignore }), dosyalar: yollar };
}

// Onaylanan commit'i GitHub'a gönderir. Depo yoksa oluşturur. uzakUrl testlerde yerel bir depoya yönlendirmek içindir.
export async function yayinla({ ghYolu, klasor, kullanici, repo, gorunurluk, aciklama = '', hash, uzakUrl }) {
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(repo)) throw new Error('Depo adı sadece harf, rakam, nokta, tire ve alt çizgi içerebilir.');
  if (!['private', 'public'].includes(gorunurluk)) throw new Error('Görünürlük private ya da public olmalı.');
  let hedef = uzakUrl;
  if (!hedef) {
    if (!ghYolu || !kullanici) throw new Error('GitHub CLI kurulu değil ya da giriş yapılmamış.');
    const var_ = await calistir(ghYolu, ['repo', 'view', `${kullanici}/${repo}`, '--json', 'name']);
    if (var_.kod !== 0) {
      const ol = await calistir(ghYolu, ['repo', 'create', `${kullanici}/${repo}`, `--${gorunurluk}`, '--description', aciklama.slice(0, 300)]);
      if (ol.kod !== 0) throw new Error(`GitHub deposu oluşturulamadı: ${ol.stderr || ol.stdout}`);
    }
    hedef = `https://github.com/${kullanici}/${repo}.git`;
  }
  const yardimci = ghYolu ? `!"${ghYolu.replaceAll('\\', '/')}" auth git-credential` : '';
  const args = ['-c', 'credential.helper=', ...(yardimci ? ['-c', `credential.helper=${yardimci}`] : []), 'push', hedef, `${hash}:refs/heads/main`];
  const p = await calistir('git', args, { cwd: klasor, zamanAsimiMs: 300_000 });
  if (p.kod !== 0) throw new Error(`GitHub'a gönderilemedi: ${p.stderr || p.stdout}`);
  git(klasor, ['update-ref', YAYIN_REF, hash]);
  return { url: uzakUrl ? hedef : `https://github.com/${kullanici}/${repo}` };
}
