/**
 * 一筆書きの画面
 * 点から指でなぞって、線に沿って進む。なぞっている間は下書きを描くだけで、指を離したときに1回だけ入力を送る（待ったも1回）
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { edgeKey, edgeSet } from './logic.js';

// 盤の下の一言の高さ（出ていないときも空けておき、盤を動かさない）
const NOTE_HEIGHT = 20;
const PAD = 0.45;       // 端の点の外の余白（点の間隔を1とする）
const SNAP = 0.4;       // 指がこの近さに来たら、その点を通る

const CSS = `
.ostroke { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; width: 100%; height: 100%; }
.ostroke svg { display: block; touch-action: none; cursor: pointer; }
.ostroke .bg { fill: var(--cell-bg); stroke: var(--line); stroke-width: 1; }
.ostroke .edge { stroke: var(--ink); stroke-opacity: .28; stroke-width: .11; stroke-linecap: round; }
.ostroke .done { fill: none; stroke: var(--accent); stroke-width: .15; stroke-linecap: round; stroke-linejoin: round; }
.ostroke .hint-edge { stroke: var(--hint); stroke-width: .09; stroke-linecap: round; stroke-dasharray: .02 .16; }
.ostroke .node { fill: var(--paper); stroke: var(--ink); stroke-width: .05; }
.ostroke .node.on { fill: var(--accent); stroke: var(--accent-strong); }
.ostroke .node.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: .08; }
.ostroke .start { fill: none; stroke: var(--accent-strong); stroke-width: .045; stroke-dasharray: .09 .07; }
.ostroke .tip { fill: none; stroke: var(--accent-strong); stroke-width: .07; }
.ostroke .note { flex: none; margin: 0; height: ${NOTE_HEIGHT}px; line-height: ${NOTE_HEIGHT}px; font-size: 13px; color: var(--ink-soft); white-space: nowrap; }
.ostroke.solved .bg { stroke: var(--accent-strong); stroke-width: 3; }
`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('one-stroke', CSS);
    const { width: w, height: h } = puzzle;
    const all = edgeSet(puzzle);
    const nodes = [...new Set(puzzle.edges.flat())].sort((a, b) => a - b);
    const vw = w - 1 + PAD * 2;
    const vh = h - 1 + PAD * 2;
    let state = initial;
    let decoration = {};
    let drag = null; // { pointer, path, at, moved, tapClear }

    const root = el('div', { class: 'ostroke' });
    const board = svg('svg', { viewBox: `${-PAD} ${-PAD} ${vw} ${vh}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);
    const note = readOnly ? null : el('p', { class: 'note', 'aria-live': 'polite' });
    if (note) root.append(note);
    container.replaceChildren(root);

    const pos = (node) => [node % w, Math.floor(node / w)];
    board.append(svg('rect', { class: 'bg', x: -PAD + 0.02, y: -PAD + 0.02, width: vw - 0.04, height: vh - 0.04, rx: 0.15, 'vector-effect': 'non-scaling-stroke' }));
    for (const [a, b] of puzzle.edges) {
        const [x1, y1] = pos(a);
        const [x2, y2] = pos(b);
        board.append(svg('line', { class: 'edge', x1, y1, x2, y2 }));
    }
    const pathLayer = svg('g');
    const nodeLayer = svg('g');
    const markLayer = svg('g');
    board.append(pathLayer, nodeLayer, markLayer);
    const dots = new Map(nodes.map(node => {
        const [cx, cy] = pos(node);
        const dot = svg('circle', { class: 'node', cx, cy, r: 0.13, 'data-node': node });
        nodeLayer.append(dot);
        return [node, dot];
    }));

    const stopObserving = observeSize(container, ({ width, height }) => {
        const unit = Math.min(width / vw, (height - (readOnly ? 0 : NOTE_HEIGHT + 4)) / vh, 110);
        board.setAttribute('width', Math.floor(unit * vw));
        board.setAttribute('height', Math.floor(unit * vh));
    });

    const paint = () => {
        const path = drag ? drag.path : state.paths[0];
        const lit = decoration.highlight ?? [];
        const drawn = [];
        if (path.length > 1) drawn.push(svg('polyline', { class: 'done', points: path.map(node => pos(node).join(',')).join(' ') }));
        if (lit.length === 2) {
            const [x1, y1] = pos(lit[0]);
            const [x2, y2] = pos(lit[1]);
            drawn.push(svg('line', { class: 'hint-edge', x1, y1, x2, y2 }));
        }
        pathLayer.replaceChildren(...drawn);
        const on = new Set(path);
        dots.forEach((dot, node) => {
            dot.classList.toggle('on', on.has(node));
            // ヒントは、進む先の点（1点だけなら、その点）を光らせる
            dot.classList.toggle('recommended', lit.length > 0 && lit[lit.length - 1] === node);
        });
        const marks = [];
        if (path.length) {
            const [sx, sy] = pos(path[0]);
            marks.push(svg('circle', { class: 'start', cx: sx, cy: sy, r: 0.27 }));
            const [tx, ty] = pos(path[path.length - 1]);
            marks.push(svg('circle', { class: 'tip', cx: tx, cy: ty, r: 0.21 }));
        }
        markLayer.replaceChildren(...marks);
        if (note) {
            const rest = puzzle.edges.length - Math.max(0, path.length - 1);
            const end = path[path.length - 1];
            const used = new Set(path.slice(1).map((node, i) => edgeKey(path[i], node)));
            const stuck = path.length > 1 && rest > 0 && !nodes.some(node => all.has(edgeKey(end, node)) && !used.has(edgeKey(end, node)));
            note.textContent = rest === 0 ? '' : stuck ? `行き止まりです（残り${rest}本）` : `残り${rest}本`;
        }
        root.classList.toggle('solved', Boolean(decoration.solved));
    };

    // 指の位置（点の間隔を1、左上の点を 0, 0）
    const toBoard = (event) => {
        const rect = board.getBoundingClientRect();
        return [(event.clientX - rect.left) / (rect.width / vw) - PAD, (event.clientY - rect.top) / (rect.height / vh) - PAD];
    };
    const nodeAt = (x, y, range) => {
        const c = Math.round(x);
        const r = Math.round(y);
        if (c < 0 || r < 0 || c >= w || r >= h || Math.hypot(x - c, y - r) > range) return -1;
        const node = r * w + c;
        return dots.has(node) ? node : -1;
    };
    const canGo = (path, node) => {
        const end = path[path.length - 1];
        const key = edgeKey(end, node);
        return all.has(key) && !path.slice(1).some((to, i) => edgeKey(path[i], to) === key);
    };

    // 今の下書きに、点を足すか、1つ戻す
    const visit = (node) => {
        const path = drag.path;
        if (node === path[path.length - 1]) return false;
        if (node === path[path.length - 2]) path.pop();
        else if (canGo(path, node)) path.push(node);
        else return false;
        return true;
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || decoration.solved || event.button > 0 || drag) return;
        const at = toBoard(event);
        const node = nodeAt(...at, 0.5);
        if (node < 0) return;
        const now = state.paths[0];
        const path = now.slice();
        const end = path[path.length - 1];
        let moved = false;
        if (!path.length) path.push(node);
        else if (node !== end) {
            if (canGo(path, node)) {
                path.push(node);
                moved = true;
            } else if (node === path[path.length - 2]) {
                path.pop();
                moved = true;
            } else if (path.length === 1) path[0] = node;
            else {
                if (note) note.textContent = '線の先（丸い輪）から続けます';
                return;
            }
        }
        event.preventDefault();
        board.setPointerCapture?.(event.pointerId);
        // 始めの点だけのときに、その点を押すと消す
        drag = { pointer: event.pointerId, path, at, moved, tapClear: now.length === 1 && node === end };
        paint();
    });
    board.addEventListener('pointermove', (event) => {
        if (!drag || event.pointerId !== drag.pointer) return;
        const points = event.getCoalescedEvents?.() ?? [];
        let changed = false;
        for (const point of points.length ? points : [event]) {
            const [x, y] = toBoard(point);
            const [x0, y0] = drag.at;
            // 速くなぞっても点を飛ばさないように、前の位置との間も調べる
            const steps = Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / 0.2));
            for (let i = 1; i <= steps; i++) {
                const node = nodeAt(x0 + ((x - x0) * i) / steps, y0 + ((y - y0) * i) / steps, SNAP);
                if (node >= 0 && visit(node)) changed = true;
            }
            drag.at = [x, y];
        }
        if (changed) {
            drag.moved = true;
            paint();
        }
    });
    board.addEventListener('pointerup', (event) => {
        if (!drag || event.pointerId !== drag.pointer) return;
        const { path, moved, tapClear } = drag;
        drag = null;
        onInput({ type: 'path', cells: tapClear && !moved ? [] : path });
        paint();
    });
    board.addEventListener('pointercancel', (event) => {
        if (!drag || event.pointerId !== drag.pointer) return;
        drag = null;
        paint();
    });

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
