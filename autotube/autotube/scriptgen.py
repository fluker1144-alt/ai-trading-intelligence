"""Script writing. Free LLM (Gemini or Groq free tier) when a key exists, otherwise a no-AI
template built only from the trend's own headline text. The vendored hook scorer picks the
strongest hook. Facts come only from the supplied context: the prompt forbids inventing any."""
import json, re, sys, os
import requests
from . import config

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "vendor"))
import hookscore  # noqa: E402  (vendored, MIT, from youtube-agent-skill)
import title as titlelint  # noqa: E402

PROMPT = """You write a {seconds}-second YouTube {fmt} script in {language}.
TOPIC: {topic}
VERIFIED CONTEXT (the ONLY facts you may state):
{context}

Rules:
- Use only facts in VERIFIED CONTEXT. Never invent numbers, quotes, names, dates or causes. If context is thin, explain the topic in general, safe terms and say what is not yet known.
- No claims about deaths, crimes or accusations against real people. No medical, legal or financial advice.
- Provide FIVE different hooks (first spoken line, max 14 words, open a curiosity gap, address the viewer as "you").
- Then the body as 4 to 6 scenes. Each scene: "narration" (1-2 short spoken sentences) and "visual" (2-4 word stock-footage search phrase in English).
- Total narration about {words} words. End with ONE short call to action (follow for tomorrow's topic).
- Also give: "title" (max 60 chars, contains a concrete word or number, no clickbait lies), "thumb_text" (max 3 words, different words from the title), "description" (2-3 sentences), "tags" (8 short tags).
Return ONLY JSON: {{"hooks":[...],"scenes":[{{"narration":"","visual":""}}],"title":"","thumb_text":"","description":"","tags":[]}}"""


def _extract_json(text):
    text = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.M).strip()
    m = re.search(r"\{.*\}", text, re.S)
    return json.loads(m.group(0))


def _gemini(prompt):
    url = (f"https://generativelanguage.googleapis.com/v1beta/models/{config.GEMINI_MODEL}"
           f":generateContent?key={config.GEMINI_API_KEY}")
    r = requests.post(url, json={"contents": [{"parts": [{"text": prompt}]}],
                                 "generationConfig": {"temperature": 0.7, "responseMimeType": "application/json"}},
                      timeout=90)
    r.raise_for_status()
    return r.json()["candidates"][0]["content"]["parts"][0]["text"]


def _groq(prompt):
    r = requests.post("https://api.groq.com/openai/v1/chat/completions",
                      headers={"Authorization": f"Bearer {config.GROQ_API_KEY}"},
                      json={"model": config.GROQ_MODEL, "temperature": 0.7,
                            "response_format": {"type": "json_object"},
                            "messages": [{"role": "user", "content": prompt}]}, timeout=90)
    r.raise_for_status()
    return r.json()["choices"][0]["message"]["content"]


def _template(topic):
    """No-AI fallback. Says only what the headlines said, and says what is unknown."""
    t = topic["topic"]
    ctx = [s.strip() for s in re.split(r"(?<=[.!?])\s+", topic["context"]) if len(s.strip()) > 25][:3]
    scenes = [{"narration": f"{t} is trending right now. Here is what is actually known.", "visual": "news breaking"}]
    for s in ctx:
        scenes.append({"narration": s if s.endswith((".", "!", "?")) else s + ".", "visual": t.split(" ")[0] + " news"})
    scenes.append({"narration": "Details are still developing, so check trusted sources before you share this.",
                   "visual": "reading phone"})
    scenes.append({"narration": "Follow for tomorrow's trending topic.", "visual": "city night"})
    return {"hooks": [f"Why is everyone suddenly talking about {t}?",
                      f"Here is what you should know about {t} today.",
                      f"{t}: what you need to know before you scroll on."],
            "scenes": scenes, "title": t[:60], "thumb_text": "WHAT'S UP?",
            "description": f"A quick explainer on {t}, based on today's public headlines.",
            "tags": [w for w in re.findall(r"[A-Za-z]{4,}", t)][:8] or ["trending"]}


def generate(topic):
    words = int(config.TARGET_SECONDS * 2.4)  # about 145 wpm
    prompt = PROMPT.format(seconds=config.TARGET_SECONDS, fmt="Short" if config.VIDEO_FORMAT == "short" else "video",
                           language=config.LANGUAGE, topic=topic["topic"],
                           context=topic["context"] or "(none: keep it general and safe)", words=words)
    data, used = None, "template"
    for name, key, fn in (("gemini", config.GEMINI_API_KEY, _gemini), ("groq", config.GROQ_API_KEY, _groq)):
        if not key:
            continue
        try:
            data, used = _extract_json(fn(prompt)), name
            if data.get("scenes") and data.get("hooks"):
                break
            data = None
        except Exception as e:
            print(f"[script] {name} failed: {e}")
            data = None
    if not data:
        data = _template(topic)
    return finalize(data, topic, used)


def finalize(data, topic, used):
    # best hook by the vendored scorer
    scored = sorted(((hookscore.score(h)[1], h) for h in data["hooks"] if h and h.strip()), reverse=True)
    hook_score, hook = scored[0]
    scenes = [s for s in data["scenes"] if s.get("narration", "").strip()]
    scenes[0:0] = [{"narration": hook.strip(), "visual": scenes[0].get("visual", "abstract")}]
    ttl = data["title"].strip() or topic["topic"]
    if len(ttl) > 60:  # cut at a word boundary, never mid-word
        ttl = ttl[:60].rsplit(" ", 1)[0].rstrip(" ,:;-")
    lint = titlelint.check(ttl, data.get("thumb_text"))
    desc = data.get("description", "").strip()
    tags = [str(t).strip("# ") for t in data.get("tags", []) if str(t).strip()][:10]
    suffix = "#Shorts" if config.VIDEO_FORMAT == "short" else ""
    desc = f"{desc}\n\nMade with an automated workflow using public headlines. Voice is synthetic.\n{suffix}".strip()
    if config.VIDEO_FORMAT == "short" and "#shorts" not in ttl.lower() and len(ttl) <= 90:
        ttl = f"{ttl} #Shorts"
    return {"topic": topic["topic"], "source": topic["source"], "writer": used, "hook": hook,
            "hook_score": hook_score, "title": ttl, "title_score": lint["score"],
            "thumb_text": data.get("thumb_text", ""), "description": desc, "tags": tags, "scenes": scenes}
