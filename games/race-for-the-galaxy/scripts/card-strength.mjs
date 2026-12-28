/**
 * つよい CPU が使う、カードごとの値打ち（public/js/strong-cards.js）を求める
 * CPU どうし（2人。ふつうと、値打ちを足さないつよい）で対局し、場に置いた札と勝敗の関係をロジスティック回帰で当てはめる
 * 使い方:
 *   node scripts/card-strength.mjs collect <対局の記録.json> [秒] [局数の上限]
 *     ファイルがあれば続きから対局して、同じファイルに足す
 *   node scripts/card-strength.mjs export <対局の記録.json> <出力先>
 *     記録から値打ちを計算し、strong-cards.js の形で書き出す（今の値を差し替えるときは public/js/strong-cards.js を指定する）
 * 今の値は、collect 1回分の 4553局で求めた（collect <記録> 45 4553）
 */

import fs from 'node:fs';
import Game from '../public/js/game.js';
import { chooseCommand, runCpuStep, cpuSeatsToAct, LEVELS } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { keyOf } from '../public/js/cards.js';

const FIRST_SEED = 5000001;
const MAX_STEPS = 600; // まれに進まない局があるので打ち切る

// 勝者が1人の局の { a, b（席ごとの、置いた札）, y（席0の勝ちなら1） }。そうでなければ null
function playOne(seed) {
    const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed });
    const level = (seed - FIRST_SEED) % 2 === 0 ? 'normal' : 'strong';
    // 値打ちを求め直すときに、今の値打ちに引きずられないように learned は0にする
    const config = level === 'strong' ? { ...LEVELS.strong, learned: 0 } : LEVELS.normal;
    for (let step = 0; !game.isOver() && step < MAX_STEPS; step++) {
        for (const seat of cpuSeatsToAct(game)) {
            if (!game.pending[seat]) continue;
            const command = chooseCommand(createGameView(game, seat), config);
            if (!command || !game.applyCommand(seat, command)) runCpuStep(game, seat, () => level);
        }
    }
    if (!game.isOver() || game.winners.length !== 1) return null;
    const [a, b] = game.players.map(p => p.tableau.slice(1).map(keyOf));
    return { a, b, y: game.winners[0] === 0 ? 1 : 0 };
}

function collect(file, seconds, limit) {
    const record = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : { nextSeed: FIRST_SEED, data: [] };
    const started = Date.now();
    while (Date.now() - started < seconds * 1000 && record.data.length < limit) {
        const result = playOne(record.nextSeed++);
        if (result) record.data.push(result);
    }
    fs.writeFileSync(file, JSON.stringify(record));
    console.log(`${file}: 計${record.data.length}局`);
}

function fit(data) {
    const weight = {};
    for (let epoch = 0; epoch < 30; epoch++) {
        const rate = 0.03 / (1 + epoch / 8);
        for (const { a, b, y } of data) {
            let sum = 0;
            for (const key of a) sum += weight[key] ?? 0;
            for (const key of b) sum -= weight[key] ?? 0;
            const error = y - 1 / (1 + Math.exp(-sum));
            for (const key of a) weight[key] = (weight[key] ?? 0) * 0.99995 + rate * error;
            for (const key of b) weight[key] = (weight[key] ?? 0) * 0.99995 - rate * error;
        }
    }
    return weight;
}

function cardsModule(data) {
    const rows = Object.entries(fit(data)).sort((a, b) => b[1] - a[1]).map(([key, v]) => `    ${key}: ${Number(v.toFixed(2))}`);
    return `/**
 * つよい CPU が使う、カードごとの値打ち。CPU どうしの約${Math.round(data.length / 100) * 100}局で、場に置いた札と勝敗の関係（ロジスティック回帰）から求めた
 * 大きいほど、置いた側が勝ちやすい
 */

export const CARD_STRENGTH = {
${rows.join(',\n')}
};
`;
}

const [command, file, ...rest] = process.argv.slice(2);
if (command === 'collect' && file) {
    collect(file, Number(rest[0] ?? 45), Number(rest[1] ?? Infinity));
} else if (command === 'export' && file && rest[0]) {
    fs.writeFileSync(rest[0], cardsModule(JSON.parse(fs.readFileSync(file)).data));
} else {
    process.exitCode = 1;
    console.log('使い方: node scripts/card-strength.mjs collect <記録.json> [秒] [局数の上限] | export <記録.json> <出力先>');
    process.exitCode = 1;
}
