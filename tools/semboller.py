#!/usr/bin/env python3
"""Ekibin tahta çiziminden her taşın sembolünü şeffaf çizgi çizimine (SVG) çevirir.

Kurulum (bir kere):  pip install opencv-python-headless numpy
Kullanım (depo kökünden):
  python tools/semboller.py --doku assets/tahta/tahta-doku-tam.jpg \
      --sira7 sira7-yakin.jpg --kale assets/kale/kale-sembol.jpg --out assets/semboller

Tahtada her siyah taşın altındaki karede o taşı simgeleyen bir oyma var (8. sıra):
  a8/h8 madalyon (Kale), b8/g8 at nalı (At), c8 kılıçlı figür (Fil),
  d8 yıldız (Vezir), e8 hilal (Şah). f8'deki dolgulu figür dokuda çok bulanık
  olduğu için alınmadı; Fil'in sembolü c8'deki çizgi figürdür.
Piyonların sırası (7. sıra) haritalarla dolu; ortadaki büyük "1923" haritası
Piyon'un sembolü olarak alınır (--sira7: siyahın tarafından çekilmiş net yakın görüntü).

Yöntem:
- Kahverengi oyma = koyu ve sıcak renkli pikseller. Siyah karelerde semboller açık
  renkli bir "etiket" üstünde durduğu için yalnız etiketin içi okunur; siyah zemin,
  kırmızı lekeler ve ahşap damarı atılır.
- 8. sıra siyah oyuncuya dönük çizildiği için semboller 180° çevrilir (dik dursun).
- Görüntü 4 kat büyütülüp yumuşatılır, eşiklenir; çıkan kenarlar düzleştirilip
  SVG yoluna (eğri) çevrilir. Hilal iki çembere, yıldız 10 köşeli çokgene oturtulur
  (dokudaki merdiven kenarlar yerine temiz geometri; biçim ve eğiklik dokudan ölçülür).
  Dolgu siyahtır; site rengi CSS ile verir (maske ya da filtre).
- Kale'nin sembolü ekibin gönderdiği net çizimden (kale-sembol.jpg) çıkarılır.
"""
import argparse, os
import cv2
import numpy as np

SQ = 256  # dokuda bir kare


