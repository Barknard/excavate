# Excavate

A calm, touch-screen sandbox game for small children. One big, detailed excavator in a huge sandbox of flowing sand.
No words, no scores, no rewards, no ads, nothing sent anywhere. Play ends with a slow sunset.

## How it plays

The sandbox is huge (64 x 64), with ten machines parked in it. A tool bar along the bottom picks what your finger does.

- **Shovel** (starts selected, big size): press to scoop a shovelful, drag to keep digging until it is full; the load rides along with your finger and drops where you let go. A quick tap scoops, the next tap drops it.
- **Push**: drag to shove sand along like a blade; a pile rolls up in front.
- **Bucket**: drag or hold to pour new sand; a quick tap stamps a damp sand tower.
- **Water**: hold or drag to pour water. It runs downhill along trenches and fills holes, and stays where it pools. Wet sand stays wet for about twenty minutes and holds steeper walls.
- The round button sets the tool size (S, M, L, XL). Keyboard: [ and ], or 1 to 4 for the tools.
- **Machines**: tap one in the sandbox or on the tool bar to pick it (it wakes up and gets a highlight box; the camera follows it). Tap the sand to send it there; taps queue up as orange X marks. Drag an outline and it works the whole area. A short line becomes a row of stops. Tap it again for a friendly rev. Every machine has a rotating amber beacon.
- The excavator loads the dump truck when the truck is close by.
- Two fingers pinch to zoom and drag to look around. Mouse: wheel zooms, right or middle drag looks around; arrow keys or WASD too. The mouse pointer shows the tool or the picked machine's job.
- Tap a traffic cone and it wobbles.
- After the play time (10 minutes by default) the light turns gold, then dusk. Every machine settles and goes to sleep. Taps only get a soft hush.

## Title and full screen

- Every load opens on a title screen: the letters of EXCAVATE drop in one by one and bounce, a hazard stripe slides in, then it fades off (it also covers loading). Once the game is ready, a tap skips it.
- The square button at the top right goes full screen. Getting out takes **5 taps in a row** on the same button; a pop-up counts down with dots so a grown-up knows what to do. The count starts over after a 2.5 second pause. Esc or the system swipe always work too. iPhone Safari can't put a web page in full screen, so the button hides there; Add to Home Screen opens it full screen instead.

## Grown-up corner

Hold **two fingers in the top-left corner for 2 seconds** (or press **P** on a keyboard):
play time (5, 10 or 15 minutes), view (close-up follow, or the whole site on one screen), sound, start a new session (sunrise), smooth the sand.
The sand is saved on the device between sessions.

To start a new day without the panel, tap the **top-right corner, then top-left, then top-right, then top-left**, with one finger and no more than about a second and a half between taps. The clock starts over, the sun comes back up and the sleepy moon goes away.

## Screen sizes

- Tablets play either way up, with the full-size tool tray.
- Phones play sideways. Held upright, a phone shows a picture of a phone tipping onto its side, and the play clock waits.
- On a phone sideways the tray shrinks and goes onto one row, with the machines scrolling beside the tools, and the camera sits a little closer so the machines stay big enough to tap.
- Sharpness is capped at about 4.2 million pixels, so a big iPad Pro stays smooth.

## iPad tips

- Add to Home Screen (Share button, Add to Home Screen) so it opens full screen.
- Guided Access (Settings, Accessibility, Guided Access) keeps little hands inside the game. Triple-click the top or home button to start it.
- If there is no sound, check the silent switch or the volume.

## Running it

It is a plain static site: `index.html`, `src/*.js`, `vendor/three.min.js`. Any static web server works, for example
`python3 -m http.server` in this folder, then open http://localhost:8000. No build step.

## Credits

See THIRD_PARTY.md. All sounds are made in code with Web Audio.
