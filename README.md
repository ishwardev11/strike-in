# Strike In

Offline tuner for the Great Highland bagpipe. Plain HTML, CSS and JavaScript, no dependencies.

- `npm test` runs the pitch engine tests (Node 22 or later)
- `npm start` serves the app at http://localhost:8080
- `js/engine/` pitch engine, no browser code
- `js/audio/` microphone, audio thread and worker

## Decisions
- Chromium browsers only: Chrome, Brave, Samsung Internet.
- Clipped sound is ignored and shown as OVERLOAD. The last reading is held.
- The detector searches the full range, then refuses pitches outside the mode. Searching
  only the mode's range would misread a tenor drone as a bass drone.
- The hold time is the longer of 100 ms, or 50 ms plus the analysis window.
