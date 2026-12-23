"""Daily entry point:  python -m autotube.main [--dry-run] [--topic "..."]"""
import argparse, json, os, sys, datetime
from . import config, trends, scriptgen, render, youtube

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATE = os.path.join(ROOT, "data", "state.json")


def load_state():
    try:
        with open(STATE, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"done": []}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="make the video but do not upload")
    ap.add_argument("--topic", help="skip trend lookup and use this topic")
    ap.add_argument("--out", default=os.path.join(ROOT, "out"))
    a = ap.parse_args()

    state = load_state()
    done = [d["topic"] for d in state["done"]]
    topic = ({"topic": a.topic, "context": "", "traffic": "", "source": "manual"} if a.topic
             else trends.pick_topic(done))
    print(f"[topic] {topic['topic']}  (from {topic['source']})")

    nxt = os.path.join(ROOT, "data", "next.json")
    override = None
    if os.path.exists(nxt) and os.path.getsize(nxt) > 2:
        try:  # YOUR EDITED SCRIPT: written by hand in data/next.json, used instead of auto-writing
            override = json.load(open(nxt, encoding="utf-8"))
            topic = {"topic": override.get("topic") or override["title"], "context": "", "traffic": "", "source": "next.json"}
            print("[script] using your edited data/next.json")
        except Exception as e:
            print(f"[script] next.json is invalid ({e}); writing automatically instead")
    script = scriptgen.finalize(override, topic, "you") if override else scriptgen.generate(topic)
    print(f"[script] writer={script['writer']} hook_score={script['hook_score']} title={script['title']!r}")
    os.makedirs(a.out, exist_ok=True)
    stamp = datetime.date.today().isoformat()
    res = render.build(script, os.path.join(a.out, "work"), os.path.join(a.out, f"{stamp}.mp4"),
                       render.seed_for(topic["topic"]))
    with open(os.path.join(a.out, f"{stamp}.json"), "w", encoding="utf-8") as f:
        json.dump(script, f, ensure_ascii=False, indent=2)
    print(f"[render] {res['video']} ({res['seconds']:.1f}s)")

    if a.dry_run:
        print("[upload] skipped (dry run)")
        return 0
    missing = [k for k in ("YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_REFRESH_TOKEN") if not getattr(config, k)]
    if missing:
        # No YouTube login stored yet: still deliver a ready-to-post video + copy-paste text.
        with open(os.path.join(a.out, f"{stamp}-UPLOAD-ME.txt"), "w", encoding="utf-8") as f:
            f.write(f"TITLE:\n{script['title']}\n\nDESCRIPTION:\n{script['description']}\n\n"
                    f"TAGS:\n{', '.join(script['tags'])}\n")
        print("[upload] no YouTube secrets set: video is ready to download and post by hand "
              "(see the 'video' artifact of this run). Add the 3 secrets to make this automatic.")
        return 0
    vid = youtube.upload(res["video"], script, res["thumb"])
    print(f"[upload] done https://youtube.com/watch?v={vid}")
    if override:
        os.makedirs(os.path.join(ROOT, "data", "used"), exist_ok=True)
        os.replace(nxt, os.path.join(ROOT, "data", "used", f"{stamp}.json"))
    state["done"].append({"topic": topic["topic"], "date": stamp, "video_id": vid})
    state["done"] = state["done"][-400:]
    with open(STATE, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=1, ensure_ascii=False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
