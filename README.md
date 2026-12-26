# Excavate

[Watch the extended Windows gameplay trailer](https://barknard.github.io/excavate/)

Development has moved to Unity for Windows. The browser edition is retired. The source and guides below describe the archived browser game.

## Build 19

[Stockyard and transport guide](TRANSPORT.md)  /  [Materials](MATERIALS.md)  /  [Soil science](SOIL-SCIENCE.md)

Both maps have 16 numbered stockpiles. Choose **Bins** to visit one or select a surface treatment. Tide and Canyon each take up to three available machines. Use **Load +**, choose equipment, drive when the ramp closes and use **Unload** at the destination.

## Original sandbox notes

The following notes describe the earlier sandbox. See the guides above for the current fleet and material controls.

A calm, touch-screen sandbox game for small children. One big, detailed excavator in a huge sandbox of flowing sand.
No words, no scores, no rewards, no ads, nothing sent anywhere. Play ends with a slow sunset.

## How it plays

The sandbox is huge (64 x 64), with eleven machines in it (ten parked round it and a tall tower crane standing in the middle). A tool bar along the bottom picks what your finger does.

- **Shovel** (starts selected, big size): press to scoop a shovelful, drag to keep digging until it is full; the load rides along with your finger and drops where you let go. A quick tap scoops, the next tap drops it.
- **Push**: drag to shove sand along like a blade; a pile rolls up in front.
- **Bucket**: drag or hold to pour new sand; a quick tap stamps a damp sand tower. The button beside it picks what the bucket pours: sand, soil, gravel or clay (tap for the next one).
- **Water**: hold or drag to pour water. It runs downhill along trenches and fills holes, and stays where it pools. Wet sand stays wet for about twenty minutes and holds steeper walls.
- The purple slider sets the brush size, from a fine line to a big sweep. It sizes the hand tools and how wide a machine's paint stroke is. Keyboard: [ and ], or 1 to 4 for the tools.
- **Machines**: tap one in the sandbox or on the tool bar to pick it (it wakes up and gets a highlight box; the camera follows it). Tap the sand to send it there; taps queue up as orange X marks. Drag a finger to spray-paint an orange work area and it works exactly the painted ground (paint more while it works to add to it); the paint fades as each part is done. A very short stroke is one stop. Tap it again for a friendly rev. Every machine has a rotating amber beacon.
- **Tower crane**: it stands in the middle and never drives; the others drive round its concrete footing. With it picked, tap a rock, a stick or a toy lying on the sand: the jib swings round, the trolley runs out, the hook comes down and hooks on with a clink, then lifts it up with a gentle sway and waits. Tap the sand and it carries the load over, lowers it gently and lets go (a soft thump and a puff of dust). With nothing on the hook, a tap sends the hook there and it grabs anything lying close by. Taps queue up; a drag counts as a tap where the finger lifts. A load set down on a machine lands beside it instead; in water, sticks, the log and ducks float and rocks sink. Rocks, sticks and a log lie scattered on the sand, settle a little into soft or wet sand and drop when dug under; where they lie is saved with the sand, and "Smooth all the sand flat again" in the parent panel scatters a fresh set (and buries the toys again).
- Machines call a friend when the job needs one: a dump truck sent to work calls the nearest free digger to load it (excavator first), a digger given a painted area calls a free dump truck to carry the sand away, and a nearly empty cement mixer calls a loader to top up its drum. A dotted orange line briefly links the pair. Your own orders on the helper always win.
- Ground comes in four kinds: sand (slumps when dry, holds walls damp), soil (dark, holds water), gravel (grey, drains fast, hardly washes away) and clay (red, holds steep walls when damp, water pools on it, dries slowly). Each kind travels with the sand that is dug, pushed or washed.
- Machines have weight: loads make springs sag (a full dump truck squats at the back, a loader dips its nose), they sink deeper and leave ruts in soft or wet ground, climb slower when loaded, lean on side slopes and toward a heavy raised bucket, and on slopes too steep they spin their wheels and slide back gently. Nothing tips over.
- Two fingers pinch to zoom and drag to look around. Mouse: wheel zooms, right or middle drag looks around; arrow keys or WASD too. The mouse pointer shows the tool or the picked machine's job.
- Tap a traffic cone and it wobbles.
- After the play time (10 minutes by default) the light turns gold, then dusk. Every machine settles and goes to sleep. Taps only get a soft hush.

## Title and full screen

- Every visit opens on a black screen with a big orange play button (phones need one tap before they allow sound and full screen). The tap plays the 9th Rivet Game Studios intro with sound, fading in and out (a second tap skips it), then the title. On a phone the same tap goes full screen with the address bar hidden and turns the game sideways where the browser allows it (Android Chrome and Samsung Internet; not iPhone Safari).
- Then the title screen: the letters of EXCAVATE drop in one by one with a whistle and a doink each, bounce, a hazard stripe slides in, then it fades off (it also covers loading). Once the game is ready, a tap skips it.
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

See [third-party credits](THIRD_PARTY.md) and [sound credits](sounds/CREDITS.md). The game combines Web Audio synthesis, recordings and generated ElevenLabs effects.
