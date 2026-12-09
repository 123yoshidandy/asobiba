/**
 * 遊び方の図：本物のボード（art.js の boardSvg）を描き、viewBox で左上の角を切り取って小さな場面にする
 * help.js の文字列に ${pic('…')} で入れる（docs/help-pictures.md）
 * 置けるか・置けない理由・点数は、ゲームと同じ placementError・scoreBoard・NETWORK_POINTS から引く
 *   場面：turn / connect / station / exits / penalty
 */

import { boardSvg, tileSvg, BOARD_VIEW } from './art.js';
import { SIZE, index, shapeOf, placementError } from './tiles.js';
import { scoreBoard, NETWORK_POINTS } from './scoring.js';

const M = (BOARD_VIEW - SIZE * 100) / 2; // 盤のまわりの余白（art.js の M と同じ）
const CELL_PX = 46;                     // 図の中の1マスの大きさ（px）

// 辺の種類（[上, 右, 下, 左]。undefined はどちらでもよい）に合う向き
function orient(kind, want) {
    for (let o = 0; o < 8; o++) {
        const edges = shapeOf(kind, o).edges;
        if (want.every((w, d) => w === undefined || edges[d] === w)) return o;
    }
    throw new Error(`向きがない：${kind}`);
}
const R = 'road', L = 'rail', N = null;

// cells の一覧 [[x, y, 種類, 辺の種類]] からボードを作る
function cellsOf(list) {
    const cells = Array(SIZE * SIZE).fill(null);
    list.forEach(([x, y, kind, want]) => { cells[index(x, y)] = { kind, o: orient(kind, want) }; });
    return cells;
}

// ボードの左上 w×h マスを切り取る（外の出口も入れる）。extra：SVG に重ねる印
function corner(cells, { w = 2, h = 2, preview = null, extra = '' } = {}) {
    const svg = boardSvg(cells, { small: true, preview });
    const vw = M + w * 100 + 6, vh = M + h * 100 + 6;
    return svg
        .replace(`viewBox="0 0 ${BOARD_VIEW} ${BOARD_VIEW}"`, `viewBox="0 0 ${vw} ${vh}" width="${Math.round(vw / 100 * CELL_PX)}" height="${Math.round(vh / 100 * CELL_PX)}"`)
        .replace('class="board-svg small" role="img" aria-label="ボード"', 'class="pic-board" aria-hidden="true"')
        .replace('</svg>', `${extra}</svg>`);
}

// 置いたときの姿（ゲームと同じ判定で ok を決める）
function previewOf(cells, x, y, kind, want) {
    const o = orient(kind, want);
    const error = placementError(cells, kind, x, y, o);
    return { preview: { x, y, kind, o, ok: !error }, error };
}

const panel = (body, note = '') => `<div class="pic-panel">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const OK = '<span class="pic-tag ok">○ 描ける</span>';
const NG = '<span class="pic-tag ng">✕ 描けない</span>';
const tile = (kind, o) => `<span class="help-tile">${tileSvg(kind, o)}</span>`;

// 出口つきの例：道の出口（上の2列目）・線路の出口（上の4列目・左の2行目）の3つがつながる
const NETWORK = cellsOf([
    [1, 0, 'road-t', [R, R, N, R]],
    [0, 0, 'road-curve', [N, R, R, N]],
    [0, 1, 'station-curve', [R, N, N, L]],
    [2, 0, 'road-straight', [N, R, N, R]],
    [3, 0, 'station-curve', [L, N, N, R]]
]);

const SCENES = {
    // ダイスの目は、回しても裏返してもよい
    turn: () => `<div class="pic">${panel(`<div class="pic-tiles">${tile('station-curve', 0)}</div>`, '目')}${arrow}${panel(`<div class="pic-tiles">${tile('station-curve', 1)}${tile('station-curve', 4)}</div>`, '回す・裏返す')}${caption([
        'どれも同じ目として描ける'
    ])}</div>`,

    // 出口か、描いてある道・線路につなげる。出口と同じ種類だけ
    connect: () => {
        const empty = Array(SIZE * SIZE).fill(null);
        const good = previewOf(empty, 1, 0, 'road-straight', [R, N, R, N]);
        const bad = previewOf(empty, 1, 0, 'rail-straight', [L, N, L, N]);
        return `<div class="pic">${panel(corner(empty, { preview: good.preview }), OK)}${panel(corner(empty, { preview: bad.preview }), NG)}${caption([
            '上の出口は道：道ならつながる',
            `線路は ✕（${bad.error}）`
        ])}</div>`;
    },

    // 道と線路は、駅でつなぐ
    station: () => {
        const cells = cellsOf([[1, 0, 'road-straight', [R, N, R, N]]]);
        const bad = previewOf(cells, 1, 1, 'rail-straight', [L, N, L, N]);
        const good = previewOf(cells, 1, 1, 'station-straight', [R, N, L, N]);
        return `<div class="pic">${panel(corner(cells, { preview: bad.preview }), NG)}${panel(corner(cells, { preview: good.preview }), OK)}${caption([
            '道の下に線路は ✕（駅が要る）',
            '駅（黒い四角）なら、道と線路がつながる'
        ])}</div>`;
    },

    // 出口のつながりと、一番長い道
    exits: () => {
        const score = scoreBoard(NETWORK);
        const count = score.networks[0];
        return `<div class="pic">${panel(corner(NETWORK, { w: 4, h: 2 }))}${caption([
            `出口${count}つが1つのつながり → <b>${NETWORK_POINTS[count]}点</b>`,
            `道の一番長い流れ ${score.road}マス → <b>${score.road}点</b>`
        ])}</div>`;
    },

    // 減点：どこにもつながっていない端
    penalty: () => {
        const cells = cellsOf([[1, 0, 'road-t', [R, R, N, R]]]);
        const { errors } = scoreBoard(cells);
        const end = (x) => `<g class="pic-end"><circle cx="${x}" cy="${M + 50}" r="17"/><text x="${x}" y="${M + 50}">−1</text></g>`;
        return `<div class="pic">${panel(corner(cells, { w: 3, h: 1, extra: end(M + 100) + end(M + 200) }))}${caption([
            `つながっていない端 ${errors}つ → <b>−${errors}点</b>`,
            '外周に向いた端は減点しない'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
