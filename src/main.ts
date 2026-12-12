import './styles/base.css';
import './styles/game.css';

import { Plane, Raycaster, Vector2, Vector3 } from 'three';
import { Game, type GameEvents } from './app/Game';
import { GameView } from './app/GameView';
import { GameLoop } from './core/GameLoop';
import { LEVELS } from './game/levels';
import { HUD } from './ui/HUD';
import { QuestionPanel } from './ui/QuestionPanel';
import { StartScreen } from './ui/StartScreen';
import { ZombieCodex } from './ui/ZombieCodex';
import { ResultPanel } from './ui/ResultPanel';
import type { Snapshot } from './app/GameState';
import { AudioKit } from './audio/AudioKit';
import { wireAudio } from './audio/wireAudio';

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const host = document.querySelector<HTMLElement>('#stage')!;
const hudEl = document.querySelector<HTMLElement>('#hud')!;
const questionEl = document.querySelector<HTMLElement>('#question')!;
const startEl = document.querySelector<HTMLElement>('#start-screen')!;
const resultEl = document.querySelector<HTMLElement>('#result-screen')!;

const game = new Game({ levels: LEVELS });
/**
 * Sound is synthesised (see AudioKit) — no asset files, nothing to preload. The context can
 * only start inside a user gesture, so every entry point below calls `wake()` first.
 */
const audio = new AudioKit();
wireAudio(game, audio);
const view = new GameView({ canvas, game, base: './' });
const hud = new HUD(hudEl, game);
hud.onToggleSound = () => {
  void audio.wake();
  audio.setMuted(!audio.muted);
  if (!audio.muted && game.state.phase !== 'ready') audio.startMusic();
  syncAudioHud();
};
hud.onToggleMusic = () => {
  void audio.wake();
  if (audio.musicOn) audio.stopMusic();
  else audio.startMusic();
  syncAudioHud();
};
function syncAudioHud(): void {
  hud.setAudioState(!audio.muted, audio.musicOn);
  startScreen.setMusicOn(audio.musicOn);
}
const startScreen = new StartScreen(startEl, () => startRun());
syncAudioHud();
startScreen.onToggleMusic = () => {
  // One tap on the menu unlocks the context *and* starts the loop without launching the run,
  // so the title screen is not silent and 开始游戏 still means "start". State is flipped
  // synchronously; `wake()` is fire-and-forget because a pending resume() must not freeze UI.
  void audio.wake();
  if (audio.musicOn) audio.stopMusic();
  else audio.startMusic();
  syncAudioHud();
};
// Thumbnails are rendered from the live models, so the codex can never drift from them.
// Must run after StartScreen, which is what creates the mount point.
const codexRoot = startEl.querySelector<HTMLElement>('[data-testid="codex-root"]');
if (codexRoot) new ZombieCodex(codexRoot, view.renderer.gl);
const resultPanel = new ResultPanel(
  resultEl,
  () => {
    resultPanel.hide();
    if (!game.nextLevel()) {
      // last level cleared → show the win sheet again with the final numbers
      resultPanel.show('won', game.snapshot());
    }
  },
  () => startRun(),
);
const question = new QuestionPanel(questionEl, (value) => {
  if (game.answer(value)) {
    // keep the sheet up for the hold window; the phase event closes it
    window.setTimeout(() => {
      if (game.state.phase !== 'question') question.hide();
    }, 260);
  }
});

question.onKey = (kind) => {
  void audio.wake().then(() => audio.play(kind === 'submit' ? 'ui' : 'key'));
};
question.onWrong = () => {
  void audio.wake().then(() => audio.play('wrong'));
};

/** `?stats=1` shows draw calls / triangles; the player build shows none of it. */
const showStats = new URLSearchParams(location.search).get('stats') === '1';

function refreshStats(): void {
  const st = view.stats();
  hud.setStats(`calls ${st.calls} · tris ${(st.triangles / 1000).toFixed(1)}k · squad ${st.squad}`);
}
view.showStatsHook = showStats ? refreshStats : null;

const loop = new GameLoop({
  step: (dt) => game.step(dt),
  render: () => {
    view.render();
    if (showStats && frameCounter++ % 6 === 0) refreshStats();
  },
});
let frameCounter = 0;

/* ---------- wiring ---------- */

game.bus.on('phase', (phase) => {
  hud.setVisible(phase !== 'ready');
  switch (phase) {
    case 'marching':
      startScreen.hide();
      question.hide();
      resultPanel.hide();
      break;
    case 'question':
      break;
    case 'clear':
    case 'won':
    case 'lost':
      question.hide();
      resultPanel.show(phase, game.snapshot());
      break;
    default:
      break;
  }
  hud.refresh();
});

