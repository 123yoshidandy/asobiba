/**
 * 遊び方の図：盤面と同じ部品（区画・竹・水路・庭師・パンダ・改良の印・目標カード）で、小さな場面を描く（docs/help-pictures.md）
 * 盤面は本物の BoardView で描き（タイトルの絵と同じ）、viewBox で場面の区画だけを切り取る
 * 光る印は、盤面の .cand・.fresh が動くので、図では動かない枠（.pic-hl・.pic-new）を上に重ねる
 * 遊び方は index.html に直書きなので、[data-pic] の中に renderHelpPictures(root) で描く（main.js の初期化で1回）
 *   場面：plot / irrigate / gardener / panda / improve / objectives / end
 */

import BoardView, { hexCenter, improvementIcon, TILE_COLORS } from './board.js';
import { CARDS, COLOR_NAMES, IMPROVEMENT_NAMES, MAX_BAMBOO, EMPEROR_POINTS, OBJECTIVES_TO_END, SHAPES } from './data.js';

const R = 40; // 区画の大きさ（board.js と同じ）
const PX = 0.62; // viewBox の 1 を何 px で描くか（区画の幅 43px ほど）
// 竹の色（board.js の BAMBOO_COLORS と同じ）
const BAMBOO = { green: '#3f8f2f', yellow: '#c99a12', pink: '#d0507a' };

// board.js の hexPoints と同じ（尖った頭の六角形）
function hexPoints(cx, cy, size) {
    return Array.from({ length: 6 }, (_, i) => {
        const a = Math.PI / 180 * (60 * i - 30);
        return `${(cx + size * Math.cos(a)).toFixed(1)},${(cy + size * Math.sin(a)).toFixed(1)}`;
    }).join(' ');
}

const tile = (q, r, color, bamboo = 0, irrigated = true, improvement = null) => ({ q, r, color, bamboo, irrigated, improvement });
const POND = tile(0, 0, 'pond', 0, false);

