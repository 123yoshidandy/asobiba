import { createRandom } from '../public/js/random.js';
import { FP, PAD_Y, applyCommand, createGame, isOver, step } from '../public/js/game.js';

// ボールの 1 つ（x・y は 1/256 マスの整数）。vx・vy は 1 サブステップの進み
// s は「今の速さ」の記録（ふつうの速さ 282。これと今の目標の速さが同じなら、vx・vy をそのまま使う）
export const ball = (x, y, vx, vy, s = 282) => ({ x: Math.round(x * FP), y: Math.round(y * FP), vx, vy, s });

// 行の並びから、すぐ遊べる状態（phase 'play'）のゲームを作る。balls を渡さなければ、ボールは出さずに止まっている盤だけ
export function boardGame(rows, balls, options = {}) {
    return createGame(options.seed ?? 1, options.difficulty ?? 'normal', { rows, balls, ...options });
}

// 真上へ上がって、真上から戻ってパドルの真ん中で跳ね返るのを繰り返すボール（ブロックには当たらない列）（長い時間、ライフを減らさずに遊ばせたいとき。自動のずらしは止める）
export function steadyGame(rows, options = {}) {
    const game = boardGame(rows, [ball(170, 300, 0, -282)], { paddleX: 170, ...options });
    game.idle = -1e9;
    return game;
}

// 条件が満たされるまで、最大 max フレーム進める
export function runUntil(game, condition, max = 600) {
    for (let i = 0; i < max && !condition(game) && !isOver(game); i++) step(game);
    return game;
}

// n フレーム進める
export function run(game, frames) {
    for (let i = 0; i < frames && !isOver(game); i++) step(game);
    return game;
}

// ---------- 完璧にボールの下へ入るボット（テストと scripts/bot-bench.mjs 用） ----------
// 一番下で落ちてくるボールの下にパドルを入れる。当てる場所は、ボールが上へ向かうたびに、ボットの乱数で選び直して、いろいろな角度にする
export function createBot(seed) {
    const rand = createRandom(seed * 31 + 7);
    let offset = 0;
    let rolled = false;
    return (game) => {
        const commands = [];
        if (game.phase === 'serve') commands.push({ type: 'launch' });
        if (game.phase === 'play') {
            let target = null;
            for (const b of game.balls) {
                if (b.lost || b.stuck) continue;
                if (!target || (b.vy > 0 && (target.vy <= 0 || b.y > target.y))) target = b;
            }
            if (target) {
                if (target.vy < 0) {
                    if (!rolled) { offset = rand() * 1.6 - 0.8; rolled = true; }
                } else rolled = false;
                commands.push({ type: 'aim', x: target.x / FP - offset * 26 });
            }
        }
        return commands;
    };
}

/**
 * ボットで遊ぶ。1 フレームごとに操作を入れて 1 フレーム進める。返り値：game（終わるか、maxFrames で止まる）
 */
export function playBot(seed, difficulty = 'normal', { stage = 1, maxFrames = 60 * 60 * 20, untilStageEnd = false } = {}) {
    const game = createGame(seed, difficulty, { stage });
    const bot = createBot(seed);
    while (!isOver(game) && game.frame < maxFrames) {
        for (const command of bot(game)) applyCommand(game, command);
        step(game);
        if (untilStageEnd && game.phase === 'clear') break;
    }
    return game;
}

export { PAD_Y };
