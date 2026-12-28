// 組み込みの戦術（CPU）どうしの総当たり。勝率の表を出し、どの対戦も 5000 tick までに終わることを確かめる
// 対戦はシードで決まるので、何度流しても同じ表になる
// 使い方: npm run cpu-match -w games/third-force [-- 対戦数]
import { runBattle, hashBattle } from '../public/js/battle.js';
import { hashSeed } from '../public/js/random.js';
import { BUILTIN, CPU_LEVELS } from '../public/js/cpu-tactics.js';
import { MAX_TICKS } from '../public/js/arms.js';

// 3段階の名前と、組み込みの戦術
const TACTIC_OF = { easy: 'random', normal: 'sample', strong: 'offense' };

// 1局を打ち、勝った席の並びを返す（引き分けは空、終わらなければ null）
const winnersOf = (seats, seed) => {
    const battle = runBattle({ seed, tactics: seats.map((level) => BUILTIN[TACTIC_OF[level] ?? level]) });
    if (!battle.over) return null;
    return battle.winner === null ? [] : [battle.winner];
};

// 強さを測る道具（scripts/cpu-strength.mjs）から呼ぶ形。同じ配りを人数分、強さの並びを1席ずつずらして打つ
// wins は levels の位置ごと。seedBase は開始番号（1なら最初の配りから）
export function runMatches({ games, levels, seedBase = 1 }) {
    const n = levels.length;
    const wins = Array(n).fill(0);
    let finished = 0;
    let stuck = 0;
    let draws = 0;
    for (let i = 0; i < games; i++) {
        const k = seedBase - 1 + i;
        const shift = k % n;
        const winners = winnersOf(levels.map((_, seat) => levels[(seat + shift) % n]), 1000 + Math.floor(k / n));
        if (!winners) {
            stuck++;
            continue;
        }
        finished++;
        if (!winners.length) draws++;
        for (const seat of winners) wins[(seat + shift) % n] += 1 / winners.length;
    }
    return { wins, draws, finished, stuck };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2]) || 20;
    const ids = CPU_LEVELS.map((level) => level.id);
    const label = Object.fromEntries(CPU_LEVELS.map((level) => [level.id, level.label]));

    let stalls = 0;
    let digest = '';
    const points = Object.fromEntries(ids.map((id) => [id, 0]));
    const rows = [];
    const started = performance.now();
    for (const a of ids) {
        const cells = [];
        for (const b of ids) {
            let win = 0;
            let lose = 0;
            let draw = 0;
            for (let i = 0; i < games; i++) {
                const seed = 1000 + i;
                const side = i % 2; // 席を交互にする
                const battle = runBattle({ seed, tactics: side === 0 ? [BUILTIN[a], BUILTIN[b]] : [BUILTIN[b], BUILTIN[a]] });
                if (!battle.over || battle.time > MAX_TICKS) stalls++;
                digest += hashBattle(battle);
                if (battle.winner === side) win++;
                else if (battle.winner === null) draw++;
                else lose++;
            }
            if (a !== b) points[a] += win + draw / 2;
            cells.push(`${win}-${lose}-${draw}`.padStart(9));
        }
        rows.push(`${label[a].padEnd(5, '　')} ${cells.join(' ')}`);
    }
    console.log(`組み込みの戦術の総当たり（各 ${games} 戦、勝-負-分。行が自分、列が相手）`);
    console.log(`${''.padEnd(6, '　')}${ids.map((id) => label[id].padStart(8, '　')).join(' ')}`);
    rows.forEach((row) => console.log(row));
    console.log('\n勝ち点（勝ち 1・引き分け 0.5、自分どうしを除く）');
    [...ids].sort((p, q) => points[q] - points[p]).forEach((id) => console.log(`  ${label[id]}: ${points[id]}`));
    const h = hashSeed(digest);
    console.log(`\n全対戦のハッシュ ${h.toString(16)}（同じなら結果は同じ）・${((performance.now() - started) / 1000).toFixed(1)} 秒`);
    if (stalls > 0) {
        console.error(`終わらなかった対戦 ${stalls}`);
        process.exit(1);
    }
}
