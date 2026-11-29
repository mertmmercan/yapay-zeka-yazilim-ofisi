# Yazılım Ofisi

Kendi bilgisayarında çalışan, 3D ofis görünümlü bir yapay zeka yazılım ekibi. İş emrini sen yazarsın, **Genel Müdür** işi departmanlara dağıtır, **son onay her zaman sendedir**.

İş akışı fikri [kendi-ofisini-kur](https://github.com/yapayzekaofisi/kendi-ofisini-kur) projesinden (MIT) alındı; 3D plaza ofisi bu projeye özeldir.

## Ekran görüntüleri

![3D ofis ve onay bekleyen işler](docs/ekran-goruntuleri/ofis.png)

*Departmanlar ayrı odalarda çalışır. Çalışan kişi masasında hareketlenir. Genel müdürün planı ve "GitHub'a yayınlansın mı?" sorusu sağdaki onay kartlarında seni bekler.*

| Yeni iş emri (dosya ekleriyle) | Projeler ve görevler |
|---|---|
| ![Yeni iş emri formu](docs/ekran-goruntuleri/is-emri.png) | ![Projelere göre gruplu görevler](docs/ekran-goruntuleri/projeler.png) |

## Ekip

| Departman | Çalışanlar |
|---|---|
| Yönetim | Genel Müdür (planlar, dağıtır, toplantıyı özetler; kod yazmaz) |
| Yazılım Departmanı | **Yazılım Lideri**, Python Mühendisi, .NET Mühendisi, Full-Stack Mühendisi |
| Test Departmanı | **Test Lideri**, Test Mühendisi 1 (uçtan uca), Test Mühendisi 2 (API / entegrasyon) |
| Siber Güvenlik Departmanı | **Güvenlik Lideri**, Uygulama Güvenliği Uzmanı |
| Yayın Masası | GitHub Yayın Sorumlusu |

Kalın yazılanlar takım lideridir. Ekip `ofis.ayar.json` dosyasından değiştirilir. Çalışan ekleyip çıkarabilir, adlarını ve modellerini değiştirebilirsin. Her çalışanın iş tanımı `calisanlar/<id>/CLAUDE.md` dosyasındadır ve zenginleştirilebilir.

## Akış

```
Sen: iş emri  ──►  Genel Müdür planlar  ──►  ✋ SENİN ONAYIN  ──►  Yazılım → Test → Güvenlik (her adım yerel commit)
                                                                        │
              test/güvenlik bulguları  ◄────────────────────────────────┘
                       │
                       ▼
           Düzeltme işi (Yazılım düzeltir, bulan ekip doğrular)  ──►  ✋ SENİN ONAYIN  ──►  ...

Liderler toplantısı: 3 takım lideri 2 tur konuşur → Genel Müdür özetler → öneriler yeni iş olur → ✋ SENİN ONAYIN
İş bitti, bekleyen düzeltme yok  ──►  ✋ "GitHub'a yayınlansın mı?" (Evet / Hayır / Bu proje için bir daha sorma)
GitHub yayını: Yayın Sorumlusu README/kurulum hazırlar → ofis gizli bilgi taraması yapar → ✋ SENİN ONAYIN → GitHub
```

- **Hiçbir proje kendiliğinden yayınlanmaz.** Bir projedeki iş bittiğinde ofis sana sorar. "Evet" dersen sadece yayın hazırlığı başlar, GitHub'a gönderim için ayrıca onay verirsin. "Bir daha sorma" dediğin projede soru kapanır. Proje kartından tekrar açabilir ya da "GitHub'a hazırla" düğmesiyle istediğin zaman yayınlayabilirsin.

- **Plan onayı:** Genel müdürün planı (kim, ne yapacak, paket kurulacak mı) önce sana gelir. *Onayla*, *Revize iste* (genel müdür notuna göre yeniden planlar) ya da *Reddet* seçebilirsin.
- **Paket kurulumu** (pip/npm/NuGet) ayrıca işaretlenir. Kutunun işaretini kaldırırsan paket kurulmadan çalışılır.
- **Doğrudan görev:** "Kim yapsın" listesinden bir çalışan seçersen görev plansız ve doğrudan ona gider. Bunu sen verdiğin için ayrıca onay istenmez.
- **Dosya ekleri:** İş emrine resim, PDF, Word, Excel, PowerPoint, metin ya da kod dosyası ekleyebilirsin (düğmeyle, sürükle-bırakla ya da `Win+Shift+S` ile aldığın ekran görüntüsünü `Ctrl+V` ile yapıştırarak). En çok 10 dosya ekleyebilirsin, her biri en çok 25 MB olabilir. Ekler projenin `.ofis-ekler/` klasörüne konur. Bu klasör `.gitignore`'dadır, yani ekler **asla GitHub'a gitmez**. Word, Excel ve PowerPoint dosyalarının metni çıkarılıp çalışanlara verilir.
- **Reddi geri al:** Yanlışlıkla reddettiğin bir iş, plan ya da yayın sorusu, görevin altındaki "Reddi geri al" düğmesiyle aynı haliyle tekrar onayına gelir. Kendiliğinden çalışmaz.
- **Döngü koruması:** Bir düzeltme işinden sonra aynı bulgular yine açık kalırsa ofis yeni düzeltme işi açmaz. Bulguları görevde gösterir ve kararı sana bırakır.
- **Test ekibi tarayıcıda görür:** Test ve yayın çalışanları web arayüzlerinin ekran görüntüsünü bilgisayardaki Edge/Chrome ile görünmez bir pencerede alıp kontrol eder (`araclar/ekran-goruntusu.mjs`). Bu araç senin tarayıcı profiline dokunmaz. Görüntüler `.ekran/` klasörüne yazılır ve GitHub'a gitmez.
- **Projeler** `projeler/<proje>/` altındadır. Her biri kendi git deposudur ve her adım ayrı bir commit olarak kaydedilir. Bir değişikliği geri almak istersen `git log` ile commit'i bulup `git revert` yapabilirsin.
- **Raporlar** `raporlar/<proje>/gorev-<no>/` altındadır, panelde "Rapor" bağlantısıyla açılır.

## Güvenlik: kim neyi yapamaz?

- **Hiçbir yapay zeka çalışanı** `git push`, `git commit`, `gh`, `curl`, `ssh` gibi komutları çalıştıramaz. Yayın da yapamaz. Bunlar yasak listesindedir ve izin listesinde olmayan her şey sorulmadan reddedilir.
- Dosya araçları **sadece proje klasöründe** çalışır (`--restricted`).
- Toplantıda liderler **sadece okur**.
- Ortamdaki API anahtarları agent'lara geçmez. Ofis Claude aboneliğinle çalışır, ücretli API kullanmaz.
- Projelere otomatik olarak `.gitignore` (`.env`, anahtar dosyaları, veritabanları) ve `.env.example` eklenir. `.gitignore` bozulursa ofis onu geri koyar. `.env` dosyaları asla commit'lenmez.
- **GitHub'a yayın:** geçmişi olmayan tek bir temiz commit hazırlanır ve içindeki her dosya taranır: API anahtarı, token, şifre, bağlantı dizesi, özel anahtar, `.env`, `.db` gibi dosyalar. Bir sorun bulunursa yayın **engellenir** ve Güvenlik departmanına düzeltme işi açılır (yine onayına gelir). Temizse, gidecek dosya listesini ve README'yi görüp onaylarsın. Gönderilen commit tam olarak onayladığın commit'tir.

> **Dürüst not:** Yazılım ve test çalışanları kodu çalıştırıp test edebilir (`python`, `pytest`, `dotnet`, `node`, `npm test`). Çalışan kod bilgisayarında senin kullanıcı yetkinle çalışır. Bu yüzden planlar önce onayına gelir. İstersen `ofis.ayar.json` içinde `"kodCalistirma": false` yaparak kod çalıştırmayı tamamen kapatabilirsin.

## Kurulum

Gerekenler:

- [Node.js](https://nodejs.org) 20 ya da üstü. Ek paket kurulmaz, `npm install` gerekmez.
- Claude Code, kendi Claude hesabınla giriş yapılmış olarak:
  ```powershell
  npm install -g @anthropic-ai/claude-code
  claude   # ilk açılışta tarayıcıdan kendi hesabınla giriş yap, sonra çık
  ```
  Ofis her kullanıcının kendi Claude aboneliğiyle çalışır. Depoda hiçbir anahtar ya da hesap bilgisi yoktur; ortamdaki API anahtarları da çalışanlara geçmez.
- İsteğe bağlı: GitHub'a yayın için GitHub CLI (aşağıda).

## Çalıştırma

```powershell
git clone <bu deponun adresi> yazilim-ofisi
cd yazilim-ofisi
npm start
```

İlk açılışta `calisanlar/` altındaki iş tanımları, `projeler/`, `raporlar/` ve `veri/` klasörleri senin bilgisayarında oluşturulur. Bu klasörler `.gitignore`'dadır; projelerin, görevlerin ve eklerin depoya hiç girmez.

Tarayıcıda **http://127.0.0.1:4800** adresini aç. Ofisi kapatmak için terminalde `Ctrl+C`. Testleri çalıştırmak için `npm test` yazabilirsin.

### GitHub'a yayın için bir kerelik kurulum

```powershell
winget install GitHub.cli
gh auth login
```

Sonra ofisi yeniden başlat. Panelde "GitHub: <kullanıcı> olarak bağlı" yazar. Depolar varsayılan olarak **gizli (private)** açılır. Herkese açık yayın için onay ekranında ayrıca seçmen ve teyit etmen gerekir.

## Ayarlar (ofis.ayar.json)

| Alan | Ne işe yarar |
|---|---|
| `model` / `genelMudurModel` | Çalışanların ve genel müdürün modeli (`sonnet`, `opus`, `haiku`). Çalışan bazında `"model"` da verilebilir. |
| `kodCalistirma` | `false` olursa hiçbir çalışan kod çalıştıramaz. |
| `github.gorunurluk` | Yeni depoların varsayılanı: `private` ya da `public`. |
| `departmanlar` | Departman listesi. Her departman 3D ofiste ayrı bir odadır. |
| `calisanlar[].yetki` | `gelistirici`, `testci`, `guvenlik`, `yayinci`: çalışanın hangi araçları kullanabileceğini belirler. |
| `calisanlar[].lider` | Takım lideri. Her departmanda en çok bir tane olabilir. |
| `calisanlar[].web` | İnternette arama ve sayfa okuma izni (varsayılan olarak sadece Güvenlik Lideri'nde açık, CVE araştırması için). |

Görevler sırayla, tek tek çalışır ve her biri Claude aboneliğinin limitinden kullanır.
