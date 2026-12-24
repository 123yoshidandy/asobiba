/**
 * 立体の描き方（CSS の 3D）と、なぞった向きから手を決める計算
 * 模型の座標は y が上、CSS は y が下なので、y を反転して置く
 */

import { FACES, NORMALS, geometry, turnOf, moveOf, rotate } from './cube.js';

export const COLOR_STYLE = [
    { name: '白', fill: '#f5f5ef', mark: '●' },
    { name: '赤', fill: '#e0483a', mark: '▲' },
    { name: '緑', fill: '#2f9e5b', mark: '■' },
    { name: '黄', fill: '#f4cf3a', mark: '★' },
    { name: '橙', fill: '#f08a2c', mark: '◆' },
    { name: '青', fill: '#3b72d9', mark: '✚' }
];

export const VIEWS = { front: { x: -30, y: -38 }, back: { x: 30, y: 142 } };

const css = ([x, y, z]) => [x, -y || 0, z];
const FACE_TURN = { F: '', B: 'rotateY(180deg)', R: 'rotateY(90deg)', L: 'rotateY(-90deg)', U: 'rotateX(90deg)', D: 'rotateX(-90deg)' };
const AXIS_CSS = ['rotateX', 'rotateY', 'rotateZ'];

// 画面に映る向き（x は右、y は下、z は手前）
export function project(model, view) {
    const [x, y, z] = css(model);
    const rad = Math.PI / 180;
    const x1 = x * Math.cos(view.y * rad) + z * Math.sin(view.y * rad);
    const z1 = -x * Math.sin(view.y * rad) + z * Math.cos(view.y * rad);
    return [x1, y * Math.cos(view.x * rad) - z1 * Math.sin(view.x * rad), y * Math.sin(view.x * rad) + z1 * Math.cos(view.x * rad)];
}

// ます index を画面の (dx, dy) へなぞったときの手。中の段になるときは 'middle'
export function swipeMove(n, index, dx, dy, view) {
    const { stickers, max } = geometry(n);
    const { pos, normal } = stickers[index];
    let best = null;
    for (let axis = 0; axis < 3; axis++) {
        if (normal[axis] !== 0) continue;
        for (const sign of [1, -1]) {
            const dir = [0, 1, 2].map((i) => (i === axis ? sign : 0));
            const [px, py] = project(dir, view);
            const length = Math.hypot(px, py);
            const score = length > 0.05 ? (px * dx + py * dy) / length : -Infinity;
            if (!best || score > best.score) best = { score, dir };
        }
    }
    // 回る軸は、面の向きと、なぞった向きの外積
    const [a, b, c] = normal;
    const [d, e, f] = best.dir;
    const cross = [b * f - c * e, c * d - a * f, a * e - b * d];
    const axis = cross.findIndex((v) => v !== 0);
    const layer = pos[axis];
    if (Math.abs(layer) !== max) return 'middle';
    return moveOf(axis, Math.sign(layer), cross[axis]);
}

export class CubeView {
    constructor(root) {
        this.root = root;
        this.view = { ...VIEWS.front };
        this.n = 0;
    }

    setView(view) {
        this.view = { ...view };
        if (this.cube) this.cube.style.transform = `rotateX(${view.x}deg) rotateY(${view.y}deg)`;
    }

    // 大きさに合わせて作り直す
    layout(n) {
        const side = Math.max(120, Math.floor(Math.min(this.root.clientWidth, this.root.clientHeight) * 0.56));
        this.n = n;
        this.side = side;
        this.root.innerHTML = '';
        this.cube = document.createElement('div');
        this.cube.className = 'cube';
        this.root.append(this.cube);
        const size = side / n;
        const { stickers, max } = geometry(n);
        this.items = stickers.map((s, i) => {
            const el = document.createElement('div');
            el.className = 'sticker';
            el.dataset.index = i;
            const at = css(s.pos.map((v, k) => (s.normal[k] ? s.normal[k] * n : v) * size / 2));
            el.style.width = el.style.height = `${size}px`;
            el.style.margin = `${-size / 2}px 0 0 ${-size / 2}px`;
            el.style.fontSize = `${size * 0.36}px`;
            el.own = `translate3d(${at[0]}px, ${at[1]}px, ${at[2]}px) ${FACE_TURN[s.face]}`;
            el.style.transform = el.own;
            el.append(document.createElement('span'));
            this.cube.append(el);
            return el;
        });
        this.max = max;
        this.setView(this.view);
    }

    paint(colors) {
        this.items.forEach((el, i) => {
            const style = COLOR_STYLE[colors[i]];
            el.firstChild.style.background = style.fill;
            el.firstChild.textContent = style.mark;
            el.setAttribute('aria-label', style.name);
        });
    }

    // 回る層だけを動かしてから、done を呼ぶ
    animate(move, ms, done) {
        const { axis, side, quarter } = turnOf(move);
        const { stickers, max } = geometry(this.n);
        const angle = quarter * 90 * (axis === 1 ? 1 : -1);
        const size = this.side / this.n;
        // 切れ目の内側をふさぐ黒い板（回る側と、残る側）
        const offset = [0, 1, 2].map((i) => (i === axis ? side * (this.n - 2) * size / 2 : 0));
        const at = css(offset);
        const plate = () => {
            const el = document.createElement('div');
            el.className = 'plate';
            el.style.width = el.style.height = `${this.side}px`;
            el.style.margin = `${-this.side / 2}px 0 0 ${-this.side / 2}px`;
            const face = FACES.find((f) => NORMALS[f][axis] === 1);
            el.own = `translate3d(${at[0]}px, ${at[1]}px, ${at[2]}px) ${FACE_TURN[face]}`;
            el.style.transform = el.own;
            this.cube.append(el);
            return el;
        };
        const still = plate();
        const turning = plate();
        const moving = this.items.filter((_, i) => rotate(stickers[i].pos, axis, 0)[axis] === side * max);
        const name = AXIS_CSS[axis];
        const animations = [...moving, turning].map((el) => el.animate(
            [{ transform: `${name}(0deg) ${el.own}` }, { transform: `${name}(${angle}deg) ${el.own}` }],
            { duration: ms, easing: 'ease-in-out', fill: 'forwards' }
        ));
        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            animations.forEach((a) => a.cancel());
            still.remove();
            turning.remove();
            done();
        };
        animations.at(-1).onfinish = finish;
        setTimeout(finish, ms + 300);
    }
}
