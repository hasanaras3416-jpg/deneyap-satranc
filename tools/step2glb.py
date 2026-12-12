#!/usr/bin/env python3
"""STEP -> GLB dönüştürücü (sitede 3B görüntülemek için).

Kurulum (bir kere):  pip install cadquery trimesh
Kullanım:            python tools/step2glb.py cizim.step models/at.glb
Birden fazla dosya:  python tools/step2glb.py klasor/*.step --out models/

Notlar:
- CAD'de Z ekseni yukarıdır; çıktı Y yukarı olacak şekilde döndürülür (GLB standardı).
- Birim mm kalır; site modeli kendi boyuna ölçekler.
- --tol küçüldükçe yüzey pürüzsüzleşir ama dosya büyür (varsayılan 0.05 mm).
"""
import argparse, os, sys, tempfile

def convert(src, dst, tol):
    import cadquery as cq
    import trimesh
    shape = cq.importers.importStep(src)
    with tempfile.TemporaryDirectory() as td:
        stl = os.path.join(td, "tmp.stl")
        cq.exporters.export(shape, stl, tolerance=tol, angularTolerance=0.15)
        mesh = trimesh.load(stl, force="mesh")
    mesh.apply_transform(trimesh.transformations.rotation_matrix(-1.5707963, [1, 0, 0]))  # Z yukarı -> Y yukarı
    mesh.merge_vertices()
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    mesh.export(dst)
    print(f"{src} -> {dst}  ({len(mesh.faces)} üçgen, {os.path.getsize(dst)/1024:.0f} KB)")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("inputs", nargs="+")
    ap.add_argument("output", nargs="?", help="tek dosya için çıktı yolu")
    ap.add_argument("--out", help="çoklu dosya için çıktı klasörü")
    ap.add_argument("--tol", type=float, default=0.05)
    a = ap.parse_args()
    files = a.inputs
    if a.output is None and len(files) == 2 and files[1].lower().endswith(".glb"):
        files, a.output = [files[0]], files[1]
    for f in files:
        dst = a.output if (a.output and len(files) == 1) else os.path.join(a.out or "models", os.path.splitext(os.path.basename(f))[0] + ".glb")
        convert(f, dst, a.tol)

if __name__ == "__main__":
    sys.exit(main())
