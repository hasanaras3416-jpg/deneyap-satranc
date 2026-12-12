#!/usr/bin/env python3
"""STEP -> GLB dönüştürücü (sitede 3B görüntülemek için).

Kurulum (bir kere):  pip install cadquery trimesh
Kullanım:            python tools/step2glb.py cizim.step models/at.glb
Birden fazla dosya:  python tools/step2glb.py klasor/*.step --out models/

Notlar:
- Taş otomatik dik çevrilir: en uzun eksen yukarı (Y), geniş taban aşağı.
- Birim mm kalır; site modeli kendi boyuna ölçekler.
- --tol küçüldükçe yüzey pürüzsüzleşir ama dosya büyür (varsayılan 0.1 mm).
"""
import argparse, os, sys, tempfile

def orient_upright(mesh):
    """Taşı dik çevirir: en uzun eksen yukarı (Y), geniş taban aşağı. Satranç taşları için güvenilir bir kural."""
    import numpy as np, trimesh
    up = int(np.argmax(mesh.extents))
    if up != 1:  # en uzun ekseni Y'ye çevir
        axis = [0, 0, 0]; axis[2 if up == 0 else 0] = 1
        angle = np.pi / 2 if up == 0 else -np.pi / 2
        mesh.apply_transform(trimesh.transformations.rotation_matrix(angle, axis))
    v = mesh.vertices; y = v[:, 1]; lo, hi = y.min(), y.max(); band = (hi - lo) * 0.1
    spread = lambda sel: np.ptp(v[sel][:, [0, 2]], axis=0).prod() if sel.any() else 0
    if spread(y > hi - band) > spread(y < lo + band):  # üst taraf daha genişse ters dur
        mesh.apply_transform(trimesh.transformations.rotation_matrix(np.pi, [1, 0, 0]))
    mesh.apply_translation([-mesh.bounds.mean(axis=0)[0], -mesh.bounds[0][1], -mesh.bounds.mean(axis=0)[2]])

def convert(src, dst, tol):
    import cadquery as cq
    import trimesh
    shape = cq.importers.importStep(src)
    with tempfile.TemporaryDirectory() as td:
        stl = os.path.join(td, "tmp.stl")
        cq.exporters.export(shape, stl, tolerance=tol, angularTolerance=0.15)
        mesh = trimesh.load(stl, force="mesh")
    mesh.merge_vertices()
    orient_upright(mesh)
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    mesh.export(dst)
    print(f"{src} -> {dst}  ({len(mesh.faces)} üçgen, {os.path.getsize(dst)/1024:.0f} KB)")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("inputs", nargs="+")
    ap.add_argument("output", nargs="?", help="tek dosya için çıktı yolu")
    ap.add_argument("--out", help="çoklu dosya için çıktı klasörü")
    ap.add_argument("--tol", type=float, default=0.1)
    a = ap.parse_args()
    files = a.inputs
    if a.output is None and len(files) == 2 and files[1].lower().endswith(".glb"):
        files, a.output = [files[0]], files[1]
    for f in files:
        dst = a.output if (a.output and len(files) == 1) else os.path.join(a.out or "models", os.path.splitext(os.path.basename(f))[0] + ".glb")
        convert(f, dst, a.tol)

if __name__ == "__main__":
    sys.exit(main())
