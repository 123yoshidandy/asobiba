/**
 * CPU とヒント。使うのは、自分の数・出た言葉・お題の表だけ（ほかの人の数は見ない）
 * 言葉を選ぶときと、相手の言葉を読むときの「ずれ」の大きさが、強さの違い
 */

import { THEMES } from './themes.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// say：言葉を選ぶずれ、read：言葉を読むずれ、spread：読みをどれだけ疑うか
export const PROFILES = {
    easy: { say: 12, read: 14, spread: 13 },
    normal: { say: 9, read: 9, spread: 9 },
    strong: { say: 4, read: 5, spread: 6 }
};
const HINT = { say: 0, read: 0, spread: 8 };

// おおよそ正規分布の乱数（標準偏差 sigma）
const noise = (random, sigma) => (random() + random() + random() + random() - 2) * sigma * 1.73;
const rand = (game, ...parts) => createRandom(parts.reduce((a, b) => (Math.imul(a, 31) + b + 1) >>> 0, game.options.seed ^ 0x5f3759df));

function chooseWord(game, profile) {
    const card = game.cards[game.step];
    const random = rand(game, game.round, game.step);
    const target = card.number + noise(random, profile.say);
    const used = new Set(game.cards.map(c => c.text));
    let best = null;
    THEMES[game.theme].words.forEach(([text, value], i) => {
        const gap = Math.abs(value - target);
        if (!used.has(text) && (!best || gap < best.gap)) best = { i, gap };
    });
    return { type: 'clue', word: best.i };
}

// 列のどこに入れると、失敗がいちばん少なそうか
function choosePosition(game, seat, profile) {
    const mine = game.cards[game.step].number;
    const words = THEMES[game.theme].words;
    // 相手の札が、自分の数より大きい確からしさ
    const above = game.row.map((id) => {
        const card = game.cards[id];
        if (card.seat === seat) return card.number > mine ? 1 : 0;
        const value = card.word === null ? 50 : words[card.word][1];
        const guess = value + noise(rand(game, game.round, seat, id, 7), profile.read);
        const spread = card.word === null ? 30 : profile.spread;
        return 1 / (1 + Math.exp((mine - guess) / spread * 1.6));
    });
    let best = { pos: 0, cost: Infinity };
    for (let pos = 0; pos <= game.row.length; pos++) {
        const cost = above.reduce((sum, p, i) => sum + (i < pos ? p : 1 - p), 0);
        if (cost < best.cost) best = { pos, cost };
    }
    return { type: 'place', pos: best.pos };
}

function decide(game, seat, profile) {
    if (game.phase === 'reveal') return { type: 'next' };
    return game.phase === 'clue' ? chooseWord(game, profile) : choosePosition(game, seat, profile);
}

// 次に動かす CPU。開いたあとは、人がいないときだけ CPU が進める
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (seat === undefined || !game.actors().includes(seat)) return false;
    return game.applyCommand(seat, decide(game, seat, profile));
}

export function suggest(game, seat) {
    return game.actors().includes(seat) ? decide(game, seat, HINT) : null;
}
