// games/numberlink からコピーしたファイル。ここでは直さず、games/numberlink で直してから同期する
/**
 * ナンバーリンクの画面
 * 数字からなぞって線を引く。線の途中（か端）からなぞると、そこまでを残して引き直す。数字を押して離すと、その線を消す
 * 途中まで引いた線があるとき、反対の数字からなぞってその線に届くと、1本につなぐ（入力は、ふつうの path と同じ）
 * なぞっている間は下書きを描くだけで、指を離したときに1回だけ入力（{ type: 'path', pair, cells }）を送る（元に戻すも1回）
 */

import { injectStyle, el, svg, observeSize, cellAt, cellsBetween } from '../common/dom.js';
import { endGrid, isAdjacent, layPath, graphOf, toNodes, turnsOnBridge } from './logic.js';
import * as Motion from '../../motion/motion.js';

// 盤の下の一言の高さ（出ていないときも空けておき、盤を動かさない）
const NOTE_HEIGHT = 20;

const CSS = `
.nlink { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; width: 100%; height: 100%; }
.nlink svg { display: block; touch-action: none; cursor: pointer; }
.nlink .bg { fill: var(--cell-bg); stroke: var(--ink); stroke-width: 2; }
.nlink .grid { stroke: var(--line); stroke-width: 1; }
.nlink .cell-mark { fill: transparent; }
.nlink .cell-mark.empty:not(.recommended) { fill: var(--ink); fill-opacity: .12; }
.nlink .cell-mark.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 2; }
.nlink .path { fill: none; stroke-linecap: round; stroke-linejoin: round; }
.nlink .path.error { stroke-dasharray: 2 6; }
.nlink .path.waiting { opacity: .35; }
.nlink .bridge-bg { fill: var(--ink); fill-opacity: .1; }
.nlink .over-gap { stroke: var(--cell-bg); stroke-width: .54; }
.nlink .rail { fill: none; stroke: var(--ink); stroke-width: 2; stroke-linecap: round; pointer-events: none; }
.nlink .hint-path { fill: none; stroke: var(--hint); stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1 7; opacity: .9; }
.nlink .end circle { stroke: var(--paper); stroke-width: 2; }
.nlink .end text { fill: #fff; font-weight: 800; text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; }
.nlink .note { flex: none; margin: 0; height: ${NOTE_HEIGHT}px; line-height: ${NOTE_HEIGHT}px; font-size: 13px; color: var(--ink-soft); white-space: nowrap; }
.nlink.solved .bg { stroke: var(--accent-strong); }
`;

