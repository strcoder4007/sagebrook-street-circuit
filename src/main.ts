import './style.css';
import { Game } from './core/Game';
import type { QualityPreset } from './core/Renderer';

function showFatalError(): void {
  const mount = document.getElementById('app') ?? document.body;
  mount.innerHTML = `
    <div class="fatal" role="alert">
      <div class="fatal__card">
        <span class="fatal__eyebrow">Sagebrook Street Circuit</span>
        <h1>This circuit needs WebGL 2</h1>
        <p>Your browser could not create a WebGL 2 graphics context, so the 3D scene cannot start.</p>
        <p>Try a recent desktop version of Chrome, Edge, Firefox or Safari with hardware acceleration enabled, then reload.</p>
      </div>
    </div>
  `;
}

const canvas = document.querySelector<HTMLCanvasElement>('#game');
const hudRoot = document.querySelector<HTMLElement>('#hud');

if (!canvas || !hudRoot) {
  showFatalError();
} else {
  try {
    const quality: QualityPreset =
      new URLSearchParams(window.location.search).get('quality') === 'low' ? 'low' : 'high';
    const game = new Game(canvas, hudRoot, { quality });
    game.start();

    // The teleport/debug helpers are development-only and omitted from production bundles.
    if (import.meta.env.DEV) window.__game = game.createDebugApi();

    const dispose = (): void => {
      game.dispose();
      delete window.__game;
    };
    window.addEventListener('beforeunload', dispose, { once: true });
    if (import.meta.hot) import.meta.hot.dispose(dispose);
  } catch (error) {
    console.error('Failed to start Sagebrook Street Circuit', error);
    showFatalError();
  }
}
