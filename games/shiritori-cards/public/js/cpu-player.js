/**
 * CPU とヒント。使うのは、自分の手札・場の字・出た言葉だけ
 * CPU は言葉の一覧の一部だけを「思いつける」（強さで割合が変わる）。場が替わってから少し待って答える
 * どの言葉を思いつくか・待つ時間は、シードと局面から作る（進行の乱数は使わない）
 */

import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { wordsFor } from './dictionary.js';
import { CARD_COUNTS } from './game.js';

export const normalizeLevel = createNormalizeLevel();
export const CPU_OPTIONS = [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }];

// known：思いつける言葉の割合、wait：場が替わってから答えるまでの秒の幅
export const PROFILES = {
    easy: { known: 0.055, wait: [15, 28] },
    normal: { known: 0.16, wait: [10, 18] },
    strong: { known: 0.5, wait: [6, 11] }
};

const hash = (text) => [...text].reduce((h, ch) => Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0, 2166136261);
const knows = (game, seat, word, share) => (hash(`${game.options.seed}:${seat}:${word}`) % 1000) < share * 1000;

// 手札の字で終わる、今言える言葉（share で思いつける分だけ）
export function candidates(game, seat, share = 1) {
    const used = new Set(game.used);
    return [...new Set(game.hands[seat])].flatMap((tail) => wordsFor(game.field, tail)
        .filter((word) => !used.has(word) && (share >= 1 || knows(game, seat, word, share))));
}

// 出しにくい字の札から出す（つよい CPU）。ほかは局面で決まる乱数で選ぶ
function choose(game, seat, words, profile) {
    const random = createRandom(hash(`${game.options.seed}:${seat}:${game.fieldId}`));
    if (profile !== PROFILES.strong) return words[Math.floor(random() * words.length)];
    const rarity = (word) => CARD_COUNTS[word.replace(/ー+$/, '').slice(-1).normalize('NFD')[0]] ?? 2;
    const best = Math.min(...words.map(rarity));
    const hard = words.filter((word) => rarity(word) === best);
    return hard[Math.floor(random() * hard.length)];
}

// その席の CPU が次にする操作。することがなければ null
export function cpuMove(game, seat, profile = PROFILES.normal) {
    if (game.isOver()) return null;
    const words = candidates(game, seat, profile.known);
    if (words.length) return { type: 'say', word: choose(game, seat, words, profile), field: game.fieldId };
    // 2回続けて場が替わっても思いつけないときは、手札を替える
    if (game.dry >= 2 && !game.swapped[seat]) return { type: 'swap', field: game.fieldId };
    return game.passed[seat] ? null : { type: 'pass', field: game.fieldId };
}

// 場が替わってから、その席が動くまでの時間
export function waitMs(game, seat, profile = PROFILES.normal) {
    const random = createRandom(hash(`${game.options.seed}:${game.fieldId}:${seat}:wait`));
    const [min, max] = profile.wait;
    const move = cpuMove(game, seat, profile);
    const slow = move?.type === 'say' ? 0 : max - min;
    return Math.round((min + random() * (max - min) + slow) * 1000);
}

// 次に動く CPU（いちばん待ちが短い席）
export function cpuNext(game, profile = PROFILES.normal) {
    return game.players.filter((p) => p.isCPU && cpuMove(game, p.id, profile))
        .map((p) => ({ seat: p.id, wait: waitMs(game, p.id, profile) }))
        .sort((a, b) => a.wait - b.wait)[0] ?? null;
}

export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const move = seat === undefined ? null : cpuMove(game, seat, profile);
    return move ? game.applyCommand(seat, move) : false;
}

// ヒント（とテストの手）：一覧のすべてから選ぶ
export function suggest(game, seat) {
    if (game.isOver() || !game.players[seat]) return null;
    const words = candidates(game, seat);
    if (words.length) return { type: 'say', word: words[0], field: game.fieldId };
    if (!game.passed[seat]) return { type: 'pass', field: game.fieldId };
    return game.swapped[seat] ? null : { type: 'swap', field: game.fieldId };
}
