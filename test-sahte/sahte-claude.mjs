// Testler için sahte Claude Code: gerçek Claude'u çağırmadan çıktı biçimini taklit eder.
//   SAHTE_PLAN           genel müdür planı (json modu)
//   SAHTE_OZET           toplantı özeti (json modu, sistem talimatı "tutanağını" içeriyorsa)
//   SAHTE_RAPOR          çalışan raporu (stream-json); SAHTE_RAPOR_<YETKI> o yetkiye özel (ör. SAHTE_RAPOR_TESTCI)
//   SAHTE_TOPLANTI       toplantıdaki lider konuşması
//   SAHTE_YAZ            "dosya.txt=içerik" — çalışan modunda proje klasörüne dosya yazar
//   SAHTE_HATA=giris     "giriş yapılmamış" hatası
//   SAHTE_BEKLE          bu kadar saniye bekler
//   ARGS_YAZ             aldığı argümanları, klasörü ve girdiyi JSON olarak sonuç yapar
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const e = process.env;
const deger = ad => (args.includes(ad) ? args[args.indexOf(ad) + 1] : '');
const bicim = deger('--output-format') || 'text';
const yaz = o => process.stdout.write(JSON.stringify(o) + '\n');

let girdi = '';
for await (const p of process.stdin) girdi += p;
if (e.SAHTE_BEKLE) await new Promise(r => setTimeout(r, Number(e.SAHTE_BEKLE) * 1000));

if (e.SAHTE_HATA === 'giris') {
  if (bicim === 'stream-json') yaz({ type: 'system', subtype: 'init', model: 'sahte' });
  yaz({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' });
  process.exit(1);
}

const toplanti = deger('--tools') === 'Read,Glob,Grep';
const yetki = (deger('--append-system-prompt').match(/Yetkin: (\w+)/) ?? [])[1] ?? '';
let sonuc;
if (e.ARGS_YAZ) sonuc = JSON.stringify({ args, cwd: process.cwd(), girdi });
else if (bicim === 'json') sonuc = /tutanağını/.test(deger('--system-prompt')) ? (e.SAHTE_OZET ?? '{"saglik":"iyi","ozet":"ok","oneriler":[]}') : (e.SAHTE_PLAN ?? '{}');
else if (toplanti) sonuc = e.SAHTE_TOPLANTI ?? 'Lider görüşü';
else sonuc = e[`SAHTE_RAPOR_${yetki.toUpperCase()}`] ?? e.SAHTE_RAPOR ?? 'tamam';

if (bicim === 'stream-json' && !toplanti && e.SAHTE_YAZ) {
  const [dosya, ...icerik] = e.SAHTE_YAZ.split('=');
  fs.mkdirSync(path.dirname(path.join(process.cwd(), dosya)), { recursive: true });
  fs.writeFileSync(path.join(process.cwd(), dosya), icerik.join('='));
}

if (bicim === 'stream-json') {
  yaz({ type: 'system', subtype: 'init', model: 'sahte' });
  yaz({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'app.py' } }] } });
  yaz({ type: 'assistant', message: { content: [{ type: 'text', text: 'Yazdım.' }] } });
}
yaz({ type: 'result', subtype: 'success', is_error: false, result: sonuc, usage: { input_tokens: 10, output_tokens: 5 } });
