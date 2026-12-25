/**
 * どうぶつ市の起動
 */

import UI from './ui.js';
import * as Motion from './motion/motion.js';
import { renderHelpPictures } from './help-pictures.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない
preventZoom();

// 動きの速さを、CSS（--motion-scale・data-motion）に伝える
const paintMotion = () => {
    document.documentElement.style.setProperty('--motion-scale', Motion.speedScale());
    document.documentElement.dataset.motion = Motion.enabled() ? 'normal' : 'off';
};
paintMotion();
Motion.onSpeedChange(paintMotion);

renderHelpPictures(document.getElementById('help'));
const ui = new UI();
ui.showTitle();
// 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
ui.online.boot();
// 確かめるときに、ページの外から状態を見られるようにする
window.__app = ui;

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
