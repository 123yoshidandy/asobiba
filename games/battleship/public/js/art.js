/**
 * 海戦ゲームの絵（すべて SVG。画像ファイルは使わない）
 * - 海は、1マス 30 の単位で描く。左と上に、列（A〜J）と行（1〜10）の名前を置く（labels）
 * - 艦：船体（船首がとがる）と甲板。横なら右が船首、縦なら下が船首
 * - はずれ：水柱（盛り上がる水と、飛ぶしずく）と波紋。命中：炎（外側の赤とだいだい・内側の黄色）と光
 * - 画面の海（ui.js）と、遊び方の図（help-pictures.js）が、同じ drawSea で描く
 */

export const CELL = 30;
export const MARGIN = 16;
const NS = 'http://www.w3.org/2000/svg';
const COLS = 'ABCDEFGHIJ';

export function el(name, attrs = {}, parent = null) {
    const node = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    parent?.appendChild(node);
    return node;
}

// マス (i) の左上（labels の有無で、名前の分だけずれる）
export const origin = (i, labels = true) => (labels ? MARGIN : 0) + i * CELL;
export const center = (i, labels = true) => origin(i, labels) + CELL / 2;

// 船体の形（横向き。長さ len マス、高さ 1 マス）
function hullPath(len) {
    const w = len * CELL;
    return `M5 7 H${w - 15} L${w - 4} 15 L${w - 15} 23 H5 Q3 23 3 21 V9 Q3 7 5 7 Z`;
}

// 艦を1隻描く。state：'ship'（自分の艦）・'wreck'（沈んだ艦）・'reveal'（終わってから見せる相手の艦）
function drawShip(parent, ship, state, labels) {
    const { x, y, o, len } = ship;
    const ox = origin(x, labels);
    const oy = origin(y, labels);
    const g = el('g', { class: `ship ${state}`, transform: o === 'h' ? `translate(${ox} ${oy})` : `translate(${ox + CELL} ${oy}) rotate(90)` }, parent);
    el('path', { class: 'hull', d: hullPath(len) }, g);
    // 甲板：中央の線と、艦橋
    el('path', { class: 'deck', d: `M9 15 H${len * CELL - 20}` }, g);
    el('rect', { class: 'bridge', x: Math.max(10, len * CELL * 0.3), y: 11, width: 11, height: 8, rx: 2 }, g);
    if (len >= 4) el('rect', { class: 'bridge', x: len * CELL * 0.58, y: 12, width: 8, height: 6, rx: 2 }, g);
    return g;
}

// はずれ：水柱と波紋
function drawMiss(parent, cx, cy, fresh) {
    const g = el('g', { class: `shot miss${fresh ? ' new' : ''}`, transform: `translate(${cx} ${cy})` }, parent);
    el('circle', { class: 'ring', r: 11 }, g);
    el('path', { class: 'column', d: 'M-4 8 Q-5 -2 0 -10 Q5 -2 4 8 Z' }, g);
    el('circle', { class: 'drop', cx: -8, cy: -4, r: 2 }, g);
    el('circle', { class: 'drop', cx: 8, cy: -3, r: 1.8 }, g);
    el('circle', { class: 'drop', cx: 1, cy: -13, r: 1.8 }, g);
}

// 命中：炎
function drawHit(parent, cx, cy, fresh) {
    const g = el('g', { class: `shot hit${fresh ? ' new' : ''}`, transform: `translate(${cx} ${cy})` }, parent);
    el('circle', { class: 'glow', r: 12 }, g);
    const flame = el('g', { class: 'flame' }, g);
    el('path', { class: 'flame-out', d: 'M0 11 C-9 9 -10 0 -5 -5 C-4 -1 -2 0 -1 -1 C-2 -7 1 -10 3 -14 C4 -8 10 -3 9 4 C8 8 4 11 0 11 Z' }, flame);
    el('path', { class: 'flame-in', d: 'M0 10 C-5 8 -5 3 -1 -1 C0 3 2 3 3 2 C6 5 5 9 0 10 Z' }, flame);
}

