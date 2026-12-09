/**
 * CPU 同士を多数回対戦させて、強さごとの結果（勝率・チップの増減・還元率）を数える
 * 使い方: node scripts/cpu-match.mjs [卓の数] [席ごとの強さ（easy,normal,strong を1〜5個）] [ラウンド数] [commission=none] [decks=1|6|8]
 *   例: node scripts/cpu-match.mjs 4000 easy,normal,strong,strong,normal 20
 * 席どうしは競わない（同じ卓で賭けるだけで、勝ち負けは卓のカードが決める）ので、強さごとに次を比べる
 *   勝率   = 最後のチップが初めより多かった卓の割合（ゲームの勝ち）
 *   増減   = 1卓あたりのチップの増減の平均（初期 1000）
 *   還元率 = 1 + 増えたチップ ÷ 賭けた合計（100% を超えれば増える。どの賭け先も 100% 未満）
 * 席を毎卓で回して、席による差が出ないようにする。運の要素が大きいので、差を見るには、数千卓が要る
 */

import Game, { START_CHIPS } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 100000;

// 1卓：profiles の席が、rounds ラウンドを続ける。進まなくなったら stuck
export function playTable({ profiles, seed, rounds, decks = 8, commission = 'normal', startChips = START_CHIPS }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rounds, decks, commission, startChips });
    game.quiet = true;
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなくなった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runTables({ tables, profiles, rounds, seedBase = 1, decks = 8, commission = 'normal', startChips = START_CHIPS }) {
    const count = profiles.length;
    const result = {
        finished: 0, stuck: 0,
        net: Array(count).fill(0), wagered: Array(count).fill(0), wins: Array(count).fill(0), broke: Array(count).fill(0), nets: Array.from({ length: count }, () => [])
    };
    for (let i = 0; i < tables; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playTable({ profiles: seated, seed: seedBase + i, rounds, decks, commission, startChips });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        game.players.forEach(p => {
            const slot = (p.id + shift) % count;
            const net = p.chips - startChips;
            result.net[slot] += net;
            result.wagered[slot] += game.wagered[p.id];
            if (p.chips > startChips) result.wins[slot]++;
            if (p.status === 'broke') result.broke[slot]++;
            result.nets[slot].push(net);
        });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const tables = Number(process.argv[2] ?? 200);
    const profiles = (process.argv[3] ?? 'easy,normal,strong').split(',');
    const rounds = Number(process.argv[4] ?? 20);
    const flags = Object.fromEntries(process.argv.slice(5).map(arg => arg.split('=')));
    const commission = flags.commission === 'none' ? 'none' : 'normal';
    const decks = Number(flags.decks ?? 8);
    if (profiles.length < 1 || profiles.length > 5) throw new Error('強さは1〜5個指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runTables({ tables, profiles, rounds, decks, commission });
    console.log(`${tables}卓×${rounds}ラウンド（${profiles.join(' / ')}・${decks}デッキ・${commission === 'none' ? 'ノーコミッション' : 'コミッションあり'}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    const seen = new Set();
    profiles.forEach((p, i) => {
        const rtp = 1 + r.net[i] / Math.max(1, r.wagered[i]);
        const mean = r.net[i] / Math.max(1, r.finished);
        const sd = Math.sqrt(r.nets[i].reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, r.finished - 1));
        const se = sd / Math.sqrt(Math.max(1, r.finished));
        const winRate = r.wins[i] / Math.max(1, r.finished);
        const label = seen.has(p) ? `${i + 1}番目（${p}）` : `${i + 1}番目（${p}）`;
        seen.add(p);
        console.log(`${label}勝率 ${(winRate * 100).toFixed(1)}%・増減 ${mean.toFixed(1)}（±${se.toFixed(1)}）・還元率 ${(rtp * 100).toFixed(2)}%・チップ切れ ${r.broke[i]}・賭けた合計 ${r.wagered[i]}`);
    });
}
