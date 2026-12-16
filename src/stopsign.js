// The stop sign that rides on top of the picked machine's selection box. Press it and that machine drops every
// order, lets go of its load, tucks its bucket or arm away and waits where it is. It is a real button over the game
// (big enough for a small finger), so a press on it never reaches the sand underneath.
import * as THREE from 'three';

const CSS = `
.stop-sign { position: fixed; left: 0; top: 0; width: 72px; height: 72px; margin: -36px 0 0 -36px; padding: 0; border: 0;
  background: none; cursor: pointer; z-index: 12; touch-action: none; -webkit-tap-highlight-color: transparent;
  filter: drop-shadow(0 3px 3px rgba(0,0,0,.35)); transition: opacity .2s; }
.stop-sign[hidden] { display: none; }
.stop-sign svg { width: 100%; height: 100%; display: block; transition: transform .12s; }
.stop-sign:active svg, .stop-sign.pressed svg { transform: scale(.86); }
.stop-sign.idle { opacity: .55; }
@media (hover: hover) { .stop-sign:hover svg { transform: scale(1.12); } }
`;

// a real road sign: red octagon, white rim, STOP in bold white
const SVG = `<svg viewBox="0 0 100 100" aria-hidden="true">
  <polygon points="30,2 70,2 98,30 98,70 70,98 30,98 2,70 2,30" fill="#fff"/>
  <polygon points="32,7 68,7 93,32 93,68 68,93 32,93 7,68 7,32" fill="#d7262b"/>
  <polygon points="34,12 66,12 88,34 88,66 66,88 34,88 12,66 12,34" fill="none" stroke="#fff" stroke-width="2.5"/>
  <text x="50" y="61" text-anchor="middle" font-family="Arial Black, Arial, Helvetica, sans-serif" font-weight="900"
    font-size="30" fill="#fff" letter-spacing="-0.5">STOP</text>
</svg>`;

export class StopSign {
  constructor({ camera, canvas, onStop }) {
    this.camera = camera; this.canvas = canvas; this.onStop = onStop;
    this.machine = null;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const b = this.el = document.createElement('button');
    b.className = 'stop-sign'; b.type = 'button'; b.hidden = true;
    b.setAttribute('aria-label', 'Stop this machine');
    b.innerHTML = SVG;
    const press = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!this.machine) return;
      b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 160);
      this.machine.stoppedAt = performance.now();   // input.js: the patches it had waiting are forgotten
      this.onStop(this.machine);
    };
    b.addEventListener('pointerdown', press);
    for (const t of ['pointerup', 'click', 'contextmenu']) b.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); });
    document.body.appendChild(b);
    this.v = new THREE.Vector3(); this.x = -1; this.y = -1;
  }

  // m: the picked machine (or null); top: world point just above its selection box; show: false hides it
  update(m, top, show) {
    this.machine = m;
    const on = !!(m && top && show);
    if (this.el.hidden === on) this.el.hidden = !on;
    if (!on) return;
    const v = this.v.copy(top).project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    // keep the whole sign on screen (and clear of the tool tray's corner) even when the machine is near an edge
    const x = Math.max(r.left + 44, Math.min(r.right - 44, r.left + (v.x + 1) / 2 * r.width));
    const y = Math.max(r.top + 44, Math.min(r.bottom - 120, r.top + (1 - v.y) / 2 * r.height - 30));
    if (Math.abs(x - this.x) > 0.3 || Math.abs(y - this.y) > 0.3) {
      this.x = x; this.y = y;
      this.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    const busy = m.state !== 'ready' || (m.orders && m.orders.length > 0);
    this.el.classList.toggle('idle', !busy);
  }
}