def lum(img):
    return cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def ink_alpha(img, on_dark, lo=95, hi=150, erode=4):
    """Kahverengi oymanın örtücülüğü (0..1). on_dark: kare siyah, sembol açık etiket üstünde."""
    b, g, r = [c.astype(np.float32) for c in cv2.split(img)]
    L = lum(img)
    a = 1 - smoothstep(lo, hi, L)            # koyu = mürekkep
    # kırmızı leke (R baskın, G çok düşük) mürekkep değildir
    red = smoothstep(1.7, 2.4, r / (g + 8))
    a *= 1 - red
    if on_dark:
        # açık etiket: ahşap renginde pikseller; içi doldurulur, kenarı biraz içeri çekilir
        wood = ((L > 150) & (r > g) & (r / (g + 8) < 1.5)).astype(np.uint8)
        wood = cv2.morphologyEx(wood, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
        h, w = wood.shape
        cnts, _ = cv2.findContours(wood, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        reg = np.zeros_like(wood)
        big = [c for c in cnts if cv2.contourArea(c) > 0.02 * h * w]
        cv2.drawContours(reg, big, -1, 1, -1)
        k = 2 * erode + 1
        reg = cv2.erode(reg, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        a *= reg.astype(np.float32)
    return a


def binarize(a, scale=4, blur=1.1, thr=0.5, min_area=None):
    big = cv2.resize(a, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    big = cv2.GaussianBlur(big, (0, 0), blur * scale)
    m = (big > thr).astype(np.uint8)
    # küçük kırıntıları at
    n, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
    min_area = min_area if min_area is not None else (2.0 * scale) ** 2
    keep = np.zeros(n, bool); keep[1:] = st[1:, cv2.CC_STAT_AREA] >= min_area
    return keep[lab].astype(np.uint8)


def contour_path(c, sigma, step):
    """Kapalı kenarı düzleştirip ikinci derece eğrilerle yaz."""
    p = c[:, 0, :].astype(np.float32)
    n = len(p)
    if n < 6:
        return ''
    s = max(0.5, min(sigma, n / 6))
    k = int(3 * s) | 1
    ext = np.concatenate([p[-k:], p, p[:k]])
    w = np.exp(-0.5 * (np.arange(-k, k + 1) / s) ** 2); w /= w.sum()
    sm = np.stack([np.convolve(ext[:, i], w, 'valid') for i in range(2)], 1)[:n]
    pts = sm[::max(1, step)]
    if len(pts) < 3:
        return ''
    mids = (pts + np.roll(pts, -1, 0)) / 2
    # tam sayıya yuvarlanmış mutlak noktalardan göreli komutlar: dosya küçük, kayma yok
    seq = [np.rint(mids[-1]).astype(int)]
    for i in range(len(pts)):
        seq += [np.rint(pts[i]).astype(int), np.rint(mids[i]).astype(int)]
    d = [f'M{seq[0][0]} {seq[0][1]}q']
    cur = seq[0]
    nums = []
    for i in range(1, len(seq), 2):
        c, e = seq[i] - cur, seq[i + 1] - cur
        nums.append(f'{c[0]} {c[1]} {e[0]} {e[1]}')
        cur = seq[i + 1]
    return d[0] + ' '.join(nums).replace(' -', '-') + 'z'


def fit_circle(p):
    """En küçük kareler çemberi (Kåsa): merkez x, y ve yarıçap."""
    x, y = p[:, 0].astype(np.float64), p[:, 1].astype(np.float64)
    A = np.stack([x, y, np.ones_like(x)], 1)
    c = np.linalg.lstsq(A, x * x + y * y, rcond=None)[0]
    cx, cy = c[0] / 2, c[1] / 2
    return cx, cy, float(np.sqrt(c[2] + cx * cx + cy * cy))


def crescent_path(mask):
    """Hilal: dış ve iç yayı ayrı çemberlere oturtup iki yayla temiz bir hilal çizer."""
    c = max(cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)
    p = c[:, 0, :].astype(np.float32)
    hull = cv2.convexHull(c)
    dist = np.array([abs(cv2.pointPolygonTest(hull, (float(x), float(y)), True)) for x, y in p])
    outer, inner = p[dist < 1.5], p[dist > 6]
    X, Y, R = fit_circle(outer)
    x, y, r = fit_circle(inner)
    # iki çemberin kesişimi = hilalin uçları
    d = np.hypot(x - X, y - Y)
    a = (R * R - r * r + d * d) / (2 * d)
    h = np.sqrt(max(R * R - a * a, 0))
    ux, uy = (x - X) / d, (y - Y) / d
    mx, my = X + a * ux, Y + a * uy
    p1 = (mx + h * uy, my - h * ux)
    p2 = (mx - h * uy, my + h * ux)
    f = lambda v: f'{v:.1f}'

    def arc(cx, cy, rad, a, b, keep):
        """a'dan b'ye, orta noktası keep() koşulunu sağlayan yönde giden SVG yayı."""
        t0 = np.arctan2(a[1] - cy, a[0] - cx)
        t1 = np.arctan2(b[1] - cy, b[0] - cx)
        span = (t1 - t0) % (2 * np.pi)  # artan açı yönü (SVG'de sweep=1)
        for sweep, sp in ((1, span), (0, span - 2 * np.pi)):
            tm = t0 + sp / 2
            if keep(cx + rad * np.cos(tm), cy + rad * np.sin(tm)):
                large = 1 if abs(sp) > np.pi else 0
                return f'A{f(rad)} {f(rad)} 0 {large} {sweep} {f(b[0])} {f(b[1])}'
        raise ValueError('hilal yayı bulunamadı')

    out_arc = arc(X, Y, R, p1, p2, lambda px, py: np.hypot(px - x, py - y) > r)
    in_arc = arc(x, y, r, p2, p1, lambda px, py: np.hypot(px - X, py - Y) < R)
    return f'M{f(p1[0])} {f(p1[1])}{out_arc}{in_arc}Z'


def star_path(mask):
    """Yıldız: kenarı 10 köşeli çokgene indirger (5 uç + 5 iç köşe)."""
    c = max(cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)
    per = cv2.arcLength(c, True)
    for eps in np.linspace(0.005, 0.06, 60):
        poly = cv2.approxPolyDP(c, eps * per, True)
        if len(poly) <= 10:
            break
    if len(poly) != 10:
        return None
    return 'M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in poly[:, 0, :]) + 'Z'


def to_svg(mask, path, sigma=2.0, step=3, pad=0.04, title='', shape=None):
    ys, xs = np.nonzero(mask)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    side = max(x1 - x0, y1 - y0) * (1 + 2 * pad)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    vb = f'{cx - side / 2:.1f} {cy - side / 2:.1f} {side:.1f} {side:.1f}'
    d = shape(mask) if shape else None
    if not d:
        cnts, _ = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        d = ''.join(contour_path(c, sigma, step) for c in cnts if cv2.contourArea(c) >= 4)
    t = f'<title>{title}</title>' if title else ''
    px = round(side)
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{px}" height="{px}" viewBox="{vb}">{t}'
           f'<path fill="#000" fill-rule="evenodd" d="{d}"/></svg>\n')
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(svg)
    return len(svg)


def square(doku, file, rank=8):
    x = 'abcdefgh'.index(file) * SQ
    y = (8 - rank) * SQ
    return doku[y:y + SQ, x:x + SQ]


def main():
    ap = argparse.ArgumentParser()
    # sitedeki doku soluklaştırılmış olabilir; semboller tam güçteki çizimden çıkarılır
    tam = 'assets/tahta/tahta-doku-tam.jpg'
    ap.add_argument('--doku', default=tam if os.path.exists(tam) else 'assets/tahta/tahta-doku.jpg')
    ap.add_argument('--sira7')
    ap.add_argument('--kale', default='assets/kale/kale-sembol.jpg')
    ap.add_argument('--out', default='assets/semboller')
    ap.add_argument('--maske', help='denetim için ikili maskelerin yazılacağı klasör')
    o = ap.parse_args()
    os.makedirs(o.out, exist_ok=True)
    doku = cv2.imread(o.doku)
    jobs = {}
    # kare, siyah kare mi, dosya adı, SVG başlığı, düz şekil (varsa)
    # Çizgi çizimli karelerde (at, fil) ayrıntı az olduğundan eşik daha sıkı, yumuşatma daha az:
    # sonuç ağaç baskı (gravür) gibi görünür.
    for f, dark, name, title, shape in [('e', False, 'sah', 'Hilal', crescent_path),
                                        ('d', True, 'vezir', 'Yıldız', star_path),
                                        ('g', False, 'at', 'At nalı', None),
                                        ('c', False, 'fil', 'Kılıçlı figür', None)]:
        sq = cv2.rotate(square(doku, f), cv2.ROTATE_180)
        line = shape is None
        a = ink_alpha(sq, dark, *((90, 160) if line else (95, 150)))
        # kare kenarındaki komşu kare izlerini sil
        a[:6, :] = a[-6:, :] = 0; a[:, :6] = a[:, -6:] = 0
        m = binarize(a, 4, 0.6, 0.55) if line else binarize(a)
        jobs[name] = (m, title, 1.6 if line else 4.0, 2, shape)
    if o.sira7:
        s7 = cv2.imread(o.sira7)
        h, w = s7.shape[:2]
        sx = w / 8  # siyahın tarafından: soldan h7 ... a7; e7+d7 = 4. ve 5. kare
        crop = s7[int(h * 0.04):int(h * 0.93), int(3 * sx):int(5 * sx)]
        a = ink_alpha(crop, True, erode=3)
        jobs['piyon'] = (binarize(a, scale=4, blur=0.7), '1923 haritası', 3.2, 3, None)
    if o.kale:
        k = cv2.imread(o.kale)
        a = 1 - smoothstep(110, 190, lum(k))
        jobs['kale'] = (binarize(a, scale=1, blur=0.9, min_area=20), 'Kale arması', 1.4, 5, None)
    for name, (m, title, sg, step, shape) in jobs.items():
        n = to_svg(m, os.path.join(o.out, name + '.svg'), sigma=sg, step=step, title=title, shape=shape)
        if o.maske:
            os.makedirs(o.maske, exist_ok=True)
            cv2.imwrite(os.path.join(o.maske, name + '.png'), 255 - m * 255)
        print(f'{name:9s} {m.shape[1]}x{m.shape[0]}  {n / 1024:.0f} KB')


if __name__ == '__main__':
    main()
