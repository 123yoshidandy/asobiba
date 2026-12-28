/**
 * 囲碁の起動
 */

import UI from './ui.js';
import * as Motion from './motion/motion.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は2本指の操作を止める）
// touchmove は止めない（passive でない touchmove があると、スクロールの始まりが遅れるため）
preventZoom();
// 長押しでメニューを出さない（入力欄はない）
document.addEventListener('contextmenu', event => event.preventDefault());

// 動きの速さを、CSS（--motion-scale・data-motion）に伝える
const paintMotion = () => {
    document.documentElement.style.setProperty('--motion-scale', Motion.speedScale());
    document.documentElement.dataset.motion = Motion.enabled() ? 'normal' : 'off';
};
paintMotion();
Motion.onSpeedChange(paintMotion);

const ui = new UI();
ui.showTitle();
// 詰碁の画面と問題は、最初に開くときに読む（読んだあとのボタンは TsumeUI が受ける）
let tsume = null;
const openTsume = document.querySelector('#open-tsume');
openTsume.addEventListener('click', () => {
    if (tsume) return;
    tsume = import('./tsume-ui.js').then(({ default: TsumeUI }) => {
        new TsumeUI(ui).showList();
        tsume = true;
    }).catch((error) => {
        // 読めなかった import はブラウザが覚えるので、次に押したときはページごと読み直す
        console.error(error);
        openTsume.textContent = '読み込めません。押すと開き直します';
        openTsume.addEventListener('click', () => location.reload(), { once: true });
    });
});
// 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
ui.online.boot();
// 確かめるときに、ページの外から状態を見られるようにする
window.__app = ui;

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
