import { AudioEngine } from './audio';
import { GameController } from './game';
import { InputManager } from './input';
import { RumbleManager } from './rumble';
import { SceneManager } from './scene';
import { UIManager } from './ui';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const uiRoot = document.getElementById('ui-root') as HTMLElement | null;

if (!canvas || !uiRoot) {
  throw new Error('缺少游戏画布或界面挂载节点');
}

const sceneMgr = new SceneManager(canvas);
const rumble = new RumbleManager();
const inputMgr = new InputManager(rumble);
const audio = new AudioEngine();

let uiMgr: UIManager | null = null;
const game = new GameController(sceneMgr, inputMgr, rumble, audio, (state) => {
  uiMgr?.render(state);
});
uiMgr = new UIManager(uiRoot, game);

const handleResize = (): void => {
  const stage = document.getElementById('stage');
  const w = stage ? stage.clientWidth : window.innerWidth;
  const h = stage ? stage.clientHeight : window.innerHeight;
  sceneMgr.resize(w, h);
};

window.addEventListener('resize', handleResize);
handleResize();