// 庭の一部。state：BoardView の render に渡すもの。hl：金の枠、fresh：白の枠（伸びた・新しい）、ng：✕、path：駒の進む道 [[q,r], [q,r]]
function garden(state, { spots = [], hl = [], fresh = [], ng = [], path = null, extra = [] } = {}, px = PX) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const view = new BoardView(svg, { onTap: () => {} });
    view.render({ channels: [], gardener: [0, 0], panda: [0, 0], ...state }, { spots });
    const world = svg.querySelector('.world');
    let over = '';
    hl.forEach(([q, r]) => { const [x, y] = hexCenter(q, r); over += `<polygon class="pic-hl" points="${hexPoints(x, y, R - 3)}"/>`; });
    fresh.forEach(([q, r]) => { const [x, y] = hexCenter(q, r); over += `<polygon class="pic-new" points="${hexPoints(x, y, R - 3)}"/>`; });
    ng.forEach(([q, r]) => {
        const [x, y] = hexCenter(q, r);
        over += `<polygon class="pic-empty" points="${hexPoints(x, y, R - 2)}"/><g class="pic-ng" transform="translate(${x} ${y})"><circle r="11"/><path d="M-5-5l10 10M5-5l-10 10"/></g>`;
    });
    if (path) {
        const [[x1, y1], [x2, y2]] = path.map(([q, r]) => hexCenter(q, r));
        over += `<line class="pic-path" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    }
    world.insertAdjacentHTML('beforeend', over);
    // 駒を線より上に
    world.querySelectorAll('.piece-slot').forEach(node => world.append(node));
    const cells = [...state.tiles.map(t => [t.q, t.r]), ...spots, ...ng, ...extra];
    const xs = cells.map(([q, r]) => hexCenter(q, r)[0]);
    const ys = cells.map(([q, r]) => hexCenter(q, r)[1]);
    const minX = Math.min(...xs) - R;
    const minY = Math.min(...ys) - R - 4;
    const w = Math.max(...xs) + R - minX;
    const h = Math.max(...ys) + R + 4 - minY;
    svg.setAttribute('viewBox', `${minX.toFixed(1)} ${minY.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`);
    svg.setAttribute('class', 'pic-garden');
    svg.setAttribute('width', Math.round(w * px));
    svg.setAttribute('height', Math.round(h * px));
    svg.setAttribute('aria-hidden', 'true');
    return svg.outerHTML;
}

// 色だけに頼らない印（main.js の colorMark と同じ）
function colorMark(color, x, y, s = 1) {
    if (color === 'yellow') return `<circle cx="${x}" cy="${y}" r="${1.4 * s}" fill="#fff"/>`;
    if (color === 'pink') return `<path d="M${x - 2.5 * s} ${y}h${5 * s}" stroke="#fff" stroke-width="${1.4 * s}"/>`;
    return '';
}

// main.js の bambooIcon と同じ（竹の節を縦に積む）
function bambooIcon(color, n, w = 7) {
    let html = `<svg class="bamboo-icon" viewBox="0 0 ${w + 2} ${n * 5 + 2}" width="${w + 2}" height="${n * 5 + 2}" aria-hidden="true">`;
    for (let i = 0; i < n; i++) html += `<rect x="1" y="${1 + i * 5}" width="${w}" height="4.4" rx="1" fill="${BAMBOO[color]}"/>${colorMark(color, 1 + w / 2, 3.2 + i * 5, w / 7)}`;
    return `${html}</svg>`;
}

// 区画の目標の形（main.js の shapeSvg と同じ描き方。回さずに描く）
function shapeSvg(card, size = 7) {
    const pts = SHAPES[card.shape].map(([q, r]) => [size * Math.sqrt(3) * (q + r / 2), size * 1.5 * r]);
    const minX = Math.min(...pts.map(p => p[0])) - size;
    const maxX = Math.max(...pts.map(p => p[0])) + size;
    const minY = Math.min(...pts.map(p => p[1])) - size;
    const maxY = Math.max(...pts.map(p => p[1])) + size;
    const body = pts.map(([x, y], i) => `<polygon points="${hexPoints(x, y, size - 0.6)}" fill="${TILE_COLORS[card.colors[i]]}" stroke="rgba(0,0,0,0.35)" stroke-width="0.8"/>${colorMark(card.colors[i], x, y)}`).join('');
    return `<svg class="shape" viewBox="${minX.toFixed(1)} ${minY.toFixed(1)} ${(maxX - minX).toFixed(1)} ${(maxY - minY).toFixed(1)}" width="${(maxX - minX).toFixed(0)}" height="${(maxY - minY).toFixed(0)}" aria-hidden="true">${body}</svg>`;
}

const impIcon = (kind) => `<svg class="pic-imp" viewBox="-10 -10 20 20" aria-hidden="true">${improvementIcon(kind, 0, 0, 1)}</svg>`;

// 目標カード（main.js の cardHtml と同じ形。押せないので span）
function card(id) {
    const c = CARDS[id];
    const names = { plot: '区画', gardener: '庭師', panda: 'パンダ' };
    const body = c.type === 'plot' ? shapeSvg(c)
        : c.type === 'gardener' ? `<span class="gbody">${bambooIcon(c.color, c.height, 6)}${impIcon(c.improvement)}</span>`
            : `<span class="pbody">${['green', 'yellow', 'pink'].filter(k => c.need[k]).map(k => bambooIcon(k, c.need[k])).join('')}</span>`;
    return `<span class="obj ${c.type} pic-obj"><span class="obj-head"><span class="obj-type">${names[c.type]}</span><span class="obj-pts">${c.points}</span></span><span class="obj-body">${body}</span></span>`;
}
const findCard = (test) => Object.keys(CARDS).find(id => test(CARDS[id]));

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

const SCENES = {
    // 区画：池の隣か、置いた2枚の隣
    plot: () => row(`${garden({
        tiles: [POND, tile(1, 0, 'green', 1), tile(0, 1, 'yellow', 1)]
    }, { spots: [[1, -1], [0, -1], [-1, 0], [-1, 1], [1, 1]], ng: [[2, 0]] })}${caption([
        '池の隣か、置いた区画<b>2枚</b>の隣（点線の所）に置く',
        '1枚の隣だけ（✕）には置けない'
    ])}`),

    // 灌漑：水路が届くと灌漑され、初めてなら竹が1つ生える
    irrigate: () => row(`${garden({
        tiles: [POND, tile(1, 0, 'green', 1), tile(1, -1, 'yellow', 1), tile(2, -1, 'pink', 1), tile(2, 0, 'green', 0, false)],
        channels: [[[1, 0], [1, -1]], [[1, 0], [2, -1]]]
    }, { fresh: [[2, -1]] })}${caption([
        '池から続く水路（青い線）で、桃の区画が灌漑された（白い枠）',
        '初めて灌漑されると、竹が1つ生える',
        '灌漑されていない区画（右下）では竹が伸びない'
    ])}`, 'pic-stack'),

    // 庭師：まっすぐ進み、止まった区画と隣の同じ色の竹が1つ伸びる
    gardener: () => row(`${garden({
        tiles: [POND, tile(1, 0, 'green', 2), tile(2, 0, 'green', 3, true, 'watershed'), tile(2, -1, 'yellow', 1, true, 'watershed'), tile(1, 1, 'green', 0, false)],
        gardener: [2, 0]
    }, { fresh: [[1, 0], [2, 0]], path: [[0, 0], [2, 0]] })}${caption([
        '止まった区画と隣の<b>同じ色</b>の竹が1つ伸びる（白い枠）',
        `黄と、灌漑されていない区画は伸びない（最大${MAX_BAMBOO}本）`
    ])}`),

    // パンダ：まっすぐ進み、止まった区画の竹を1つ食べる。囲いの区画は食べられない
    panda: () => row(`${garden({
        tiles: [POND, tile(1, 0, 'pink', 2), tile(2, 0, 'pink', 2), tile(0, 1, 'green', 2, true, 'enclosure')],
        panda: [2, 0]
    }, { fresh: [[2, 0]], path: [[0, 0], [2, 0]] })}${caption([
        `止まった区画の竹を1つ食べる ${arrow} ${bambooIcon('pink', 1)} 手元へ`,
        `${impIcon('enclosure')}${IMPROVEMENT_NAMES.enclosure}の区画では食べられない`
    ])}`),

    // 改良の印
    improve: () => row(`<div class="pic-imps">
        <span>${impIcon('watershed')}<b>${IMPROVEMENT_NAMES.watershed}</b>水路なしで灌漑</span>
        <span>${impIcon('enclosure')}<b>${IMPROVEMENT_NAMES.enclosure}</b>パンダが食べられない</span>
        <span>${impIcon('fertilizer')}<b>${IMPROVEMENT_NAMES.fertilizer}</b>伸びるとき2つ ${bambooIcon('green', 2, 6)}</span>
    </div>`, 'pic-plain'),

    // 目標の3種類（右上の数字が点）
    objectives: () => {
        const plot = findCard(c => c.type === 'plot' && c.shape === 'triangle' && c.colors.every(k => k === 'green'));
        const gardener = findCard(c => c.type === 'gardener' && c.color === 'yellow' && c.improvement === 'fertilizer');
        const panda = findCard(c => c.type === 'panda' && c.need.green === 1);
        const g = CARDS[gardener];
        return row(`<div class="pic-objs">${card(plot)}${card(gardener)}${card(panda)}</div>${caption([
            `区画：${COLOR_NAMES.green}の区画3枚を三角に（回してよい）`,
            `庭師：${IMPROVEMENT_NAMES[g.improvement]}のある${COLOR_NAMES[g.color]}の区画に竹${g.height}本`,
            'パンダ：食べた竹を3色1つずつ使う。右上の数字が点'
        ])}`, 'pic-stack');
    },

    // 終わり
    end: () => row(caption([
        `最初に目標を 2人${OBJECTIVES_TO_END[2]}枚・3人${OBJECTIVES_TO_END[3]}枚・4人${OBJECTIVES_TO_END[4]}枚達成した人に`,
        `皇帝のカード <b>+${EMPEROR_POINTS}点</b> ${arrow} ほかの人はあと1回ずつ`
    ]), 'pic-plain')
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (scene) node.outerHTML = scene();
    });
}
