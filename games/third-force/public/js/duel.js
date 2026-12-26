/**
 * 挑戦状（DOM は使わない）：共有で受け取った戦術と 3 戦する
 * シードと左右の席は、2つの戦術の中身だけで決まる（名前や、どちらが挑んだかには寄らない）。
 * 中身の並び順で先になる側が第1・3戦で左、後の側が第2戦で左。同じ組なら、相手の側から挑んでも同じ3戦の裏返しになる
 */

import { runBattle } from './battle.js';
import { contentOf } from './card.js';

export const DUEL_GAMES = 3;

// FNV-1a（32ビット）
function hash(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return h >>> 0;
}

// 返り値は { seed, seat: こちらの席, tactics: 席の順, result: こちらから見て 1・0・-1, life: [こちら, 相手] } の列
export function playDuel(mine, foe) {
    const [a, b] = [contentOf(mine), contentOf(foe)];
    const flipped = a > b;
    const base = hash(flipped ? `${b}\n${a}` : `${a}\n${b}`) % 1000000000;
    return Array.from({ length: DUEL_GAMES }, (_, i) => {
        const seed = base + 1 + i;
        const seat = flipped ? 1 - (i % 2) : i % 2;
        const tactics = seat === 0 ? [mine, foe] : [foe, mine];
        const battle = runBattle({ seed, tactics });
        return {
            seed, seat, tactics,
            result: battle.winner === null ? 0 : battle.winner === seat ? 1 : -1,
            life: [battle.sides[seat].life, battle.sides[1 - seat].life]
        };
    });
}

export function tallyDuel(games) {
    const count = (r) => games.filter((g) => g.result === r).length;
    return { wins: count(1), losses: count(-1), draws: count(0) };
}
