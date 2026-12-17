# Excavate

A calm, tactile earthmoving and geomechanics sandbox built for real-world soil, water, lighting, and machine physics—evolving toward dual **Simple (Toddler)** and **Advanced** modes sharing one simulation core underneath.
No ads, no scores, no rewards, no accounts, and nothing tips over. See [`PRINCIPLES.md`](./PRINCIPLES.md) for our complete ethos and design principles, and [`PLAN.md`](./PLAN.md) for the engineering and geomechanics roadmap.

## How it plays (current build)

The Sandbox is `64 × 64` with **16 machines** parked around and inside it (including a tall tower crane in the middle), and the **Nature Preserve** (`?preserve=1` or the Preserve start card) opens a seeded multi-biome world with **20 machines**. A tool bar along the bottom picks what your touch or cursor does.

- **Shovel** (starts selected, big size): press to scoop a shovelful, drag to keep digging until it is full; the load rides along with your finger and drops where you let go. A quick tap scoops, the next tap drops it.
- **Hand**: grab, carry, set down, or gently toss rocks, sticks, logs, and buried toys (and uproot or replant trees in the Nature Preserve).
- **Bucket**: drag or hold to pour new ground; a quick tap on damp sand stamps a stackable sandcastle. The button beside it picks what the bucket pours (`sand`, `soil`, `gravel`, `clay`, or `rock`).
- **Water**: hold or drag to pour water. It runs downhill along trenches and fills holes, and stays where it pools. Wet ground dries slowly and changes how steep walls hold and how machines grip.
- The purple slider sets the brush size, from a fine line to a big sweep. It sizes the hand tools and how wide a machine's paint stroke is. Keyboard: `[` and `]`, or `1` to `4` for the tools.
- **Machines**: tap one in the world or on the tool bar to pick it (it wakes up and gets a highlight box; the camera follows it). Tap the ground to send it there; taps queue up as orange X marks. Drag a finger to spray-paint an orange work area and it works the painted ground (hold or paint more to dig deeper); the paint fades as each part is done. Tap it again for a friendly rev. Every machine has a rotating amber beacon.
- **Tower crane**: it stands in the middle and never drives; the others drive round its concrete footing. With it picked, **drag** from a rock, stick, log, or toy to hook it up and lower it where you release (tap sends the hook to a spot). A load set down on an open flatbed lands on its deck; in water, sticks, logs, and ducks float while rocks sink. Rocks, sticks, and a log lie scattered on the ground, settle into soft or wet sand, and drop when dug under; "Smooth all the sand flat again" in the parent panel resets the site.
- Machines call a friend when the job needs one: a dump truck sent to work calls the nearest free digger to load it (excavator first), a digger given a painted area calls a free dump truck to carry the ground away, and a nearly empty cement mixer calls a loader to top up its drum. A dotted orange line briefly links the pair. Your own orders on the helper always win.
- Ground comes in multiple kinds (sand, soil, gravel, clay, plus snow, mud, rock, red rock, grass, and asphalt in Preserve/road modes). Each behaves differently under buckets, wheels, and water. *(See [`PRINCIPLES.md`](./PRINCIPLES.md) and [`PLAN.md`](./PLAN.md) for the upcoming stratified soil layers, NC red/grey clay variants, and randomized procedural world overhaul.)*
- Machines have weight: loads make springs sag (a full dump truck squats at the back, a loader dips its nose), they sink deeper and leave ruts in soft or wet ground, climb slower when loaded, lean on side slopes and toward a heavy raised bucket, and on slopes too steep they spin their wheels and slide back gently. Nothing tips over.
- Two fingers pinch to zoom and drag to look around. Mouse: wheel zooms, right or middle drag looks around; arrow keys or WASD also move the camera (and arrow keys drive a selected machine manually). The mouse pointer shows the tool or the picked machine's job.
- Tap a traffic cone and it wobbles.
- In the current build, play time defaults to 10 minutes before golden hour, dusk, and sleep (our updated principles in [`PRINCIPLES.md`](./PRINCIPLES.md) make the session timer **OFF by default** unless explicitly enabled in the Grown-up Corner).

## Title and full screen

- Every visit opens on a black screen with a big orange play button (phones need one tap before they allow sound and full screen). The tap plays the 9th Rivet Game Studios intro with sound, fading in and out (a second tap skips it), then the title. On a phone the same tap goes full screen with the address bar hidden and turns the game sideways where the browser allows it (Android Chrome and Samsung Internet; not iPhone Safari).
- Then the title screen: the letters of EXCAVATE drop in one by one with a whistle and a doink each, bounce, a hazard stripe slides in, then it fades off (it also covers loading). Once the game is ready, a tap skips it.
- The square button at the top right goes full screen. Getting out takes **5 taps in a row** on the same button; a pop-up counts down with dots so a grown-up knows what to do. The count starts over after a 2.5 second pause. Esc or the system swipe always work too. iPhone Safari can't put a web page in full screen, so the button hides there; Add to Home Screen opens it full screen instead.

## Grown-up corner

Hold **two fingers in the top-left corner for 2 seconds** (or press **P** on a keyboard):
play time, view (close-up follow, or the whole site on one screen), elevation contour lines, weather, season, sound, play log, start a new session (sunrise), smooth the sand.
Preferences save on the device between sessions; full persistent world saves via IndexedDB and the live Simple/Advanced mode toggle are part of the roadmap in [`PLAN.md`](./PLAN.md).

To start a new day without the panel, tap the **top-right corner, then top-left, then top-right, then top-left**, with one finger and no more than about a second and a half between taps. The clock starts over, the sun comes back up and the sleepy moon goes away.

## Screen sizes

- Tablets play either way up, with the full-size tool tray.
- Phones play sideways. Held upright, a phone shows a picture of a phone tipping onto its side, and the play clock waits.
- On a phone sideways the tray shrinks and goes onto one row, with the machines scrolling beside the tools, and the camera sits a little closer so the machines stay big enough to tap.
- Sharpness is capped to stay smooth on tablets and phones.

## iPad tips

- Add to Home Screen (Share button, Add to Home Screen) so it opens full screen.
- Guided Access (Settings, Accessibility, Guided Access) keeps little hands inside the game. Triple-click the top or home button to start it.
- If there is no sound, check the silent switch or the volume.

## Running it

Currently a static site: `index.html`, `src/*.js`, `vendor/three.min.js`. Any static web server works, for example
`python3 -m http.server` in this folder, then open http://localhost:8000.

## Credits

See [`THIRD_PARTY.md`](./THIRD_PARTY.md). Uses Web Audio synthesis paired with bundled CC0 sound recordings in `sounds/` (see [`sounds/CREDITS.md`](./sounds/CREDITS.md)).
