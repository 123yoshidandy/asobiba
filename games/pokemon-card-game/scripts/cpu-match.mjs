/**
 * CPU 同士を、構築済みデッキの総当たりで対戦させて、デッキごとの勝率と終わり方を数える
 * （総当たりは「ふつう」どうし。デッキの強さの差と、止まらずに決着するかを確かめる）
 * 使い方: node scripts/cpu-match.mjs [1組あたりの試合数] [デッキのID（カンマ区切り、省くと全部）] [最初のシード]
 *   例: node scripts/cpu-match.mjs 4 dragapult,garchomp
 * 調整した CPU と今の CPU を戦わせる: node scripts/cpu-match.mjs duel <調整値> [1組あたりの試合数] [デッキのID] [最初のシード]
 *   例: node scripts/cpu-match.mjs duel reply=0.5,next=0.3 2
 *   調整値は cpu-player.js の DEFAULT_TUNING。同じシード・同じ席で、CPU だけを入れ替えて2試合ずつ戦う（強さが同じなら、ちょうど50%になる）
 * 強さを「ふつう」と戦わせる: 調整値のところに strong か easy を書く（例: node scripts/cpu-match.mjs duel easy 1）
 * 1組の試合は、先の席とあとの席を交互に入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep, actingPlayerId, DEFAULT_TUNING } from '../public/js/cpu-player.js';
import { CPU_LEVELS } from '../public/js/cpu-levels.js';
import { DECKS, expandDeck } from '../public/js/decks.js';
import { wilson } from './deck-search.mjs'; // 読み込むと、時間の安全弁も外れる（同じシードなら同じ結果になる）

const MAX_STEPS = 5000;

// tunings・levels：席ごとの CPU の調整値と強さ（省くと「ふつう」）
export function playMatch({ deckIds, seed, tunings = [], levels = [] }) {
    const players = deckIds.map(id => ({ name: id, isCPU: true }));
    const decks = deckIds.map(id => expandDeck(DECKS.find(deck => deck.id === id)));
    const game = new Game(players, { seed, decks });
    game.setup();
    let steps = 0;
    while (game.phase !== 'end' && steps < MAX_STEPS) {
        const seat = actingPlayerId(game);
        if (!runCpuStep(game, { tuning: tunings[seat], level: levels[seat] })) break; // 進まなかった
        steps++;
    }
    return game;
}

// 席ごとに強さを指定した対戦（全ゲームの強さを測る scripts/cpu-strength.mjs が呼ぶ）。
// 2試合を1組にして、同じシードでデッキを席の間で入れ替える
function runLevelMatches({ games, levels, seedBase }) {
    const result = { wins: [0, 0], draws: 0, finished: 0, stuck: 0 };
    for (let i = 0; i < games; i++) {
        const k = seedBase - 1 + i;
        const pair = Math.floor(k / 2);
        const ids = [DECKS[pair % DECKS.length].id, DECKS[(pair * 3 + 1) % DECKS.length].id];
        const game = playMatch({ deckIds: k % 2 === 0 ? ids : [ids[1], ids[0]], seed: pair + 1, levels });
        if (game.phase !== 'end') {
            result.stuck++;
            continue;
        }
        result.finished++;
        if (game.winner === 'draw') result.draws++;
        else result.wins[game.winner]++;
    }
    return result;
}

export function runMatches({ games, deckIds, seedBase = 1, levels }) {
    if (levels) return runLevelMatches({ games, levels, seedBase });
    const stats = Object.fromEntries(deckIds.map(id => [id, { wins: 0, played: 0 }]));
    const result = { finished: 0, stuck: 0, draws: 0, reasons: {}, turns: [], stats };
    let seed = seedBase;
    deckIds.forEach((a, i) => deckIds.slice(i + 1).forEach(b => {
        for (let k = 0; k < games; k++) {
            const seats = k % 2 === 0 ? [a, b] : [b, a];
            const game = playMatch({ deckIds: seats, seed: seed++ });
            if (game.phase !== 'end') {
                result.stuck++;
                continue;
            }
            result.finished++;
            result.reasons[game.endReason] = (result.reasons[game.endReason] ?? 0) + 1;
            result.turns.push(game.turn);
            seats.forEach(id => { stats[id].played++; });
            if (game.winner === 'draw') {
                result.draws++;
                seats.forEach(id => { stats[id].wins += 0.5; });
            } else {
                stats[seats[game.winner]].wins++;
            }
        }
    }));
    return result;
}

export function parseTuning(text) {
    const tuning = { ...DEFAULT_TUNING };
    for (const part of text.split(',')) {
        const [key, value] = part.split('=');
        if (!(key in DEFAULT_TUNING) || !value || !Number.isFinite(Number(value))) throw new Error(`調整値 ${part} はわからない（${Object.keys(DEFAULT_TUNING).join('・')}）`);
        tuning[key] = Number(value);
    }
    return tuning;
}

// 調整した CPU（level を渡すと、その強さ）と今の CPU の対戦（同じデッキどうしもふくむ、すべての組）
export function runDuel({ tuning, level, games, deckIds, seedBase = 1 }) {
    const byDeck = Object.fromEntries(deckIds.map(id => [id, { wins: 0, played: 0 }]));
    const total = { wins: 0, played: 0, stuck: 0, byDeck };
    let seed = seedBase;
    deckIds.forEach((a, i) => deckIds.slice(i).forEach(b => {
        for (let k = 0; k < games; k++, seed++) {
            const seats = k % 2 === 0 ? [a, b] : [b, a];
            for (const me of [0, 1]) {
                const bySeat = (mine, theirs) => (me === 0 ? [mine, theirs] : [theirs, mine]);
                const game = playMatch(level
                    ? { deckIds: seats, seed, levels: bySeat(level, 'normal') }
                    : { deckIds: seats, seed, tunings: bySeat(tuning, DEFAULT_TUNING) });
                if (game.phase !== 'end') total.stuck++;
                const score = game.phase !== 'end' || game.winner === 'draw' ? 0.5 : game.winner === me ? 1 : 0;
                [total, byDeck[seats[me]]].forEach(count => {
                    count.wins += score;
                    count.played++;
                });
            }
        }
    }));
    return total;
}

function duelMain([tuningText, gamesText, deckText, seedText]) {
    const level = CPU_LEVELS.includes(tuningText) ? tuningText : null;
    const tuning = level ? null : parseTuning(tuningText ?? '');
    const deckIds = deckText ? deckText.split(',') : DECKS.map(deck => deck.id);
    const unknown = deckIds.filter(id => !DECKS.some(deck => deck.id === id));
    if (unknown.length) throw new Error(`デッキ ${unknown.join('・')} はない`);
    const started = Date.now();
    const r = runDuel({ tuning, level, games: Number(gamesText ?? 2), deckIds, seedBase: Number(seedText ?? 1) });
    const percent = value => (value * 100).toFixed(1);
    const [low, high] = wilson(r.wins, r.played);
    console.log(`${level ? `強さ ${level}` : `調整値 ${JSON.stringify(tuning)}`} の CPU の、今の CPU への勝率 ${percent(r.wins / r.played)}% [${percent(low)}–${percent(high)}%]（${r.played} 試合・進まなくなった ${r.stuck}・${Date.now() - started}ms）`);
    deckIds.forEach(id => {
        const s = r.byDeck[id];
        console.log(`  ${DECKS.find(deck => deck.id === id).name}（${id}）を持ったとき ${percent(s.wins / s.played)}%（${s.played} 試合）`);
    });
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'duel') {
    duelMain(process.argv.slice(3));
} else if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 2);
    const deckIds = process.argv[3] ? process.argv[3].split(',') : DECKS.map(deck => deck.id);
    const unknown = deckIds.filter(id => !DECKS.some(deck => deck.id === id));
    if (unknown.length) throw new Error(`デッキ ${unknown.join('・')} はない（${DECKS.map(deck => deck.id).join('・')}）`);
    if (deckIds.length < 2) throw new Error('デッキは2つ以上');
    const started = Date.now();
    const r = runMatches({ games, deckIds, seedBase: Number(process.argv[4] ?? 1) });
    const avg = list => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    console.log(`${deckIds.length}デッキの総当たり、1組 ${games} 試合（${Date.now() - started}ms）`);
    console.log(`終わった ${r.finished}（引き分け ${r.draws}）・進まなくなった ${r.stuck}`);
    console.log(`終わり方 ${Object.entries(r.reasons).map(([reason, n]) => `${reason} ${n}`).join('・')}`);
    console.log(`番の数の平均 ${avg(r.turns)}`);
    deckIds
        .map(id => ({ id, name: DECKS.find(deck => deck.id === id).name, ...r.stats[id] }))
        .sort((x, y) => y.wins / Math.max(1, y.played) - x.wins / Math.max(1, x.played))
        .forEach(s => console.log(`${s.name}（${s.id}）の勝率 ${(s.wins / Math.max(1, s.played) * 100).toFixed(1)}%（${s.played} 試合）`));
}
