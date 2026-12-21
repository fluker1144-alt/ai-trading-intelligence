"""Find today's topic. Free sources only, no keys:
1. Google Trends daily RSS  2. Google News RSS  3. evergreen list (never fails)."""
import json, os, re, html
import xml.etree.ElementTree as ET
import requests
from . import config

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
UA = {"User-Agent": "Mozilla/5.0 (compatible; AutoTube/1.0)"}


def _load(name, default):
    try:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def blocklist():
    try:
        with open(os.path.join(DATA, "blocklist.txt"), encoding="utf-8") as f:
            return [w.strip().lower() for w in f if w.strip()]
    except Exception:
        return []


def is_safe(text):
    low = text.lower()
    return not any(re.search(r"\b%s\b" % re.escape(w), low) for w in blocklist())


def _clean(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def google_trends(geo):
    url = f"https://trends.google.com/trending/rss?geo={geo}"
    r = requests.get(url, headers=UA, timeout=30)
    r.raise_for_status()
    root = ET.fromstring(r.content)
    out = []
    for item in root.iter("item"):
        topic = _clean(item.findtext("title"))
        traffic, news = "", []
        for child in item:
            tag = child.tag.split("}")[-1]
            if tag == "approx_traffic":
                traffic = _clean(child.text)
            elif tag == "news_item":
                parts = {c.tag.split("}")[-1]: _clean(c.text) for c in child}
                news.append({"title": parts.get("news_item_title", ""),
                             "snippet": parts.get("news_item_snippet", ""),
                             "source": parts.get("news_item_source", "")})
        if topic:
            ctx = " ".join(f"{n['title']}. {n['snippet']}" for n in news[:3])
            out.append({"topic": topic, "context": ctx.strip(), "traffic": traffic, "source": "google_trends"})
    return out


def google_news(geo):
    lang = {"IN": "en-IN", "US": "en-US", "GB": "en-GB"}.get(geo, "en-US")
    url = f"https://news.google.com/rss?hl={lang}&gl={geo}&ceid={geo}:{lang.split('-')[0]}"
    r = requests.get(url, headers=UA, timeout=30)
    r.raise_for_status()
    root = ET.fromstring(r.content)
    out = []
    for item in root.iter("item"):
        title = _clean(item.findtext("title"))
        title = re.sub(r"\s+-\s+[^-]+$", "", title)  # drop " - Publisher"
        if title:
            out.append({"topic": title, "context": title, "traffic": "", "source": "google_news"})
    return out


def pick_topic(done):
    """Return the best unused, safe topic and where it came from."""
    niche = [k.strip().lower() for k in config.NICHE.split(",") if k.strip()]
    done_l = {d.lower() for d in done}
    pools = []
    for fn in (google_trends, google_news):
        try:
            pools.append(fn(config.GEO))
        except Exception as e:  # network or format changes must never stop the daily run
            print(f"[trends] {fn.__name__} failed: {e}")
    candidates = [c for pool in pools for c in pool]
    ok = [c for c in candidates
          if c["topic"].lower() not in done_l and is_safe(c["topic"] + " " + c["context"])]
    if niche:
        hit = [c for c in ok if any(k in (c["topic"] + " " + c["context"]).lower() for k in niche)]
        if hit:
            ok = hit
    # prefer ones that have real news context to ground the script in
    ok.sort(key=lambda c: (len(c["context"]) < 40))
    if ok:
        return ok[0]
    ev = [e for e in _load("evergreen.json", []) if e["topic"].lower() not in done_l]
    if not ev:  # everything used once: start the cycle again
        ev = _load("evergreen.json", [])
    if not ev:
        raise RuntimeError("no topic available")
    return {**ev[0], "traffic": "", "source": "evergreen"}
