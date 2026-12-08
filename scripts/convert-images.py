from pathlib import Path
from urllib.parse import quote
from PIL import Image

ROOT = Path(".")
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg"}
TEXT_EXTENSIONS = {".html", ".css", ".js", ".json", ".md"}
image_files = [
    path for path in ROOT.rglob("*")
    if path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS
    and not any(part in {".git", ".github", "node_modules"} for part in path.parts)
]
replacements = []
for source in image_files:
    target = source.with_suffix(".webp")
    with Image.open(source) as original:
        has_alpha = original.mode in ("RGBA", "LA") or "transparency" in original.info
        original.convert("RGBA" if has_alpha else "RGB").save(target, "WEBP", quality=85, method=6)
    old_path, new_path = source.relative_to(ROOT).as_posix(), target.relative_to(ROOT).as_posix()
    replacements.extend([
        (old_path, new_path),
        (quote(old_path, safe="/"), quote(new_path, safe="/")),
        (source.name, target.name),
        (quote(source.name, safe=""), quote(target.name, safe=""))
    ])

for text_file in ROOT.rglob("*"):
    if not text_file.is_file() or text_file.suffix.lower() not in TEXT_EXTENSIONS:
        continue
    if any(part in {".git", ".github", "node_modules"} for part in text_file.parts):
        continue
    try:
        content = text_file.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError):
        continue
    updated = content
    for old, new in replacements:
        updated = updated.replace(old, new)
    if updated != content:
        text_file.write_text(updated, encoding="utf-8")
print(f"Converted {len(image_files)} image assets to WebP.")
