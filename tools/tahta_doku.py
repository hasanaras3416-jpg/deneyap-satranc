#!/usr/bin/env python3
"""Ekibin tahta görselinden 3B tahtanın üst yüz dokusunu üretir.

Kurulum (bir kere):  pip install opencv-python-headless numpy
Kullanım:
  python tools/tahta_doku.py genel.jpg --sira7 sira7-yakin.jpg --out assets/tahta

Girdi:
- genel.jpg: tahtanın tamamı, BEYAZIN tarafından perspektifle çekilmiş (a1 solda önde).
- --sira7 (isteğe bağlı): 7. sıranın daha net yakın görüntüsü, SİYAHIN tarafından
  (soldan sağa h7 ... a7). Varsa 7. sıra bununla değiştirilir.

Çıktı (--out klasörüne):
- tahta-doku.jpg   2048x2048, üstten bakış: üst kenar 8. sıra (siyah), sol kenar a sütunu.
                   Oymalar (--motif) ve kan lekeleri (--kan) oyunu bastırmasın diye soluklaştırılır.
- tahta-yuzey.jpg  1024x1024, R = kabartma (oymalar çukur), G = pürüzlülük
                   (siyah kareler cilalı, akçaağaç saten, oymalar mat).
- tahta-doku-tam.jpg, tahta-yuzey-tam.jpg: --motif/--kan 1'in altındaysa izlerin tam güçteki
                   hâli de yazılır (pieces.json'da geri dönmek ve semboller.py için).
Denetim için --izgara yol.png verilirse dokunun küçüğü 8x8 ızgarayla oraya yazılır.

Yöntem: tahtanın kenarları maskeyle kabaca bulunur, sonra 7x7 iç kare kesişimi
(açık/koyu kare sınırları) ölçülüp homografi en küçük kareler ile yeniden kurulur.
Konsola her ızgara çizgisinin kare kenarından sapmasını (piksel, kare = 256 px) yazar.
"""
import argparse, os
import cv2
import numpy as np

N = 2048
S = N / 8


