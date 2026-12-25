/**
 * 遊び方の図：画面と同じコースのマス（.sq と .bike）で描く。動きは game.js の関数で出す
 * index.html の [data-pic] の中に描く。場面：slip（追い風と疲れ）/ hill（上り坂と下り坂）
 */
import { slipstream, exhausted, moveOf } from './game.js';

const SIZE = 8;
// 後ろの2台と前の1台の間が1マス空いている形
export const SLIP = {
    road: 'f'.repeat(SIZE),
    riders: [{ mark: 'A', seat: 0, pos: 1, lane: 0 }, { mark: 'B', seat: 1, pos: 2, lane: 0 }, { mark: 'C', seat: 2, pos: 4, lane: 0 }]
};
export const HILL = { road: 'ffffuuuu', from: 1, card: 9 };
export const DOWN = { road: 'ddddffff', from: 0, card: 3 };

export function afterSlip() {
    const riders = SLIP.riders.map(r => ({ ...r }));
    slipstream(SLIP.road, riders);
    return riders;
}

const KIND = { f: '', u: '上り', d: '下り' };
const lane = (road, riders, label) => `<div class="pic-road" role="img" aria-label="${label}">${[...road].map((kind, i) =>
    `<span class="sq ${kind}"><em>${KIND[kind]}</em>${riders.filter(r => r.pos === i).map(r => `<span class="bike p${r.seat}">${r.mark}</span>`).join('')}</span>`).join('')}</div>`;
const where = (riders) => riders.map(r => `${r.mark}は${r.pos + 1}マス目`).join('、');

export const SCENES = {
    slip: () => {
        const after = afterSlip();
        const tired = exhausted(after).map(r => r.mark);
        return `<div class="pic"><div class="pic-panel pic-stack"><span class="pic-note">全員が動いたあと（右が前）</span>${lane(SLIP.road, SLIP.riders, where(SLIP.riders))}
            <span class="pic-note">↓ 追い風</span>${lane(SLIP.road, after, where(after))}</div>
            <div class="pic-cap">すき間が1マスだけなので、後ろの2台が1マス進みます。前が空いている<b>${tired.join('と')}</b>は「疲れ」が増えます</div></div>`;
    },
    hill: () => {
        const row = ({ road, from, card }, note) => {
            const move = moveOf(road, from, card);
            return `<span class="pic-note">${note}</span>${lane(road, [{ mark: '始', seat: 0, pos: from }, { mark: '着', seat: 1, pos: from + move }], `札${card}で${move}マス進む`)}<span class="pic-note">札の${card} → <b>${move}マス</b></span>`;
        };
        return `<div class="pic"><div class="pic-panel pic-stack">${row(HILL, '上り坂の手前から')}${row(DOWN, '下り坂から')}</div></div>`;
    }
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
