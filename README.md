# Strike In

Offline tuner for the Great Highland bagpipe. Plain HTML, CSS and JavaScript, no dependencies.

- `npm test` runs the pitch engine tests (Node 22 or later)
- `npm start` serves the app at http://localhost:8080
- `js/engine/` pitch engine, no browser code
- `js/audio/` microphone, audio thread and worker
- `js/ui/` main screen, pitch line and sheets
- `fonts/` Barlow Condensed, SIL Open Font License (`fonts/OFL.txt`)

## Decisions
- Chromium browsers only: Chrome, Brave, Samsung Internet.
- Clipped sound is ignored and shown as OVERLOAD. The last reading is held.
- The detector searches the full range, then refuses pitches outside the mode. Searching
  only the mode's range would misread a tenor drone as a bass drone.
- The hold time is the longer of 100 ms, or 50 ms plus the analysis window.
- Every note and drone is shown against low A: with low A at 480, each one reads 480 when it
  is in tune. The engine works in true frequencies and converts only for display.
- Low A is always written at pipe chanter pitch (465 to 490), also for the practice chanter.
- Colour is used only for tuning: red, amber, then green. The words SHARP, FLAT and IN TUNE
  and the position of the line say the same without colour.
- "Set from my low A" takes the median of 3 seconds and refuses a spread above 15 cents.
- The microphone is switched off while the app is out of sight and restarts on return.
