// テスト用：札を 'SA'・'H10'・'DK'（スート＋ランク。ランクは 2〜10・J・Q・K・A）で書く
import { cardOf } from '../public/js/game.js';

const SUIT_LETTERS = 'SHDC';
const RANK_NAMES = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

export const c = (name) => cardOf(SUIT_LETTERS.indexOf(name[0]), RANK_NAMES.indexOf(name.slice(1)));
export const cards = (text) => text.trim().split(/\s+/).map(c);
