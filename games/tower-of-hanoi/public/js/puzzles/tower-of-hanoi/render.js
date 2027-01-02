/**
 * ハノイの塔の画面
 * 動かす円盤のある杭を押すと、いちばん上の円盤が持ち上がり、置ける杭に印が出る。印の杭を押すと移る（円盤をなぞって、移す先の杭で離してもよい）
 * 置けない杭を押すと、置けない理由を出す。盤の下に、手数と最少手数を出し、クリアすると ★ を出す
 * 円盤は小さい順に 1〜n の数字と色が付く（色だけに頼らず、大きさと数字でも分かる）。杭は、杭のまわり全体が押せる
 */

import { injectStyle, el, svg, observeSize } from '../common/dom.js';
import { stacksAfter, startStacks, canMove, optimalMoves, starsFor, pegName, pegColor, RED } from './logic.js';

const COL_W = 100; // 杭1本ぶんの幅（viewBox の単位）
const HEIGHT = 230;
const BASE_Y = 212; // 台の上の面
const ROD_TOP = 34;
const MAX_DISC_W = 92;
const MIN_DISC_W = 30;
const MAX_STACK = BASE_Y - ROD_TOP - 2; // 円盤を積める高さ
const LIFT_Y = 3; // 持ち上げた円盤の上端
const DRAG_PX = 8; // これ以上動かしたら、なぞって動かしている扱い

// 磁石の盤の色（面の 0 赤・1 青）
const FACE_COLORS = ['#c93a35', '#2b66c4'];
const FACE_NAMES = ['赤', '青'];

const CSS = `
.tower-of-hanoi { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.tower-of-hanoi .area { flex: none; display: flex; align-items: center; justify-content: center; }
.tower-of-hanoi svg { display: block; touch-action: none; cursor: pointer; user-select: none; -webkit-user-select: none; }
.tower-of-hanoi .base { fill: #8a5d33; stroke: #55371c; stroke-width: 2; }
.tower-of-hanoi .rod { fill: #b98a55; stroke: #6e4a26; stroke-width: 1.5; }
.tower-of-hanoi .peg-color { stroke: #fff; stroke-width: 1; }
.tower-of-hanoi .peg-label { fill: #fff; font-size: 11px; font-weight: 800; text-anchor: middle; pointer-events: none; }
.tower-of-hanoi .zone { fill: transparent; pointer-events: none; transition: fill .12s; }
.tower-of-hanoi .zone.target { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 2; stroke-dasharray: 5 4; }
.tower-of-hanoi .zone.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3; }
.tower-of-hanoi .disc { transition: transform .2s ease; }
.tower-of-hanoi .disc.dragging { transition: none; }
.tower-of-hanoi .disc rect { stroke: rgba(0, 0, 0, .35); stroke-width: 1.2; }
.tower-of-hanoi .disc .gloss { fill: #fff; opacity: .28; stroke: none; }
.tower-of-hanoi .disc text { fill: #fff; stroke: rgba(0, 0, 0, .45); stroke-width: 2.4; paint-order: stroke; font-weight: 800; text-anchor: middle; pointer-events: none; }
.tower-of-hanoi .disc.lifted rect:not(.gloss) { stroke: var(--accent-strong); stroke-width: 2.4; }
.tower-of-hanoi.solved .base { stroke: var(--accent-strong); stroke-width: 4; }
.tower-of-hanoi .count { flex: none; margin: 0; height: 24px; line-height: 24px; font-size: 15px; color: var(--ink-soft); font-variant-numeric: tabular-nums; white-space: nowrap; }
.tower-of-hanoi .count b { color: var(--ink); font-size: 18px; }
.tower-of-hanoi .count.solved { color: var(--accent-strong); font-weight: 700; }
.tower-of-hanoi .count.note { color: var(--accent-strong); }
@media (prefers-reduced-motion: reduce) {
    .tower-of-hanoi .disc { transition: none; }
    .tower-of-hanoi .zone { transition: none; }
}
`;