def rough_corners(im):
    """Arka plandan ayrılan tahta maskesiyle dört köşenin kaba yeri."""
    f = im.astype(np.float32)
    h, w = f.shape[:2]
    bg_l, bg_r = f[:, 5:25].mean(1), f[:, -25:-5].mean(1)
    t = (np.arange(w) / w)[None, :, None]
    bg = bg_l[:, None, :] * (1 - t) + bg_r[:, None, :] * t
    mask = np.abs(f - bg).max(2) > 18
    rows = np.where(mask[:, w // 2 - 40:w // 2 + 40].mean(1) > 0.9)[0]
    top, bot = rows[0], rows[-1]
    # alt kenar: önde görünen düz renkli kenar şeridini aşağıdan yukarı atla
    band = f[:, w // 2 - 200:w // 2 + 200]
    y = bot - 8
    strip = band[y].mean(0)
    while y > top and np.abs(band[y] - strip).mean() < 22 and band[y].std(0).mean() < 18:
        y -= 1
    bottom = y + 0.5
    top = top - 0.3
    # yan kenarlar: üst yarıdan doğru uydur (alt köşede yan yüz görünebilir)
    ys = np.arange(int(top) + 12, int(top + (bottom - top) * 0.55))
    left = np.array([np.where(mask[y])[0][0] for y in ys])
    right = np.array([np.where(mask[y])[0][-1] for y in ys])
    kl = np.polyfit(ys, left, 1)
    kr = np.polyfit(ys, right, 1)
    return np.float32([[np.polyval(kl, top), top], [np.polyval(kr, top), top],
                       [np.polyval(kr, bottom), bottom], [np.polyval(kl, bottom), bottom]])


def peak(p):
    k = int(p.argmax())
    if k in (0, len(p) - 1):
        return None, 0
    a, b, c = p[k - 1], p[k], p[k + 1]
    return k + 0.5 * (a - c) / (a - 2 * b + c), p[k]


def measure(im, H):
    w = cv2.warpPerspective(im, H, (N, N), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    g = cv2.GaussianBlur(cv2.cvtColor(w, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 1.2)
    gx = np.abs(cv2.Sobel(g, cv2.CV_32F, 1, 0))
    gy = np.abs(cv2.Sobel(g, cv2.CV_32F, 0, 1))
    V, Hh = {}, {}
    for i in range(1, 8):
        for j in range(8):
            k, s = peak(gx[int(j * S + 50):int((j + 1) * S - 50), int(i * S - 30):int(i * S + 31)].mean(0))
            if k is not None and s > 25:
                V[(i, j)] = i * S - 30 + k
            k, s = peak(gy[int(i * S - 30):int(i * S + 31), int(j * S + 50):int((j + 1) * S - 50)].mean(1))
            if k is not None and s > 25:
                Hh[(i, j)] = i * S - 30 + k
    return w, V, Hh


def rectify(im):
    src = rough_corners(im)
    dst = np.float32([[0, 0], [N, 0], [N, N], [0, N]])
    H = cv2.getPerspectiveTransform(src, dst)
    for _ in range(3):
        _, V, Hh = measure(im, H)
        P, Q = [], []
        for i in range(1, 8):
            for j in range(1, 8):
                xs = [V[(i, jj)] for jj in (j - 1, j) if (i, jj) in V]
                ys = [Hh[(j, ii)] for ii in (i - 1, i) if (j, ii) in Hh]
                if xs and ys:
                    P.append([np.mean(xs), np.mean(ys)])
                    Q.append([i * S, j * S])
        Ps = cv2.perspectiveTransform(np.float32(P)[None], np.linalg.inv(H))[0]
        H, _ = cv2.findHomography(Ps, np.float32(Q), 0)
    _, V, Hh = measure(im, H)
    ev = np.array([V[k] - k[0] * S for k in V])
    eh = np.array([Hh[k] - k[0] * S for k in Hh])
    good = np.abs(ev) < 8  # birleşik kareler (ör. 1923 haritası) kenar vermez, dışarıda kalır
    corners = cv2.perspectiveTransform(dst[None], np.linalg.inv(H))[0]
    print('kaba köşeler   :', np.round(src, 1).tolist())
    print('ızgaradan köşe :', np.round(corners, 1).tolist())
    print(f'dikey çizgiler : {good.sum()}/{len(ev)} ölçüm, sapma ort {np.abs(ev[good]).mean():.2f} px, en çok {np.abs(ev[good]).max():.2f} px (kare 256 px)')
    print(f'yatay çizgiler : {len(eh)} ölçüm, sapma ort {np.abs(eh).mean():.2f} px, en çok {np.abs(eh).max():.2f} px')
    flat = cv2.warpPerspective(im, H, (N, N), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)
    return flat


def rank7_closeup(im):
    """Siyahın tarafından çekilmiş 7. sıra şeridini düzleştirir, 180° çevirip 2048x256 verir."""
    g = cv2.GaussianBlur(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 1)
    h, w = g.shape
    gx = np.abs(cv2.Sobel(g, cv2.CV_32F, 1, 0))
    gy = np.abs(cv2.Sobel(g, cv2.CV_32F, 0, 1))
    prof = gx[int(h * 0.1):int(h * 0.3)].mean(0)  # üst kısım: birleşik harita karesi ortada kenar vermez
    xs = []
    for i in range(1, 8):
        e = w * i / 8
        a = int(e - w / 40)
        k, _ = peak(prof[a:int(e + w / 40)])
        xs.append(a + k)
    k, b = np.polyfit(np.arange(1, 8), xs, 1)
    x0, x1 = b, b + 8 * k
    py = gy[:, int(w * 0.05):int(w * 0.95)].mean(1)
    yt, _ = peak(py[:h // 4])
    yb, _ = peak(py[3 * h // 4:])
    y0, y1 = yt, 3 * h // 4 + yb
    print(f'7. sıra yakın  : kare {k:.1f} px, şerit x {x0:.1f}..{x1:.1f}, y {y0:.1f}..{y1:.1f}, kare oranı {(y1 - y0) / k:.3f}')
    # 180° çevirerek yerleştir: (x1,y1) -> (0,0)
    A = cv2.getAffineTransform(np.float32([[x1, y1], [x0, y1], [x1, y0]]), np.float32([[0, 0], [N, 0], [0, S]]))
    return cv2.warpAffine(im, A, (N, int(S)), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)


def red_mask(img):
    b, g, r = [img[..., k].astype(np.float32) for k in range(3)]
    return (r > 90) & (r > g * 1.8) & (r > b * 1.8)


def match_colors(src, ref):
    """Yakın görüntünün renklerini genel görüntünün aynı şeridine eşitler (kanal başına doğrusal).
    Kan lekeleri yakın görüntüde yok; eşitlemeye katılmaz."""
    a = cv2.GaussianBlur(src.astype(np.float32), (0, 0), 4).reshape(-1, 3)
    b = cv2.GaussianBlur(ref.astype(np.float32), (0, 0), 4).reshape(-1, 3)
    keep = ~cv2.dilate(red_mask(ref).astype(np.uint8), np.ones((15, 15), np.uint8)).astype(bool).reshape(-1)
    out = src.astype(np.float32)
    for c in range(3):
        m, n = np.polyfit(a[keep, c], b[keep, c], 1)
        out[..., c] = out[..., c] * m + n
    return np.clip(out, 0, 255)


def keep_splatter(r7, ref):
    """Genel görüntüdeki kan lekelerini (yalnız siyah zeminde) yakın şeride geri koyar."""
    red = cv2.dilate(red_mask(ref).astype(np.uint8) * 255, np.ones((5, 5), np.uint8))
    a = cv2.GaussianBlur(red.astype(np.float32) / 255, (0, 0), 1.5)
    dark = cv2.cvtColor(r7.astype(np.uint8), cv2.COLOR_BGR2GRAY) < 70
    dark = cv2.erode(dark.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(np.float32)
    a = (a * cv2.GaussianBlur(dark, (0, 0), 1.2))[..., None]
    return r7 * (1 - a) + ref.astype(np.float32) * a


def unsharp(img, sigma, amount):
    f = img.astype(np.float32)
    return np.clip(f + amount * (f - cv2.GaussianBlur(f, (0, 0), sigma)), 0, 255)


def light_squares(tex):
    """8x8: kare açık (akçaağaç) mı? Satranç düzeni (a8 açık) karelerin ortanca parlaklığıyla
    doğrulanır; tek tük kare (ör. koyu kareye taşan 1923 haritası) düzeni bozmaz."""
    g = cv2.cvtColor(tex.astype(np.uint8), cv2.COLOR_BGR2GRAY)
    n = g.shape[0] // 8
    med = np.array([[np.median(g[r * n + 16:(r + 1) * n - 16, c * n + 16:(c + 1) * n - 16])
                     for c in range(8)] for r in range(8)])
    even = (np.add.outer(np.arange(8), np.arange(8)) % 2) == 0
    return even if ((med > 110) == even).sum() >= 32 else ~even


def redness(img):
    """0..1: kan kırmızısı mı (kahverengi oyma sayılmaz: onda R/G ~1.4, kanda ~3+)."""
    b, g, r = [img[..., k].astype(np.float32) for k in range(3)]
    return np.clip((r / (np.maximum(g, b) + 10) - 2.0) / 1.5, 0, 1)


def norm_blur(img, w, sigma):
    """Ağırlıklı (maskeli) Gauss bulanıklığı: maskede olmayan pikseller tahmine katılmaz."""
    k = cv2.GaussianBlur(w, (0, 0), sigma, borderType=cv2.BORDER_REFLECT)
    v = cv2.GaussianBlur(img * w[..., None], (0, 0), sigma, borderType=cv2.BORDER_REFLECT)
    return v / np.maximum(k, 1e-4)[..., None], k


def calm(tex, motif, kan):
    """İzleri sakinleştirir: oymalar `motif`, kan lekeleri `kan` oranında kalır
    (1 = ekibin çizimi kadar, 0 = tamamen silinir). Açık karelerde ve koyu karelerdeki
    akçaağaç kakmalarda (at nalı, yıldız, harfler...) zemin her piksel için oymasız
    komşulardan tahmin edilir, böylece damar dokusu bozulmaz; koyu karelerde zemin siyahtır.
    Kakmaların kendisi (akçaağaç dolgu) korunur: koyulaştırınca çamurlu görünüyor ve koyu kareye
    taşan 1923 haritası ikiye bölünüyor."""
    if motif >= 1 and kan >= 1:
        return tex
    f = tex.astype(np.float32)
    out = f.copy()
    n = f.shape[0] // 8
    light = light_squares(f)
    red = cv2.GaussianBlur(redness(f), (0, 0), 1.0)
    keep = motif + (kan - motif) * red  # piksel başına kalan güç
    # akçaağaç rengi: açık ve sarımsı (kanın kenarındaki pembe pikseller sayılmaz), kırıntılar atılır
    maple = ((f[..., 0] > 85) & (f[..., 1] > 120) & (f[..., 2] > 150) & (red < 0.15)).astype(np.uint8)
    k, lab, st, _ = cv2.connectedComponentsWithStats(maple, connectivity=8)
    maple = (st[:, cv2.CC_STAT_AREA] >= 150)[lab] & (lab > 0)
    maple = maple.astype(np.uint8)
    ell = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))

    def inlay(mp):
        """Koyu karedeki kakma bölgesi: akçaağaç, içindeki oyma çizgileri ve kenara değmeyen küçük
        oyma dolguları. Kare kendi içinde ele alınır, komşu açık kareyle köprü kurulmaz."""
        z = cv2.morphologyEx(np.pad(mp, 10), cv2.MORPH_CLOSE, ell)[10:-10, 10:-10]
        k, lab, st, _ = cv2.connectedComponentsWithStats(1 - z, connectivity=4)
        x, y, w, h = st[:, 0], st[:, 1], st[:, 2], st[:, 3]
        inner = (x > 0) & (y > 0) & (x + w < z.shape[1]) & (y + h < z.shape[0])
        fill = inner & (st[:, cv2.CC_STAT_AREA] < 4000)
        fill[0] = False
        return z.astype(bool) | fill[lab]

    for r in range(8):
        for c in range(8):
            sl = np.s_[r * n:(r + 1) * n, c * n:(c + 1) * n]
            sq = f[sl]
            z = np.ones(sq.shape[:2], bool) if light[r, c] else inlay(maple[sl])
            v = sq.max(2)
            blk = (v < 60) & ~z
            black = np.median(sq[blk], 0) if blk.sum() > 500 else np.float32([20, 18, 24])
            base = np.broadcast_to(black, sq.shape).copy()
            mp = maple[sl].astype(bool) & z
            if mp.sum() > 200:
                # akçaağaç zemini: önce ortanca, sonra iki ölçekte maskeli bulanıklık, bir kez arıtılır
                mb = np.broadcast_to(np.median(sq[mp], 0), sq.shape)
                for thr in (28, 16):
                    clean = ((np.linalg.norm(sq - mb, axis=2) < thr) & z).astype(np.float32)
                    b1, w1 = norm_blur(sq, clean, 10)
                    b2, w2 = norm_blur(sq, clean, 40)
                    t = np.clip(w1 / 0.35, 0, 1)[..., None]
                    mb = np.where(w2[..., None] > 1e-3, b1 * t + b2 * (1 - t), mb)
                base[z] = mb[z]
            d = np.linalg.norm(sq - base, axis=2)
            a0, a1 = (10, 26) if light[r, c] else (14, 32)
            w = np.clip((d - a0) / (a1 - a0), 0, 1)
            w = w * w * (3 - 2 * w)
            w = cv2.GaussianBlur(cv2.dilate(w, np.ones((3, 3), np.uint8)), (0, 0), 0.8)
            out[sl] = sq + (w * (1 - keep[sl]))[..., None] * (base - sq)
    return np.clip(out, 0, 255)


def surface(tex, motif=1.0, kan=1.0):
    """R: kabartma (1 = yüzey, 0 = oyma çukuru), G: pürüzlülük.
    `tex` tam güçteki doku; oyma derinliği ve pürüzlülük farkları calm() ile aynı oranda azalır."""
    small = cv2.resize(tex, (1024, 1024), interpolation=cv2.INTER_AREA)
    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV).astype(np.float32)
    b, g, r = [small[..., k].astype(np.float32) for k in range(3)]
    v = hsv[..., 2]
    hue, sat = hsv[..., 0], hsv[..., 1]
    black = v < 35
    red = red_mask(small) | ((hue < 6) | (hue > 170)) & (sat > 120)
    maple = (v > 150) & ~red
    # kahverengi lazer oyması: sıcak kahve tonu, akçaağaçtan koyu; siyah karenin kenar yumuşatması sayılmaz
    near_black = cv2.dilate(black.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    carve = ~black & ~red & ~maple & (hue >= 6) & (hue <= 30) & (sat > 50) & ~near_black
    # oyma derinliği: akçaağaçtan ne kadar koyuysa o kadar derin
    depth = np.clip((170 - v) / 100, 0, 1) * carve
    bump = 1 - cv2.GaussianBlur(depth, (0, 0), 0.8) * 0.9 * motif
    rough = np.full(v.shape, 0.58, np.float32)
    rough[black] = 0.26
    rough[red] = 0.32
    rough[carve] = 0.78
    # sakin dokuda izlerin parlaklık farkı da karenin zeminine doğru çekilir
    # (koyu karelerdeki akçaağaç kakmalar ve çevresi akçaağaç sayılır; kakmanın kendisi değişmez)
    zemin = np.kron(np.where(light_squares(small), 0.58, 0.26), np.ones((128, 128))).astype(np.float32)
    zemin[cv2.dilate(maple.astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool)] = 0.58
    keep = np.where(red, kan, np.where(maple, 1.0, motif)).astype(np.float32)
    rough = zemin + keep * (rough - zemin)
    rough = cv2.GaussianBlur(rough, (0, 0), 0.7)
    out = np.dstack([np.zeros_like(bump), rough, bump])  # BGR
    return (out * 255).round().astype(np.uint8)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('genel')
    ap.add_argument('--sira7')
    ap.add_argument('--out', default='assets/tahta')
    ap.add_argument('--kalite', type=int, default=86)
    ap.add_argument('--izgara', help='ızgaralı önizleme PNG yolu (denetim için)')
    ap.add_argument('--motif', type=float, default=0.42,
                    help='kahverengi oymaların kalan gücü (1 = ekibin çizimi kadar, 0 = yok); kakmaların akçaağaç dolgusu korunur')
    ap.add_argument('--kan', type=float, default=0.38,
                    help='kan lekelerinin kalan gücü (1 = ekibin çizimi kadar, 0 = yok)')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    flat = unsharp(rectify(cv2.imread(a.genel)), 2.2, 0.55)
    if a.sira7:
        r7 = rank7_closeup(cv2.imread(a.sira7))
        ref = flat[int(S):int(2 * S)]
        r7 = keep_splatter(unsharp(match_colors(r7, ref), 1.0, 0.25), ref)
        # dikiş: kare sınırında 6 px yumuşak geçiş
        wgt = np.ones((int(S), 1, 1), np.float32)
        ramp = np.linspace(0, 1, 7)[1:-1]
        wgt[:5, 0, 0] = ramp
        wgt[-5:, 0, 0] = ramp[::-1]
        band = flat[int(S):int(2 * S)]
        flat[int(S):int(2 * S)] = r7 * wgt + band * (1 - wgt)
    full = flat.round().astype(np.uint8)
    tex = calm(full, a.motif, a.kan).round().astype(np.uint8)
    jq = [cv2.IMWRITE_JPEG_QUALITY, a.kalite, cv2.IMWRITE_JPEG_OPTIMIZE, 1, cv2.IMWRITE_JPEG_PROGRESSIVE, 1]
    sq = [cv2.IMWRITE_JPEG_QUALITY, 90, cv2.IMWRITE_JPEG_OPTIMIZE, 1]
    files = ['tahta-doku.jpg', 'tahta-yuzey.jpg']
    cv2.imwrite(os.path.join(a.out, 'tahta-doku.jpg'), tex, jq)
    cv2.imwrite(os.path.join(a.out, 'tahta-yuzey.jpg'), surface(full, a.motif, a.kan), sq)
    if a.motif < 1 or a.kan < 1:
        # tam güçteki hâli de yanında dursun: pieces.json'da adı değiştirilerek geri dönülür,
        # tools/semboller.py da sembolleri bundan çıkarır
        cv2.imwrite(os.path.join(a.out, 'tahta-doku-tam.jpg'), full, jq)
        cv2.imwrite(os.path.join(a.out, 'tahta-yuzey-tam.jpg'), surface(full), sq)
        files += ['tahta-doku-tam.jpg', 'tahta-yuzey-tam.jpg']
    if a.izgara:
        prev = cv2.resize(tex, (1024, 1024), interpolation=cv2.INTER_AREA)
        for k in range(9):
            p = min(k * 128, 1023)
            cv2.line(prev, (p, 0), (p, 1023), (80, 255, 80), 1)
            cv2.line(prev, (0, p), (1023, p), (80, 255, 80), 1)
        cv2.imwrite(a.izgara, prev)
    print(f'izlerin gücü   : oyma {a.motif:.2f}, kan {a.kan:.2f}')
    for f in files:
        print(f, os.path.getsize(os.path.join(a.out, f)) // 1024, 'KB')


if __name__ == '__main__':
    main()
