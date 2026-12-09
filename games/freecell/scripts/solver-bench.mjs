#!/usr/bin/env node
/**
 * ソルバーの測定：問題の番号を順に解き、解けた割合・調べた局面の数・手数・時間を出す
 *   node scripts/solver-bench.mjs [始めの番号=1] [問題の数=100] [maxNodes]
 * 見つけた手順は、ルール（game.js の replay）に通して、上がりになることも確かめる
 */

import { createGame, replay } from '../public/js/game.js';
import { solve, VERIFY_MAX_NODES } from '../public/js/solver.js';

const first = Number(process.argv[2] ?? 1);
const count = Number(process.argv[3] ?? 100);
const maxNodes = Number(process.argv[4] ?? VERIFY_MAX_NODES);

const results = { solved: 0, unsolvable: 0, unknown: 0 };
const unsolved = [];
let nodes = 0;
let moves = 0;
let worstMs = 0;
const startAll = Date.now();
for (let number = first; number < first + count; number++) {
    const start = Date.now();
    const result = solve(createGame({ number }), { maxNodes });
    worstMs = Math.max(worstMs, Date.now() - start);
    results[result.status]++;
    if (result.status === 'solved') {
        if (!replay({ number, commands: result.commands }).won) throw new Error(`問題 ${number}：手順が上がりにならない`);
        nodes += result.nodes;
        moves += result.commands.length;
    } else {
        unsolved.push(`${number}(${result.status})`);
    }
}
const ms = Date.now() - startAll;
console.log(`問題 ${first}〜${first + count - 1}（maxNodes ${maxNodes}）`);
console.log(`解けた ${results.solved}・上がれない ${results.unsolvable}・打ち切り ${results.unknown}`);
if (results.solved) console.log(`解けた問題の平均：局面 ${Math.round(nodes / results.solved)}・手数 ${Math.round(moves / results.solved)}`);
console.log(`時間：合計 ${ms}ms・1問の最長 ${worstMs}ms`);
if (unsolved.length) console.log(`解けなかった番号：${unsolved.join(' ')}`);
