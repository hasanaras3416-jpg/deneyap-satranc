# Deneyap Satranç

Deneyap ekiplerinin tasarladığı özel satranç taşları için küçük bir web sitesi. GitHub Pages'te çalışır, sunucu ya da ücretli servis gerektirmez.

- **Oyun:** Simsiyah zeminde, stüdyo ışığında ekibin tasarladığı 3B tahta (akçaağaç karelerde lazer oymaları, siyah karelerde kan lekeleri; tahtada koordinat olmadığı için a–h / 1–8 tahtanın çevresinde zemine silik yazılır). Fareyle ya da parmakla tahtanın etrafında dönülür, kaydırarak/iki parmakla yakınlaşılır, **Açıyı sıfırla** düğmesi kamerayı siyahın arkasına geri getirir. Sen hep **siyah** taraftasın ve ekiplerin tasarladığı taşlarla oynarsın; **beyaz** taraf klasik Staunton takımıdır ve onu yapay zekâ yönetir (Kolay, Orta, Zor). Oyunun ilk hamlesini her zaman yapay zekâ yapar. Taşa dokununca seçilir (hafifçe kalkar), gidebileceği kareler işaretlenir, gideceği kareye dokununca taş kare kare yürür (at her karede havalanır, alınan taş tahtaya gömülerek kaybolur, rokta önce şah sonra kale yürür). Yanda taş kartı (ad, ekip, puan, kısa hikâye, nasıl gider), **Öğren** anahtarı, puan dengesi, hamle listesi, **Geri al** (son hamleni ve yapay zekânın cevabını birlikte geri alır) ve **Yeni oyun** var.
  - Tarayıcı WebGL açamazsa site kendiliğinden eski kuş bakışı 2B tahtaya geçer; oyun aynı çalışır.
- **Taş envanteri:** Ekiplerin siyah taşları için müze vitrini: döndürülebilir 3B model (boyasıyla), ad, ekip, puan, hikâye, tasarım gerekçesi, hareket, "Atölyeden" fotoğrafları (tıklayınca büyür) ve taşın altındaki sembol; sembol 3B taşın arkasındaki dairede soluk bir arka plan olarak da durur. Doğrudan bağlantı: `#envanter/kale`.

## Taş durumu

| Taş | Model | Hikâye |
| --- | --- | --- |
| Şah | `models/sah.glb` (hilal tepelik, kan izleri) | hazır, ekip adı bekleniyor; fotoğraflar `assets/sah/` |
| Vezir | `models/vezir.glb` (yıldız tepelik, kan izleri) | hazır, ekip adı bekleniyor; fotoğraflar `assets/sah/`, `assets/vezir/` |
| Kale (Hisarcık, Kale Süvarileri) | `models/kale.glb` | hazır, fotoğraflar `assets/kale/` |
| Fil | `models/fil.glb` (çapraz kılıçlar) | bekleniyor |
| Piyon | `models/piyon.glb` | bekleniyor |
| At | bekleniyor (o zamana kadar siyah tarafta klasik at abanoz renginde) | bekleniyor |
| Tahta | `assets/tahta/tahta-doku.jpg` + `tahta-yuzey.jpg` (ekibin çizimi, üstten düzleştirildi) | hazır (ekibin çizimi); 3B dosyası gelmedi, ince levha olarak çiziliyor |

## Yapı

