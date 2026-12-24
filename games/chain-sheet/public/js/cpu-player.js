/**
 * CPU とおすすめ。見るのは用紙とダイスだけで、これから出る目は使わない
 * やさしい：付けられる手からでたらめ。ふつう：いま増える点とボーナス。つよい：先の伸びと、盆へ移るダイスも見る
 */

import { createRandom } from './random.js';
import { normalizeLevel } from './game.js';
import {
    copySheet, mark, areaScores, totalScore, freeTargets,
    RED_COLUMN_POINTS, RED_ROW_BONUS, ROW_BONUS, ORANGE_TIMES, GREEN_NEED
} from './sheet.js';

export { normalizeLevel };

const BONUS_VALUE = { red: 5, blue: 5, green: 4, orange5: 5, orange6: 6, purple6: 7, star: 9, reroll: 1.5, extra: 3.5 };

// つよい の、用紙のよさ：点に、伸びしろとボーナスの近さを足す
function worth(sheet) {
    let value = totalScore(sheet) + sheet.rerolls * 1.5 + sheet.extras * 3.5 + sheet.stars * 8;
    RED_COLUMN_POINTS.forEach((points, col) => {
        const n = [0, 4, 8].filter((r) => sheet.red[r + col]).length;
        if (n < 3) value += points * (n / 3) ** 2 * 0.7;
    });
    RED_ROW_BONUS.forEach((bonus, row) => {
        const n = [0, 1, 2, 3].filter((i) => sheet.red[row * 4 + i]).length;
        if (n < 4) value += BONUS_VALUE[bonus] * (n / 4) ** 2;
    });
    value += sheet.blue.filter(Boolean).length * 2;
    value += sheet.green * 2.5;
    // 橙は、大きい目を倍のますに入れたい
    sheet.orange.forEach((v, i) => { value += (v - 3.5) * ORANGE_TIMES[i] * 0.3; });
    // 紫は、次に入る目が少なくなるほど損
    const last = sheet.purple.at(-1);
    if (last && last < 6 && sheet.purple.length < 10) value -= last * 1.4;
    for (const [area, table] of Object.entries(ROW_BONUS)) {
        const filled = area === 'green' ? sheet.green : sheet[area].length;
        const next = Object.keys(table).map(Number).find((cell) => cell >= filled);
        if (next !== undefined) value += BONUS_VALUE[table[next]] / (next - filled + 2);
    }
    return value;
}

// 手を打った用紙（ボーナスの場所は、よいほうを順に選ぶ）
function after(game, sheet, move, evaluate) {
    const next = copySheet(sheet);
    const choices = [];
    const got = [];
    const value = move.die ? game.dice[move.die] : 0;
    mark(next, move, value, choices, got);
    while (choices.length) {
        const area = choices.shift();
        const options = freeTargets(next, area);
        if (!options.length) continue;
        let best = null;
        for (const option of options) {
            const trial = copySheet(next);
            const more = [...choices];
            mark(trial, option, 0, more, []);
            const score = evaluate(trial);
            if (!best || score > best.score) best = { score, option };
        }
        mark(next, best.option, 0, choices, got);
    }
    return { sheet: next, got };
}

const quick = (sheet) => {
    const areas = Object.values(areaScores(sheet));
    return areas.reduce((a, b) => a + b, 0) + sheet.stars * 8 + sheet.rerolls + sheet.extras * 3
        + sheet.blue.filter(Boolean).length + sheet.green + sheet.red.filter(Boolean).length * 2;
};

function valueOf(game, sheet, move, level) {
    if (level !== 'strong') return quick(after(game, sheet, move, quick).sheet) - quick(sheet);
    let value = worth(after(game, sheet, move, worth).sheet) - worth(sheet);
    if (game.phase === 'pick' && move.die) {
        // 盆へ移るダイスが多いと、このあと選べる数が減る
        const lost = game.rolled.filter((d) => d !== move.die && game.dice[d] < game.dice[move.die]).length;
        const left = 2 - game.picked.length;
        value -= Math.max(0, lost - (game.rolled.length - 1 - left)) * 5 + lost * left * 0.8;
        if (move.area === 'green') value -= (game.dice[move.die] - GREEN_NEED[sheet.green]) * 0.4;
    }
    return value;
}

// いまの席のおすすめの操作。level を省くと、つよい
export function suggest(game, seat, level = 'strong') {
    if (game.actor() !== seat || seat === null) return null;
    if (game.phase === 'roll' && !game.pending.length) return { type: 'roll' };
    const moves = game.moves();
    if (!moves.length) {
        if (game.phase === 'pick' && game.sheetOf(seat).rerolls > 0) return { type: 'reroll' };
        return { type: 'skip' };
    }
    const sheet = game.sheetOf(seat);
    const random = createRandom((game.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ (seat + 1)) >>> 0);
    let best;
    if (level === 'easy' && random() < 0.85) best = { move: moves[Math.floor(random() * moves.length)], value: 0 };
    else {
        for (const move of moves) {
            const value = valueOf(game, sheet, move, level) + (level === 'strong' ? 0 : random() * 3);
            if (!best || value > best.value) best = { move, value };
        }
    }
    const { die, area, cell } = best.move;
    if (game.pending.length) return { type: 'bonus', cell };
    // つよい は、よい目がないときに振り直し、+1 は得にならなければ使わない
    if (level === 'strong') {
        if (game.phase === 'pick' && sheet.rerolls > 0 && best.value < 3) return { type: 'reroll' };
        if ((game.phase === 'extra' || game.phase === 'passiveExtra') && best.value < 1 && game.round < game.rounds) return { type: 'skip' };
    }
    return { type: 'pick', die, area, cell };
}

export function runCpuStep(game, level = game.cpuLevel) {
    const seat = game.actor();
    if (seat === null) return false;
    const command = suggest(game, seat, normalizeLevel(level));
    return game.applyCommand(seat, command) || game.applyCommand(seat, { type: 'skip' });
}
