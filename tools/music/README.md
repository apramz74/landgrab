# Game music

`packages/web/src/assets/music-waltz.m4a` is an original toy-piano waltz made entirely in code (no samples), by `waltz.py`.
It needs Python 3 with numpy, and ffmpeg:

```sh
cd tools/music
python3 waltz.py   # writes waltz-loop.wav (marker + one 62.6 s loop) and waltz-preview.wav
ffmpeg -i waltz-loop.wav -c:a aac -b:a 112k ../../packages/web/src/assets/music-waltz.m4a
```

The loop is rendered twice and the second pass kept, so its reverb tail runs into the start and the loop has no seam.
The file opens with a short 1 kHz marker; `packages/web/src/game/music.ts` finds it after decoding, so whatever silence
the AAC decoder adds at the front never reaches the loop. If you change the tempo or length, update `LOOP_SECONDS` there.
