import { applyCommand, createGame, index, step } from '../public/js/game.js';
import { advance, createBrain } from '../public/js/driver.js';

export function playing(seed = 1, mode = 'solo') {
    const match = createGame(seed, mode);
    while (match.phase === 'countdown') step(match);
    return match;
}

// rows は上から下の順の文字列（'.' は空き、数字は色、9 はじゃま玉）。盤の下から詰める
export function setBoard(match, rows, p = 0) {
    const board = match.players[p].board.fill(0);
    rows.forEach((line, i) => [...line].forEach((ch, x) => { board[index(x, rows.length - 1 - i)] = ch === '.' ? 0 : Number(ch); }));
}

// 落ちている組の色を決めて、置き場所まで動かして落とす
export function drop(match, { a, b, x = 2, rot = 0, p = 0 }) {
    const player = match.players[p];
    Object.assign(player.cur, { a, b });
    const turns = rot === 3 ? [-1] : new Array(rot).fill(1);
    for (const dir of turns) applyCommand(match, { type: 'rotate', dir, p });
    while (player.cur.x !== x && applyCommand(match, { type: 'move', dir: Math.sign(x - player.cur.x), p }));
    applyCommand(match, { type: 'hard', p });
}

// 次の組が出るか、終わるまで進める
export function settleTurn(match, p = 0) {
    const events = [];
    for (let i = 0; i < 2000 && match.phase === 'play' && match.players[p].state !== 'fall'; i++) step(match, (e) => events.push(e));
    return events;
}

export function selfPlay(seed, level, frames, mode = 'cpu') {
    const match = createGame(seed, mode, level);
    const brains = match.players.map((_, p) => createBrain(level, p));
    while (match.phase !== 'over' && match.frame < frames) advance(match, brains);
    return match;
}
