/**
 * 倉庫番の画面
 * 盤をなぞる（スワイプ）・盤をタップ（その向きに1マス）・下の矢印ボタン・パソコンの矢印キーで動く
 * 盤の大きさは、入れ物に合わせて拡大・縮小する。盤の下に、ステージ・手数・押した数を出す
 * 最少の記録は、puzzle-kit が覚えて結果の窓に出す（index.js の records）。ここでは覚えない
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { boardInfo, playedState, step, boxesDone } from './logic.js';
import { addAround, holdBest } from './fog.js';

const CSS = `
.sokoban { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%; }
.sokoban .area { flex: none; display: flex; align-items: center; justify-content: center; }
.sokoban svg { display: block; touch-action: none; cursor: pointer; }
.sokoban .wall { fill: #5d6572; stroke: #3b424d; stroke-width: 1; }
.sokoban .wall-top { fill: #7a8493; pointer-events: none; }
.sokoban .floor { fill: #efe3c8; }
.sokoban .goal-ring { fill: none; stroke: #b5651d; stroke-width: 2.5; pointer-events: none; }
.sokoban .goal-dot { fill: #b5651d; pointer-events: none; }
.sokoban .crate { transition: transform .12s ease-out; }
.sokoban .crate-body { fill: #c68b4a; stroke: #6e4720; stroke-width: 1.5; }
.sokoban .crate-line { fill: none; stroke: #6e4720; stroke-width: 1.5; stroke-linecap: round; }
.sokoban .crate.on .crate-body { fill: #8fbf6a; stroke: #3d6b25; }
.sokoban .crate.on .crate-line { stroke: #3d6b25; }
.sokoban .crate.on .crate-check { display: inline; }
.sokoban .crate-check { display: none; fill: none; stroke: #2c5a18; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.sokoban .worker { transition: transform .12s ease-out; }
.sokoban .worker-body { fill: #2f6f7e; stroke: #1c4650; stroke-width: 1.5; }
.sokoban .worker-cap { fill: #e0b13a; stroke: #8a6a14; stroke-width: 1.2; }
.sokoban .worker-eye { fill: #fff; }
.sokoban .mark { fill: transparent; pointer-events: none; }
.sokoban .mark.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3.5; }
.sokoban .dark { fill: #2b3038; }
.sokoban .remembered { opacity: .35; }
.sokoban .unseen { display: none; }
.sokoban.solved .wall { stroke: var(--accent-strong); }
.sokoban .count { flex: none; margin: 0; min-height: 24px; line-height: 24px; font-size: 15px; color: var(--ink-soft); font-variant-numeric: tabular-nums; text-align: center; }
.sokoban .count b { color: var(--ink); font-size: 18px; }
.sokoban .count.solved { color: var(--accent-strong); font-weight: 700; }
.sokoban .count.stuck { color: var(--accent-strong); }
.sokoban .pad { flex: none; display: flex; gap: 10px; }
.sokoban .pad button { width: 56px; height: 44px; border-radius: 10px; border: 1px solid var(--accent-strong); background: var(--accent-soft); color: var(--accent-strong); font-size: 22px; line-height: 1; cursor: pointer; touch-action: manipulation; }
.sokoban .pad button:active { background: var(--accent); color: #fff; }
.sokoban .pad button:disabled { opacity: .4; cursor: default; }
@media (prefers-reduced-motion: reduce) {
    .sokoban .crate, .sokoban .worker { transition: none; }
}
`;

const ARROWS = { u: '↑', d: '↓', l: '←', r: '→' };
const ARROW_LABELS = { u: '上へ', d: '下へ', l: '左へ', r: '右へ' };
const PAD_ORDER = ['l', 'u', 'd', 'r'];
const KEYS = { ArrowUp: 'u', ArrowDown: 'd', ArrowLeft: 'l', ArrowRight: 'r' };
const FACE = { u: [0, -0.07], d: [0, 0.07], l: [-0.07, 0], r: [0.07, 0] };

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('sokoban', CSS);
    const info = boardInfo(puzzle);
    const { width: W, height: H } = info;
    let state = initial;
    let decoration = {};

    const root = el('div', { class: 'sokoban' });
    const area = el('div', { class: 'area' });
    const board = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '倉庫の盤面' });
    const count = el('p', { class: 'count', 'aria-live': 'polite' });
    const pad = el('div', { class: 'pad', role: 'group', 'aria-label': '動く向き' });
    area.append(board);
    root.append(area);
    if (!readOnly) {
        root.append(count, pad);
        for (const key of PAD_ORDER) {
            const button = el('button', { type: 'button', 'aria-label': ARROW_LABELS[key], text: ARROWS[key] });
            button.addEventListener('click', () => move(key));
            pad.append(button);
        }
    }
    container.replaceChildren(root);

    // 盤：床（壁に囲まれた中）と壁（床のそばだけ）、置き場
    const isWall = (r, c) => r < 0 || c < 0 || r >= H || c >= W || info.wall[r * W + c] === 1;
    const nearFloor = (r, c) => {
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (!isWall(r + dr, c + dc)) return true;
        return false;
    };
    // 霧の盤：暗い地の上に、見たマスだけを出す。置き場と荷物は、今見えるマスだけ
    const fog = Boolean(puzzle.fog);
    if (fog) board.append(svg('rect', { class: 'dark', x: 0, y: 0, width: W, height: H }));
    const tiles = new Map();
    const goals = new Map();
    const seen = new Set();
    for (let r = 0; r < H; r++) {
        for (let c = 0; c < W; c++) {
            const cell = r * W + c;
            const tile = svg('g', {});
            tiles.set(cell, tile);
            board.append(tile);
            if (!info.wall[cell]) {
                tile.append(svg('rect', { class: 'floor', x: c, y: r, width: 1.02, height: 1.02 }));
                if (info.goal[cell]) {
                    const goal = svg('g', {});
                    goals.set(cell, goal);
                    tile.append(goal);
                    goal.append(svg('circle', { class: 'goal-ring', cx: c + 0.5, cy: r + 0.5, r: 0.26, 'vector-effect': 'non-scaling-stroke' }));
                    goal.append(svg('circle', { class: 'goal-dot', cx: c + 0.5, cy: r + 0.5, r: 0.08 }));
                }
            } else if (nearFloor(r, c)) {
                tile.append(svg('rect', { class: 'wall', x: c, y: r, width: 1.02, height: 1.02, 'vector-effect': 'non-scaling-stroke' }));
                tile.append(svg('rect', { class: 'wall-top', x: c + 0.1, y: r + 0.1, width: 0.82, height: 0.3, rx: 0.06 }));
            }
        }
    }

    // 荷物（配列の番号ごとに1つ。動くときに滑らせる）
    const crates = info.boxes.map(() => {
        const group = svg('g', { class: 'crate' });
        group.append(
            svg('rect', { class: 'crate-body', x: 0.1, y: 0.1, width: 0.8, height: 0.8, rx: 0.08, 'vector-effect': 'non-scaling-stroke' }),
            svg('path', { class: 'crate-line', d: 'M0.2 0.2L0.8 0.8M0.8 0.2L0.2 0.8', 'vector-effect': 'non-scaling-stroke' }),
            svg('path', { class: 'crate-check', d: 'M0.32 0.52L0.45 0.66L0.7 0.34', 'vector-effect': 'non-scaling-stroke' })
        );
        board.append(group);
        return group;
    });
    // 自分
    const worker = svg('g', { class: 'worker' });
    const eyeL = svg('circle', { class: 'worker-eye', r: 0.055 });
    const eyeR = svg('circle', { class: 'worker-eye', r: 0.055 });
    worker.append(
        svg('circle', { class: 'worker-body', cx: 0.5, cy: 0.5, r: 0.34, 'vector-effect': 'non-scaling-stroke' }),
        svg('path', { class: 'worker-cap', d: 'M0.2 0.42A0.3 0.3 0 0 1 0.8 0.42Z', 'vector-effect': 'non-scaling-stroke' }),
        eyeL, eyeR
    );
    board.append(worker);
    // ヒントの印
    const marks = new Map();
    for (let cell = 0; cell < W * H; cell++) {
        if (info.wall[cell]) continue;
        const mark = svg('rect', { class: 'mark', x: (cell % W) + 0.06, y: Math.floor(cell / W) + 0.06, width: 0.88, height: 0.88, rx: 0.12, 'vector-effect': 'non-scaling-stroke' });
        marks.set(cell, mark);
        board.append(mark);
    }

    let cellSize = 32;
    const stopObserving = observeSize(container, ({ width, height }) => {
        // 盤の下の表示（24px）・矢印ボタン（44px）・すきま（8px ずつ）を引いた残りに収める
        const room = readOnly ? height : height - 24 - 44 - 16;
        const size = Math.min(readOnly ? width / W : (width - 16) / W, room / H, 64);
        cellSize = Math.max(8, Math.floor(size));
        board.setAttribute('width', cellSize * W);
        board.setAttribute('height', cellSize * H);
    });

    const place = (node, cell) => {
        node.style.transform = `translate(${cell % W}px, ${Math.floor(cell / W)}px)`;
    };

    // 見える範囲を塗り分ける。通ったマスの周りは覚えている（待った・最初からでも消えない）。解けたら全部見せる
    function paintFog(now) {
        let { player, boxes } = info;
        addAround(seen, player, W, H);
        for (const key of state?.moves ?? '') {
            const result = step(info, boxes, player, key);
            if (!result) break;
            ({ player, boxes } = result);
            addAround(seen, player, W, H);
        }
        const visible = addAround(new Set(), now.player, W, H);
        const shown = (cell) => decoration.solved || visible.has(cell);
        tiles.forEach((tile, cell) => {
            tile.classList.toggle('unseen', !shown(cell) && !seen.has(cell));
            tile.classList.toggle('remembered', !shown(cell) && seen.has(cell));
        });
        goals.forEach((goal, cell) => goal.classList.toggle('unseen', !shown(cell)));
        now.boxes.forEach((cell, i) => crates[i].classList.toggle('unseen', !shown(cell)));
    }

    function paint() {
        const now = playedState(puzzle, state) ?? { player: info.player, boxes: info.boxes, steps: 0, pushes: 0 };
        now.boxes.forEach((cell, i) => {
            place(crates[i], cell);
            crates[i].classList.toggle('on', info.goal[cell] === 1);
        });
        place(worker, now.player);
        if (fog) paintFog(now);
        const face = FACE[state?.moves?.at?.(-1)] ?? FACE.d;
        eyeL.setAttribute('cx', 0.4 + face[0]);
        eyeL.setAttribute('cy', 0.55 + face[1]);
        eyeR.setAttribute('cx', 0.6 + face[0]);
        eyeR.setAttribute('cy', 0.55 + face[1]);
        const highlight = new Set(decoration.highlight ?? []);
        marks.forEach((mark, cell) => mark.classList.toggle('recommended', highlight.has(cell)));
        root.classList.toggle('solved', Boolean(decoration.solved));
        count.classList.toggle('solved', Boolean(decoration.solved));
        count.classList.remove('stuck');
        pad.querySelectorAll('button').forEach(button => { button.disabled = Boolean(decoration.solved); });
        const stage = `${fog ? '霧 ' : ''}ステージ ${puzzle.stage}/${puzzle.total}`;
        if (decoration.solved) {
            count.textContent = `クリア！ 手数 ${now.steps}・押した ${now.pushes}`;
        } else {
            count.innerHTML = `${stage}　手数 <b>${Number(now.steps) || 0}</b>　押した <b>${Number(now.pushes) || 0}</b>`;
        }
    }

    // 1マス動く（向きを入力として知らせるだけ。状態は画面の側が変える）
    function move(key) {
        if (readOnly || decoration.solved) return;
        // 霧の盤で解ける手は、時間の最短に数えないようにしてから送る（fog.js の holdBest）
        const now = fog ? playedState(puzzle, state) : null;
        const next = now && step(info, now.boxes, now.player, key);
        const restore = next && boxesDone(info, next.boxes) ? holdBest(puzzle.level) : null;
        onInput({ dir: key });
        restore?.();
    }

    if (!readOnly) {
        // なぞる：一定の距離を動くたびに、1マス動く。ほとんど動かさずに離したら、押した場所の向きに1マス動く
        let anchor = null;
        let moved = false;
        const threshold = () => Math.max(18, cellSize * 0.7);
        board.addEventListener('pointerdown', (event) => {
            if (event.button > 0) return;
            event.preventDefault();
            anchor = { x: event.clientX, y: event.clientY };
            moved = false;
            try { board.setPointerCapture(event.pointerId); } catch { /* 触れない環境では無視 */ }
        });
        board.addEventListener('pointermove', (event) => {
            if (!anchor) return;
            const dx = event.clientX - anchor.x;
            const dy = event.clientY - anchor.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold()) return;
            moved = true;
            anchor = { x: event.clientX, y: event.clientY };
            move(Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : (dy > 0 ? 'd' : 'u'));
        });
        board.addEventListener('pointerup', (event) => {
            if (!anchor) return;
            anchor = null;
            if (moved) return;
            // タップ：自分から見て、押した場所のほうへ1マス
            const rect = board.getBoundingClientRect();
            const col = Math.floor((event.clientX - rect.left) / (rect.width / W));
            const row = Math.floor((event.clientY - rect.top) / (rect.height / H));
            const now = playedState(puzzle, state);
            if (!now) return;
            const dx = col - (now.player % W);
            const dy = row - Math.floor(now.player / W);
            if (dx === 0 && dy === 0) return;
            move(Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : (dy > 0 ? 'd' : 'u'));
        });
        board.addEventListener('pointercancel', () => { anchor = null; });
    }

    // 矢印キー。開いている窓があるとき・盤が隠れているとき・入力欄では、何もしない
    const onKey = (event) => {
        const key = KEYS[event.key];
        if (!key || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        if (event.target?.closest?.('input, textarea, select') || document.querySelector('dialog[open]') || !root.getClientRects().length) return;
        event.preventDefault();
        move(key);
    };
    if (!readOnly) document.addEventListener('keydown', onKey);

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            paint();
        },
        destroy() {
            stopObserving();
            document.removeEventListener('keydown', onKey);
            root.remove();
        }
    };
}
