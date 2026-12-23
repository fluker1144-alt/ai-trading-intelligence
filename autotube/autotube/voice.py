"""Voice-over, free. Primary: edge-tts (Microsoft neural voices, no key). Fallback: espeak-ng
(offline, robotic but cannot be switched off by anyone). AUTOTUBE_FAKE_TTS=1 makes a tone, tests only."""
import asyncio, os, shutil, subprocess
from . import config


def duration(path):
    out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                   "-of", "csv=p=0", path], text=True)
    return float(out.strip())


def _edge(text, out):
    import edge_tts

    async def run():
        await edge_tts.Communicate(text, config.VOICE, rate="+4%").save(out)
    asyncio.run(run())


def _espeak(text, out):
    exe = shutil.which("espeak-ng") or shutil.which("espeak")
    if not exe:
        raise RuntimeError("espeak not installed")
    wav = out + ".wav"
    subprocess.run([exe, "-s", "155", "-w", wav, text], check=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, out], check=True)
    os.remove(wav)


def _flite(text, out):
    """Last resort: the flite voice built into most ffmpeg builds. Robotic, but always there."""
    safe = text.replace("\\", " ").replace("'", "").replace(":", ",").replace("%", " percent")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
                    f"flite=text='{safe}':voice=slt", "-q:a", "4", out], check=True)


def _fake(text, out):
    secs = max(1.0, len(text.split()) / 2.5)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
                    f"sine=frequency=220:duration={secs:.2f}", "-q:a", "5", out], check=True)


def synth(text, out):
    """Write an mp3 for `text`, return its duration in seconds."""
    if os.environ.get("AUTOTUBE_FAKE_TTS") == "1":
        _fake(text, out)
        return duration(out)
    last = None
    for name, fn in (("edge-tts", _edge), ("espeak", _espeak), ("flite", _flite)):
        try:
            fn(text, out)
            if os.path.exists(out) and os.path.getsize(out) > 1000:
                return duration(out)
        except Exception as e:
            last = e
            print(f"[voice] {name} failed: {e}")
    raise RuntimeError(f"no voice engine worked: {last}")
