// Kim neyi yapabilir? Her çalışanın Claude Code'a hangi araçlarla ve hangi komut izinleriyle başlatılacağı burada.
//
// Güvenlik katmanları:
//  1. --restricted: dosya araçları sadece proje klasöründe çalışır; kullanıcı/proje ayar dosyaları yok sayılır.
//  2. --permission-mode dontAsk + --permission-prompts none: izin listesinde olmayan her şey sormadan reddedilir.
//  3. İzin listesi (allow): sadece rolün işine yarayan komutlar. Yasak listesi (deny) her zaman önce gelir.
//  4. git commit / push, GitHub, curl gibi dışarıya giden komutlar HİÇBİR çalışana verilmez:
//     commit'i ofis kendisi atar, GitHub'a yayını patron onaylayınca ofis kodu yapar.
//
// Dürüst not: kod çalıştırma izni (python, node, dotnet) verilen çalışan, çalıştırdığı kodla bilgisayarında
// senin kullanıcı yetkinle her şeyi yapabilir. Bu yüzden planlar önce patron onayına gelir ve
// "kodCalistirma": false ile bu izin tamamen kapatılabilir.

export const BOS_MCP = '{"mcpServers":{}}';

const B = k => `Bash(${k})`;
const OKU = ['Read', 'Glob', 'Grep'];
const YAZ = ['Write', 'Edit'];
const WEB = ['WebSearch', 'WebFetch'];

// Projenin durumuna bakmak için zararsız komutlar.
export const BAKIS = ['git status', 'git status *', 'git diff', 'git diff *', 'git log', 'git log *', 'git ls-files', 'git ls-files *',
  'ls', 'ls *', 'pwd', 'mkdir *'].map(B);

// Kodu derlemek, çalıştırmak ve test etmek.
export const KOD = ['python *', 'python3 *', 'py *', 'pytest', 'pytest *',
  '.venv/Scripts/python *', '.venv/Scripts/pytest *', '.venv/bin/python *', '.venv/bin/pytest *',
  'node *', 'npm test', 'npm test *', 'npm run *', 'npx tsc *', 'npx jest *', 'npx vitest *', 'npx playwright test *', 'npx playwright screenshot *',
  'dotnet build', 'dotnet build *', 'dotnet test', 'dotnet test *', 'dotnet run', 'dotnet run *', 'dotnet new *', 'dotnet sln *', 'dotnet format *',
  'sqlite3 *'].map(B);

// İnternetten paket indirip kurmak. Sadece patron planda "paket kurulumu"nu onayladıysa izinli.
export const PAKET = ['pip install *', 'pip3 install *', 'python -m pip *', 'python3 -m pip *', 'py -m pip *',
  '.venv/Scripts/pip *', '.venv/Scripts/python -m pip *', '.venv/bin/pip *', '.venv/bin/python -m pip *',
  'python -m venv *', 'py -m venv *', 'npm install', 'npm install *', 'npm i *', 'npm ci', 'npm ci *', 'npx playwright install *',
  'dotnet add *', 'dotnet restore', 'dotnet restore *', 'dotnet tool *'].map(B);

// Güvenlik departmanının tarama araçları.
export const TARAMA = ['pip-audit', 'pip-audit *', 'bandit *', 'npm audit', 'npm audit *', 'dotnet list *'].map(B);

// Kimseye verilmeyen komutlar: dışarıya veri gönderme, yayınlama, depo geçmişini değiştirme, toplu silme.
export const YASAK = ['git push', 'git push *', 'git remote *', 'git commit *', 'git reset *', 'git checkout *', 'git config *',
  'git rebase *', 'git clean *', 'git filter-branch *', 'gh *', 'curl *', 'wget *', 'ssh *', 'scp *', 'sftp *', 'ftp *', 'nc *',
  'rm -rf *', 'rm -r *', 'rm -fr *', 'del *', 'rmdir *', 'Remove-Item *', 'powershell *', 'pwsh *', 'cmd *', 'cmd.exe *',
  'Invoke-WebRequest *', 'Invoke-RestMethod *', 'iwr *', 'irm *', 'start *', 'sudo *', 'runas *',
  'npm publish *', 'npm login *', 'dotnet nuget push *', 'twine *', 'docker push *'].map(B);

// Çalışanın araçları. mod: "is" (normal görev), "toplanti" (sadece okur), "yayin" (yayın hazırlığı).
export function araclar(c, { mod = 'is', kod = true, paket = false } = {}) {
  if (mod === 'toplanti') return { tools: [...OKU], allow: [...OKU], deny: [...YASAK] };
  const web = c?.web ? WEB : [];
  const tools = [...OKU, ...YAZ, 'Bash', ...web];
  const allow = [...OKU, ...YAZ, ...web, ...BAKIS];
  if (c?.yetki === 'yayinci' || mod === 'yayin') {
    // Yayın sorumlusu belge yazar; ekran görüntüsü için uygulamayı çalıştırabilir.
    if (kod) allow.push(...['python *', 'py *', 'node *', 'npm run *', 'dotnet run', 'dotnet run *', 'npx playwright screenshot *'].map(B));
  } else {
    if (kod) allow.push(...KOD);
    if (c?.yetki === 'guvenlik') allow.push(...TARAMA);
  }
  if (paket) allow.push(...PAKET);
  // Yasaklar izinlerden önce gelir; paket onayı yoksa kod izni (python *) üzerinden de paket kurulamaz.
  const deny = [...YASAK, ...(paket ? [] : PAKET)];
  return { tools, allow, deny };
}

export function ayarJson({ allow, deny }) {
  return JSON.stringify({ permissions: { allow, deny, defaultMode: 'dontAsk' } });
}

// Genel müdür: araç yok, oturum kaydı yok, sadece JSON cevap.
export function planArgs(sistem, model = 'sonnet') {
  return ['-p', '--output-format', 'json', '--model', model, '--tools', '', '--no-session-persistence',
    '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '--restricted',
    '--strict-mcp-config', '--mcp-config', BOS_MCP, '--system-prompt', sistem];
}

export function ajanArgs(c, sistem, { model = 'sonnet', mod = 'is', kod = true, paket = false } = {}) {
  const a = araclar(c, { mod, kod, paket });
  return ['-p', '--output-format', 'stream-json', '--verbose', '--model', model,
    '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '--restricted', '--no-session-persistence',
    '--tools', a.tools.join(','), '--settings', ayarJson(a),
    '--append-system-prompt', sistem, '--strict-mcp-config', '--mcp-config', BOS_MCP];
}
