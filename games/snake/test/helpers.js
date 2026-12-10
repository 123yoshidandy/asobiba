import { COLS, DIRS, OPPOSITE, ROWS, applyCommand, createGame, foodAt, rockAt, step, wrapX, wrapY } from '../public/js/game.js';

// すぐ遊べる状態のゲーム（はじめの待ちなし）
export function quickGame(mode = 'classic', speed = 'normal', options = {}) {
    return createGame(options.seed ?? 1, mode, speed, { countdown: 0, ...options });
}

// ヘビが n マス進むまで（ぶつかって終わるまで）フレームを進める。進んだマス数を返す
export function walk(game, n) {
    let steps = 0;
    const previous = game.emit;
    game.emit = (event) => { if (event.type === 'step') steps++; previous?.(event); };
    let guard = 0;
    while (steps < n && game.phase === 'play' && guard++ < 60 * 600) step(game);
    game.emit = previous;
    return steps;
}

// まっすぐ並んだヘビ（頭から左へ）
export const line = (headX, y, length) => Array.from({ length }, (_, i) => ({ x: headX - i, y }));

// ---------- 簡単なボット（テストと scripts/bot-bench.mjs 用） ----------

// 頭から、ふつうのエサへの最短の向きを幅優先で探す。なければ、ぶつからない向きのどれか。それもなければ null
export function planDirection(game) {
    const head = game.snake[0];
    const apple = game.foods.find(f => f.kind === 'apple');
    const blocked = new Set();
    // しっぽは、進めば空くので、通れる（ただし伸びる分があるときは、その分だけ体が残る）
    const bodyLength = game.snake.length - (game.grow > 0 ? 0 : 1);
    for (let i = 0; i < bodyLength; i++) blocked.add(game.snake[i].y * COLS + game.snake[i].x);
    const next = (x, y, dir) => {
        let nx = x + DIRS[dir][0];
        let ny = y + DIRS[dir][1];
        if (game.mode === 'warp') { nx = wrapX(nx); ny = wrapY(ny); } else if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) return null;
        if (rockAt(game, nx, ny) || blocked.has(ny * COLS + nx)) return null;
        return [nx, ny];
    };
    const first = Object.keys(DIRS).filter(dir => dir !== OPPOSITE[game.dir]);
    // 幅優先
    if (apple) {
        const seen = new Set([head.y * COLS + head.x]);
        let frontier = [];
        for (const dir of first) {
            const cell = next(head.x, head.y, dir);
            if (!cell || seen.has(cell[1] * COLS + cell[0])) continue;
            seen.add(cell[1] * COLS + cell[0]);
            frontier.push({ cell, dir });
        }
        while (frontier.length) {
            const hit = frontier.find(item => item.cell[0] === apple.x && item.cell[1] === apple.y);
            if (hit) return hit.dir;
            const after = [];
            for (const item of frontier) {
                for (const dir of Object.keys(DIRS)) {
                    const cell = next(item.cell[0], item.cell[1], dir);
                    if (!cell || seen.has(cell[1] * COLS + cell[0])) continue;
                    seen.add(cell[1] * COLS + cell[0]);
                    after.push({ cell, dir: item.dir });
                }
            }
            frontier = after;
        }
    }
    return first.find(dir => next(head.x, head.y, dir)) ?? null;
}

/**
 * ボットで遊ぶ。向きを変える必要があるときだけ操作を入れる。返り値：game（終わるか、maxFrames で止まる）
 */
export function playBot(seed, mode = 'classic', speed = 'normal', { maxFrames = 60 * 60 * 6, options = {} } = {}) {
    const game = createGame(seed, mode, speed, options);
    while ((game.phase === 'countdown' || game.phase === 'play') && game.frame < maxFrames) {
        if (game.phase === 'play' && !game.queue.length) {
            const dir = planDirection(game);
            if (dir && dir !== game.dir) applyCommand(game, { type: 'turn', dir });
        }
        step(game);
    }
    return game;
}

export { foodAt };
