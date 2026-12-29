/**
 * CPU 同士を、構築済みデッキの総当たりで対戦させて、デッキごとの勝率と終わり方を数える
 * （総当たりは「ふつう」どうし。デッキの強さの差と、止まらずに決着するかを確かめる）
 * 使い方: node scripts/cpu-match.mjs [1組あたりの試合数] [デッキのID（カンマ区切り、省くと全部）] [最初のシード]
 *   例: node scripts/cpu-match.mjs 4 dragapult,garchomp
 * 調整した CPU と今の CPU を戦わせる: node scripts/cpu-match.mjs duel <調整値> [1組あたりの試合数] [デッキのID] [最初のシード]
 *   例: node scripts/cpu-match.mjs duel reply=0.5,next=0.3 2
 *   調整値は cpu-player.js の DEFAULT_TUNING。同じシード・同じ席で、CPU だけを入れ替えて2試合ずつ戦う（強さが同じなら、ちょうど50%になる）
 * 強さを「ふつう」と戦わせる: 調整値のところに strong か easy を書く（例: node scripts/cpu-match.mjs duel easy 1）
 * 2つの強さを、同じデッキどうしで比べる: node scripts/cpu-match.mjs levels <強さA> <強さB> [種の数] [最初の種] [打ち切りの秒]
 *   例: node scripts/cpu-match.mjs levels strong normal 50 1
 *   強さのあとに : で調整値を書くと、その強さの調整値を変えて打つ（例: strong:guard=0,z=0,margin=80 と strong を比べる）
 *   1つの種で、両方の席に同じ構築済みデッキを持たせ、強さの席を入れ替えて2試合打つ（デッキは種の順に回す）。A の勝率を出す。
 *   種の数か秒で打ち切る。分けて流すときは、最初の種をずらす
 * 1組の試合は、先の席とあとの席を交互に入れ替える
 */

import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import Game from '../public/js/game.js';
import { runCpuStep, actingPlayerId, DEFAULT_TUNING, CPU_STYLES } from '../public/js/cpu-player.js';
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

// 1試合を打って、勝った席（決着しなければ null）を返す
const winnerOf = job => {
    const game = playMatch(job);
    return game.phase === 'end' ? game.winner : null;
};

// 「つよい」は1試合に十数秒かかるので、2試合以上は別のスレッドで並べて打つ（打つ手と結果は、順に打つのと同じ）
async function winnersOf(jobs) {
    const size = Math.min(jobs.length, availableParallelism());
    if (size < 2) return jobs.map(winnerOf);
    const winners = new Array(jobs.length);
    let next = 0;
    const work = async () => {
        while (next < jobs.length) {
            const index = next++;
            winners[index] = await new Promise((resolve, reject) => {
                const worker = new Worker(new URL(import.meta.url), { workerData: { cpuMatchJob: jobs[index] } });
                worker.once('message', winner => worker.terminate().then(() => resolve(winner)));
                worker.once('error', reject);
            });
        }
    };
    await Promise.all(Array.from({ length: size }, work));
    return winners;
}

// 席ごとに強さを指定した対戦（全ゲームの強さを測る scripts/cpu-strength.mjs が呼ぶ）。
// 2試合を1組にして、同じシードでデッキを席の間で入れ替える
async function runLevelMatches({ games, levels, seedBase }) {
    const jobs = Array.from({ length: games }, (_, i) => {
        const k = seedBase - 1 + i;
        const pair = Math.floor(k / 2);
        const ids = [DECKS[pair % DECKS.length].id, DECKS[(pair * 3 + 1) % DECKS.length].id];
        return { deckIds: k % 2 === 0 ? ids : [ids[1], ids[0]], seed: pair + 1, levels };
    });
    const result = { wins: [0, 0], draws: 0, finished: 0, stuck: 0 };
    for (const winner of await winnersOf(jobs)) {
        if (winner === null) {
            result.stuck++;
            continue;
        }
        result.finished++;
        if (winner === 'draw') result.draws++;
        else result.wins[winner]++;
    }
    return result;
}

// 「強さ」か「強さ:調整値」を、席の強さと調整値にする
function parseSide(spec) {
    const [level, text] = spec.split(/:(.*)/);
    if (!CPU_LEVELS.includes(level)) throw new Error(`強さは ${CPU_LEVELS.join('・')}`);
    return { level, tuning: text ? parseTuning(text, CPU_STYLES[level].tuning) : undefined };
}

// 同じデッキどうしで、強さ a と b を比べる。1つの種で席を入れ替えて2試合。seconds を過ぎたら、その組で打ち切る
export function runSameDeck({ a, b, pairs, firstSeed = 1, seconds = Infinity, log = () => {} }) {
    const sides = [parseSide(a), parseSide(b)];
    const total = { wins: 0, played: 0, stuck: 0, byDeck: {} };
    const started = Date.now();
    for (let seed = firstSeed; seed < firstSeed + pairs && Date.now() - started < seconds * 1000; seed++) {
        const id = DECKS[(seed - 1) % DECKS.length].id;
        const count = (total.byDeck[id] ??= { wins: 0, played: 0 });
        for (const me of [0, 1]) {
            const before = Date.now();
            const seats = me === 0 ? sides : [sides[1], sides[0]];
            const winner = winnerOf({ deckIds: [id, id], seed, levels: seats.map(side => side.level), tunings: seats.map(side => side.tuning) });
            if (winner === null) total.stuck++;
            const score = winner === null || winner === 'draw' ? 0.5 : winner === me ? 1 : 0;
            [total, count].forEach(c => {
                c.wins += score;
                c.played++;
            });
            log(`種 ${seed} ${id} ${a}が席${me}：${score === 1 ? '勝ち' : score === 0 ? '負け' : '引き分け・未決着'}（${((Date.now() - before) / 1000).toFixed(1)}秒）`);
        }
    }
    return total;
}

function levelsMain([a, b, pairsText, seedText, secondsText]) {
    const started = Date.now();
    const r = runSameDeck({ a, b, pairs: Number(pairsText ?? DECKS.length), firstSeed: Number(seedText ?? 1), seconds: secondsText ? Number(secondsText) : Infinity, log: console.log });
    const percent = value => (value * 100).toFixed(1);
    const [low, high] = wilson(r.wins, r.played);
    console.log(`${a} の ${b} への勝率 ${percent(r.wins / r.played)}% [${percent(low)}–${percent(high)}%]（${r.played} 試合・勝ち点 ${r.wins}・進まなくなった ${r.stuck}・${((Date.now() - started) / 1000).toFixed(0)}秒）`);
    Object.entries(r.byDeck).forEach(([id, c]) => console.log(`  ${id} どうし ${percent(c.wins / c.played)}%（${c.played} 試合）`));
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

export function parseTuning(text, base = DEFAULT_TUNING) {
    const tuning = { ...base };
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

if (!isMainThread && workerData?.cpuMatchJob) {
    parentPort.postMessage(winnerOf(workerData.cpuMatchJob));
} else if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'levels') {
    levelsMain(process.argv.slice(3));
} else if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'duel') {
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
