/**
 * CPU とヒント。同梱の関連の表（words.js）だけで考える
 * 使う情報は、場の言葉・当てた札・記録・自分の色だけ（相手の色は見ない）
 */

import { CARDS } from './game.js';
import { CLUE_WORDS, relation } from './words.js';
import { createRandom } from './random.js';
import { createNormalizeLevel, CPU_LEVEL_LABELS } from './cpu-levels.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const normalizeLevel = createNormalizeLevel();
// noise：読み違いの揺れ / care：危険や「なし」への用心 / memory：前のヒントの残りを覚える / weak：弱い結びつきを思いつく割合
export const PROFILES = {
    easy: { noise: 3.5, care: 0, memory: 0, most: 2, weak: 0 },
    normal: { noise: 1.2, care: 1, memory: 0.3, most: 3, weak: 0.8 },
    strong: { noise: 0, care: 2.5, memory: 0.6, most: 4, weak: 1 }
};

// ゲームの乱数は使わず、局面から別の乱数を作る
const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ (seat + 7)) >>> 0);

const indexes = [...Array(CARDS).keys()];

// 強さによって、弱い結びつきは思いつかないことがある（言葉の組ごとに決まる）
function knows(clue, word, profile) {
    const s = relation(clue, word);
    if (s !== 1 || profile.weak >= 1) return s;
    let hash = 0;
    for (const ch of clue + word) hash = (Math.imul(hash, 31) + ch.codePointAt(0)) >>> 0;
    return (hash % 100) / 100 < profile.weak ? s : 0;
}

// ヒントを出す：自分の味方（G）だけに結びつく言葉を選ぶ
export function chooseClue(game, seat, profile = PROFILES.normal) {
    const random = cpuRandom(game, seat);
    const key = game.keys[seat];
    const open = indexes.filter(i => !game.found[i] && !game.neutral[1 - seat][i]);
    const greens = open.filter(i => key[i] === 'G');
    const given = new Set(game.history.filter(h => h.by === seat).map(h => h.word));
    let best = null;
    for (const word of CLUE_WORDS) {
        if (game.clueProblem(word)) continue;
        const hit = greens.map(i => knows(word, game.words[i], profile)).filter(Boolean);
        const traps = open.filter(i => key[i] !== 'G').map(i => ({ color: key[i], s: knows(word, game.words[i], profile) })).filter(t => t.s);
        const wall = Math.max(0, ...traps.map(t => t.s));
        // 相手は結びつきの強い順に選ぶので、外れより強いものは安心して数えられる
        const safe = hit.filter(s => s > wall).length;
        const careful = profile.care >= 2 && traps.some(t => t.color === 'K') ? 30 : 0;
        const risk = traps.reduce((sum, t) => sum + (t.color === 'K' ? 5 : 1) * t.s, 0);
        const score = (hit.length ? 4 : -20) + safe * 10 + hit.reduce((x, y) => x + y, 0) * 2
            - risk * profile.care - careful - (given.has(word) ? 12 : 0) + random() * profile.noise * 10;
        const count = profile.care ? safe || Math.min(1, hit.length) : hit.length;
        if (!best || score > best.score) best = { score, word, count: Math.max(1, Math.min(profile.most, count)) };
    }
    return { type: 'clue', word: best.word, count: best.count };
}

// 当てる：出たヒントに結びつきの強い札から選ぶ
export function chooseGuess(game, seat, profile = PROFILES.normal) {
    const random = cpuRandom(game, seat);
    const turn = game.history.at(-1);
    const open = indexes.filter(i => game.canGuess(seat, i));
    const past = profile.memory ? game.history.slice(0, -1).filter(h => h.by === 1 - seat) : [];
    // 前のヒントで当てきれなかった分。あとで当たった札は差し引く
    const unfilled = past.filter(h => h.picks.filter(p => p.color === 'G').length
        + game.history.filter(o => o.by === h.by && o !== h).reduce((n, o) => n + o.picks.filter(p => p.color === 'G' && relation(h.word, game.words[p.index]) === 2).length, 0) < h.count);
    const scored = open.map(i => {
        const word = game.words[i];
        const now = knows(turn.word, word, profile);
        const old = unfilled.reduce((sum, h) => sum + knows(h.word, word, profile) * profile.memory, 0);
        // 自分の札で危険な言葉は、相手の札でも危険なことが少し多い
        const own = profile.care >= 2 && game.keys[seat][i] === 'K' ? 0.4 : 0;
        return { i, now, old, score: now * 3 + old - own + random() * profile.noise * 2 };
    }).sort((a, b) => b.score - a.score);
    const made = turn.picks.length;
    const top = scored[0];
    // 言われた数を当てたあとも、前のヒントに強く合う札があれば、もう1枚だけ選ぶ
    const extra = profile.memory > 0.5 && made === turn.count && top.old >= profile.memory * 2;
    if (made > 0 && ((made >= turn.count && !extra) || (profile.noise === 0 && !top.now && !extra))) return { type: 'stop' };
    return { type: 'guess', index: top.i };
}

export function chooseCommand(game, seat, profile = PROFILES.normal) {
    if (game.actor() !== seat) return null;
    return game.phase === 'clue' ? chooseClue(game, seat, profile) : chooseGuess(game, seat, profile);
}

export const suggest = (game, seat) => chooseCommand(game, seat, PROFILES.strong);

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const command = chooseCommand(game, seat, profile);
    return Boolean(command) && game.applyCommand(seat, command);
}