// 数字ごとの色（となりの番号どうしが似た色にならない並び）。9番め以降は明るさを大きく変えて、前の色と見分けられるようにする
const COLORS = ['#d9534f', '#2f7bbf', '#3d9a50', '#e0912f', '#8a5cc2', '#1f9e9a', '#c2507f', '#7a8a2a', '#8a4513', '#2b3a8c', '#23262e', '#e6bd00', '#62c6e8', '#f29ac4', '#98cc38'];
// 明るい色の丸は、数字を濃い色で書く
const LIGHT = new Set(['#e6bd00', '#62c6e8', '#f29ac4', '#98cc38']);
export const colorOf = (pair) => COLORS[pair % COLORS.length];

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('numberlink', CSS);
    const { width: w, height: h, ends } = puzzle;
    const owners = endGrid(puzzle);
    const bridges = puzzle.bridges ?? [];
    const { nodes: nodeCount } = graphOf(puzzle);
    let state = initial;
    let decoration = {};
    let drag = null; // { pair, cells, fromEnd, moved, left, at, other, join }（left は指が始めのマスから出たか。at は指の位置。other は反対の数字から引いてある途中の線、join はそこにつないだ位置）

    const root = el('div', { class: 'nlink' });
    const board = svg('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = readOnly ? null : el('p', { class: 'note', 'aria-live': 'polite' });
    if (note) root.append(note);
    container.replaceChildren(root);

    const center = (cell) => [(cell % w) + 0.5, Math.floor(cell / w) + 0.5];
    const pointsOf = (cells) => cells.map(cell => center(cell).join(',')).join(' ');

    // 動かない部分：背景・罫線・マスの印（ヒント）
    board.append(svg('rect', { class: 'bg', x: 0, y: 0, width: w, height: h, 'vector-effect': 'non-scaling-stroke' }));
    for (let c = 1; c < w; c++) board.append(svg('line', { class: 'grid', x1: c, y1: 0, x2: c, y2: h, 'vector-effect': 'non-scaling-stroke' }));
    for (let r = 1; r < h; r++) board.append(svg('line', { class: 'grid', x1: 0, y1: r, x2: w, y2: r, 'vector-effect': 'non-scaling-stroke' }));
    const marks = Array.from({ length: w * h }, (_, i) => {
        const mark = svg('rect', { class: 'cell-mark', x: (i % w) + 0.06, y: Math.floor(i / w) + 0.06, width: 0.88, height: 0.88, rx: 0.12, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        board.append(mark);
        return mark;
    });
    for (const cell of bridges) {
        board.append(svg('rect', { class: 'bridge-bg', x: (cell % w) + 0.06, y: Math.floor(cell / w) + 0.06, width: 0.88, height: 0.88, rx: 0.12 }));
    }
    const pathLayer = svg('g');
    const hintLayer = svg('g');
    const endLayer = svg('g');
    board.append(pathLayer, hintLayer);
    // 橋の欄干は線の上に描く（たての道が上を通る）
    for (const cell of bridges) {
        const [x, y] = center(cell);
        for (const side of [-1, 1]) {
            const d = `M${x + side * 0.36},${y - 0.42} Q${x + side * 0.2},${y} ${x + side * 0.36},${y + 0.42}`;
            board.append(svg('path', { class: 'rail', d, 'vector-effect': 'non-scaling-stroke' }));
        }
    }
    board.append(endLayer);
    // 数字の組ごと（線がつながったときに目立たせるために持つ）
    const endGroups = ends.map(([a, b], pair) => [a, b].map(cell => {
        const [x, y] = center(cell);
        const group = svg('g', { class: 'end', 'data-pair': pair });
        group.append(svg('circle', { cx: x, cy: y, r: 0.36, fill: colorOf(pair), 'vector-effect': 'non-scaling-stroke' }));
        const label = svg('text', { x, y, 'font-size': pair >= 9 ? 0.36 : 0.44 });
        if (LIGHT.has(colorOf(pair))) label.style.fill = 'var(--ink)';
        label.textContent = String(pair + 1);
        group.append(label);
        endLayer.append(group);
        return group;
    }));

    const stopObserving = observeSize(container, ({ width, height }) => {
        const cell = Math.floor(Math.min(width / w, (height - (readOnly ? 0 : NOTE_HEIGHT + 4)) / h, 64));
        board.setAttribute('width', cell * w);
        board.setAttribute('height', cell * h);
    });

    // 線が両端までつながっているか
    const connected = (path, pair) => path.length > 1 && path.includes(ends[pair][0]) && path.includes(ends[pair][1]);

    const paint = () => {
        // なぞっている間は、下書きの線を引いた形（重なるほかの線は切れる）を描く。数字を押しただけなら、今の線のまま
        const line = drag ? drawn() : null;
        const draft = drag && (drag.moved || !drag.fromEnd) ? (line.length > 1 ? line : []) : null;
        const paths = draft ? layPath(state.paths, drag.pair, draft, puzzle) : state.paths;
        const errors = new Set(decoration.errors ?? []);
        const lines = paths.map((path, pair) => {
            if (path.length < 2) return null;
            return svg('polyline', { class: `path${errors.has(pair) ? ' error' : ''}`, points: pointsOf(path), stroke: colorOf(pair), 'stroke-width': 0.34 });
        }).filter(Boolean);
        // 反対の数字から引いている間は、つなぐ相手の途中の線を薄く残して見せる
        if (draft && drag.other && drag.join < 0) lines.unshift(svg('polyline', { class: 'path waiting', points: pointsOf(drag.other), stroke: colorOf(drag.pair), 'stroke-width': 0.34 }));
        // 橋を通るたての線は、よこの線の上に重ねて描く
        for (const cell of bridges) {
            paths.forEach((path, pair) => {
                const i = path.indexOf(cell);
                if (path.length < 2 || i < 1 || Math.abs(cell - path[i - 1]) !== w) return;
                const from = center(path[i - 1]);
                const to = center(path[i + 1] ?? cell);
                const mid = center(cell);
                const half = (p) => [(p[0] + mid[0]) / 2, (p[1] + mid[1]) / 2].join(',');
                const points = `${half(from)} ${mid.join(',')} ${half(to)}`;
                lines.push(svg('polyline', { class: 'path over-gap', points }),
                    svg('polyline', { class: `path${errors.has(pair) ? ' error' : ''}`, points, stroke: colorOf(pair), 'stroke-width': 0.34 }));
            });
        }
        pathLayer.replaceChildren(...lines);
        const highlight = decoration.highlight ?? [];
        const lit = new Set(highlight);
        // すべての数字がつながったのに、線の通らないマスがあるときは、そのマスに印を付けて数を知らせる
        const empty = new Set();
        if (state.paths.every((path, pair) => connected(path, pair))) {
            const used = new Set(state.paths.flatMap(path => toNodes(puzzle, path)));
            const { cellOf } = graphOf(puzzle);
            for (let i = 0; i < nodeCount; i++) if (!used.has(i)) empty.add(cellOf(i));
        }
        if (note) note.textContent = empty.size ? `線の通らないマスがあと${empty.size}つあります` : '';
        marks.forEach((mark, i) => {
            mark.classList.toggle('recommended', lit.has(i));
            mark.classList.toggle('empty', empty.has(i));
        });
        hintLayer.replaceChildren(...(highlight.length > 1 ? [svg('polyline', { class: 'hint-path', points: pointsOf(highlight), 'stroke-width': 0.14 })] : []));
        root.classList.toggle('solved', Boolean(decoration.solved));
    };

    // 指の位置（マスの大きさを1、盤の左上を 0, 0）
    const toBoard = (event) => {
        const rect = board.getBoundingClientRect();
        return [(event.clientX - rect.left) / (rect.width / w), (event.clientY - rect.top) / (rect.height / h)];
    };

    // 今の下書き（反対の線につないだときは、そこから反対の数字までを足す）
    const drawn = () => (drag.join < 0 ? drag.cells : [...drag.cells, ...drag.other.slice(0, drag.join + 1).reverse()]);

    // 押したマスから、どの線をどこから引くかを決める
    const startDrag = (cell) => {
        if (owners[cell] >= 0) {
            const pair = owners[cell];
            const path = state.paths[pair];
            // 反対の数字から引いた途中の線（両端がつながった線は、引き直す）
            const goal = ends[pair][0] === cell ? ends[pair][1] : ends[pair][0];
            const other = path.length > 1 && path[0] === goal && !path.includes(cell) ? path : null;
            return { pair, cells: [cell], fromEnd: true, other };
        }
        // 橋では2本が通るので、そこが先の線を先にえらぶ
        let pair = state.paths.findIndex(path => path[path.length - 1] === cell);
        if (pair < 0) pair = state.paths.findIndex(path => path.includes(cell));
        if (pair < 0) return null;
        const path = state.paths[pair];
        return { pair, cells: path.slice(0, path.indexOf(cell) + 1), fromEnd: false };
    };

    // 今のマスまで線を伸ばす（戻ったら縮める）。一度に2マス以上飛んだら、同じ行・列なら間を埋める
    const extend = (cell) => {
        const cells = drag.cells;
        const back = cells.indexOf(cell);
        if (back >= 0) {
            cells.length = back + 1;
            drag.join = -1;
            return true;
        }
        if (drag.join >= 0) return false; // つないだあとは、戻るまで伸ばさない
        const last = cells[cells.length - 1];
        const goal = ends[drag.pair][0] === cells[0] ? ends[drag.pair][1] : ends[drag.pair][0];
        if (last === goal && cells.length > 1) return false; // つながったら、それ以上は伸ばさない
        const steps = [];
        if (isAdjacent(w, last, cell)) steps.push(cell);
        else if (Math.floor(last / w) === Math.floor(cell / w) || last % w === cell % w) {
            const delta = Math.floor(last / w) === Math.floor(cell / w) ? Math.sign(cell - last) : Math.sign(cell - last) * w;
            for (let at = last + delta; ; at += delta) {
                steps.push(at);
                if (at === cell) break;
            }
        } else {
            // 角をかすめて、間のマスへは伸ばせずに斜めのマスへ届いたときは、もう一方の角のマスを通る
            const corner = [last - (last % w) + (cell % w), cell - (cell % w) + (last % w)]
                .find(c => isAdjacent(w, last, c) && isAdjacent(w, c, cell) && !cells.includes(c) && owners[c] < 0);
            if (corner === undefined) return false;
            steps.push(corner, cell);
        }
        let changed = false;
        for (const step of steps) {
            if (cells.includes(step) || turnsOnBridge(puzzle, cells, step)) break;
            let meet = drag.other?.indexOf(step) ?? -1;
            // 橋で向きがちがう線は、つながらずに交差する
            if (meet > 0 && bridges.includes(step) && Math.abs(step - drag.other[meet - 1]) !== Math.abs(step - cells[cells.length - 1])) meet = -1;
            if (meet >= 0) {
                drag.join = meet;
                return true;
            }
            if (owners[step] >= 0 && step !== goal) break;
            cells.push(step);
            changed = true;
            if (step === goal) break;
        }
        return changed;
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || decoration.solved || event.button > 0 || drag) return;
        const cell = cellAt(board.getBoundingClientRect(), w, h, event.clientX, event.clientY);
        if (cell < 0) return;
        const start = startDrag(cell);
        if (!start) return;
        event.preventDefault();
        board.setPointerCapture?.(event.pointerId);
        drag = { pointer: event.pointerId, other: null, ...start, join: -1, moved: false, left: false, at: toBoard(event) };
        paint();
    });
    board.addEventListener('pointermove', (event) => {
        if (!drag || event.pointerId !== drag.pointer) return;
        // 速くなぞっても途切れないように、まとめて届く途中の位置も使い、前の位置からの間で通ったマスを順にたどる
        const points = event.getCoalescedEvents?.() ?? [];
        let changed = false;
        for (const point of points.length ? points : [event]) {
            const [x, y] = toBoard(point);
            for (const [c, r] of cellsBetween(...drag.at, x, y)) {
                if (c < 0 || r < 0 || c >= w || r >= h) continue;
                const cell = r * w + c;
                if (cell !== drag.cells[0]) drag.left = true;
                // つないだあとは、下書きの最後のマスに戻っても、つなぐのをやめるために通す
                if ((drag.join >= 0 || cell !== drag.cells[drag.cells.length - 1]) && extend(cell)) changed = true;
            }
            drag.at = [x, y];
        }
        if (changed) {
            drag.moved = true;
            paint();
        }
    });
    const finish = (event) => {
        if (!drag || event.pointerId !== drag.pointer) return;
        const { pair, fromEnd, moved, left } = drag;
        const cells = drawn();
        drag = null;
        // 数字を押して、指がそのマスから出ないまま離したら、その線を消す。出たのに1マスも伸びなかったときは、何もしない
        if (fromEnd && !moved) {
            if (!left) onInput({ type: 'clear', pair });
        } else onInput({ type: 'path', pair, cells: cells.slice() });
        paint();
    };
    board.addEventListener('pointerup', finish);
    // ブラウザに取り消されたなぞりは、何も入れずに捨てる
    board.addEventListener('pointercancel', (event) => {
        if (!drag || event.pointerId !== drag.pointer) return;
        drag = null;
        paint();
    });

    paint();
    return {
        update(next, options = {}) {
            // つながったばかりの線（前の状態ではつながっていなかった組）
            const joined = next.paths.flatMap((path, pair) => (connected(path, pair) && !connected(state.paths[pair], pair) ? [pair] : []));
            state = next;
            decoration = options;
            paint();
            // つないだ数字の組は、軽く目立たせる
            for (const pair of joined) {
                for (const node of endGroups[pair]) {
                    node.style.transformBox = 'fill-box';
                    node.style.transformOrigin = 'center';
                    Motion.pulse(node, { duration: 300, scale: 1.25 });
                }
            }
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
