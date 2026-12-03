# Subtitle QA sample

`qa-media/moviehub-qa-subtitle-sample.mp4` is an original, silent 12-second test clip made for Moviehub QA. Its H.264 Baseline video is 640 × 360, 24 fps, and about 21 KB. The paired `qa-media/moviehub-qa-subtitle-sample.srt` is the external subtitle file to import; captions are not burned into the picture.

## Expected cues

| Playback time | Caption |
| --- | --- |
| 00:00:01–00:00:03 | Caption one: white text at the bottom. |
| 00:00:04–00:00:06 | Caption two appears after a one-second gap. |
| 00:00:07–00:00:09 | Check size, contrast, and line wrapping. |
| 00:00:10–00:00:12 | End of subtitle QA sample. |

The video displays a labeled color section for each cue, with a one-second caption-free gap between sections.

## Load it in Moviehub on Android

1. Copy both files from `qa-media/` into the phone's **Downloads** folder.
2. In Moviehub, open **My library** → **On this device** → **Choose files**, then select `moviehub-qa-subtitle-sample.mp4`.
3. Open the selected video, tap the player to show its controls, then open **Settings** → **Subtitles** → **Choose file**.
4. Select `moviehub-qa-subtitle-sample.srt` from **Downloads**. Play from the beginning and compare the captions with the cue table.

This route chooses files individually and does not require granting Moviehub access to the full video library. The clip is intentionally silent, original QA media; it is not playback evidence from a device.
