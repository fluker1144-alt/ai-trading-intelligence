"""YouTube Data API v3 upload using plain HTTPS (no Google client libraries needed).
Auth is a long-lived OAuth refresh token, so it runs unattended. Free: 10,000 quota units/day,
an upload costs 1,600, so up to 6 uploads a day."""
import json, os
import requests
from . import config

TOKEN_URL = "https://oauth2.googleapis.com/token"
UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos"


def access_token():
    r = requests.post(TOKEN_URL, data={"client_id": config.YT_CLIENT_ID, "client_secret": config.YT_CLIENT_SECRET,
                                       "refresh_token": config.YT_REFRESH_TOKEN, "grant_type": "refresh_token"},
                      timeout=30)
    if r.status_code != 200:
        raise RuntimeError(f"token refresh failed ({r.status_code}): {r.text[:300]}. "
                           "If it says invalid_grant, re-run tools/get_refresh_token.py and make sure the "
                           "OAuth consent screen is set to 'In production', not 'Testing'.")
    return r.json()["access_token"]


def upload(video_path, script, thumb_path=None, privacy=None):
    tok = access_token()
    h = {"Authorization": f"Bearer {tok}"}
    meta = {"snippet": {"title": script["title"][:100], "description": script["description"][:4900],
                        "tags": script["tags"], "categoryId": config.YT_CATEGORY},
            "status": {"privacyStatus": privacy or config.YT_PRIVACY, "selfDeclaredMadeForKids": False,
                       "containsSyntheticMedia": True}}
    size = os.path.getsize(video_path)
    init = requests.post(UPLOAD_URL, params={"uploadType": "resumable", "part": "snippet,status"},
                         headers={**h, "Content-Type": "application/json; charset=UTF-8",
                                  "X-Upload-Content-Length": str(size), "X-Upload-Content-Type": "video/mp4"},
                         data=json.dumps(meta), timeout=60)
    if init.status_code != 200:
        raise RuntimeError(f"upload init failed ({init.status_code}): {init.text[:500]}")
    with open(video_path, "rb") as f:
        up = requests.put(init.headers["Location"], data=f, headers={"Content-Type": "video/mp4"}, timeout=1800)
    if up.status_code not in (200, 201):
        raise RuntimeError(f"upload failed ({up.status_code}): {up.text[:500]}")
    vid = up.json()["id"]
    if thumb_path and config.VIDEO_FORMAT != "short":
        t = requests.post("https://www.googleapis.com/upload/youtube/v3/thumbnails/set", params={"videoId": vid},
                          headers={**h, "Content-Type": "image/jpeg"}, data=open(thumb_path, "rb").read(), timeout=60)
        if t.status_code != 200:
            print(f"[youtube] thumbnail not set ({t.status_code}); channel may need phone verification")
    return vid
