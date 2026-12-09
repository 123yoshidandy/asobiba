/**
 * 遊び方の図：画面と同じ部品（タイル・砂・駒・部品・嵐の目・嵐の目盛り）で、小さな場面を描く（docs/help-pictures.md）
 * 盤は ui.js の tileHtml と同じクラス（board・tile・face・sand・part・pawns）で、数マスだけの盤を組む
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：turn / move / dig / clue / wind / sun / launch
 * ui.js は help.js を読み込むので、ここから ui.js を読み込むと循環する。使う図柄だけを写す
 */

import { PARTS, ROLE_BY_KEY, ACTIONS_PER_TURN, BLOCKED, SAND_TOTAL, METER, LEVELS, DIRS } from './data.js';

const PART = Object.fromEntries(PARTS.map(p => [p.key, p]));
// ui.js の ROLE_MARK と同じ
const ROLE_MARK = { archeologist: '考', climber: '登', explorer: '探', meteorologist: '気', navigator: '航', waterCarrier: '水' };
// ui.js の ICONS（タイルの絵）と同じ
const svg = (body, cls) => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true">${body}</svg>`;
const ICONS = {
    drop: svg('<path d="M12 3c3 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.5 2-5 5-9z"/>', 'tile-icon'),
    launch: svg('<path d="M12 3c3 3 4 7 3 11H9C8 10 9 6 12 3z"/><path d="M9 14l-3 4h4M15 14l3 4h-4"/><circle cx="12" cy="9" r="1.4"/>', 'tile-icon'),
    tunnel: svg('<path d="M4 20V12a8 8 0 0 1 16 0v8"/><path d="M8 20v-7a4 4 0 0 1 8 0v7"/>', 'tile-icon'),
    gear: svg('<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>', 'tile-icon'),
    storm: svg('<path d="M4 9c4-4 12-4 16 0"/><path d="M6 13c3-3 9-3 12 0"/><path d="M9 17c2-1.5 4-1.5 6 0"/>', 'storm-icon')
};
const NAMES = { launch: '発射台', water: '井戸', tunnel: 'トンネル', gear: '遺跡' };

const pawn = (role) => `<span class="pawn" style="--pc:${ROLE_BY_KEY[role].color}">${ROLE_MARK[role]}</span>`;
const part = (key) => `<span class="part" style="--pc:${PART[key].color}">${PART[key].short}</span>`;

// タイル1枚（ui.js の tileHtml と同じ中身）。at：[行, 列]。kind：表の種類（なければ裏）。clue：[部品, 'row'|'col']
function tile([r, c], { kind, clue, sand = 0, pawns = [], parts = [], move = false, ng = false } = {}) {
    let icon = '';
    let label = '';
    if (clue) {
        icon = `<span class="clue" style="--pc:${PART[clue[0]].color}">${PART[clue[0]].short}<i>${clue[1] === 'row' ? '↔' : '↕'}</i></span>`;
        label = clue[1] === 'row' ? 'この行' : 'この列';
    } else if (kind) {
        icon = ICONS[kind === 'water' ? 'drop' : kind];
        label = NAMES[kind];
    }
    const cls = ['tile', kind || clue ? `open k-${clue ? 'clue' : kind}` : 'hidden b-desert', sand >= BLOCKED ? 'blocked' : '', move ? 'can-move' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}" style="--r:${r};--c:${c}"><span class="face">${icon}${label ? `<span class="tl">${label}</span>` : ''}</span>`
        + `${sand > 0 ? `<span class="sand s${Math.min(sand, 4)}"><b>${sand}</b></span>` : ''}${parts.map(part).join('')}`
        + `<span class="pawns">${pawns.map(pawn).join('')}</span>${ng ? '<span class="pic-mark ng">✕</span>' : ''}</div>`;
}
const eye = ([r, c]) => `<div class="storm-eye" style="--r:${r};--c:${c}">${ICONS.storm}</div>`;
// 数マスの盤（rows×cols。cell：マスの大きさを変えるとき）
const board = (rows, cols, cells, cell) => `<div class="board pic-board" style="--rows:${rows};--cols:${cols}${cell ? `;--cell:${cell}px` : ''}" aria-hidden="true">${cells.join('')}</div>`;

