/**
 * CPU 同士を多数回対戦させて、強さごとのチップの増え方を数える
 * 使い方: node scripts/cpu-match.mjs [卓の数] [席ごとの強さ（easy,normal,strong を1〜5個）] [ラウンド数] [soft17=hit] [decks=1|2|6] [exposed=on] [dealers=2] [spanish=on]
 *   例: node scripts/cpu-match.mjs 2000 easy,normal,strong,strong,normal 200
 * 席どうしは競わない（それぞれがディーラーと勝負する）ので、強さごとに「賭けた額に対する戻り（還元率）」を比べる
 *   還元率 = 1 + 増えたチップ ÷ 賭けた合計（100% を超えれば増える。基本戦略でも、ふつうは 99.5% ほど）
 * 比べやすいよう、チップを十分に持たせて、ベットが尽きないようにする（startChips を大きくする）
 * 席を毎卓で回して、席による差が出ないようにする
 * 運の要素が大きいので、差を見るには、数万ラウンドが要る
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 100000;

// 1卓：profiles の席が、rounds ラウンドを続ける。進まなくなったら stuck
export function playTable({ profiles, seed, rounds, decks = 6, soft17 = 'stand', exposed = false, dealers = 1, spanish = false, startChips = 1e9 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rounds, decks, soft17, exposed, dealers, spanish, startChips });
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
export function runTables({ tables, profiles, rounds, seedBase = 1, decks = 6, soft17 = 'stand', exposed = false, dealers = 1, spanish = false }) {
    const count = profiles.length;
    const startChips = 1e9;
    const result = {
        finished: 0, stuck: 0,
        net: Array(count).fill(0), wagered: Array(count).fill(0), nets: Array.from({ length: count }, () => [])
    };
    for (let i = 0; i < tables; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playTable({ profiles: seated, seed: seedBase + i, rounds, decks, soft17, exposed, dealers, spanish, startChips });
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
            result.nets[slot].push(net);
        });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const tables = Number(process.argv[2] ?? 200);
    const profiles = (process.argv[3] ?? 'easy,normal,strong').split(',');
    const rounds = Number(process.argv[4] ?? 200);
    const flags = Object.fromEntries(process.argv.slice(5).map(arg => arg.split('=')));
    const soft17 = flags.soft17 === 'hit' ? 'hit' : 'stand';
    const decks = Number(flags.decks ?? 6);
    const exposed = flags.exposed === 'on';
    if (profiles.length < 1 || profiles.length > 5) throw new Error('強さは1〜5個指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const dealers = flags.dealers === '2' ? 2 : 1;
    const spanish = flags.spanish === 'on';
    const started = Date.now();
    const r = runTables({ tables, profiles, rounds, decks, soft17, exposed, dealers, spanish });
    console.log(`${tables}卓×${rounds}ラウンド（${profiles.join(' / ')}・${decks}デッキ・ソフト17は${soft17 === 'hit' ? 'ヒット' : 'スタンド'}・親${dealers}人）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    profiles.forEach((p, i) => {
        const rtp = 1 + r.net[i] / Math.max(1, r.wagered[i]);
        const mean = r.net[i] / Math.max(1, r.finished);
        const sd = Math.sqrt(r.nets[i].reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, r.finished - 1));
        const se = sd / Math.sqrt(Math.max(1, r.finished)) / Math.max(1, r.wagered[i] / Math.max(1, r.finished));
        console.log(`${i + 1}番目（${p}）還元率 ${(rtp * 100).toFixed(2)}%（±${(se * 100).toFixed(2)}）・1卓あたりのチップの増減 ${mean.toFixed(0)}・賭けた合計 ${r.wagered[i]}`);
    });
}
