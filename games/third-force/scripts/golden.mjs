// 決定性のテストに使う「決めた組の最後の状態のハッシュ」を作り直す（エンジンの版を上げたとき）
// 版1の値は、前の計算が変わっていないことの確かめに残す
// 使い方: node scripts/golden.mjs > test/golden.json
import { runBattle, hashBattle } from '../public/js/battle.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';

const PAIRS = [['offense', 'sample', 1], ['sample', 'random', 2], ['defense', 'offense', 3], ['random', 'random', 123456789]];
const cases = (engine) => PAIRS.map(([a, b, seed]) => {
    const battle = runBattle({ seed, tactics: [BUILTIN[a], BUILTIN[b]], engine });
    return { seed, a, b, hash: hashBattle(battle), winner: battle.winner };
});
console.log(JSON.stringify({ engines: { 1: cases(1), 2: cases(2) } }, null, 2));
