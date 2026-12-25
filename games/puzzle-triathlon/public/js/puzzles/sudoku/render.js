// games/sudoku からコピーしたファイル。ここでは直さず、games/sudoku で直してから同期する
/**
 * 数独の画面
 * マスを押して選び、下の数字のボタンで入れる。「メモ」にすると、候補の数字を小さく書く
 * 選んだマスの行・列・ブロックと、同じ数字を薄く色付けする。ヒントで光ったマスは、そのまま選ぶ
 */

import { injectStyle, el, svg, observeSize, cellAt } from '../common/dom.js';
import { geometry, filledGrid, layoutOf, LINKED } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.sdk { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 100%; }
.sdk svg { display: block; touch-action: none; cursor: pointer; }
.sdk .bg { fill: var(--cell-bg); }
.sdk .cell { fill: transparent; }
.sdk .cell.diag { fill: color-mix(in srgb, var(--line) 40%, transparent); }
.sdk .cell.peer { fill: var(--clue-band); }
.sdk .cell.same { fill: var(--accent-soft); }
.sdk .cell.selected { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 3; }
.sdk .cell.recommended { fill: var(--hint-fill); stroke: var(--hint); stroke-width: 3; }
.sdk .cell.recommended.basis { stroke-width: 1.5; stroke-dasharray: 4 3; fill-opacity: .45; }
.sdk .thin { stroke: var(--line); stroke-width: 1; }
.sdk .thick { stroke: var(--ink); stroke-width: 2; }
.sdk .frame { fill: none; stroke: var(--ink); stroke-width: 2.5; }
.sdk text { text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; pointer-events: none; transform-box: fill-box; transform-origin: center; }
.sdk .sign { fill: none; stroke: var(--ink); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
.sdk .thermo { opacity: .32; pointer-events: none; }
.sdk .thermo circle { fill: var(--ink-faint); }
.sdk .thermo polyline { fill: none; stroke: var(--ink-faint); stroke-width: .26; stroke-linecap: round; stroke-linejoin: round; }
.sdk .arrow { fill: none; stroke: var(--ink-faint); stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
.sdk .xv circle { fill: var(--cell-bg); opacity: .92; }
.sdk .xv text { fill: var(--ink); font-weight: 800; }
.sdk .dot { stroke-width: 1.5; }
.sdk .dot.white { fill: #fff; stroke: #222; }
.sdk .dot.black { fill: #111; stroke: #fff; stroke-width: 1; }
.sdk .xv, .sdk .dot, .sdk .parity { pointer-events: none; }
.sdk .parity { fill: var(--ink-faint); opacity: .3; }
.sdk .clue { fill: var(--ink); font-weight: 700; }
.sdk .given { fill: var(--ink); font-weight: 800; }
.sdk .value { fill: var(--accent-strong); font-weight: 600; }
.sdk .value.error { fill: var(--error); }
.sdk .note { fill: var(--ink-soft); }
.sdk .who { fill: var(--seat); }
.sdk .who-no { fill: #fff; font-weight: 700; }
.sdk.solved .frame { stroke: var(--accent-strong); }
.sdk.solved .value { fill: var(--ink); }
.sdk .shared { fill: color-mix(in srgb, var(--accent) 7%, transparent); stroke: var(--accent-strong); stroke-width: 2.5; stroke-dasharray: 5 3; pointer-events: none; }
.sdk-nav { display: flex; align-items: center; gap: 10px; }
.sdk .sdk-map { flex: none; touch-action: manipulation; }
.sdk-map rect { pointer-events: none; }
.sdk-map .m { fill: var(--line); }
.sdk-map .m.on { fill: var(--ink-soft); }
.sdk-map .m.shared { fill: var(--accent-soft); stroke: none; }
.sdk-map .m.shared.on { fill: var(--accent); }
.sdk-map .now { fill: none; stroke: var(--ink); stroke-width: 2; }
.sdk-tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; }
.sdk-tabs button { min-height: 32px; min-width: 76px; padding: 0 6px; border-radius: 8px; border: 1.5px solid var(--line); background: var(--panel, var(--cell-bg)); color: var(--ink); font-size: 13px; }
.sdk-tabs button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent-strong); color: #fff; font-weight: 700; }
.sdk-pad { display: flex; flex-direction: column; gap: 6px; }
.sdk-pad .row { display: flex; gap: 5px; }
.sdk-pad button { flex: 1 1 0; min-width: 0; min-height: 44px; padding: 0; border-radius: 10px; border: 1.5px solid var(--line); background: var(--panel, var(--cell-bg)); color: var(--ink); }
.sdk-pad .digit { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
.sdk-pad .digit.done { color: var(--ink-faint); }
.sdk-pad .tool { font-size: 15px; font-weight: 700; }
.sdk-pad .tool[aria-pressed="true"] { background: var(--accent); border-color: var(--accent-strong); color: #fff; }
.sdk-pad.memo .digit { color: var(--accent-strong); font-size: 17px; }
.sdk-pad button:active { background: var(--accent-soft); }
`;

const PAD_GAP = 10;
const PAD_ROW = 44;
const NAV_HEIGHT = 72; // つながった盤の、小さな図と盤の切り替え
const MAP_SIZE = 68;
const CLUE_MARGIN = 0.8; // サンドイッチの外の数字を置く幅（マスを1として）

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('sudoku', CSS);
    const { size, givens } = puzzle;
    const geo = geometry(puzzle);
    const n = size * size; // 画面に出す盤のマスの数
    // つながった盤は1つずつ出す。view は、画面のマス → 問題のマスの番号
    const layout = puzzle.boards ? layoutOf(puzzle.boards) : null;
    let shown = 0;
    let view = layout ? layout.boards[0] : Array.from({ length: n }, (_, i) => i);
    const shape = layout ? geometry({ size, boxWidth: puzzle.boxWidth, boxHeight: puzzle.boxHeight }) : geo;
    const noteCols = Math.ceil(Math.sqrt(size));
    const noteRows = Math.ceil(size / noteCols);
    let state = initial;
    let decoration = {};
    let selected = -1;
    let memo = false;
    let lastHighlight = '';
    let prevGrid = null;   // 前に描いた数字（新しく置いた数字だけを軽く出すため）
    let wasSolved = false;
    const margin = puzzle.sandwich ? CLUE_MARGIN : 0; // 盤の左と上の余白

    const root = el('div', { class: 'sdk' });
    const board = svg('svg', { viewBox: `${-margin} ${-margin} ${size + margin} ${size + margin}`, role: 'img', 'aria-label': '盤面' });
    root.append(board);

    // 動かない部分：背景・マス（選択やヒントの色）・罫線
    board.append(svg('rect', { class: 'bg', x: 0, y: 0, width: size, height: size }));
    const cellRects = Array.from({ length: n }, (_, i) => {
        const onDiagonal = !layout && geo.unitsOf[i].some(u => ['diag', 'window'].includes(geo.units[u].kind));
        const rect = svg('rect', { class: onDiagonal ? 'cell diag' : 'cell', x: i % size, y: Math.floor(i / size), width: 1, height: 1, 'vector-effect': 'non-scaling-stroke', 'data-cell': i });
        board.append(rect);
        return rect;
    });
    // 罫線はマスの境ごとに引く（違う組の境は太線。ジグソーの組は形がまちまち）
    const thick = [];
    for (let k = 1; k < size; k++) {
        for (let j = 0; j < size; j++) {
            for (const [a, b, at] of [[j * size + k - 1, j * size + k, { x1: k, y1: j, x2: k, y2: j + 1 }], [(k - 1) * size + j, k * size + j, { x1: j, y1: k, x2: j + 1, y2: k }]]) {
                const edge = shape.boxOf(a) !== shape.boxOf(b);
                const line = svg('line', { class: edge ? 'thick' : 'thin', ...at, 'vector-effect': 'non-scaling-stroke' });
                if (edge) thick.push(line);
                else board.append(line);
            }
        }
    }
    board.append(...thick);
    board.append(svg('rect', { class: 'frame', x: 0, y: 0, width: size, height: size, 'vector-effect': 'non-scaling-stroke' }));
    // 温度計：根元の丸と、先へ伸びる太い線（数字の下に描く）
    for (const cells of puzzle.thermos ?? []) {
        const points = cells.map(cell => [(cell % size) + 0.5, Math.floor(cell / size) + 0.5]);
        const [bx, by] = points[0];
        const group = svg('g', { class: 'thermo' });
        group.append(svg('circle', { cx: bx, cy: by, r: 0.36 }), svg('polyline', { points: points.join(' ') }));
        board.append(group);
    }
    // 矢印の合計：丸のマスから、通るマスの中心を結び、先に矢じりを付ける（数字の下に描く）
    const center = (i) => [(i % size) + 0.5, Math.floor(i / size) + 0.5];
    for (const [head, ...path] of puzzle.arrows ?? []) {
        const points = [head, ...path].map(center);
        const [hx, hy] = points[0];
        const toward = (from, to, d) => {
            const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
            return [from[0] + ((to[0] - from[0]) / length) * d, from[1] + ((to[1] - from[1]) / length) * d];
        };
        points[0] = toward(points[0], points[1], 0.42);
        const tip = points.at(-1);
        const back = toward(tip, points.at(-2), 0.22);
        const [dx, dy] = [back[0] - tip[0], back[1] - tip[1]];
        const barb = (sign) => [tip[0] + dx * 0.75 - sign * dy * 0.66, tip[1] + dy * 0.75 + sign * dx * 0.66];
        board.append(
            svg('circle', { class: 'arrow', cx: hx, cy: hy, r: 0.42, 'vector-effect': 'non-scaling-stroke' }),
            svg('polyline', { class: 'arrow', points: points.join(' '), 'vector-effect': 'non-scaling-stroke' }),
            svg('polyline', { class: 'arrow', points: [barb(1), tip, barb(-1)].join(' '), 'vector-effect': 'non-scaling-stroke' })
        );
    }
    // 偶奇：丸は奇数、四角は偶数（数字の下に、形で描き分ける）
    puzzle.parity?.forEach((mark, i) => {
        if (!mark) return;
        const [x, y] = center(i);
        board.append(mark === 1 ? svg('circle', { class: 'parity odd', cx: x, cy: y, r: 0.4 })
            : svg('rect', { class: 'parity even', x: x - 0.37, y: y - 0.37, width: 0.74, height: 0.74 }));
    });
    const between = (a, b) => [(center(a)[0] + center(b)[0]) / 2, (center(a)[1] + center(b)[1]) / 2];
    for (const [a, b, mark] of puzzle.xv ?? []) {
        const [x, y] = between(a, b);
        const group = svg('g', { class: 'xv' });
        const text = svg('text', { x, y: y + 0.01, 'font-size': 0.3 });
        text.textContent = mark;
        group.append(svg('circle', { cx: x, cy: y, r: 0.15 }), text);
        board.append(group);
    }
    for (const [a, b, mark] of puzzle.dots ?? []) {
        const [x, y] = between(a, b);
        board.append(svg('circle', { class: `dot ${mark === 'w' ? 'white' : 'black'}`, cx: x, cy: y, r: 0.12, 'vector-effect': 'non-scaling-stroke' }));
    }
    // 大小の印：2マスの境に、小さい側へとがった「く」の字
    for (const [big, small] of puzzle.signs ?? []) {
        const [bx, by] = center(big);
        const [sx, sy] = center(small);
        const [mx, my] = [(bx + sx) / 2, (by + sy) / 2];
        const [ux, uy] = [sx - bx, sy - by];
        const tip = [mx + ux * 0.09, my + uy * 0.09];
        const end = (side) => [mx - ux * 0.07 - uy * side * 0.15, my - uy * 0.07 + ux * side * 0.15];
        board.append(svg('polyline', { class: 'sign', points: [end(1), tip, end(-1)].join(' '), 'vector-effect': 'non-scaling-stroke' }));
    }
    // サンドイッチ：左に行の合計、上に列の合計
    if (puzzle.sandwich) {
        for (const [list, at] of [[puzzle.sandwich.rows, (i) => ({ x: -margin / 2, y: i + 0.5 })], [puzzle.sandwich.cols, (i) => ({ x: i + 0.5, y: -margin / 2 })]]) {
            list.forEach((sum, i) => {
                const text = svg('text', { class: 'clue', ...at(i), 'font-size': 0.48 });
                text.textContent = String(sum);
                board.append(text);
            });
        }
    }
    // 共有するブロックの印（盤を切り替えるたびに描き直す）
    const sharedLayer = svg('g');
    board.append(sharedLayer);
    const textLayer = svg('g');
    board.append(textLayer);

    // つながった盤：全体の小さな図と、盤の名前のボタン
    const sharedCells = new Set(layout ? layout.boards.flat().filter((cell, i, all) => all.indexOf(cell) !== i) : []);
    let mapRects = [];
    let mapFrame = null;
    let tabs = [];
    if (layout) {
        const names = LINKED[puzzle.variant].names;
        const map = svg('svg', { class: 'sdk-map', viewBox: `-1 -1 ${layout.width + 2} ${layout.height + 2}`, width: MAP_SIZE, height: MAP_SIZE, 'aria-hidden': 'true' });
        mapRects = layout.cells.map(([r, c], i) => {
            const rect = svg('rect', { class: sharedCells.has(i) ? 'm shared' : 'm', x: c + 0.07, y: r + 0.07, width: 0.86, height: 0.86 });
            map.append(rect);
            return rect;
        });
        mapFrame = svg('rect', { class: 'now', width: size, height: size, 'vector-effect': 'non-scaling-stroke' });
        map.append(mapFrame);
        // 図を押すと、押した所にいちばん近い盤を出す
        map.addEventListener('pointerdown', (event) => {
            const box = map.getBoundingClientRect();
            const x = ((event.clientX - box.left) / box.width) * (layout.width + 2) - 1;
            const y = ((event.clientY - box.top) / box.height) * (layout.height + 2) - 1;
            const far = puzzle.boards.map(([top, left]) => Math.hypot(left + size / 2 - x, top + size / 2 - y));
            show(far.indexOf(Math.min(...far)));
        });
        tabs = names.map((name, k) => {
            const button = el('button', { type: 'button', 'data-board': k, 'aria-pressed': 'false' }, [name]);
            button.addEventListener('click', () => show(k));
            return button;
        });
        root.prepend(el('div', { class: 'sdk-nav' }, [map, el('div', { class: 'sdk-tabs', role: 'group', 'aria-label': '見る盤' }, tabs)]));
    }
    const drawShared = () => {
        if (!layout) return;
        const boxes = [];
        for (let b = 0; b < size; b++) {
            const x = (b % 3) * 3;
            const y = Math.floor(b / 3) * 3;
            if (sharedCells.has(view[y * size + x])) boxes.push(svg('rect', { class: 'shared', x: x + 0.06, y: y + 0.06, width: 2.88, height: 2.88, 'vector-effect': 'non-scaling-stroke' }));
        }
        sharedLayer.replaceChildren(...boxes);
        const [top, left] = puzzle.boards[shown];
        mapFrame.setAttribute('x', left);
        mapFrame.setAttribute('y', top);
        tabs.forEach((button, k) => button.setAttribute('aria-pressed', String(k === shown)));
        board.setAttribute('aria-label', `盤面（${LINKED[puzzle.variant].names[shown]}）`);
    };
    const show = (k) => {
        if (k === shown) return;
        shown = k;
        view = layout.boards[k];
        if (!view.includes(selected)) selected = -1;
        drawShared();
        prevGrid = null;
        paint();
    };

    // 数字のボタン（1 行に全部）と、「メモ」「消す」
    const digitButtons = Array.from({ length: size }, (_, i) => el('button', { type: 'button', class: 'digit', 'data-digit': i + 1, 'aria-label': `${i + 1} を入れる` }, [String(i + 1)]));
    const memoButton = el('button', { type: 'button', class: 'tool', 'aria-pressed': 'false', 'data-tool': 'memo' }, ['メモ']);
    const eraseButton = el('button', { type: 'button', class: 'tool', 'data-tool': 'erase' }, ['消す']);
    const fillButton = el('button', { type: 'button', class: 'tool', 'data-tool': 'fill' }, ['候補を書く']);
    const pad = el('div', { class: 'sdk-pad' }, [el('div', { class: 'row' }, digitButtons), el('div', { class: 'row' }, [memoButton, eraseButton, fillButton])]);
    if (!readOnly) root.append(pad);
    container.replaceChildren(root);

    const stopObserving = observeSize(container, ({ width, height }) => {
        const padHeight = (readOnly ? 0 : PAD_ROW * 2 + 6 + PAD_GAP) + (layout ? NAV_HEIGHT + PAD_GAP : 0);
        const across = size + margin;
        const cell = Math.max(16, Math.floor(Math.min((width - 4) / across, (height - padHeight - 4) / across, 56)));
        board.setAttribute('width', cell * across);
        board.setAttribute('height', cell * across);
        pad.style.width = `${Math.min(width - 4, Math.max(cell * size, 300))}px`;
    });

    const paint = () => {
        const grid = filledGrid(puzzle, state.values);
        const errors = new Set(decoration.errors ?? []);
        // ヒントの先頭は数字の入るマス、続きは根拠のマス
        const lit = new Set(decoration.highlight ?? []);
        const [aim] = decoration.highlight ?? [];
        const peers = new Set(selected >= 0 ? geo.peers[selected] : []);
        const sameDigit = selected >= 0 ? grid[selected] : 0;
        cellRects.forEach((rect, k) => {
            const i = view[k];
            rect.classList.toggle('recommended', lit.has(i));
            rect.classList.toggle('basis', lit.has(i) && i !== aim);
            rect.classList.toggle('selected', i === selected && !lit.has(i));
            rect.classList.toggle('peer', peers.has(i));
            rect.classList.toggle('same', Boolean(sameDigit) && grid[i] === sameDigit && i !== selected);
        });
        const texts = [];
        const fresh = [];
        for (let at = 0; at < n; at++) {
            const i = view[at];
            const x = (at % size) + 0.5;
            const y = Math.floor(at / size) + 0.5;
            if (grid[i]) {
                const text = svg('text', { class: givens[i] ? 'given' : `value${errors.has(i) ? ' error' : ''}`, x, y: y + 0.03, 'font-size': 0.62 });
                text.textContent = String(grid[i]);
                texts.push(text);
                // 新しく置いた（書き替えた）数字は、軽くはねて現れる
                if (prevGrid && !givens[i] && prevGrid[i] !== grid[i]) fresh.push(text);
                continue;
            }
            const notes = state.notes[i];
            if (!notes) continue;
            for (let d = 1; d <= size; d++) {
                if (!(notes & (1 << d))) continue;
                const k = d - 1;
                const text = svg('text', {
                    class: 'note',
                    x: (at % size) + (((k % noteCols) + 0.5) / noteCols),
                    y: Math.floor(at / size) + ((Math.floor(k / noteCols) + 0.5) / noteRows) + 0.02,
                    'font-size': 0.27
                });
                text.textContent = String(d);
                texts.push(text);
            }
        }
        // 協力：だれが入れた数字かを、右下の番号の印（色と数字）で出す
        view.forEach((i, at) => {
            const seat = decoration.owners?.[i] ?? -1;
            if (seat < 0 || givens[i] || !grid[i]) return;
            const x = (at % size) + 0.8;
            const y = Math.floor(at / size) + 0.8;
            const mark = svg('rect', { class: `who seat-${seat + 1}`, x: x - 0.16, y: y - 0.16, width: 0.32, height: 0.32, rx: 0.07 });
            const no = svg('text', { class: 'who-no', x, y: y + 0.01, 'font-size': 0.24 });
            no.textContent = String(seat + 1);
            texts.push(mark, no);
        });
        textLayer.replaceChildren(...texts);
        fresh.forEach(text => Motion.popIn(text, { duration: 240 }));
        prevGrid = grid;
        // 解けた瞬間だけ、盤を軽く目立たせる
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(board, { duration: 380, scale: 1.02 });
        wasSolved = solvedNow;
        // 数字を全部置き終えたボタンは薄くする
        const counts = new Array(size + 1).fill(0);
        view.forEach(i => { counts[grid[i]]++; });
        mapRects.forEach((rect, i) => rect.classList.toggle('on', Boolean(grid[i])));
        digitButtons.forEach((button, i) => button.classList.toggle('done', counts[i + 1] >= size));
        pad.classList.toggle('memo', memo);
        root.classList.toggle('solved', Boolean(decoration.solved));
    };

    const enter = (digit) => {
        if (readOnly || decoration.solved || selected < 0 || givens[selected]) return;
        if (digit && memo) {
            // メモ中は、数字を書いたマスを書き替えない
            if (!state.values[selected]) onInput({ type: 'note', cell: selected, value: digit });
        } else if (digit && state.values[selected] === digit) onInput({ type: 'set', cell: selected, value: 0 });
        else onInput({ type: 'set', cell: selected, value: digit });
    };
    const select = (cell) => {
        selected = cell;
        paint();
    };
    const setMemo = (on) => {
        memo = on;
        memoButton.setAttribute('aria-pressed', String(memo));
        paint();
    };

    board.addEventListener('pointerdown', (event) => {
        if (readOnly || event.button > 0) return;
        // 外の数字の余白を除いた範囲でマスを読む
        const box = board.getBoundingClientRect();
        const skip = margin / (size + margin);
        const grid = { left: box.left + box.width * skip, top: box.top + box.height * skip, width: box.width * (1 - skip), height: box.height * (1 - skip) };
        const cell = cellAt(grid, size, size, event.clientX, event.clientY);
        if (cell < 0) return;
        event.preventDefault();
        select(view[cell]);
    });
    digitButtons.forEach((button, i) => button.addEventListener('click', () => enter(i + 1)));
    eraseButton.addEventListener('click', () => enter(0));
    memoButton.addEventListener('click', () => setMemo(!memo));
    fillButton.addEventListener('click', () => {
        if (!readOnly && !decoration.solved) onInput({ type: 'fill' });
    });

    drawShared();
    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            // ヒントで数字の入るマスを選んでおく（すぐ数字を入れられるように）
            const highlight = (options.highlight ?? []).join(',');
            if (highlight !== lastHighlight && options.highlight?.length) {
                selected = options.highlight[0];
                // つながった盤：ヒントのマスが出ている盤へ切り替える（根拠のマスがいちばん多く入る盤）
                if (layout) {
                    const score = layout.boards.map((cells, k) => (cells.includes(selected) ? options.highlight.filter(c => cells.includes(c)).length + (k === shown ? 0.5 : 0) : -1));
                    const best = score.indexOf(Math.max(...score));
                    if (best !== shown) {
                        shown = best;
                        view = layout.boards[best];
                        drawShared();
                        prevGrid = null;
                    }
                }
            }
            lastHighlight = highlight;
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}
