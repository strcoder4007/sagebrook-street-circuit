import './style.css';
import { Game } from './core/Game';

const canvas = document.querySelector<HTMLCanvasElement>('#game');
const hudRoot = document.querySelector<HTMLElement>('#hud');
if (!canvas || !hudRoot) {
  throw new Error('Missing #game canvas or #hud root in index.html');
}

const game = new Game(canvas, hudRoot);
game.start();
window.__game = game.createDebugApi();

const dispose = (): void => {
  game.dispose();
  delete window.__game;
};

window.addEventListener('beforeunload', dispose, { once: true });
if (import.meta.hot) import.meta.hot.dispose(dispose);
