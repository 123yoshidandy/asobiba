/**
 * 遊び方の図：盤と同じ駒（ui.js の pieceSvg）と板で描く。崩れるかは physics.js で動かして確かめる
 * index.html の [data-pic] の中に描く。場面：points（駒の点）/ pull（引き出す・崩れ）
 */
import { KINDS } from './game.js';
import { BOARD, runDrag, encodePath } from './physics.js';

// 同じ点の駒をまとめる（点の高い順）
export const GROUPS = [...new Set(Object.values(KINDS).map(k => k.point))].sort((a, b) => b - a)
    .map(point => ({ point, kinds: Object.keys(KINDS).filter(k => KINDS[k].point === point) }));

const at = (id, kind, x, y) => ({ id, kind, x, y, z: id, turn: 0, out: false });
// 右のふちに向けて引く例。good は前があいている、bad は前に別の駒がある
export const EXAMPLES = {
    good: [at(0, 'gin', 270, 160), at(1, 'fu', 268, 205)],
    bad: [at(0, 'gin', 250, 160), at(1, 'fu', 290, 165)]
};

// 先頭の駒を、右へ少しずつ盤の外まで引く
export function pull(pieces) {
    const [piece] = pieces;
    const points = [];
    for (let x = piece.x + 2; x <= BOARD + 4; x += 2) points.push([x, piece.y]);
    return runDrag(pieces, piece.id, encodePath(points));
}

const crop = (pieces, pieceSvg, label, mark) => `<svg class="pic-board" viewBox="205 110 150 120" role="img" aria-label="${label}">
    <rect class="wood" x="0" y="0" width="${BOARD}" height="${BOARD}"/>${pieces.map(p => pieceSvg(p, p === pieces[0] ? 'held' : '')).join('')}
    <path class="pic-arrow" d="M${pieces[0].x + 16} 135 H345 m-9 -7 l10 7 l-10 7"/>${mark}</svg>`;

export const SCENES = {
    points: (pieceSvg) => `<div class="pic">${GROUPS.map(({ point, kinds }) => `<span class="pic-group"><span class="pic-row">${kinds.map((kind, id) =>
        `<svg viewBox="-20 -23 40 46" width="34" height="39" role="img" aria-label="${KINDS[kind].name} ${point}点">${pieceSvg({ id, kind, x: 0, y: 0, turn: 0 })}</svg>`).join('')}</span><b>${point}点</b></span>`).join('')}</div>`,
    pull: (pieceSvg) => {
        const figure = (name, text, label) => `<span class="pic-group">${crop(EXAMPLES[name], pieceSvg, label, '')}<b>${text}</b></span>`;
        return `<div class="pic">${figure('good', pull(EXAMPLES.good).status === 'taken' ? '○ 取れる' : '✕ 崩れ', '前があいている駒を、盤の外まで引く')}${figure('bad', pull(EXAMPLES.bad).status === 'fail' ? '✕ 崩れ' : '○ 取れる', '引く先に別の駒があると、押してしまう')}
            <span class="pic-note">右は、引く先の歩を押して動かすので崩れます</span></div>`;
    }
};

export function renderHelpPictures(root, pieceSvg) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw(pieceSvg);
    });
}