game.bus.on('question', (q) => {
  if (q) question.show(q);
  else question.hide();
});

game.bus.on('army', () => hud.refresh());
game.bus.on('gatesPassed', () => hud.refresh());
game.bus.on('level', () => hud.refresh());

function startRun(): void {
  // The start button is the gesture that unlocks audio; the menu music hands over to the run.
  void audio.wake().then(() => {
    audio.play('start');
    audio.startMusic();
    syncAudioHud();
  });
  startScreen.hide();
  hud.setVisible(true);
  resultPanel.hide();
  question.hide();
  game.start();
  loop.resume();
  hud.refresh();
}

/* ---------- input ---------- */

const raycaster = new Raycaster();
const ndc = new Vector2();
const ground = new Plane(new Vector3(0, 1, 0), 0);
const hit = new Vector3();

function aimAt(clientX: number, clientY: number): void {
  const rect = canvas.getBoundingClientRect();
  ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, view.camera.camera);
  if (raycaster.ray.intersectPlane(ground, hit)) game.aim(hit.x);
}

let dragging = false;
canvas.addEventListener('pointerdown', (e) => {
  if (game.state.phase !== 'marching' && game.state.phase !== 'question') return;
  dragging = true;
  canvas.setPointerCapture(e.pointerId);
  aimAt(e.clientX, e.clientY);
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  aimAt(e.clientX, e.clientY);
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(ev, () => {
    dragging = false;
  });
}

window.addEventListener('keydown', (e) => {
  if (question.isOpen) {
    if (e.key >= '0' && e.key <= '9') question.press(e.key);
    else if (e.key === 'Enter') question.submit();
    else if (e.key === 'Backspace') question.press('清除');
    return;
  }
  if (e.key === 'Enter' || e.key === ' ') {
    if (game.state.phase === 'ready') startRun();
    else if (game.state.phase === 'clear') {
      resultPanel.hide();
      if (!game.nextLevel()) resultPanel.show('won', game.snapshot());
    } else if (game.state.phase === 'won' || game.state.phase === 'lost') startRun();
    e.preventDefault();
  }
  if (e.key === 'p' || e.key === 'P') {
    game.togglePause();
    if (loop.isPaused) loop.resume();
    else loop.pause();
  }
});

// A backgrounded tab must not keep marching (legacy used document.hidden per frame).
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    game.pause();
    loop.pause();
    audio.suspend();
  } else if (game.state.phase === 'marching') {
    game.resume();
    loop.resume();
    audio.resume();
  } else {
    audio.resume();
  }
});

/* ---------- resize ---------- */

function fit(): void {
  const rect = host.getBoundingClientRect();
  view.resize(rect.width, rect.height, window.devicePixelRatio || 1);
}
new ResizeObserver(fit).observe(host);
window.addEventListener('orientationchange', fit);
fit();

/* ---------- boot ---------- */

loop.start();
hud.refresh();
void view.warmupAssets().catch((err: unknown) => console.warn('[assets] warmup failed', err));

/* ---------- debug facade (the seam tests drive) ---------- */

