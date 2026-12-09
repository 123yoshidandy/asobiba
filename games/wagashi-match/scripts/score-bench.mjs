#!/usr/bin/env node
/**
 * 手数制限の目標点の目安をつける測定
 *   node scripts/score-bench.mjs [始めのシード] [問題の数]
 * 同じ問題を、ランダムに打つ人と、毎手いちばん点が増える手（ヒントの手）を打つ人で遊び、20手の得点のばらつきを出す
 * 目標点（game.js の MODES.moves.target）は、ランダムではほとんど届かず、ヒントの手を打てば多くが届く高さにしている
 */

import { createGame, applyCommand, legalMoves, mixSeed, MODES } from '../public/js/game.js';
import { suggest } from '../public/js/hint.js';

const first = Number(process.argv[2] ?? 1);
const count = Number(process.argv[3] ?? 60);

function play(seed, policy) {
    const game = createGame({ seed, mode: 'moves' });
    let pick = seed;
    while (!game.over) {
        let command;
        if (policy === 'random') {
            const moves = legalMoves(game);
            pick = mixSeed(pick, game.moves);
            command = { type: 'swap', ...moves[pick % moves.length] };
        } else {
            command = suggest(game).command;
        }
        applyCommand(game, command);
    }
    return game;
}

const { target } = MODES.moves;
for (const policy of ['random', 'hint']) {
    const games = Array.from({ length: count }, (_, i) => play((first + i) * 7919, policy));
    const scores = games.map(game => game.score).sort((a, b) => a - b);
    const at = (p) => scores[Math.min(scores.length - 1, Math.floor(scores.length * p))];
    const reached = games.filter(game => game.score >= target).length;
    const chain = games.reduce((sum, game) => sum + game.maxChain, 0) / games.length;
    console.log(`${policy.padEnd(6)} 最低 ${scores[0]}  25% ${at(0.25)}  中央 ${at(0.5)}  75% ${at(0.75)}  最高 ${scores.at(-1)}  目標(${target})に届いた ${reached}/${count}  最大連鎖の平均 ${chain.toFixed(2)}`);
}
