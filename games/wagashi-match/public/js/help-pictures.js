/**
 * 遊び方の図。ゲームの画面と同じ和菓子（art.js）で、小さな盤を描く
 * 入れ替えたあとに何が消えて、どんな特別な和菓子ができるかは、ルールの関数（game.js の applyCommand）で決める。手で決めない
 *
 * 場面：match（3つ並べる）・four（4つ消し）・corner（L字・T字）・five（5つ消し）・line（ラインが働く）・star（金平糖が働く）
 *       chain（連鎖）・modes（3つのモード）
 */

import { createGame, applyCommand, MODES, MODE_IDS, POINTS, SPECIAL } from './game.js';
import { tileHtml } from './art.js';

// 和菓子の種類の番号（game.js の KIND_NAMES の順）
const [SAKURA, DAIFUKU, DANGO, YOKAN, DORA, KINTSUBA] = [0, 1, 2, 3, 4, 5];
const STAR = 6;

// 入れ替える前の盤（rows は和菓子の種類の並び。special は { マス: 特別 }）と、入れ替える2つのマス
export const SETUPS = {
    match: { rows: [[SAKURA, SAKURA, DAIFUKU, SAKURA, DANGO], [DANGO, YOKAN, DORA, DAIFUKU, YOKAN]], swap: [2, 3], expect: { cleared: 3, special: SPECIAL.NONE } },
    four: { rows: [[SAKURA, SAKURA, DAIFUKU, SAKURA, YOKAN], [DORA, DAIFUKU, SAKURA, DANGO, DORA]], swap: [2, 7], expect: { cleared: 3, special: SPECIAL.ROW } },
    corner: {
        rows: [[SAKURA, DANGO, YOKAN, DAIFUKU], [SAKURA, YOKAN, DAIFUKU, DANGO], [DAIFUKU, SAKURA, SAKURA, YOKAN], [SAKURA, DAIFUKU, DANGO, DORA]],
        swap: [8, 12], expect: { cleared: 4, special: SPECIAL.BOMB }
    },
    five: { rows: [[SAKURA, SAKURA, DAIFUKU, SAKURA, SAKURA], [DANGO, YOKAN, SAKURA, DANGO, YOKAN]], swap: [2, 7], expect: { cleared: 4, special: SPECIAL.STAR } },
    line: {
        rows: [[DANGO, YOKAN, SAKURA, DORA, KINTSUBA], [SAKURA, SAKURA, DAIFUKU, DANGO, YOKAN], [DAIFUKU, DORA, KINTSUBA, DANGO, YOKAN]],
        specials: { 5: SPECIAL.ROW }, swap: [2, 7], expect: { cleared: 5, special: SPECIAL.NONE }
    },
    star: {
        rows: [[DAIFUKU, SAKURA, DAIFUKU, DANGO], [STAR, DAIFUKU, YOKAN, SAKURA], [DANGO, SAKURA, DAIFUKU, YOKAN]],
        specials: { 4: SPECIAL.STAR }, swap: [4, 5], expect: { cleared: 5, special: SPECIAL.NONE }
    }
};

// 場面の局面を作り、入れ替える。返り値：{ cols, before, after, swap, gone, spawns }（before・after は { tiles, specials }。after は最初に消えたあと）
export function playScene(setup) {
    const cols = setup.rows[0].length;
    const rows = setup.rows.length;
    const game = { ...createGame({ seed: 1 }), cols, rows, tiles: setup.rows.flat(), specials: setup.rows.flat().map((_, i) => setup.specials?.[i] ?? SPECIAL.NONE) };
    const before = { tiles: game.tiles.slice(), specials: game.specials.slice() };
    const { events } = applyCommand(game, { type: 'swap', a: setup.swap[0], b: setup.swap[1] });
    const clear = events.find(event => event.type === 'clear');
    return { cols, rows, before, after: { tiles: clear.tiles, specials: clear.specials }, swap: setup.swap, gone: clear.cells, spawns: clear.spawns };
}

const CELL = 30;

// 小さな盤の HTML（hot：枠で目立たせるマス）
function miniBoard({ cols, rows }, { tiles, specials }, hot = []) {
    const cells = tiles.map((kind, cell) => (kind < 0 ? '' : `<span class="mini-cell${hot.includes(cell) ? ' pic-on' : ''}" style="left:${(cell % cols) * CELL}px;top:${Math.floor(cell / cols) * CELL}px">${tileHtml(kind, specials[cell])}</span>`)).join('');
    return `<div class="mini" style="width:${cols * CELL}px;height:${rows * CELL}px">${cells}</div>`;
}

// 入れ替える前 → 消えたあと の2枚の盤と、ひとこと
function pair(name, caption) {
    const scene = playScene(SETUPS[name]);
    return `<div class="pic-card">${miniBoard(scene, scene.before, scene.swap)}<span class="pic-note">入れ替える</span></div>
        <span class="pic-arrow" aria-hidden="true">→</span>
        <div class="pic-card">${miniBoard(scene, scene.after, scene.spawns.map(spawn => spawn.cell))}<span class="pic-note">消えたあと</span></div>
        <div class="pic-cap">${caption}</div>`;
}

const SCENES = {
    match: () => pair('match', '隣り合う2つを入れ替えて、同じ種類を<b>縦か横に3つ以上</b>並べると消えます。'),
    four: () => pair('four', '<b>4つ</b>並べると、<b>ライン</b>（矢印つき）ができます。消えるときに、横か縦の1列をまるごと消します。'),
    corner: () => pair('corner', '<b>L字・T字</b>に並べると、<b>花火</b>（点線の輪）ができます。消えるときに、まわりの3×3を消します。'),
    five: () => pair('five', '<b>5つ</b>並べると、<b>金平糖</b>ができます。入れ替えた相手と同じ種類を、盤から全部消します。'),
    line: () => pair('line', '特別な和菓子は、<b>3つ並べて消す</b>と働きます。これはラインが働いて、1列が消えるところです。'),
    star: () => pair('star', '金平糖は、<b>どの和菓子とでも</b>入れ替えられます。入れ替えた相手と同じ種類が、盤から全部消えます。'),

    chain: () => `<span class="pic-chip">1連鎖 ×1</span><span class="pic-arrow" aria-hidden="true">→</span><span class="pic-chip">2連鎖 ×2</span><span class="pic-arrow" aria-hidden="true">→</span><span class="pic-chip">3連鎖 ×3</span>
        <div class="pic-cap">消えたあと、落ちてきた和菓子がまた並ぶと<b>連鎖</b>です。1つ消すごとに ${POINTS.piece} 点で、連鎖の回数をかけます。</div>`,

    modes: () => `<table class="pic-table">
        <tr><th></th>${MODE_IDS.map(id => `<th>${MODES[id].label}</th>`).join('')}</tr>
        <tr><th>終わり</th><td>${MODES.moves.moves}手</td><td>${MODES.time.seconds}秒</td><td>なし</td></tr>
        <tr><th>めあて</th><td>${MODES.moves.target}点</td><td>高得点</td><td>のんびり</td></tr>
    </table>`
};

// [data-pic] の中身を入れる（起動のときに1回）
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const scene = SCENES[el.dataset.pic];
        if (!scene) return;
        el.className = 'pic';
        el.innerHTML = scene();
    });
}
