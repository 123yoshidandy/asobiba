/**
 * タングラムの画面
 * 板は指で引いて置く（指で隠れないよう、引いている板は指の少し上に出す）。押すと選べて、下の「回す」「裏返す」で向きを変える
 * 台の下の置き場まで引くと、板が戻る。やさしいは、影に板の境目が一部見える
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { KINDS, NAMES, polygon, floatPoints, centroid, shape, snap, unpackLoops, unpackPoint, validState, toNumber } from './logic.js';
import { markSolved } from './choice.js';

const COLORS = ['#e4574c', '#3b7dd8', '#e8a23a', '#4aa564', '#8a62c2', '#e06fa8', '#2aa6a6'];
const DRAG_DISTANCE = 6;
const LIFT = 56;
const NEAR = 28;

const CSS = `
.seven { display: flex; flex-direction: column; width: 100%; height: 100%; gap: 6px; }
.seven .field { flex: 1; min-height: 0; width: 100%; display: block; touch-action: none; user-select: none; -webkit-user-select: none; }
.seven .shadow { fill: #3d3a35; stroke: #3d3a35; stroke-width: 1.5; stroke-linejoin: round; }
.seven .seam { fill: none; stroke: #fff; stroke-opacity: .65; stroke-width: 1.5; stroke-dasharray: 5 4; }
.seven .tray { fill: var(--accent-soft); }
.seven .piece { stroke: #fff; stroke-width: 1.5; stroke-linejoin: round; cursor: grab; }
.seven .piece.selected { stroke: #111; stroke-width: 3; }
.seven .piece.dragging { opacity: .88; stroke: #111; stroke-width: 2; filter: drop-shadow(0 6px 4px rgba(0, 0, 0, .35)); }
.seven .piece.bad { stroke: #b00020; stroke-width: 3; stroke-dasharray: 6 3; }
.seven .stripe { pointer-events: none; }
.seven .piece.recommended { stroke: var(--hint); stroke-width: 3.5; }
.seven .ghost { fill: rgba(255, 255, 255, .28); stroke: var(--hint); stroke-width: 3; stroke-dasharray: 7 4; pointer-events: none; }
.seven.solved .piece { animation: seven-flash .9s ease-in-out; }
.seven .tools { flex: none; display: flex; justify-content: center; gap: 12px; }
.seven .tools button { min-width: 112px; min-height: 44px; }
.seven .tools button:disabled { opacity: .45; }
.seven .say { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
@keyframes seven-flash { 0%, 100% { filter: brightness(1); } 50% { filter: brightness(1.35); } }
@media (prefers-reduced-motion: reduce) { .seven.solved .piece { animation: none; } }
`;

const pointsText = (points) => points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('seven-plates', CSS);
    let state = initial;
    let decoration = {};
    let selected = null;
    let drag = null;
    let size = { width: 320, height: 360 };
    let view = null;

    const loops = unpackLoops(puzzle.loops).map(floatPoints);
    const xs = loops.flat().map(p => p[0]);
    const ys = loops.flat().map(p => p[1]);
    const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };

    const root = el('div', { class: 'seven' });
    const field = svg('svg', { class: 'field', role: 'group', 'aria-label': '盤面' });
    root.append(field);
    const say = el('p', { class: 'say', 'aria-live': 'polite' });
    let rotateButton = null;
    let flipButton = null;
    if (!readOnly) {
        rotateButton = el('button', { type: 'button', class: 'tool', text: '回す' });
        flipButton = el('button', { type: 'button', class: 'tool', text: '裏返す' });
        root.append(el('div', { class: 'tools' }, [rotateButton, flipButton]), say);
    }
    container.replaceChildren(root);

    const pieceAt = (k) => (validState(state) ? state.p[k] : [0, 0, 0, 0, 0, 0, 0]);

    function layout() {
        const rect = field.getBoundingClientRect();
        const width = rect.width || size.width;
        const height = rect.height || size.height;
        const trayH = readOnly ? 0 : Math.min(170, Math.max(100, height * 0.34));
        const boardH = height - trayH;
        const s = Math.max(1, Math.min(width / (box.w + (readOnly ? 1 : 4)), boardH / (box.h + (readOnly ? 1 : 3)), 22));
        const ts = Math.min(s, width / 4 / 9, trayH / 2 / 8.6);
        view = { width, height, trayH, boardH, s, ts, ox: (width - box.w * s) / 2 - box.x * s, oy: (boardH - box.h * s) / 2 - box.y * s };
    }

    const toScreen = ([x, y]) => [view.ox + x * view.s, view.oy + y * view.s];
    const slot = (k) => [(k % 4 + 0.5) * view.width / 4, view.boardH + (Math.floor(k / 4) + 0.5) * view.trayH / 2];

    // 板 k の画面の上の頂点と重心
    function placement(k) {
        const [ax, bx, ay, by, r, f, on] = pieceAt(k);
        const kind = KINDS[k];
        const c = centroid(kind, r, f);
        const offsets = floatPoints(shape(kind, r, f)).map(([x, y]) => [x - c[0], y - c[1]]);
        let center;
        let scale = view.s;
        if (drag?.k === k && drag.moved) center = drag.center;
        else if (on) center = toScreen([toNumber([ax, bx]) + c[0], toNumber([ay, by]) + c[1]]);
        else {
            center = slot(k);
            scale = view.ts;
        }
        return { center, points: offsets.map(([x, y]) => [center[0] + x * scale, center[1] + y * scale]) };
    }

    function paint() {
        if (!view) layout();
        field.setAttribute('viewBox', `0 0 ${view.width} ${view.height}`);
        const nodes = [];
        if (view.trayH) nodes.push(svg('rect', { class: 'tray', x: 4, y: view.boardH + 2, width: view.width - 8, height: view.trayH - 4, rx: 12 }));
        const path = loops.map(loop => `M${pointsText(loop.map(toScreen)).replaceAll(' ', 'L')}Z`).join('');
        nodes.push(svg('path', { class: 'shadow', d: path, 'fill-rule': 'evenodd' }));
        if (!readOnly && puzzle.title) nodes.push(svg('text', { x: 10, y: 16, 'font-size': 13, 'font-weight': 700, fill: 'currentColor', class: 'name' }));
        if (!readOnly && puzzle.title) nodes.at(-1).textContent = puzzle.title;
        for (const seam of puzzle.seams ?? []) nodes.push(svg('polygon', { class: 'seam', points: pointsText(floatPoints(seam.map(unpackPoint)).map(toScreen)) }));

        const errors = new Set(decoration.errors ?? []);
        const marked = (decoration.highlight ?? []).filter(h => h && typeof h === 'object');
        const hinted = new Set(marked.map(h => h.k));
        // 引いている板は、いちばん上に描く
        const order = KINDS.map((_, k) => k).sort((a, b) => Number(drag?.k === a) - Number(drag?.k === b) || pieceAt(a)[6] - pieceAt(b)[6] || Number(selected === a) - Number(selected === b));
        for (const k of order) {
            if (readOnly && !pieceAt(k)[6]) continue;
            const { points } = placement(k);
            const classes = ['piece', selected === k && 'selected', drag?.k === k && drag.moved && 'dragging', errors.has(k) && 'bad', hinted.has(k) && 'recommended'].filter(Boolean).join(' ');
            const status = !pieceAt(k)[6] ? '置き場' : errors.has(k) ? '重なっています' : '台の上';
            nodes.push(svg('polygon', { class: classes, points: pointsText(points), fill: COLORS[k], 'data-k': k, 'aria-label': `${NAMES[k]}（${status}）` }));
            if (errors.has(k)) {
                // 色だけに頼らない：重なった板には斜線
                nodes.push(svg('line', { class: 'stripe', x1: points[0][0], y1: points[0][1], x2: points[2][0], y2: points[2][1], stroke: '#fff', 'stroke-width': 3 }));
            }
        }
        for (const h of marked) {
            const poly = floatPoints(polygon(KINDS[h.k], [...h.to, h.r, h.f])).map(toScreen);
            nodes.push(svg('polygon', { class: 'ghost recommended', points: pointsText(poly) }));
        }
        field.replaceChildren(...nodes);
        root.classList.toggle('solved', Boolean(decoration.solved));
        if (rotateButton) {
            rotateButton.disabled = selected === null || Boolean(decoration.solved);
            flipButton.disabled = rotateButton.disabled;
        }
    }

    const tolerance = () => Math.max(0.7, 14 / view.s);

    function send(k, to, r, f, on) {
        const piece = [...to, r, f, on];
        if (piece.every((v, i) => v === state.p[k][i])) return paint();
        say.textContent = `${NAMES[k]}を${on ? '置きました' : '置き場に戻しました'}`;
        onInput({ k, to, r, f, on });
    }

    // 向きを変える：重心をなるべく動かさず、近くの角や辺に吸いつける
    function turn(k, r, f) {
        const [ax, bx, ay, by, r0, f0, on] = state.p[k];
        if (!on) return send(k, [0, 0, 0, 0], r, f, 0);
        const before = centroid(KINDS[k], r0, f0);
        const after = centroid(KINDS[k], r, f);
        const at = [toNumber([ax, bx]) + before[0] - after[0], toNumber([ay, by]) + before[1] - after[1]];
        send(k, snap(puzzle, state, k, at, r, f, Math.min(1.2, tolerance())), r, f, 1);
    }

    const local = (event) => {
        const rect = field.getBoundingClientRect();
        return [event.clientX - rect.left, event.clientY - rect.top];
    };

    // 押した所の板（小さな板は、少し外れても選べる）
    function pick(event, point) {
        const direct = event.target?.dataset?.k;
        if (direct !== undefined) return Number(direct);
        let best = null;
        let bestDistance = NEAR;
        KINDS.forEach((_, k) => {
            const { center } = placement(k);
            const d = Math.hypot(center[0] - point[0], center[1] - point[1]);
            if (d < bestDistance) { best = k; bestDistance = d; }
        });
        return best;
    }

    function drop() {
        const { k, center } = drag;
        drag = null;
        const [, , , , r, f] = state.p[k];
        if (view.trayH && center[1] > view.boardH) return send(k, [0, 0, 0, 0], r, f, 0);
        const c = centroid(KINDS[k], r, f);
        // 画面の外へは出さない
        const x = Math.min(view.width - 8, Math.max(8, center[0]));
        const y = Math.min(view.boardH - 8, Math.max(8, center[1]));
        const at = [(x - view.ox) / view.s - c[0], (y - view.oy) / view.s - c[1]];
        send(k, snap(puzzle, state, k, at, r, f, tolerance()), r, f, 1);
    }

    if (!readOnly) {
        field.addEventListener('pointerdown', (event) => {
            if (decoration.solved || event.button > 0 || drag || !validState(state)) return;
            event.preventDefault();
            const point = local(event);
            const k = pick(event, point);
            if (k === null) {
                selected = null;
                paint();
                return;
            }
            const { center } = placement(k);
            const grab = state.p[k][6] ? [center[0] - point[0], center[1] - point[1]] : [0, 0];
            drag = { k, id: event.pointerId, start: point, grab, center, moved: false, lift: event.pointerType === 'touch' ? LIFT : 0 };
            selected = k;
            try { field.setPointerCapture(event.pointerId); } catch { /* 取れなくても引ける */ }
            paint();
        });
        field.addEventListener('pointermove', (event) => {
            if (!drag || event.pointerId !== drag.id) return;
            const point = local(event);
            if (!drag.moved && Math.hypot(point[0] - drag.start[0], point[1] - drag.start[1]) < DRAG_DISTANCE) return;
            drag.moved = true;
            drag.center = [point[0] + drag.grab[0], point[1] + drag.grab[1] - drag.lift];
            paint();
        });
        field.addEventListener('pointerup', (event) => {
            if (!drag || event.pointerId !== drag.id) return;
            if (drag.moved) drop();
            else {
                drag = null;
                paint();
            }
        });
        field.addEventListener('pointercancel', () => {
            drag = null;
            paint();
        });
        rotateButton.addEventListener('click', () => {
            if (selected === null || !validState(state)) return;
            const [, , , , r, f] = state.p[selected];
            turn(selected, (r + 1) % 8, f);
        });
        flipButton.addEventListener('click', () => {
            if (selected === null || !validState(state)) return;
            const [, , , , r, f] = state.p[selected];
            // 左右に裏返した形は、回し方を逆にして裏返したもの
            turn(selected, (8 - r) % 8, 1 - f);
        });
    }

    const stopObserving = observeSize(container, (next) => {
        size = next;
        layout();
        paint();
    });

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            if (options.solved) {
                selected = null;
                drag = null;
                if (!readOnly) markSolved(puzzle.id);
            }
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
