/**
 * CPU 同士を多数回対戦させて、勝ちの割合を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ2つ（例 strong,normal）]
 * 有利・不利がないように、席・先攻・デッキの並びを試合ごとに回す
 */
import Match from '../public/js/match.js';
import { suggest, LEVELS } from '../public/js/cpu-player.js';
import { CARDS, DECKS } from '../public/js/cards/index.js';

const MAX_STEPS = 3000;

export function runMatches({ games, profiles, data = { cards: CARDS, decks: DECKS }, seedBase = 1, budgetMs = Infinity }) {
    const result = { finished: 0, stuck: 0, steps: 0, wins: [0, 0] };
    const started = Date.now();
    for (let i = 0; i < games && Date.now() - started < budgetMs; i++) {
        const shift = i & 1;
        const first = (i >> 1) & 1;
        const deckIds = [0, 1].map((seat) => data.decks[(seat + (i >> 2)) % data.decks.length].id);
        const levels = [profiles[shift], profiles[1 - shift]];
        const match = new Match(levels.map((level, seat) => ({ name: `${level}${seat}`, isCPU: true })), { seed: seedBase + i, deckIds, first }, data);
        while (!match.isOver() && match.commands.length < MAX_STEPS) {
            const seat = match.actor();
            if (!match.applyCommand(seat, suggest(match, seat, levels[seat]))) break;
        }
        if (!match.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.steps += match.commands.length;
        result.wins[match.state.winner ^ shift]++;
    }
    return result;
}

export function report(result, profiles) {
    console.log(`終わった ${result.finished}・進まなくなった ${result.stuck}・1試合の手数 平均 ${(result.steps / Math.max(1, result.finished)).toFixed(0)}`);
    profiles.forEach((level, i) => console.log(`${i + 1}番目（${level}）勝ち ${(result.wins[i] / Math.max(1, result.finished) * 100).toFixed(1)}%`));
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 100);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    if (profiles.some((level) => !LEVELS[level])) throw new Error(`強さは ${Object.keys(LEVELS).join('・')} のどれかです`);
    if (!DECKS.length) throw new Error('デッキがありません');
    const result = runMatches({ games, profiles });
    report(result, profiles);
    if (result.stuck > 0) process.exitCode = 1;
}