/**
 * 海を svg に描く（描き直すたびに中身を消す）
 * opts:
 *   cols・rows   マスの数（既定 10）
 *   labels       列と行の名前を出すか（既定 true）
 *   ships        [{ x, y, o, len, state }] 艦（state は 'ship'・'wreck'・'reveal'）
 *   shots        [{ x, y, v }] 撃った結果（v は 1 = はずれ、2 = 命中）
 *   fresh        新しい弾の 'x,y' の集合（現れる動きを付ける）
 *   target       { x, y } 狙っているマス（照準）。配列なら、それぞれに付ける
 *   hint         { x, y } ヒントのマス（配列も可）
 *   preview      { cells: [{ x, y }], ok } 艦を置く前の姿
 *   targets      [{ x, y }] 撃てるマスの印（遊び方の図で使う）
 *   last         [{ x, y }] 直前の番に撃たれたマスの枠
 */
export function drawSea(svg, opts = {}) {
    const { cols = 10, rows = 10, labels = true, ships = [], shots = [], fresh = null, hint = null, preview = null, targets = [], last = [] } = opts;
    const w = (labels ? MARGIN : 0) + cols * CELL;
    const h = (labels ? MARGIN : 0) + rows * CELL;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.classList.add('sea');
    svg.replaceChildren();
    const water = el('g', { class: 'waters' }, svg);
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            el('rect', { class: 'water', x: origin(x, labels), y: origin(y, labels), width: CELL, height: CELL }, water);
        }
    }
    if (labels) {
        for (let x = 0; x < cols; x++) el('text', { class: 'label', x: center(x), y: MARGIN / 2 + 1 }, svg).textContent = COLS[x];
        for (let y = 0; y < rows; y++) el('text', { class: 'label', x: MARGIN / 2, y: center(y) + 1 }, svg).textContent = String(y + 1);
    }
    for (const t of targets) {
        el('circle', { class: 'target-dot', cx: center(t.x, labels), cy: center(t.y, labels), r: 5 }, svg);
    }
    ships.forEach(ship => drawShip(svg, ship, ship.state ?? 'ship', labels));
    for (const s of shots) {
        const cx = center(s.x, labels);
        const cy = center(s.y, labels);
        const isNew = fresh?.has(`${s.x},${s.y}`) ?? false;
        if (s.v === 2) drawHit(svg, cx, cy, isNew);
        else drawMiss(svg, cx, cy, isNew);
    }
    // 直前の番に撃たれたマス（撃った側の公開の情報だけ）
    for (const c of last) {
        el('rect', { class: 'last-shot', x: origin(c.x, labels) + 2, y: origin(c.y, labels) + 2, width: CELL - 4, height: CELL - 4, rx: 5 }, svg);
    }
    if (preview) {
        for (const c of preview.cells) {
            if (c.x < 0 || c.y < 0 || c.x >= cols || c.y >= rows) continue;
            el('rect', { class: `preview ${preview.ok ? 'ok' : 'ng'}`, x: origin(c.x, labels) + 1.5, y: origin(c.y, labels) + 1.5, width: CELL - 3, height: CELL - 3, rx: 5 }, svg);
        }
    }
    for (const c of [hint ?? []].flat()) {
        el('rect', { class: 'suggested-cell', x: origin(c.x, labels) + 2, y: origin(c.y, labels) + 2, width: CELL - 4, height: CELL - 4, rx: 5 }, svg);
    }
    for (const target of [opts.target ?? []].flat()) {
        const cx = center(target.x, labels);
        const cy = center(target.y, labels);
        const g = el('g', { class: 'crosshair' }, svg);
        el('rect', { class: 'frame', x: origin(target.x, labels) + 1.5, y: origin(target.y, labels) + 1.5, width: CELL - 3, height: CELL - 3, rx: 4 }, g);
        el('circle', { cx, cy, r: 8 }, g);
        el('path', { d: `M${cx - 13} ${cy}H${cx - 4}M${cx + 4} ${cy}H${cx + 13}M${cx} ${cy - 13}V${cy - 4}M${cx} ${cy + 4}V${cy + 13}` }, g);
    }
    return svg;
}

// 新しい海の svg 要素
export function seaSvg(opts = {}) {
    const svg = el('svg', { 'aria-hidden': 'true' });
    return drawSea(svg, opts);
}
