/**
 * 将棋の起動
 */

import UI from './ui.js';
import * as Motion from './motion/motion.js';

// 動きの速さ：駒の動きの長さに倍率を掛け、「なし」なら動かさない
const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
applyScale();
Motion.onSpeedChange(applyScale);
Motion.mountSpeedSetting(document.querySelector('#motion-setting'), { label: '' });

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は2本指の操作を止める）
// touchmove は止めない（passive でない touchmove があると、スクロールの始まりが遅れるため）
document.addEventListener('gesturestart', event => event.preventDefault());
// 長押しでメニューを出さない（入力欄はない）
document.addEventListener('contextmenu', event => event.preventDefault());

const ui = new UI();
ui.showTitle();
// 確かめるときに、ページの外から状態を見られるようにする
window.__app = ui;
// 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
ui.online.boot();

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(registration => {
        const urls = [location.href, ...performance.getEntriesByType('resource').map(entry => entry.name)];
        registration.active?.postMessage({ type: 'cache-urls', urls });
    }).catch(() => {});
}
