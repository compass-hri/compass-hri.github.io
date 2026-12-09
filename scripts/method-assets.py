#!/usr/bin/env python3
"""Turn the method slide PDFs into the assets the interactive figure needs.

The five slides are the same drawing on the same canvas with different pieces
left out, so `method_slide_k.pdf` is a pixel-exact subset of
`method_slide_full.pdf`. That is what makes the hover highlight possible: we
never have to cut the figure apart, we just ask which pixels each slide drew.

Outputs, all into static/images/:

  method_figure.webp    the full figure, shown bright and ghosted back by CSS
  method_mask_k.png     white where slide k drew ink, so CSS can mask a bright
                        copy of the figure down to that slide's elements
  method_hit.png        per-pixel group membership, so hovering an element in
                        the figure can name every group it belongs to
  method_passes.webp    the separate multi-pass figure, straight conversion

Needs pdftoppm (poppler) plus numpy, scipy and pillow:

    scripts/method-assets.py
"""

import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    import numpy as np
    from PIL import Image
    from scipy import ndimage
except ImportError as exc:  # pragma: no cover
    sys.exit(f"missing dependency: {exc}. Try: pip install numpy scipy pillow")

ROOT = Path(__file__).resolve().parent.parent
PDF_DIR = ROOT / "static" / "pdf"
OUT_DIR = ROOT / "static" / "images"

STEPS = (1, 2, 3, 4)
RENDER_DPI = 150       # working resolution for the pixel comparison
FIGURE_WIDTH = 1800    # shipped width of the colour figure (2x a ~900px slot)
MASK_WIDTH = 1500      # masks only gate opacity, so they can be smaller
HIT_WIDTH = 1200       # hit map is sampled by JS, resolution-independent
PASSES_WIDTH = 1400    # shipped width of the multi-pass figure
INK_THRESHOLD = 18     # how far from white counts as drawn
DILATE_PX = 5          # grow masks slightly so no ghost halo rims the ink


def render(pdf: Path, dest: Path) -> Path:
    """Rasterise a single-page PDF to PNG at RENDER_DPI."""
    if not pdf.exists():
        sys.exit(f"missing {pdf.relative_to(ROOT)}")
    subprocess.run(
        ["pdftoppm", "-r", str(RENDER_DPI), "-png", "-singlefile", str(pdf), str(dest)],
        check=True,
    )
    return dest.with_suffix(".png")


def ink(path: Path) -> np.ndarray:
    """True where the slide drew something, i.e. where it is not white."""
    rgb = np.asarray(Image.open(path).convert("RGB")).astype(np.int16)
    return (255 - rgb).max(axis=2) > INK_THRESHOLD


def disk(radius: int) -> np.ndarray:
    span = np.arange(-radius, radius + 1)
    yy, xx = np.meshgrid(span, span, indexing="ij")
    return (yy**2 + xx**2) <= radius**2


def save_scaled(array: np.ndarray, width: int, path: Path, **kwargs) -> None:
    img = Image.fromarray(array)
    height = round(img.height * width / img.width)
    img.resize((width, height), Image.LANCZOS).save(path, **kwargs)


def main() -> None:
    if not shutil.which("pdftoppm"):
        sys.exit("pdftoppm not found. brew install poppler")
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        full_png = render(PDF_DIR / "method_slide_full.pdf", tmp / "full")
        step_png = {k: render(PDF_DIR / f"method_slide_{k}.pdf", tmp / f"s{k}") for k in STEPS}

        full_ink = ink(full_png)
        step_ink = {}
        for k, png in step_png.items():
            m = ink(png)
            if m.shape != full_ink.shape:
                sys.exit(f"slide {k} renders at {m.shape}, full at {full_ink.shape}")
            stray = (m & ~full_ink).sum() / max(m.sum(), 1)
            if stray > 0.02:
                print(f"  warning: {stray:.1%} of slide {k} falls outside the full figure")
            step_ink[k] = m

        # The colour figure. Everything else is derived from it by CSS.
        with Image.open(full_png) as img:
            rgb = img.convert("RGB")
            height = round(rgb.height * FIGURE_WIDTH / rgb.width)
            rgb.resize((FIGURE_WIDTH, height), Image.LANCZOS).save(
                OUT_DIR / "method_figure.webp", "WEBP", quality=88, method=6
            )

        # One mask per group, grown a little so mask edges sit outside the ink.
        footprint = disk(DILATE_PX)
        for k, m in step_ink.items():
            grown = ndimage.binary_dilation(m, footprint)
            save_scaled((grown * 255).astype(np.uint8), MASK_WIDTH,
                        OUT_DIR / f"method_mask_{k}.png", optimize=True)

        # Membership map: bit k-1 set means group k drew this pixel. Stored as
        # value * 16 so JS can recover it exactly from an 8-bit channel.
        sig = np.zeros(full_ink.shape, dtype=np.uint8)
        for k, m in step_ink.items():
            sig |= m.astype(np.uint8) << (k - 1)
        sig[~full_ink] = 0
        # Grow membership into the immediate surroundings of each element, so
        # thin arrows are still reachable by a cursor that is a few pixels off.
        grown = np.zeros_like(sig)
        for value in np.unique(sig):
            if value == 0:
                continue
            region = ndimage.binary_dilation(sig == value, disk(7))
            grown[(grown == 0) & region] = value
        save_scaled(grown * 16, HIT_WIDTH, OUT_DIR / "method_hit.png", optimize=True)

        # The multi-pass figure is its own drawing, so it just gets converted.
        passes_png = render(PDF_DIR / "COMPASS_multiple_passes.pdf", tmp / "passes")
        with Image.open(passes_png) as img:
            rgb = img.convert("RGB")
            height = round(rgb.height * PASSES_WIDTH / rgb.width)
            rgb.resize((PASSES_WIDTH, height), Image.LANCZOS).save(
                OUT_DIR / "method_passes.webp", "WEBP", quality=88, method=6
            )

    print(f"\nwrote into {OUT_DIR.relative_to(ROOT)}/")
    for name in ["method_figure.webp", *(f"method_mask_{k}.png" for k in STEPS),
                 "method_hit.png", "method_passes.webp"]:
        size = (OUT_DIR / name).stat().st_size
        print(f"  {name:24s} {size / 1024:7.1f} KB")

    shares = {k: (m & full_ink).sum() / full_ink.sum() for k, m in step_ink.items()}
    print("\ngroup coverage of the figure:")
    for k, share in shares.items():
        print(f"  group {k}: {share:5.1%}")


if __name__ == "__main__":
    main()
