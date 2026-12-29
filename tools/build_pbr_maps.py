"""Build repeatable PBR maps from the supplied art_source textures.

Run from the project root after installing requirements-assets.txt:
    python tools/build_pbr_maps.py

Packed ORM convention: R=AO, G=roughness, B=metallic.
"""
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageEnhance, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "art_source"
OUTPUT = ROOT / "public" / "assets" / "materials"
SIZE = 1024


def seamless(image: Image.Image, width: int = 28) -> Image.Image:
    rgb = np.asarray(image.convert("RGB"))
    h, w = rgb.shape[:2]
    shifted = np.roll(np.roll(rgb, w // 2, axis=1), h // 2, axis=0)
    mask = np.zeros((h, w), dtype=np.uint8)
    sw = max(6, width)
    cv2.rectangle(mask, (w // 2 - sw // 2, 0), (w // 2 + sw // 2, h - 1), 255, -1)
    cv2.rectangle(mask, (0, h // 2 - sw // 2), (w - 1, h // 2 + sw // 2), 255, -1)
    fixed = cv2.inpaint(cv2.cvtColor(shifted, cv2.COLOR_RGB2BGR), mask, sw // 2 + 2, cv2.INPAINT_TELEA)
    fixed = cv2.cvtColor(fixed, cv2.COLOR_BGR2RGB)
    fixed = np.roll(np.roll(fixed, -(w // 2), axis=1), -(h // 2), axis=0)
    return Image.fromarray(fixed)


def build(name: str, source_name: str, kind: str, saturation: float) -> None:
    image = Image.open(SOURCE / source_name).convert("RGB")
    image = seamless(image, max(16, image.width // 28))
    image = ImageOps.fit(image, (SIZE, SIZE), method=Image.Resampling.LANCZOS)
    image = ImageEnhance.Color(image).enhance(saturation)
    image = image.filter(ImageFilter.UnsharpMask(radius=1.1, percent=85, threshold=3))
    image.save(OUTPUT / f"{name}_basecolor.jpg", quality=94, optimize=True)

    rgb = np.asarray(image).astype(np.float32) / 255.0
    luminance = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]
    blur = cv2.GaussianBlur(luminance.astype(np.float32), (0, 0), sigmaX=2.0)
    detail = luminance - blur

    if kind == "cobble":
        height = np.clip(0.18 + 0.58 * luminance + 0.28 * detail, 0, 1)
        rough = np.clip(0.90 - np.maximum(0, luminance - 0.46) * 0.16, 0.68, 0.98)
        metal = np.zeros_like(luminance) + 0.01
        ao = np.clip(0.95 - np.maximum(0, 0.48 - luminance) * 0.85, 0.38, 1)
        strength = 4.4
    elif kind == "mud":
        height = np.clip(0.16 + 0.44 * luminance + 0.45 * detail, 0, 1)
        rough = np.clip(0.52 + luminance * 0.43 + np.maximum(0, detail) * 0.7, 0.42, 0.98)
        metal = np.zeros_like(luminance)
        ao = np.clip(0.90 + detail * 0.55, 0.68, 1)
        strength = 3.1
    elif kind == "wall":
        height = np.clip(0.12 + 0.66 * luminance + 0.42 * detail, 0, 1)
        rough = np.clip(0.82 + luminance * 0.15, 0.75, 0.99)
        metal = np.zeros_like(luminance)
        ao = np.clip(0.95 - np.maximum(0, 0.42 - luminance) * 0.8, 0.45, 1)
        strength = 4.0
    else:
        height = np.clip(0.35 + 0.36 * luminance + 0.48 * detail, 0, 1)
        rough = np.clip(0.28 + (1 - luminance) * 0.26 + np.abs(detail) * 0.45, 0.2, 0.82)
        metal = np.clip(0.88 - np.maximum(0, 0.35 - luminance) * 0.22, 0.55, 0.96)
        ao = np.clip(0.96 - np.maximum(0, 0.3 - luminance) * 0.3, 0.7, 1)
        strength = 2.3

    height = cv2.GaussianBlur(height.astype(np.float32), (0, 0), sigmaX=0.8)
    dx = (np.roll(height, 1, axis=1) - np.roll(height, -1, axis=1)) * strength
    dy = (np.roll(height, 1, axis=0) - np.roll(height, -1, axis=0)) * strength
    nx, ny, nz = -dx, -dy, np.ones_like(dx)
    length = np.sqrt(nx * nx + ny * ny + nz * nz)
    normal = np.stack((nx / length * 0.5 + 0.5, ny / length * 0.5 + 0.5, nz / length * 0.5 + 0.5), axis=2)
    # Lossless WebP keeps tangent-space normals and packed channels precise while
    # downloading substantially faster than optimized PNG in the browser.
    Image.fromarray(np.clip(normal * 255, 0, 255).astype(np.uint8), "RGB").save(
        OUTPUT / f"{name}_normal.webp", format="WEBP", lossless=True, method=6
    )
    Image.fromarray(np.clip(height * 255, 0, 255).astype(np.uint8), "L").save(
        OUTPUT / f"{name}_height.webp", format="WEBP", lossless=True, method=6
    )
    orm = np.stack((ao, rough, metal), axis=2)
    Image.fromarray(np.clip(orm * 255, 0, 255).astype(np.uint8), "RGB").save(
        OUTPUT / f"{name}_orm.webp", format="WEBP", lossless=True, method=6
    )


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    build("cobble", "cobble.jpg", "cobble", 0.94)
    build("mud", "ground.jpg", "mud", 0.86)
    build("stonewall", "wall.jpg", "wall", 0.92)
    build("weathered_steel", "metal.jpg", "metal", 0.82)
    print(f"PBR maps written to {OUTPUT}")


if __name__ == "__main__":
    main()
