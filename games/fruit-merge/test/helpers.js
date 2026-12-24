import { applyCommand, createGame, step } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';
import { W } from '../public/js/game.js';

// 静まるか終わるまで進める
export function settle(game, limit = 3000) {
    const events = [];
    for (let i = 0; i < limit && !game.still && game.phase === 'play'; i++) step(game, (e) => events.push(e));
    return events;
}

// 果物を置いた局面を作る（[段, x, y] の並び）
export function setFruits(game, list) {
    game.fruits = list.map(([level, x, y]) => ({ id: game.nextId++, level, x, y, vx: 0, vy: 0, angle: 0, age: 0, grow: 0, over: 0 }));
    game.still = false;
}

// でたらめな位置へ落とし続ける
export function autoPlay(seed, drops) {
    const game = createGame(seed);
    const random = createRandom(seed);
    while (game.phase === 'play' && game.n < drops) {
        applyCommand(game, { type: 'drop', x: random() * W });
        settle(game);
    }
    return game;
}
