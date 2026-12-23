"""Backgrounds + captions. Pexels (free key) gives real stock photos; with no key, or on any
failure, a generated gradient background is used, so rendering never depends on a website."""
import glob, os, random, textwrap
import requests
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from . import config

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
]
PALETTES = [((15, 32, 68), (88, 28, 135)), ((8, 60, 70), (20, 20, 50)), ((60, 20, 40), (15, 15, 40)),
            ((10, 50, 40), (5, 20, 45)), ((70, 40, 10), (30, 10, 40))]


def _font(size, text=""):
    cands = list(FONT_CANDIDATES)
    if any("\u0900" <= ch <= "\u097f" for ch in text):  # Devanagari needs a Noto font
        cands = glob.glob("/usr/share/fonts/**/NotoSansDevanagari*Bold*.ttf", recursive=True) + cands
    for p in cands:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def gradient(seed):
    rng = random.Random(seed)
    a, b = rng.choice(PALETTES)
    W, H = config.WIDTH, config.HEIGHT
    img = Image.new("RGB", (W, H))
    px = ImageDraw.Draw(img)
    for y in range(H):
        k = y / H
        px.line([(0, y), (W, y)], fill=tuple(int(a[i] * (1 - k) + b[i] * k) for i in range(3)))
    glow = Image.new("RGB", (W, H), (0, 0, 0))
    g = ImageDraw.Draw(glow)
    for _ in range(4):
        r = rng.randint(W // 5, W // 2)
        x, y = rng.randint(0, W), rng.randint(0, H)
        c = tuple(min(255, v + 90) for v in rng.choice([a, b]))
        g.ellipse([x - r, y - r, x + r, y + r], fill=c)
    glow = glow.filter(ImageFilter.GaussianBlur(160))
    return Image.blend(img, glow, 0.35)


def pexels(query, out):
    if not config.PEXELS_API_KEY:
        return None
    try:
        orient = "portrait" if config.VIDEO_FORMAT == "short" else "landscape"
        r = requests.get("https://api.pexels.com/v1/search", headers={"Authorization": config.PEXELS_API_KEY},
                         params={"query": query, "per_page": 5, "orientation": orient}, timeout=30)
        r.raise_for_status()
        photos = r.json().get("photos", [])
        if not photos:
            return None
        url = random.choice(photos)["src"]["large2x"]
        with open(out, "wb") as f:
            f.write(requests.get(url, timeout=60).content)
        img = Image.open(out).convert("RGB")
        W, H = config.WIDTH, config.HEIGHT
        scale = max(W / img.width, H / img.height)
        img = img.resize((int(img.width * scale) + 1, int(img.height * scale) + 1))
        l, t = (img.width - W) // 2, (img.height - H) // 2
        return img.crop((l, t, l + W, t + H))
    except Exception as e:
        print(f"[visuals] pexels failed for '{query}': {e}")
        return None


def ai_image(prompt, seed, out):
    """AI-generated artwork from the free Pollinations service (no key). Any failure returns None."""
    if config.VISUALS not in ("auto", "ai"):
        return None
    try:
        import urllib.parse
        q = urllib.parse.quote(f"{prompt}, cinematic, high detail, dramatic lighting, no text")
        url = (f"https://image.pollinations.ai/prompt/{q}?width={config.WIDTH}&height={config.HEIGHT}"
               f"&seed={seed}&nologo=true&model=flux")
        r = requests.get(url, timeout=120)
        r.raise_for_status()
        if "image" not in r.headers.get("content-type", ""):
            return None
        with open(out, "wb") as f:
            f.write(r.content)
        img = Image.open(out).convert("RGB")
        if img.size != (config.WIDTH, config.HEIGHT):
            img = img.resize((config.WIDTH, config.HEIGHT))
        return img
    except Exception as e:
        print(f"[visuals] AI image failed for '{prompt}': {e}")
        return None


def background(query, seed, out):
    photo = ai_image(query, seed, out)
    if photo is None and config.VISUALS != "plain":
        photo = pexels(query, out) if config.VISUALS != "ai" or True else None
    img = photo or gradient(seed)
    # darken photos so captions stay readable; the gradient is already dark enough
    img = Image.blend(img, Image.new("RGB", img.size, (0, 0, 0)), 0.30 if photo else 0.0)
    img.save(out, "JPEG", quality=92)
    return out


def caption_png(text, out, big=False):
    """Transparent overlay with word-wrapped, outlined text in the lower-middle area."""
    W, H = config.WIDTH, config.HEIGHT
    size = int(W * (0.078 if big else 0.062))
    font = _font(size, text)
    chars = max(10, int(W * 0.86 / (size * 0.56)))
    lines = textwrap.wrap(text, chars) or [text]
    lh = int(size * 1.25)
    total = lh * len(lines)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    y = int(H * (0.52 if config.VIDEO_FORMAT == "short" else 0.62)) - total // 2
    pad = int(size * 0.5)
    d.rounded_rectangle([int(W * 0.04), y - pad, int(W * 0.96), y + total + pad], radius=36, fill=(0, 0, 0, 120))
    for ln in lines:
        w = d.textlength(ln, font=font)
        d.text(((W - w) / 2, y), ln, font=font, fill=(255, 255, 255, 255), stroke_width=max(3, size // 14),
               stroke_fill=(0, 0, 0, 255))
        y += lh
    layer.save(out)
    return out


def thumbnail(bg_path, text, out):
    img = Image.open(bg_path).convert("RGB")
    img = img.resize((1280, 720)) if img.width >= img.height else img.resize((720, 1280)).crop((0, 280, 720, 1000)).resize((1280, 720))
    d = ImageDraw.Draw(img)
    f = _font(150, text)
    text = text.upper()
    w = d.textlength(text, font=f)
    while w > 1180 and f.size > 40:
        f = _font(f.size - 10, text)
        w = d.textlength(text, font=f)
    d.text(((1280 - w) / 2, 270), text, font=f, fill=(255, 235, 59), stroke_width=10, stroke_fill=(0, 0, 0))
    img.save(out, "JPEG", quality=90)
    return out


def poster(bg_path, title, hook, out):
    """Full poster (9:16 for Shorts, 16:9 otherwise): background, big title, hook line, ribbon."""
    W, H = config.WIDTH, config.HEIGHT
    img = Image.open(bg_path).convert("RGB").resize((W, H))
    img = Image.blend(img, Image.new("RGB", (W, H), (0, 0, 0)), 0.25).convert("RGBA")
    d = ImageDraw.Draw(img)
    clean = title.replace("#Shorts", "").strip()
    size = int(W * (0.095 if H > W else 0.06))
    f = _font(size, clean)
    lines = textwrap.wrap(clean, max(8, int(W * 0.84 / (size * 0.58))))[:5]
    y = int(H * 0.22)
    for ln in lines:
        w = d.textlength(ln, font=f)
        d.text(((W - w) / 2, y), ln, font=f, fill=(255, 235, 59), stroke_width=max(4, size // 12),
               stroke_fill=(0, 0, 0))
        y += int(size * 1.25)
    f2 = _font(int(size * 0.5), hook)
    y += int(size * 0.5)
    for ln in textwrap.wrap(hook, max(10, int(W * 0.84 / (size * 0.5 * 0.58))))[:4]:
        w = d.textlength(ln, font=f2)
        d.text(((W - w) / 2, y), ln, font=f2, fill=(255, 255, 255), stroke_width=4, stroke_fill=(0, 0, 0))
        y += int(size * 0.62)
    rb = _font(int(size * 0.55), "NEW")
    d.rounded_rectangle([int(W * 0.06), int(H * 0.06), int(W * 0.06) + int(size * 2.6), int(H * 0.06) + int(size * 0.9)],
                        radius=24, fill=(220, 30, 30, 255))
    d.text((int(W * 0.06) + int(size * 0.5), int(H * 0.06) + int(size * 0.14)), "NEW", font=rb, fill=(255, 255, 255, 255))
    if config.CHANNEL_NAME:
        f3 = _font(int(size * 0.45), config.CHANNEL_NAME)
        w = d.textlength(config.CHANNEL_NAME, font=f3)
        d.text(((W - w) / 2, int(H * 0.92)), config.CHANNEL_NAME, font=f3, fill=(255, 255, 255), stroke_width=3,
               stroke_fill=(0, 0, 0))
    img.convert("RGB").save(out, "PNG")
    return out
