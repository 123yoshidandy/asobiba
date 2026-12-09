// CPU どうしの対戦：強さの組ごとに多くのシードで戦わせ、勝率・残りの枚数・試合の長さを出す。止まる試合がないかも確かめる
// 使い方: node scripts/cpu-match.mjs [--games 200] [--joker]
import Game from '../public/js/game.js';
import { runUntil } from '../public/js/cpu-player.js';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) || fallback : fallback);
const GAMES = option('--games', 200);
const JOKER = args.includes('--joker');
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
        const game = new Game(levels.map((_, seat) => ({ name: `C${seat}`, isCPU: true })), { seed: 1000 + i, mode: 'cpu', joker: JOKER });
        runUntil(game, Infinity, MAX_EVENTS, levels);
        if (!game.isOver) {
            stalls++;
            console.log(`止まった試合：シード ${1000 + i}（${levels.join(' / ')}）`);
            continue;
        }
        const side = (seat) => (seat + shift) % 2; // 席 → 組の何番目か
        const { winners } = game.result;
        if (winners.length > 1) draws++;
        else wins[side(winners[0])]++;
        game.players.forEach((player, seat) => { left[side(seat)] += game.cardsLeft(seat); });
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
