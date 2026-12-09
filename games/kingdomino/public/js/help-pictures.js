/**
 * 遊び方の図：画面と同じ部品（地形のマス・ドミノ・並びの札・王様、index.html の symbol と同じクラス）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：lines / turn / connect / limit / score / bonus
 */

import { DOMINOES, BONUS, KINGDOM_SIZE } from './game.js';

// main.js の PLAYER_COLORS の初めの2色と同じ（main.js は読み込むと画面を作り始めるので、ここに写す）
const COLORS = ['#e0559a', '#2f6fd0'];

// main.js の crownsHtml・tileHtml・kingHtml・dominoHtml と同じ
const crowns = (n) => n ? `<span class="crowns">${'<svg class="crown" aria-hidden="true"><use href="#crown"/></svg>'.repeat(n)}</span>` : '';
const tile = (terrain, n = 0) => `<span class="tile"${terrain === 'castle' ? ` style="color:${COLORS[0]}"` : ''}><svg class="art" aria-hidden="true"><use href="#t-${terrain}"/></svg>${crowns(n)}</span>`;
const king = (seat) => `<span class="king" style="--pc:${COLORS[seat]}"><svg aria-hidden="true"><use href="#crown-plain"/></svg></span>`;
const domino = (id) => `<span class="domino">${DOMINOES[id].halves.map(h => tile(h.terrain, h.crowns)).join('')}</span>`;

// 並びの札（cls：pic-sel で金の枠、pic-gone で王様が離れた札）
const card = (id, seat = null, cls = '') => `<span class="card${cls ? ` ${cls}` : ''}">${domino(id)}<span class="num">${id}</span>${seat === null ? '' : king(seat)}</span>`;
const line = (label, cards) => `<div class="line-row"><span class="row-label">${label}</span><div class="cards">${cards.join('')}</div></div>`;

// 王国の小さな格子（main.js の sampleHtml と同じ書き方。印：* は置いたドミノ、~ は薄く、x は置けない）
const L = { C: 'castle', W: 'wheat', F: 'forest', L: 'lake', G: 'grass', S: 'swamp', M: 'mine' };
function grid(rows) {
    const cells = rows.map(row => row.split(' ').map(t => {
        if (t === '.') return '<span class="cell empty"></span>';
        const marks = t.replace(/[A-Z0-9]/g, '');
        const body = t.replace(/[^A-Z0-9]/g, '');
        const cls = [marks.includes('*') ? 'pic-new' : '', marks.includes('~') ? 'pic-dim' : '', marks.includes('x') ? 'pic-ng' : ''].filter(Boolean).join(' ');
        return `<span class="cell filled${cls ? ` ${cls}` : ''}">${tile(L[body[0]], Number(body.slice(1) || 0))}</span>`;
    }).join('')).join('');
    return `<div class="sample small" style="--cols:${rows[0].split(' ').length}">${cells}</div>`;
}

const panel = (body, cls = '') => `<div class="pic-panel${cls ? ` ${cls}` : ''}">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const OK = '<span class="pic-mark ok" aria-label="置ける">○</span>';
const NG = '<span class="pic-mark ng" aria-label="置けない">✕</span>';

const SCENES = {
    // 並び：番号の小さい順に左から。2人なら王様は2つずつ
    lines: () => `<div class="pic pic-stack">${panel(line('次', [card(4), card(19), card(31), card(46)]), 'pic-col')}${caption([
        '番号の小さい順に、左から並ぶ',
        `番号が大きいほど王冠${crowns(1)}が多い`
    ])}</div>`,

    // 手番：「次」から選んで王様を移し、離れたドミノを王国へ
    turn: () => `<div class="pic pic-stack">${panel(`${line('今', [card(9, null, 'pic-gone'), card(22, 1), card(28, 0), card(40, 1)])}
        ${line('次', [card(4), card(19, 0, 'pic-sel'), card(31), card(46)])}`, 'pic-col')}${caption([
        '① 「今」の左の王様から、「次」の札に移る',
        '② 王様が離れた 9 を、自分の王国に置く'
    ])}</div>`,

    // つながり：城か同じ地形に接していれば置ける
    connect: () => {
        const item = (rows, mark, text) => `<div class="pic-item">${panel(`${grid(rows)}${mark}`)}<span>${text}</span></div>`;
        return `<div class="pic pic-items">${item(['F*1 L* .', 'F C .'], OK, '森と森が接する')}${item(['L* L* .', '. F C'], NG, '湖が、湖にも城にも<br>接していない')}</div>`;
    },

    // 5×5：城を含めて5マスを超えて広げられない
    limit: () => `<div class="pic">${panel(`${grid(['W W C F F L~x'])}`)}${caption([
        `城を含めて横${KINGDOM_SIZE}マスまで`,
        '6マス目（✕）には置けない'
    ])}</div>`,

    // 得点：領域のマス数 × 王冠
    score: () => `<div class="pic">${panel(grid([
        'F F1 F L~',
        'F F1 C L~',
        'W~ W~ W~ L1~'
    ]))}${caption([
        '森が5マス、王冠が2つ',
        '5 × 2 = <b>10点</b>',
        '王冠のない領域は0点'
    ])}</div>`,

    // 追加ルール：中王国と調和
    bonus: () => `<div class="pic">${panel(grid([
        'F F1 L L1 L',
        'F W W L G',
        'W1 W C G G1',
        'S W M2 M G',
        'S1 S W W W'
    ]), 'pic-small')}${caption([
        `城が真ん中：中王国 <b>+${BONUS.middleKingdom}点</b>`,
        `1枚も捨てない：調和 <b>+${BONUS.harmony}点</b>`
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
