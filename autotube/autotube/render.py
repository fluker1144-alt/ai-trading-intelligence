"""Assemble the video with ffmpeg: per-scene Ken-Burns clip + captions + voice, concatenated,
then original music ducked under the voice."""
import os, subprocess, zlib
from . import config, voice, visuals, music

PAD = 0.35  # seconds of breathing room after each line


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError("ffmpeg failed:\n" + r.stderr[-1500:])


def build(script, workdir, out_path, seed):
    os.makedirs(workdir, exist_ok=True)
    W, H, FPS = config.WIDTH, config.HEIGHT, config.FPS
    clips, bg_first = [], None
    for i, sc in enumerate(script["scenes"]):
        base = os.path.join(workdir, f"s{i}")
        a_mp3 = base + ".mp3"
        dur = voice.synth(sc["narration"], a_mp3) + PAD
        bg = visuals.background(sc.get("visual") or script["topic"], seed + i, base + "_bg.jpg")
        bg_first = bg_first or bg
        cap = visuals.caption_png(sc["narration"], base + "_cap.png", big=(i == 0))
        frames = int(dur * FPS) + 2
        zoom_in = i % 2 == 0
        z = "min(zoom+0.0006,1.12)" if zoom_in else "if(eq(on,1),1.12,max(zoom-0.0006,1.0))"
        fc = (f"[0:v]scale={W * 2}:{H * 2},zoompan=z='{z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
              f":d={frames}:s={W}x{H}:fps={FPS}[bg];[bg][1:v]overlay=0:0,format=yuv420p[v];"
              f"[2:a]apad=pad_dur={PAD},aresample=44100,aformat=channel_layouts=stereo[a]")
        clip = base + ".mp4"
        run(["ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-i", bg, "-i", cap, "-i", a_mp3,
             "-filter_complex", fc, "-map", "[v]", "-map", "[a]", "-t", f"{dur:.3f}",
             "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-r", str(FPS),
             "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2", clip])
        clips.append(clip)
    lst = os.path.join(workdir, "list.txt")
    with open(lst, "w") as f:
        f.writelines(f"file '{os.path.abspath(c)}'\n" for c in clips)
    joined = os.path.join(workdir, "joined.mp4")
    run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", joined])
    total = voice.duration(joined)
    wav = music.make(os.path.join(workdir, "music.wav"), total + 1, seed)
    fc = ("[0:a]asplit=2[v1][v2];[1:a]volume=0.30[m];[m][v1]sidechaincompress=threshold=0.02:ratio=10:"
          "attack=20:release=500[duck];[v2][duck]amix=inputs=2:duration=first:normalize=0[a]")
    run(["ffmpeg", "-y", "-loglevel", "error", "-i", joined, "-i", wav, "-filter_complex", fc,
         "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
         "-movflags", "+faststart", "-t", f"{total:.3f}", out_path])
    thumb = visuals.thumbnail(bg_first, script.get("thumb_text") or script["topic"][:20],
                              os.path.join(workdir, "thumb.jpg"))
    poster = visuals.poster(bg_first, script["title"], script["hook"],
                            os.path.join(os.path.dirname(out_path), os.path.basename(out_path)[:-4] + "-poster.png"))
    return {"video": out_path, "thumb": thumb, "poster": poster, "seconds": total}


def seed_for(topic):
    return zlib.crc32(topic.encode("utf-8")) % 100000
