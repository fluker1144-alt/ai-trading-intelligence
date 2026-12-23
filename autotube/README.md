# AutoTube: a free, daily, hands-off YouTube video maker

Every day, on GitHub's free servers, it:

1. **Finds a trend**: Google Trends daily RSS for your country, then Google News RSS, then a built-in evergreen list, so it never fails. Skips tragedies, crime, deaths and politics (`data/blocklist.txt`) and topics it has already covered.
2. **Writes the script**: free Gemini or Groq key if you add one, otherwise a no-AI template built only from the headline text. The LLM is told to use *only* the supplied headline context and never invent facts. Five hooks are scored with the hook scorer from your `youtube-agent-skill` zip (`vendor/hookscore.py`); the best becomes line one. The title is linted with `vendor/title.py`.
3. **Records the voice-over**: edge-tts (free neural voices, no key). Falls back to offline espeak-ng if that ever stops working.
4. **Makes the music**: original ambient music generated in code, so there is no licence to buy and no Content ID claim. It ducks automatically under the voice.
5. **Builds the video**: 1080x1920 Short by default (or 16:9), with stock photos from Pexels if you add a free key, otherwise generated backgrounds, slow zoom, burned-in captions.
6. **Uploads to YouTube** through the official API, then records the topic so it is not repeated.

Cost: **0**. GitHub Actions is free and unlimited for public repos (2,000 min/month for private; each run takes about 3 minutes).

## Where this lives
This app sits in the `autotube/` folder of the repo, with its own workflow `.github/workflows/autotube-daily.yml`. It does not touch the trading app. Do steps 2-5 below; the secrets go in this repo's Actions settings.

## Setup (about 20 minutes, once)

**1. Put the code on GitHub.** Already done: the code is in this repo.

**2. Create YouTube API access** (free)
- <https://console.cloud.google.com> → new project → *APIs & Services → Library* → enable **YouTube Data API v3**.
- *OAuth consent screen*: User type External, fill the basics, add the scope `.../auth/youtube.upload`, add yourself as a test user, then **click "Publish app" so the status is "In production"**. If you leave it in *Testing*, Google expires your token every 7 days and the automation silently stops.
- *Credentials → Create credentials → OAuth client ID → Desktop app*. Copy the Client ID and Client secret.

**3. Get your refresh token.** On any computer with Python:
```
pip install requests
python3 tools/get_refresh_token.py YOUR_CLIENT_ID YOUR_CLIENT_SECRET
```
Sign in with the Google account that owns the channel. Click through the "unverified app" warning (Advanced → continue). Copy the printed token.

**4. Add GitHub secrets** (repo → Settings → Secrets and variables → Actions → *Secrets*):

| Secret | Needed? |
| --- | --- |
| `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN` | **yes** |
| `GEMINI_API_KEY` (free: aistudio.google.com) | recommended, much better scripts |
| `GROQ_API_KEY` (free: console.groq.com) | optional backup writer |
| `PEXELS_API_KEY` (free: pexels.com/api) | optional, real stock imagery |

Optional **Variables** (same page, *Variables* tab): `TREND_GEO` (IN, US...), `NICHE` (e.g. `tech,finance,science`), `LANGUAGE` (e.g. Hindi), `TTS_VOICE` (e.g. `hi-IN-MadhurNeural`), `VIDEO_FORMAT` (`short` or `landscape`), `TARGET_SECONDS`, `YT_PRIVACY`, `YT_CATEGORY`. Defaults: India, English, `en-IN-NeerjaNeural`, 45-second Short, public.

**5. Test, then let it run.** *Actions → Daily video → Run workflow* with *dry_run* ticked. Download the `video` artifact and watch it. Then run it once with dry_run unticked to upload for real. After that it runs by itself every day at 08:00 IST (change the cron line in `.github/workflows/daily.yml`).

## What I could not promise, so you are not surprised

- **New API projects upload as PRIVATE until Google audits them.** Google's [videos.insert docs](https://developers.google.com/youtube/v3/docs/videos/insert) say videos uploaded by unverified API projects are locked private. The audit is a free form ([YouTube API Services audit](https://support.google.com/youtube/contact/yt_api_form)); approval is Google's decision and can take weeks. Until then the pipeline works, but you flip each video to Public yourself in YouTube Studio. I could not do this step for you.
- **"Lifetime free" depends on other companies.** Every piece is free today (GitHub Actions, Google Trends/News RSS, edge-tts, Gemini/Groq/Pexels free tiers, YouTube API quota), but any of them can change terms. That is why each step has a fallback: no LLM → template script; edge-tts down → espeak-ng; no Pexels → generated backgrounds; trends blocked → evergreen list. The music, rendering and upload parts have no third-party dependency beyond YouTube itself.
- **Repetitive automated channels risk demonetisation.** YouTube's monetisation rules target mass-produced, repetitive content. Channels like this can get views but may not be accepted into the Partner Programme. Adding `NICHE`, your own commentary, or fewer-but-better videos helps. Uploads are flagged as containing synthetic media.
- **Quality ceiling.** Without a paid model the visuals are stock photos or gradients with captions, not AI-generated motion video. Real AI video generators are not free forever.
- **The text never sees the article body**, only the headline and snippet Google provides, so scripts stay general on purpose. Check the first few videos before trusting it blindly. You can switch `YT_PRIVACY` to `private` to review each one before publishing.
- **Not tested here:** the live calls to Google, edge-tts, Gemini, Pexels and YouTube, because this build environment blocks those hosts. The render pipeline (script → voice → music → H.264 video) and the unit tests ran successfully with a stand-in voice. Expect to fix small things on the first dry run.

## Files

`autotube/` pipeline code · `vendor/` MIT hook and title scorers from youtube-agent-skill · `data/state.json` list of covered topics · `data/blocklist.txt` topics to skip · `tools/get_refresh_token.py` one-time sign-in helper · `tests/` offline tests (`python3 -m unittest discover tests`).

Local test without uploading: `python3 -m autotube.main --dry-run` (needs ffmpeg).

## Editing a video before it is made (the "editor")
Copy `data/next.json.example` to `data/next.json` in the GitHub web editor and change the title, hooks, narration lines and photo search words. The next run uses your text instead of auto-writing, then moves it to `data/used/`. Every run also saves a poster (`...-poster.png`) next to the video. Set repo Variables `MUSIC_MOOD` (calm, upbeat, dark) and `CHANNEL_NAME` (printed on the poster).

## Phone app
`autotube/app/` is an installable web app (open it in Chrome on your phone, menu, "Add to Home screen"). Paste a GitHub token once (repo-only, Actions + Contents read/write), then: start a video, watch run status, edit the next video's script and preview the poster. If the site is served by GitHub Pages from `main`, it is at `https://fluker1144-alt.github.io/ai-trading-intelligence/autotube/app/`.

## AI graphics
`VISUALS=auto` (default) tries free AI-generated images (Pollinations, no key) for each scene, then Pexels stock photos, then generated gradients. Set `VISUALS=stock` or `plain` to turn AI images off. Real text-to-video models need a GPU and are not free for daily use, so scenes are AI images with slow camera motion, not AI-generated clips.
