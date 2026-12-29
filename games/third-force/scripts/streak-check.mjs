/**
 * 連破で何人続けて破れるかを、手元の戦術ごとに表で出す（画面と同じ計算）
 * 使い方：nice -n 10 node scripts/streak-check.mjs [最初の番号] ：55秒を超えたら、続きの番号を出して終わる
 */

import { STAGES } from '../public/js/stages.js';
import { fightAt, beatenOf, streakOver } from '../public/js/streak.js';
import { BUILTIN, cpuTactic } from '../public/js/cpu-tactics.js';
import { decodeTactic } from '../public/js/codec.js';
import { SOLUTIONS } from '../test/stage-solutions.js';

const entries = [
    ...Object.entries(BUILTIN).map(([id, tactic]) => [`組み込み ${id}`, tactic]),
    ['CPU つよい', cpuTactic('offense')],
    ...Object.entries(SOLUTIONS).map(([id, code]) => [`解の例 ${id}`, decodeTactic(code)]),
    ...STAGES.map((s) => [`相手の戦術 ${s.id}`, s.tactic])
];

const started = Date.now();
console.log('戦術\t連破\t止まった相手\t3戦の勝ち数（順）');
for (let i = Number(process.argv[2]) || 0; i < entries.length; i++) {
    if (Date.now() - started > 55000) { console.log(`続き：node scripts/streak-check.mjs ${i}`); break; }
    const [label, tactic] = entries[i];
    const fights = [];
    while (!streakOver(fights)) fights.push(fightAt(tactic, fights.length));
    const n = beatenOf(fights);
    console.log(`${label}\t${n}\t${STAGES[n]?.id ?? '（全員）'}\t${fights.map((f) => f.wins).join('')}`);
}
console.log(`${((Date.now() - started) / 1000).toFixed(1)} 秒`);
