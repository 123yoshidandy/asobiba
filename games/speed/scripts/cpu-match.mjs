// CPU どうしの対戦：強さの組ごとに多くのシードで戦わせ、勝率・残りの枚数・試合の長さを出す。止まる試合がないかも確かめる
// 使い方: node scripts/cpu-match.mjs [--games 200] [--joker] [--teams]（--teams は4人。組ごとに強さをそろえる）
import { fileURLToPath } from 'node:url';
import Game from '../public/js/game.js';
import { runUntil } from '../public/js/cpu-player.js';

// scripts/cpu-strength.mjs が使う。1局ごとに席を入れ替える
export function runMatches({ games, a, b, seedBase = 1 }) {
    const r = { winsA: 0, winsB: 0, draws: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const swap = seed % 2 === 0;
        const levels = swap ? [b, a] : [a, b];
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, mode: 'cpu', joker: false });
        runUntil(game, Infinity, 5000, levels);
        if (!game.isOver) { r.stuck++; continue; }
        const winner = game.result.winners.length > 1 ? null : game.result.winners[0];
        if (winner === null) r.draws++;
        else if ((winner === 0) !== swap) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const option = (name, fallback) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) || fallback : fallback);
    const GAMES = option('--games', 200);
    const JOKER = args.includes('--joker');
    const SEATS = args.includes('--teams') ? 4 : 2;
    const PAIRS = [['easy', 'normal'], ['normal', 'strong'], ['easy', 'strong'], ['normal', 'normal']];
    const NAMES = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
    const MAX_EVENTS = 5000;
    const fmt = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

    let stalls = 0;
    for (const pair of PAIRS) {
        const wins = [0, 0];
        let draws = 0;
        const left = [0, 0];
        let time = 0;
        let flips = 0;
        for (let i = 0; i < GAMES; i++) {
            // 赤と黒（席）の有利をなくすため、半分は席を入れ替える
            const shift = i % 2;
            const levels = [pair[shift], pair[1 - shift]];
            const players = Array.from({ length: SEATS }, (_, seat) => ({ name: `C${seat}`, isCPU: true }));
            const game = new Game(players, { seed: 1000 + i, mode: 'cpu', joker: JOKER });
            runUntil(game, Infinity, MAX_EVENTS, players.map((_, seat) => levels[seat % 2]));
            if (!game.isOver) {
                stalls++;
                console.log(`止まった試合：シード ${1000 + i}（${levels.join(' / ')}）`);
                continue;
            }
            const side = (seat) => (seat + shift) % 2; // 席 → 組の何番目か
            const { winners } = game.result;
            if (winners.length === SEATS) draws++;
            else wins[side(winners[0] % 2)]++;
            game.players.forEach((player, seat) => { left[side(seat % 2)] += game.cardsLeft(seat); });
            time += game.result.time;
            flips += game.flips;
        }
        const rate = (n) => `${((n / GAMES) * 100).toFixed(1)}%`;
        const avg = (n) => (n / GAMES).toFixed(1);
        console.log(`${NAMES[pair[0]]} 対 ${NAMES[pair[1]]}：${rate(wins[0])} / ${rate(wins[1])}（引き分け ${rate(draws)}）`
            + `　残り ${avg(left[0])} / ${avg(left[1])} 枚　平均の長さ ${fmt(time / GAMES)}　スピード！ ${avg(flips)} 回`);
    }
    console.log(stalls ? `止まった試合が ${stalls} 件` : `止まった試合はありません（${PAIRS.length * GAMES} 試合${JOKER ? '・ジョーカーあり' : ''}）`);
    process.exitCode = stalls ? 1 : 0;
}