| Dosya | Görev |
| --- | --- |
| `index.html`, `css/style.css` | Arayüz, menü ve iki sekme |
| `js/app.js` | Oyunun yönetimi: sıra, taş kartı, puan dengesi, geri al, yapay zekâ |
| `js/board3d.js` | 3B oyun tahtası (three.js): sahne, ışık, tahta, taşlar, dokunma, kare kare hareket |
| `js/board2d.js` | WebGL yoksa kullanılan 2B yedek tahta |
| `js/board-math.js` | Kare ↔ 3B koordinat, taş boy oranları, adım eğrileri (saf hesap) |
| `js/staunton.js` | Beyaz taraftaki klasik Staunton taşlarını kodla kurar |
| `js/paint.js` | Malzemeler, ekip modellerini yükleme, boya dokuları (damla, kan izi, tepelik) |
| `js/turns.js` | Sıra kuralları: oyuncu siyah, geri al kaç hamle |
| `js/engine.js` | Satranç kuralları ve yapay zekâ (minimax + alfa-beta). Bağımlılıksız. |
| `js/motion.js` | Hamle animasyonunun planı: taş hangi karelerden geçerek, ne hızla yürür |
| `js/ai-worker.js` | Yapay zekâyı ayrı iş parçacığında çalıştırır, sayfa donmaz |
| `js/inventory.js` | Envanterin 3B görüntüleyicisi. Model yoksa klasik taşı gösterir |
| `data/pieces.json` | Taşların adları, ekipleri, hikâyeleri, model yolları ve özel kuralları |
| `models/` | Taşların `.glb` / `.stl` dosyaları |
| `tools/step2glb.py` | STEP → GLB dönüştürücü |
| `tools/tahta_doku.py` | Ekibin tahta görselinden üstten bakış dokusu üretir |
| `assets/tahta/` | Tahtanın üst yüz dokusu ve oyma/cila yüzey dokusu |
| `tools/semboller.py` | Tahtadaki taş sembollerini şeffaf SVG çizimlere çevirir |
| `assets/semboller/` | Her taşın sembolü (şeffaf SVG, siyah dolgu; renk CSS'ten gelir) |

## Yerelde çalıştırma

```bash
python -m http.server 8000
```

Sonra tarayıcıda `http://localhost:8000` aç. (Dosyayı çift tıklayarak açmak çalışmaz, çünkü tarayıcı modülleri yerel dosyadan yüklemez.)

## Yeni taş ekleme

1. STEP'i GLB'ye çevir: `pip install cadquery trimesh` ve `python tools/step2glb.py at.step models/at.glb`
2. `data/pieces.json` içinde taşın kaydını doldur: `name`, `team`, `story`, `why`, `moves`, `model`. Uzun metinde paragraf ayırmak için araya boş satır (`\n\n`) koy.
   - `points`: taşın puanı (vezir 9, kale 5, fil 3, at 3, piyon 1). Şahta yazılmaz, sitede "∞ paha biçilmez" görünür. Puan dengesi göstergesi de bu değerleri kullanır.
   - `short`: oyun ekranındaki taş kartında görünen tek cümlelik hikâye. Boşsa kartta hikâye satırı çıkmaz.
   - `photos`: atölye fotoğrafları, envanterde "Atölyeden" şeridinde görünür. Boşsa şerit gizlenir.
     `"photos": [{ "src": "assets/at/at-final.jpg", "caption": "Bitmiş at." }]`
   - `symbol`: tahtada taşın altındaki karede duran sembol. `{ "src": "assets/semboller/at.svg", "caption": "Sembolün anlamı." }`
     - Sergide "Taşın altındaki sembol" bölümünde büyütülerek görünür; envanterde de 3B taşın arkasındaki dairede soluk bir arka plan olur (taş değişince yavaşça belirir, hareket azaltma ayarı açıksa geçişsiz). Sembolü olmayan taşta arkada Haliç zinciri halkası görünür.
     - En iyisi şeffaf zeminde siyah çizim: `.svg` ya da şeffaf `.png`, `assets/semboller/` klasörüne. Renk dosyada değil sitede verilir (fildişi), dolu şekiller (hilal, yıldız) ince çizgili armalardan daha soluk gösterilir ki hepsi aynı ağırlıkta dursun.
     - Sembol beyaz zemin üstüne siyah çizim bir fotoğrafsa (`.jpg`) sergide renkleri ters çevrilerek gösterilir; arka plan için şeffaf hâlini `backdrop` alanına yaz. Kale böyle: `{ "src": "assets/kale/kale-sembol.jpg", "backdrop": "assets/semboller/kale.svg", "caption": "..." }`.
   - `motto` (isteğe bağlı): ekibin sloganı, örn. Göktürk yazısıyla. `{ "text": "...", "caption": "Takımın sloganı, Göktürk yazısıyla" }`
   - `paint` (isteğe bağlı): 3B modele kodla boya çizer, resim dosyası gerekmez. `texture` varsa `paint` kullanılmaz.
     - `"drips"`: mazgallardan aşağı akan bayrak kırmızısı (Kale). Kırmızının miktarı `points` ile artar. Kat yükseklikleri Kale modeline göre ayarlı.
     - `"streaks"`: gövdenin üst kenarından aşağı inen, kırmızı kalemle çizilmiş gibi kan izleri; üst kenarda ve tabanda kırmızı halka (Şah, Vezir).
   - `topper` (isteğe bağlı): tepeliği açık renk (fildişi) yapar. `{ "height": 88.75 }`: modelin bu yüksekliğinin (model biriminde, genelde mm, Fusion'daki ölçü) üstü açık renk olur. Şah'ta 88,75, Vezir'de 98,0 (gövdenin bittiği yer).
   - `rotationY` (isteğe bağlı): taş tahtada kaç derece dönük dursun. Şah'ta 90: hilal oyuncuya bakar, Vezir'in yıldızıyla yan yana ay yıldız görünür.
   - Taşın boyu kendiliğinden ayarlanır: model ölçülür ve gerçek bir takımdaki oranlara göre ölçeklenir (şah 1, vezir 0,92, fil 0,8, at 0,72, kale 0,68, piyon 0,58).
   - Fotoğrafları `assets/<taş-id>/` klasörüne koy. Telefon fotoğraflarını 1400 px uzun kenara küçültmek sayfayı hızlı tutar.
3. İstersen `icon` alanına küçük simge (kart, puan dengesi, 2B yedek tahta) için PNG/SVG yolunu yaz. Boşsa klasik glif kullanılır.
4. İstersen `texture` alanına ekibin gönderdiği taş görselinin yolunu yaz (örn. `"texture": "assets/at-doku.webp"`). Görsel 3B modelin etrafına deri gibi sarılır. Boşsa taş cilalı fildişi / abanoz yüzeyle görünür.
   - Biçim: `.png`, `.jpg` veya `.webp`. Dosyayı `assets/` klasörüne koy.
   - Sarma şekli: görsel taşın dikey ekseni etrafında silindir gibi sarılır. Görselin **soldan sağa** genişliği taşın çevresine (360°), **yukarıdan aşağı** yüksekliği taşın tepesinden tabanına karşılık gelir. Sol ve sağ kenar arkada birleşir, bu yüzden kenarlar birbirine uyumlu olursa dikiş görünmez.
   - Oran taşa göre değişir (görsel = taşın çevresi × boyu): uzun taşlarda (Şah, Vezir) yaklaşık kare (1:1), kısa taşlarda (Piyon, Kale) yaklaşık 2:1 yatay. Genişlik 2048 px'i geçmesin.
   - Taşlar siyah tarafta olduğu için görsel biraz koyulaşmış görünür.

## Ekibin tahtası

Ekip tahtayı 3B dosya olarak değil, görsel olarak gönderdi. Site bu görseli üstten bakışa düzleştirip ince bir levhanın (kare 50 mm ise ~8 mm, açık renk ahşap kenar, çerçevesiz) üst yüzüne serer:

```json
"board3d": { "texture": "assets/tahta/tahta-doku.jpg", "bump": "assets/tahta/tahta-yuzey.jpg", "model": "", ... }
```

- `texture`: 2048×2048 üstten bakış. Üst kenar 8. sıra (siyahın tarafı), sol kenar a sütunu, sol alt köşe a1. d8'de yıldız, e8'de hilal: siyah Vezir ve Şah tam üstlerinde durur. Oyunda taşlar ve işaretler öne çıksın diye kahverengi oymalar ve kan lekeleri soluklaştırıldı (aşağıdaki `--motif` / `--kan`).
- `bump` (isteğe bağlı): R kanalı oymaların derinliği (lazer oymaları hafif çukur), G kanalı pürüzlülük (siyah kareler cilalı, akçaağaç saten, oymalar mat).
- Doku yüklenemezse kodla çizilen ceviz tahta kullanılır.

Ekip yeni bir görsel gönderirse dokuyu yeniden üret (`pip install opencv-python-headless numpy`):

```
python tools/tahta_doku.py tahta-genel.jpg --sira7 tahta-7-sira-yakin.jpg --out assets/tahta --izgara /tmp/izgara.png
```

- İlk görsel tahtanın tamamı, **beyazın tarafından** perspektifle (a1 solda önde). Araç kenarları bulur, sonra 49 iç kare köşesini ölçüp görüntüyü düzleştirir ve her ızgara çizgisinin sapmasını yazar (kare 256 px; 2 px altı iyi).
- `--sira7` isteğe bağlı: 7. sıranın siyahın tarafından çekilmiş net yakın görüntüsü. Varsa o sıra bununla değiştirilir (renkleri eşitlenir, kan lekeleri genel görselden korunur).
- `--izgara` ile çıkan önizlemede yeşil çizgiler kare sınırlarına oturmalı.
- `--motif 0.42` (varsayılan): açık karelerdeki ve kakmalardaki kahverengi oymaların ne kadar kalacağı (1 = ekibin çizimi kadar, 0 = hiç). Oyma, her pikselde çevresindeki oymasız akçaağaçtan tahmin edilen zemine doğru çekilir; ahşap damarı bozulmaz. Koyu karelerdeki akçaağaç kakmaların (at nalı, yıldız, harfler, 1923 haritası) dolgusu korunur, yalnız içlerindeki çizgiler solar.
- `--kan 0.38` (varsayılan): koyu karelerdeki kırmızı lekelerin ne kadar kalacağı; siyaha doğru koyulaşır, hafif bir kırmızı kalır.
- Oymaların kabartması ve pürüzlülük farkı da (`tahta-yuzey.jpg`) aynı oranda azalır.
- İzler 1'in altındaysa tam güçteki hâl de yazılır: `tahta-doku-tam.jpg` ve `tahta-yuzey-tam.jpg`. Eski görünüme dönmek için `data/pieces.json` → `board3d` içinde `texture` ve `bump` adlarının sonuna `-tam` eklemek yeter. `--motif 1 --kan 1` ile üretilen doku da eskisinin aynısıdır.

### Taş sembolleri

Ekip her siyah taşın altındaki kareye o taşı simgeleyen bir sembol oydu. `assets/semboller/` içindeki çizimler tahta görselinden çıkarıldı:

| Taş | Kare | Sembol |
| --- | --- | --- |
| Şah | e8 | hilal |
| Vezir | d8 | yıldız |
| Kale | a8, h8 | arma (ekibin net çiziminden, `kale-sembol.jpg`) |
| Fil | c8 | kılıçlı figür (f8'deki dolgulu figür çok bulanık olduğu için alınmadı) |
| At | g8 (b8 de at nalı) | at nalı |
| Piyon | 7. sıra | yıllarla işaretli haritalardan ortadaki büyük "1923" Türkiye haritası |

8. sıra siyah oyuncuya dönük çizildiği için semboller 180° çevrilir. Tahta görseli değişirse yeniden üret:

```
python tools/semboller.py --doku assets/tahta/tahta-doku-tam.jpg --sira7 tahta-7-sira-yakin.jpg --kale assets/kale/kale-sembol.jpg --out assets/semboller
```

Hilal iki çembere, yıldız 10 köşeli çokgene oturtulur; diğerleri kenarları yumuşatılarak çizilir. Dokuda 8. sıra düşük çözünürlüklü olduğu için at nalı ve Fil'in figürü gravür gibi pürüzlü kalır; ekip sembolün net çizimini gönderirse `src` alanına o yazılır.

## Ekibin tahta modelini takma

Ekip ileride tahtanın 3B dosyasını gönderirse:

1. STEP'i GLB'ye çevir: `python tools/step2glb.py tahta.step models/tahta.glb` ve dosyayı `models/` klasörüne koy.
2. `data/pieces.json` içindeki `board3d` bölümünü doldur:

```json
"board3d": { "model": "models/tahta.glb", "squareSize": 50, "origin": [0, 12, 0], "rotationY": 0 }
```

- `squareSize`: bir karenin kenarı, model biriminde (mm). Site modeli bununla ölçekler.
- `origin`: oyun yüzeyinin **ortasının** model içindeki koordinatı `[x, y, z]` (y = karelerin üst yüzeyi). Bu nokta sahnenin merkezine oturur.
- `rotationY`: gerekirse derece cinsinden döndürme. Doğru yön: dosyalar (a→h) +X yönünde, sıralar (1→8) −Z yönünde artar; a1 köşesi −X, +Z tarafında.
- Modelde malzeme yoksa (STEP'ten gelen) cilalı ceviz yüzey verilir; GLB kendi malzemeleriyle gelirse onlar kullanılır.
- `model` doluysa `texture`'ın yerine geçer. Boş ya da dosya yüklenemezse doku (o da yoksa kodla çizilen tahta) kalır. Kareler, ipucu işaretleri ve dokunma alanı her durumda sitenin kendi ızgarasına göre çalışır, bu yüzden `squareSize` ve `origin` doğru olmalı.

## Özel hareket kuralları

Taş sadece görünüşte farklıysa hiçbir şey yapmana gerek yok. Yeni bir hareket kuralı varsa `customRules` içine harf ile tanımla. Vektörler beyaz açısındandır (x: sağ, y: ileri):

```json
"customRules": {
  "n": { "value": 330, "leap": [[1,2],[2,1],[2,-1],[1,-2],[-1,-2],[-2,-1],[-2,1],[-1,2],[0,1]] }
}
```

- `leap`: tek seferde atlanan kareler (at gibi, arada taş olsa da gider)
- `slide`: o yönde engel çıkana kadar kayma (kale, fil gibi)
- `value`: yapay zekânın taşa verdiği değer (piyon = 100)

## GitHub Pages'i açma

1. Repo **Settings → General → Danger Zone → Change visibility → Public** (ücretsiz hesapta Pages için gerekli).
2. **Settings → Pages → Source: Deploy from a branch → main / (root) → Save.**
3. Birkaç dakika sonra site `https://<kullanıcı-adı>.github.io/deneyap-satranc/` adresinde açılır.