export interface DebugFacade {
  state(): Snapshot;
  step(dt: number): void;
  answer(n: number): boolean;
  aim(x: number): void;
  start(): void;
  restart(): void;
  next(): void;
  stats(): ReturnType<GameView['stats']> & { loop: GameLoop['stats']; paused: boolean };
  pause(): void;
  resume(): void;
  setLevel(index: number): void;
  setArmy(army: number): void;
  inspect(): ReturnType<GameView['inspect']>;
  /** Gate-contract probe: opening width, sheet height, clearances. */
  gates(): ReturnType<GameView['gates']>;
  /** Debug only: put the five zombie silhouettes on one line. Returns how many were placed. */
  showHorde(kinds?: readonly string[]): number;
  /**
   * Combat probe: simulated zombies vs. rendered horde bodies, plus the bullet instances the
   * view is drawing. Proves the firefight reaches the screen, not just the rules.
   */
  combat(): ReturnType<GameView['combatView']>;
  clearHorde(): void;
  /**
   * Real on-screen size of a soldier, measured through the live projection matrix,
   * not from a formula: foot (y=0) and helmet top (y=2.5) are projected at the squad's
   * current position and the NDC delta is turned into CSS pixels.
   */
  measure(heightM?: number): {
    heightM: number;
    cssPx: number;
    viewportPx: number;
    percent: number;
    viewHeightM: number;
    aspect: number;
  };
  /**
   * Rigged-squad probe. Null while the GLB has not loaded, which is also the signal that the
   * procedural placeholder is still drawing. `thigh` is the first man's left-thigh quaternion:
   * it changing between calls is the cheap proof that the mixers run.
   */
  rig(): ReturnType<GameView['rig']>;
  /**
   * Rigged-horde probe. Null while the zombie GLBs have not loaded, which is also the signal
   * that the procedural placeholder horde is still drawing. `thigh` is the first zombie's
   * left-thigh quaternion: it changing between calls is the cheap proof the mixers run.
   */
  hordeRig(): ReturnType<GameView['hordeRig']>;
  ready(): boolean;
  /**
   * Audio probe. `ctx` is the real AudioContext state ('running' proves the graph exists,
   * 'suspended' means the browser is still waiting for a gesture); `played` counts the sounds
   * the kit actually synthesised, so a silent build reports 0 while the game is loud.
   */
  audio(): {
    ctx: AudioContextState | 'none';
    muted: boolean;
    musicOn: boolean;
    played: number;
    volume: { sfx: number; music: number };
  };
  /** Debug only: unlock + start the loop from a script (a test cannot fake a user gesture). */
  unlockAudio(): Promise<boolean>;
  /** Debug only: play one named sound, bypassing the rate limiter (per-sound coverage probe). */
  playSfx(name: string): boolean;
  /**
   * Crate probe: the two crates on the road right now (empty when the squad is walking), their
   * armour, and which gate they belong to. `rendered` counts crate meshes actually visible in
   * the scene — the number that proves the boxes reached the screen, not just the rules.
   */
  crates(): {
    gate: number;
    list: Array<{
      gate: number;
      hp: number;
      maxHp: number;
      broken: boolean;
      missed: boolean;
      x: number;
      y: number;
      z: number;
    }>;
    rendered: number;
    shards: { active: boolean; count: number; sample: [number, number, number] | null };
    burst: { x: number; y: number; z: number; visible: boolean } | null;
  };
  /** Head-count pop probe: whether the `+5` / `−3` effect is currently on screen. */
  armyFx(): { active: boolean; delta: number; opacity: number; pops: number; maxDelta: number };
}

const facade: DebugFacade = {
  state: () => game.snapshot(),
  step: (dt) => game.step(dt),
  answer: (n) => game.answer(n),
  aim: (x) => game.aim(x),
  start: () => startRun(),
  restart: () => startRun(),
  next: () => {
    resultPanel.hide();
    game.nextLevel();
  },
  stats: () => ({ ...view.stats(), loop: loop.stats, paused: loop.isPaused }),
  pause: () => {
    game.pause();
    loop.pause();
  },
  resume: () => {
    game.resume();
    loop.resume();
  },
  setLevel: (index) => game.startLevel(index),
  setArmy: (army) => game.debugSetArmy(army),
  inspect: () => view.inspect(),
  gates: () => view.gates(),
  showHorde: (kinds) => view.showHorde(kinds as Parameters<GameView['showHorde']>[0]),
  combat: () => view.combatView(),
  clearHorde: () => view.clearHorde(),
  measure: (heightM = 2.5) => {
    const cam = view.camera.camera;
    const rect = canvas.getBoundingClientRect();
    const s = game.state;
    const foot = new Vector3(s.squadX, 0, s.squadZ).project(cam);
    const top = new Vector3(s.squadX, heightM, s.squadZ).project(cam);
    const cssPx = Math.abs(top.y - foot.y) * 0.5 * rect.height;
    return {
      heightM,
      cssPx,
      viewportPx: rect.height,
      percent: rect.height > 0 ? cssPx / rect.height : 0,
      viewHeightM: cam.top - cam.bottom,
      aspect: rect.height > 0 ? rect.width / rect.height : 0,
    };
  },
  rig: () => view.rig(),
  hordeRig: () => view.hordeRig(),
  ready: () => view.stats().assets.failed === 0,
  audio: () => ({
    ctx: audio.state,
    muted: audio.muted,
    musicOn: audio.musicOn,
    played: audio.played,
    volume: audio.volume,
  }),
  unlockAudio: async () => {
    const ok = await audio.wake();
    audio.startMusic();
    syncAudioHud();
    return ok;
  },
  playSfx: (name) => audio.playNow(name as Parameters<typeof audio.playNow>[0]),
  crates: () => ({
    gate: game.combat.liveCrates[0]?.gate ?? -1,
    list: game.combat.crates.map((c) => ({
      gate: c.gate,
      hp: c.hp,
      maxHp: c.maxHp,
      broken: c.broken,
      missed: c.missed,
      x: c.x,
      y: c.y,
      z: c.z,
    })),
    rendered: view.crates.visibleCount,
    shards: view.crates.shardProbe,
    burst: view.crateBurstOnScreen(),
  }),
  armyFx: () => view.armyFx.probe,
};

declare global {
  interface Window {
    __game: DebugFacade;
    __gameEvents?: GameEvents;
  }
}
window.__game = facade;
