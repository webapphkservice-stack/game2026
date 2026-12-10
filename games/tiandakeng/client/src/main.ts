import { play } from '@egret/engine/play';
import { App } from './app';

const app = new App();
const container = document.getElementById('app') ?? undefined;

try {
  await play({
    width: 1280,
    height: 720,
    portrait: { width: 720, height: 1280 },
    background: 0x071310,
    fit: 'fixedNarrow',
    backend: 'webgl2',
    parent: container,
    setup(game) {
      app.init(game);
    },
    update(seconds) {
      app.update(seconds);
    },
    arrange() {
      app.arrange();
    },
    onError(error) {
      console.error('[填大坑]', error);
    },
  });
} catch (error) {
  console.error('[填大坑] 启动失败', error);
  if (container) {
    const message = document.createElement('div');
    message.style.cssText =
      'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#f0c76b;font:16px/1.6 "PingFang SC",sans-serif;text-align:center;padding:24px;';
    message.textContent = '游戏启动失败，请刷新页面重试。也可能是浏览器不支持 WebGL2 / WebGPU。';
    container.appendChild(message);
  }
}
