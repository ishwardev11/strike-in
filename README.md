# Strike In

Offline tuner for the Great Highland bagpipe. Plain HTML, CSS and JavaScript, no dependencies.

- `npm test` runs the pitch engine tests (Node 22 or later)
- `npm start` serves the app at http://localhost:8080
- `js/engine/` pitch engine, no browser code
- `js/audio/` microphone, audio thread and worker
- `js/ui/` main screen, pitch line and sheets
- `js/offline.js`, `sw.js` saving the app on the phone, new versions, installing
- `npm run score -- "C:/folder"` scores the engine on real recordings and shows what changed since the last `--save`. Needs ffmpeg
- `npm run stamp` lists the app's files in `sw.js`. Run it after any change to the app; a test fails if it was forgotten
- `fonts/` Barlow Condensed, SIL Open Font License (`fonts/OFL.txt`)

## Decisions
- The app opens from the phone, not the internet. A new version is fetched in the background and used at once if nobody is tuning, otherwise when the tuner is next idle. Each file is checked against its fingerprint, so versions never mix.
- Android: Chrome, Brave, Samsung Internet. iPhone and iPad: Safari, iOS 16.4 or later. Not yet tried on a real iPhone.
- If the microphone says it is running but no sound comes, as phones do after a call, the app restarts it once by itself, then
  asks for a tap. After a fault, sound goes to the engine by way of the page, in case the direct route is what failed.
- Loud, clipped sound is read like any other, with no warning. Pipers tune with the phone right against the pipe, and clipping does not move the pitch.
- The detector searches the full range, then refuses pitches outside the mode. Searching
  only the mode's range would misread a tenor drone as a bass drone.
- A tenor with a quieter bass behind it repeats as slowly as the bass, so the louder of the two is judged by the bass's odd
  harmonics (`js/engine/louder.js`). Settings were chosen on mixtures of real drones.
- The hold time is the longer of 100 ms, or 50 ms plus the analysis window.
- Every note and drone is shown against low A: with low A at 480, each one reads 480 when it
  is in tune. The engine works in true frequencies and converts only for display.
- Chanter notes and low A are whole numbers, because blowing moves a note by more than a tenth. Drones keep one decimal,
  because a tenth can be heard between two tenors. Cents are hidden unless "Show cents" is on; the Scale screen always uses them.
- Low A is always written at pipe chanter pitch, from 440 to 500, also for the practice chanter.
- The usual scale is 7/8, 1, 9/8, 5/4, 4/3, 3/2, 5/3, 7/4, and high A 12 cents below 2. Low G is 7/8, not 8/9, because all the
  good pipers measured played it there. High A is below the octave because nearly all of them played it 8 to 18
  cents flat; the true octave is a choice. Low G, D and high G have other choices too, and every note
  except low A can be moved by up to 40 cents. Each chanter keeps its own scale.
- Beside each note is its usual (middle) reading over its last 10 seconds or so of playing, not the last moment heard. A note
  held for a second well outside its old range is taken as moved, and its older readings are dropped.
- Automatic keeps the last tenor and bass readings under the panel. A drone must be held for 1.5 seconds to be kept, because
  ornaments can pass for a tenor. It can't know which tenor it heard, so it keeps the latest one.
- The Low A screen offers the low A you have been playing, once there are about three steady seconds of it.
- While a tune is played, the panel shows its last seven notes as level bars, each at its middle reading. A note held for
  1.5 seconds, or played on its own, is drawn as a moving line instead, because it is probably being tuned.
- "All drones" hears the bass and both tenors separately while they sound together, with or without the chanter. It
  can't know which tenor is which, so it shows the higher and the lower. Tenors within about 3 cents show as one. A second
  tenor needs strong evidence, because a wavering drone can look like two. Settings were chosen on real recordings.
- When low A has matched the chosen number and then moves away, the app offers the new one. It never changes low A itself.
- On Automatic, three or more held notes in the tenor's range suggest a practice chanter, and the app offers to switch.
- Colour is used only for tuning: red, amber, then green. The words SHARP, FLAT and IN TUNE
  and the position of the line say the same without colour.
- "Set from my low A" takes the median of the steadiest 3 seconds (listening for up to 6), refuses a spread above 15 cents, and asks before using it.
- The pipe chanter is found from its harmonics above 1000 Hz, so it can be read with the drones going. Settings were chosen on real recordings, which are private and not in this project.
- The microphone is switched off while the app is out of sight and restarts on return.
- Automatic recognises the pipe chanter, tenor or bass by pitch. The practice chanter is chosen
  by hand, because its low A is a tenor's pitch. A tenor must sound for 0.4 s to take over, since
  quick ornaments between low A and E blend into its pitch.
