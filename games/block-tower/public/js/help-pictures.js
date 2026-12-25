/**
 * 遊び方の図：画面と同じ塔の絵（board.js の towerSvg）で描く。倒れるかは tower.js の margin で出す
 * index.html の [data-pic] の中に描く。場面：fall（残り方と倒れ方）
 */
import { towerSvg } from './board.js';
import { margin } from './tower.js';

const full = (grips) => ({ b: grips.map(grip => ({ off: 0, grip })), sx: 0, sy: 0 });
const only = (slot) => ({ b: [0, 1, 2].map(s => (s === slot ? { off: 0, grip: 1 } : null)), sx: 0, sy: 0 });
const tower = (bottom) => [bottom, full([1, 1, 1]), full([0, 1, 2])];
export const EXAMPLES = [
    { key: 'three', label: '3本そろった段', tower: tower(full([0, 1, 2])) },
    { key: 'middle', label: '真ん中の1本だけ', tower: tower(only(1)) },
    { key: 'end', label: '端の1本だけ', tower: tower(only(0)) }
];
export const stands = (t) => margin(t) >= 0;

const figure = ({ label, tower: t }) => {
    const svg = towerSvg({ tower: t, loser: null }, 0, {}, false)
        .replace(/<figcaption>[^<]*<\/figcaption>/, `<figcaption>${stands(t) ? '○ 立つ' : '✕ 倒れる'}</figcaption>`)
        .replace(/aria-label="[^"]*"/, `aria-label="いちばん下が${label}の塔。${stands(t) ? '立っている' : '倒れる'}"`);
    return `<span class="pic-group">${svg}<span class="pic-note">下が${label}</span></span>`;
};

export const SCENES = {
    fall: () => `<div class="pic">${EXAMPLES.map(figure).join('')}<span class="pic-note pic-wide">丸の数が固さです（正面から見た絵）</span></div>`
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
