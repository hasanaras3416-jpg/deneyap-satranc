# models/

Ekiplerin taş modelleri burada durur (`.glb` önerilir, `.stl` de olur).

1. STEP dosyasını dönüştür: `python tools/step2glb.py at.step models/at.glb`
2. `data/pieces.json` içinde ilgili taşın `"model"` alanına `"models/at.glb"` yaz.
3. Dosya 5 MB'ı geçmesin; geçerse `--tol 0.1` ile tekrar dönüştür.