// 円盤 d（1〜n）の色：小さい円盤から大きい円盤へ、色相をまわす
const discColor = (disc, discs) => `hsl(${Math.round(8 + (discs === 1 ? 0 : (disc - 1) / (discs - 1)) * 272)} 58% 50%)`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('tower-of-hanoi', CSS);
    const { pegs: pegCount, discs, magnetic } = puzzle;
    const width = pegCount * COL_W;
    const discH = Math.min(26, Math.floor(MAX_STACK / discs));
    const optimal = readOnly ? 0 : optimalMoves(puzzle);
    let state = initial;
    let decoration = {};
    let stacks = stacksAfter(puzzle, state.moves) ?? startStacks(puzzle);
    let selected = Number.isInteger(initial.lift) ? initial.lift : -1; // 遊び方の図では、state.lift の杭の円盤を持ち上げて見せる
    let down = -1;
    let finger = null; // 押している指
    let downWasSelected = false;
    let dragging = false;
    let startPoint = null;
    let noteTimer = 0;

    const root = el('div', { class: 'tower-of-hanoi' });
    const area = el('div', { class: 'area' });
    const board = svg('svg', { viewBox: `0 0 ${width} ${HEIGHT}`, role: 'img', 'aria-label': `${pegCount}本の杭と${discs}枚の円盤` });
    const count = el('p', { class: 'count', 'aria-live': 'polite' });
    area.append(board);
    root.append(area);
    if (!readOnly) root.append(count);
    container.replaceChildren(root);

    board.append(svg('rect', { class: 'base', x: 2, y: BASE_Y, width: width - 4, height: 14, rx: 5, 'vector-effect': 'non-scaling-stroke' }));
    const zones = [];
    for (let peg = 0; peg < pegCount; peg++) {
        const cx = peg * COL_W + COL_W / 2;
        board.append(svg('rect', { class: 'rod', x: cx - 4, y: ROD_TOP, width: 8, height: BASE_Y - ROD_TOP, rx: 3, 'vector-effect': 'non-scaling-stroke' }));
        const zone = svg('rect', { class: 'zone', x: peg * COL_W + 4, y: 2, width: COL_W - 8, height: BASE_Y + 10, rx: 8, 'vector-effect': 'non-scaling-stroke' });
        zones.push(zone);
        board.append(zone);
        if (magnetic) {
            // 杭の色を、台の上に出す（中の杭は「自由」）
            const color = pegColor(pegCount, peg);
            const label = svg('text', { class: 'peg-label', x: cx, y: BASE_Y + 11 });
            label.textContent = color === null ? '自由' : FACE_NAMES[color];
            board.append(svg('rect', { class: 'peg-color', x: cx - 22, y: BASE_Y + 1, width: 44, height: 12, rx: 3, fill: color === null ? '#777' : FACE_COLORS[color] }), label);
        }
    }
    const discWidth = (disc) => (discs === 1 ? MAX_DISC_W : MIN_DISC_W + ((MAX_DISC_W - MIN_DISC_W) * (disc - 1)) / (discs - 1));
    const discNodes = new Map();
    for (let disc = 1; disc <= discs; disc++) {
        const w = discWidth(disc);
        const group = svg('g', { class: 'disc' });
        group.append(
            svg('rect', { x: 0, y: 0, width: w, height: discH - 1, rx: Math.min(8, discH / 2.4), fill: discColor(disc, discs), 'vector-effect': 'non-scaling-stroke' }),
            svg('rect', { class: 'gloss', x: 3, y: 1.5, width: w - 6, height: Math.max(2, (discH - 1) * 0.28), rx: 2 })
        );
        if (discH >= 12) {
            const label = svg('text', { x: w / 2, y: (discH - 1) / 2, 'font-size': Math.min(13, discH * 0.62) });
            label.textContent = magnetic ? `${FACE_NAMES[RED]}${disc}` : String(disc);
            group.append(label);
        }
        discNodes.set(disc, group);
        board.append(group);
    }

    const stopObserving = observeSize(container, ({ width: boxWidth, height: boxHeight }) => {
        // 盤の下の手数の表示（24px）とすきま（10px）を引いた残りに収める。大きくなりすぎないよう、倍率に上限をつける
        const room = readOnly ? boxHeight : boxHeight - 34;
        const scale = Math.min((readOnly ? boxWidth : boxWidth - 16) / width, room / HEIGHT, 2.4);
        board.setAttribute('width', Math.floor(width * scale));
        board.setAttribute('height', Math.floor(HEIGHT * scale));
    });

    const placeX = (peg, disc) => peg * COL_W + COL_W / 2 - discWidth(disc) / 2;
    const setTransform = (disc, x, y) => { discNodes.get(disc).style.transform = `translate(${x}px, ${y}px)`; };

    // 円盤を、今の盤と持ち上げの状態に合わせて置く
    const layout = () => {
        stacks.forEach((stack, peg) => stack.forEach((disc, level) => {
            const top = level === stack.length - 1;
            const lifted = top && peg === selected;
            const node = discNodes.get(disc);
            node.classList.toggle('lifted', lifted);
            node.classList.remove('dragging');
            if (magnetic) {
                // 上の面の色と、色の名前（色だけに頼らない）
                const face = stacks.faces[disc];
                node.querySelector('rect').setAttribute('fill', FACE_COLORS[face]);
                const label = node.querySelector('text');
                if (label) label.textContent = `${FACE_NAMES[face]}${disc}`;
            }
            setTransform(disc, placeX(peg, disc), lifted ? LIFT_Y : BASE_Y - (level + 1) * discH);
        }));
    };

    const targetsOf = () => (selected < 0 ? [] : zones.map((_, peg) => peg).filter(peg => canMove(stacks, selected, peg, puzzle)));

    const paintZones = () => {
        const targets = new Set(readOnly ? [] : targetsOf());
        const highlight = new Set(decoration.highlight ?? []);
        zones.forEach((zone, peg) => {
            zone.classList.toggle('target', targets.has(peg));
            zone.classList.toggle('recommended', highlight.has(peg));
        });
    };

    const paintCount = () => {
        if (readOnly) return;
        clearTimeout(noteTimer);
        count.classList.remove('note');
        count.classList.toggle('solved', Boolean(decoration.solved));
        root.classList.toggle('solved', Boolean(decoration.solved));
        const moves = Number(state.moves?.length) || 0;
        if (decoration.solved) {
            const stars = starsFor(optimal, moves);
            count.innerHTML = `クリア！ <span aria-label="星${stars}つ">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>　${moves} 手（最少 ${optimal} 手）`;
        } else {
            count.innerHTML = `手数 <b>${moves}</b>　最少 ${optimal} 手`;
        }
    };

    // 一時の知らせ（置けない理由）。しばらくしたら、手数の表示に戻す
    const flash = (text) => {
        if (readOnly) return;
        clearTimeout(noteTimer);
        count.classList.add('note');
        count.textContent = text;
        noteTimer = setTimeout(paintCount, 2200);
    };

    const select = (peg) => {
        selected = peg;
        layout();
        paintZones();
    };

    // 画面の座標 → viewBox の座標
    const toBoard = (event) => {
        const rect = board.getBoundingClientRect();
        return { x: ((event.clientX - rect.left) / rect.width) * width, y: ((event.clientY - rect.top) / rect.height) * HEIGHT };
    };
    // 押した位置の杭（盤の左右の外は -1）
    const pegAt = (event) => {
        const { x } = toBoard(event);
        return x < 0 || x >= width ? -1 : Math.floor(x / COL_W);
    };

    const tryMove = (from, to) => {
        if (canMove(stacks, from, to, puzzle)) {
            onInput({ from, to });
            return true;
        }
        if (puzzle.adjacent && Math.abs(from - to) !== 1) {
            flash('となりの杭にしか移せません');
            return false;
        }
        const disc = stacks[from]?.at(-1);
        if (magnetic && disc && !(stacks[to].at(-1) < disc)) {
            flash(`裏返すと${FACE_NAMES[1 - stacks.faces[disc]]}になるので、${pegName(puzzle, to)}の杭には置けません`);
            return false;
        }
        flash(`${pegName(puzzle, to)}の杭には置けません（小さい円盤の上に、大きい円盤は置けません）`);
        return false;
    };

    if (!readOnly) {
        board.addEventListener('pointerdown', (event) => {
            if (decoration.solved || event.button > 0 || down >= 0) return; // 2本目の指は数えない
            event.preventDefault();
            const peg = pegAt(event);
            if (peg < 0) return;
            finger = event.pointerId;
            down = peg;
            dragging = false;
            startPoint = { x: event.clientX, y: event.clientY };
            downWasSelected = peg === selected;
            try { board.setPointerCapture(event.pointerId); } catch { /* つかめなくても、動きは続けられる */ }
            // 何も持っていなくて、円盤のある杭なら、押した時点で持ち上げる（なぞって動かせるように）
            if (selected < 0 && stacks[peg].length) select(peg);
        });
        board.addEventListener('pointermove', (event) => {
            if (event.pointerId !== finger || down < 0 || selected < 0 || selected !== down) return;
            if (!dragging) {
                if (Math.hypot(event.clientX - startPoint.x, event.clientY - startPoint.y) < DRAG_PX) return;
                dragging = true;
                discNodes.get(stacks[selected].at(-1))?.classList.add('dragging');
            }
            const disc = stacks[selected].at(-1);
            const { x, y } = toBoard(event);
            setTransform(disc, x - discWidth(disc) / 2, y - discH / 2);
            const hover = pegAt(event);
            zones.forEach((zone, peg) => zone.classList.toggle('target', peg === hover && canMove(stacks, selected, peg, puzzle)));
        });
        board.addEventListener('pointerup', (event) => {
            if (event.pointerId !== finger) return;
            const start = down;
            const wasDragging = dragging;
            down = -1;
            dragging = false;
            if (decoration.solved || start < 0) return;
            const peg = pegAt(event);
            if (selected >= 0 && peg >= 0 && peg !== selected) {
                // 移す先の杭を押した（またはなぞって離した）。置けなければ、持ち上げたまま戻す
                if (!tryMove(selected, peg)) { layout(); paintZones(); }
            } else if (peg === selected && downWasSelected && !wasDragging) {
                select(-1);
            } else {
                // 同じ杭で離した（持ち上げたまま次の杭を待つ）か、盤の外で離した（元に戻す）
                if (peg < 0) select(-1);
                else { layout(); paintZones(); }
            }
        });
        for (const type of ['pointercancel', 'lostpointercapture']) {
            board.addEventListener(type, (event) => {
                if (event.pointerId !== finger || down < 0) return;
                down = -1;
                dragging = false;
                layout();
                paintZones();
            });
        }
    }

    layout();
    paintZones();
    paintCount();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            stacks = stacksAfter(puzzle, state.moves) ?? startStacks(puzzle);
            selected = -1;
            layout();
            paintZones();
            paintCount();
        },
        destroy() {
            stopObserving();
            clearTimeout(noteTimer);
            root.remove();
        }
    };
}
