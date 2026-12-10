// テスト用：札を 'S5'・'HA'・'CT'（スート＋ランク。T は 10）で書き、1枚ずつの山の列を組み立てる
import { cardOf } from '../public/js/game.js';

const SUIT_LETTERS = 'SHDC';
const RANK_LETTERS = 'A23456789TJQK';

export const c = (name) => cardOf(SUIT_LETTERS.indexOf(name[0]), RANK_LETTERS.indexOf(name[1]));

// 'S5 H5 D9' のように書いた札を、左から1枚ずつの山にした局面にする
export function makeGame(text) {
    const piles = text.trim().split(/\s+/).map(name => [c(name)]);
    return { seed: 0, piles, commands: [], won: false };
}
