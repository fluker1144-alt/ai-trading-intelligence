"""All settings come from environment variables (GitHub repo Variables / Secrets).
Nothing here costs money. Every key is optional except the three YouTube OAuth ones."""
import os


def env(name, default=""):
    v = os.environ.get(name)
    return v.strip() if v and v.strip() else default


# --- what to make -----------------------------------------------------------
GEO = env("TREND_GEO", "IN")                    # Google Trends country: IN, US, GB ...
NICHE = env("NICHE", "")                        # optional keywords, comma separated; empty = any safe trend
LANGUAGE = env("LANGUAGE", "English")           # language the script is written in
VOICE = env("TTS_VOICE", "en-IN-NeerjaNeural")  # any edge-tts voice, e.g. hi-IN-MadhurNeural
VIDEO_FORMAT = env("VIDEO_FORMAT", "short")     # short (1080x1920) | landscape (1920x1080)
TARGET_SECONDS = int(env("TARGET_SECONDS", "45" if VIDEO_FORMAT == "short" else "180"))
CHANNEL_NAME = env("CHANNEL_NAME", "")
VISUALS = env("VISUALS", "auto")                # auto | ai | stock | plain  (ai = AI-generated images, free, no key)
MUSIC_MOOD = env("MUSIC_MOOD", "calm")          # calm | upbeat | dark

# --- free AI (all optional; without them a no-AI template script is used) ----
GEMINI_API_KEY = env("GEMINI_API_KEY")          # free at aistudio.google.com
GEMINI_MODEL = env("GEMINI_MODEL", "gemini-2.0-flash")
GROQ_API_KEY = env("GROQ_API_KEY")              # free at console.groq.com
GROQ_MODEL = env("GROQ_MODEL", "llama-3.3-70b-versatile")
PEXELS_API_KEY = env("PEXELS_API_KEY")          # free at pexels.com/api, stock visuals

# --- YouTube ----------------------------------------------------------------
YT_CLIENT_ID = env("YT_CLIENT_ID")
YT_CLIENT_SECRET = env("YT_CLIENT_SECRET")
YT_REFRESH_TOKEN = env("YT_REFRESH_TOKEN")
YT_PRIVACY = env("YT_PRIVACY", "public")        # public | unlisted | private
YT_CATEGORY = env("YT_CATEGORY", "25")          # 25 = News & Politics, 24 = Entertainment, 28 = Sci/Tech, 27 = Education

if VIDEO_FORMAT == "short":
    WIDTH, HEIGHT = 1080, 1920
else:
    WIDTH, HEIGHT = 1920, 1080
FPS = 30

# Topics containing these are skipped automatically: tragedies, deaths, violence, elections
# and similar. Auto-posting on those is how channels get hurt. Edit data/blocklist.txt to change.