const drops = (full, max) => `<span class="drops">${Array.from({ length: max }, (_, i) => `<i class="${i < full ? 'full' : ''}"></i>`).join('')}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const step = (n, body) => `<div class="pic-step"><span class="pic-num">${n}</span>${body}</div>`;

const SCENES = {
    // 手番の流れ：行動4つまで → 嵐の目盛りの枚数だけ嵐のカード
    turn: () => {
        const ladder = METER[3];
        const now = LEVELS.normal.start;
        return row(`<div class="pic-flow">
            ${step(1, `<b>行動×${ACTIONS_PER_TURN}</b>まで`)}
            ${step(2, `<b>嵐のカード</b>を${ladder[now]}枚`)}
        </div><div class="pic-ladder"><b>嵐</b><span class="ladder">${ladder.map((n, i) => `<i class="${i === now ? 'now' : i < now ? 'past' : ''}">${n}</i>`).join('')}<i class="skull">×</i></span></div>${caption([
            '嵐の目盛りの数だけ、嵐のカードを引く（3人・標準の例）',
            '目盛りは「嵐が強まる」で右へ進む。×を越えたら負け'
        ])}`, 'pic-stack');
    },

    // 移動：上下左右。砂2つ以上のタイルには入れない
    move: () => row(`${board(3, 3, [
        tile([0, 1], { sand: 1, move: true }),
        tile([1, 0], { kind: 'gear', move: true }),
        tile([1, 1], { kind: 'tunnel', pawns: ['explorer'] }),
        tile([1, 2], { sand: BLOCKED, ng: true }),
        tile([2, 1], { move: true }),
        tile([0, 0]), tile([0, 2]), tile([2, 0]), tile([2, 2])
    ])}${caption([
        '<b>緑の枠</b>：上下左右のとなりへ',
        `砂が${BLOCKED}つ以上のタイルは<b>ふさがり</b>、入れない（✕）`
    ])}`),

    // 砂を取り除く → 掘り出す
    dig: () => row(`<div class="pic-pair">${board(1, 1, [tile([0, 0], { sand: 1, pawns: ['archeologist'] })])}${arrow}${board(1, 1, [tile([0, 0], { pawns: ['archeologist'] })])}${arrow}${board(1, 1, [tile([0, 0], { kind: 'water', pawns: ['archeologist'] })])}</div>${caption([
        '砂を1つ取り除く → 砂がなければ掘り出して表にする',
        `井戸なら、そこにいる全員が ${drops(2, 2)} 水を2つ得る`
    ])}`, 'pic-stack'),

    // 手がかり：行と列の2枚が表になると、交わるタイルに部品が出る
    clue: () => row(`${board(3, 3, [
        tile([1, 0], { clue: ['propeller', 'row'] }),
        tile([2, 2], { clue: ['propeller', 'col'] }),
        tile([1, 2], { parts: ['propeller'] }),
        tile([0, 0]), tile([0, 1]), tile([0, 2]), tile([1, 1]), tile([2, 0]), tile([2, 1])
    ])}${caption([
        `<b>↔</b> の行と <b>↕</b> の列が交わるタイルに、${PART.propeller.name}が出る`,
        '砂のない自分のタイルで拾う'
    ])}`),

    // 風：嵐の目が矢印の向きに動き、すべり込んだタイルに砂が1つ
    wind: () => row(`<div class="pic-pair">${board(1, 3, [tile([0, 0]), tile([0, 1], { kind: 'gear' }), eye([0, 2])], 42)}<span class="pic-wind">${DIRS.left.arrow}1</span>${board(1, 3, [tile([0, 0]), eye([0, 1]), tile([0, 2], { kind: 'gear', sand: 1 })], 42)}</div>${caption([
        `風 ${DIRS.left.name}${DIRS.left.arrow}1：嵐の目が${DIRS.left.name}へ1マス`,
        'すべり込んだタイルに砂が1つ。駒と部品も一緒に動く'
    ])}`, 'pic-stack'),

    // 日差し：トンネルの中は水が減らない
    sun: () => row(`<div class="pic-pair pic-sun">
        <div class="pic-col">${board(1, 1, [tile([0, 0], { kind: 'tunnel', pawns: ['climber'] })])}${drops(3, 3)}</div>
        <div class="pic-col">${board(1, 1, [tile([0, 0], { kind: 'gear', pawns: ['navigator'] })])}${drops(2, 3)}</div>
    </div>${caption([
        '日差し：トンネル（と日よけ）の外の全員が、水を1つ失う',
        '水が0の人がさらに日差しを受けたら負け'
    ])}`),

    // 勝ちと負け
    launch: () => row(`${board(1, 1, [tile([0, 0], { kind: 'launch', pawns: ['archeologist', 'explorer', 'waterCarrier'] })])}<div class="pic-cap">
        <div><span class="pic-parts">${PARTS.map(p => part(p.key)).join('')}</span></div>
        <div><b>勝ち</b>：部品4つと全員が発射台にそろう</div>
        <div><b>負け</b>：水切れ・砂（${SAND_TOTAL}個）がなくなる・目盛りの×</div>
    </div>`)
};

export const pic = (name) => SCENES[name]();
