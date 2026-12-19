# Deneyap Satranç

Deneyap ekiplerinin tasarladığı özel satranç taşları için küçük bir web sitesi. GitHub Pages'te çalışır, sunucu ya da ücretli servis gerektirmez.

- **Oyun:** Kuş bakışı tahta, yapay zekâya karşı oyun (Kolay, Orta, Zor). Bir taşa dokununca yanda taş kartı açılır: adı, ekibi, puanı, kısa hikâyesi ve nasıl gittiği. **Öğren** anahtarı açıkken gidilebilecek kareler ve hareket açıklaması hep görünür, yapay zekânın hangi taşı oynadığı da kartta anlatılır. Oyuncu adlarının yanında ele geçirilen taşlar ve puan farkı (+3 gibi) görünür.
- **Taş Envanteri:** Her taş için müze vitrini: döndürülebilir 3B model, ad, ekip, puan, hikâye, tasarım gerekçesi, hareket, "Atölyeden" fotoğrafları (tıklayınca büyür) ve taşın altındaki sembol. Doğrudan bağlantı: `#envanter/kale`.

## Hedef (son hâl)

- Ana ekrandaki tahta çok gerçekçi olacak ve 3B olarak etrafında döndürülebilecek.
- Simsiyah bir arka plan üstünde gerçek bir satranç havası verecek.
- Taşlar da aynı gerçekçilikte olacak (ekiplerin STEP modelleri, gerçekçi malzeme ve ışık).
- Şu anki kuş bakışı 2B tahta ilk taslak. Oyun kuralları ve yapay zekâ aynen kalacak, sadece görünüm 3B sahneye taşınacak.

## Taş durumu

| Taş | Model | Hikâye |
| --- | --- | --- |
| Şah | `models/sah.glb` | bekleniyor |
| Vezir | `models/vezir.glb` | bekleniyor |
| Piyon | `models/piyon.glb` | bekleniyor |
| Kale (Hisarcık, Kale Süvarileri) | `models/kale.glb` | hazır, fotoğraflar `assets/kale/` |
| Fil | `models/fil.glb` | bekleniyor |
| At | bekleniyor | bekleniyor |

## Yapı

| Dosya | Görev |
| --- | --- |
| `index.html`, `css/style.css` | Arayüz, menü ve iki sekme |
| `js/engine.js` | Satranç kuralları ve yapay zekâ (minimax + alfa-beta). Bağımlılıksız. |
| `js/motion.js` | Hamle animasyonunun planı: taş hangi karelerden geçerek, ne hızla yürür |
| `js/ai-worker.js` | Yapay zekâyı ayrı iş parçacığında çalıştırır, sayfa donmaz |
| `js/inventory.js` | three.js ile 3B görüntüleyici. Model yoksa yer tutucu taş çizer |
| `data/pieces.json` | Taşların adları, ekipleri, hikâyeleri, model yolları ve özel kuralları |
| `models/` | Taşların `.glb` / `.stl` dosyaları |
| `tools/step2glb.py` | STEP → GLB dönüştürücü |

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
   - `symbol`: takımdaki her taşın altındaki sembol. `{ "src": "assets/at/at-sembol.jpg", "caption": "Sembolün anlamı." }`. Beyaz zemin üstüne siyah çizim olmalı; site renkleri tersine çevirip siyah zeminde fildişi çizgi olarak gösterir.
   - `motto` (isteğe bağlı): ekibin sloganı, örn. Göktürk yazısıyla. `{ "text": "...", "caption": "Takımın sloganı, Göktürk yazısıyla" }`
   - `paint` (isteğe bağlı): `"drips"` yazılırsa 3B modele, mazgallardan aşağı akan bayrak kırmızısı çizilir (resim dosyası gerekmez). Kırmızının miktarı `points` ile artar. Şimdilik kat yükseklikleri Kale modeline göre ayarlı. `texture` varsa `paint` kullanılmaz.
   - Fotoğrafları `assets/<taş-id>/` klasörüne koy. Telefon fotoğraflarını 1400 px uzun kenara küçültmek sayfayı hızlı tutar.
3. İstersen `icon` alanına tahtada görünecek üstten görünüm PNG/SVG yolunu yaz. Boşsa klasik glif kullanılır.
4. İstersen `texture` alanına ekibin gönderdiği taş görselinin yolunu yaz (örn. `"texture": "assets/at-doku.webp"`). Görsel 3B modelin etrafına deri gibi sarılır. Boşsa taş cilalı fildişi / abanoz yüzeyle görünür.
   - Biçim: `.png`, `.jpg` veya `.webp`. Dosyayı `assets/` klasörüne koy.
   - Sarma şekli: görsel taşın dikey ekseni etrafında silindir gibi sarılır. Görselin **soldan sağa** genişliği taşın çevresine (360°), **yukarıdan aşağı** yüksekliği taşın tepesinden tabanına karşılık gelir. Sol ve sağ kenar arkada birleşir, bu yüzden kenarlar birbirine uyumlu olursa dikiş görünmez.
   - Oran taşa göre değişir (görsel = taşın çevresi × boyu): uzun taşlarda (Şah, Vezir) yaklaşık kare (1:1), kısa taşlarda (Piyon, Kale) yaklaşık 2:1 yatay. Genişlik 2048 px'i geçmesin.
   - Envanterdeki **Beyaz / Siyah** seçicisi dokuyu da etkiler: beyazda görsel olduğu gibi, siyahta koyulaşmış görünür.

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
