/**
 * CPU の答えを決める（DOM に依存しない）
 * 使うのは、お題と、これまでに開いた答えだけ。今の問いでほかの人が選んだ答えは見ない
 * ゲームの乱数は使わず、迷いは、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：いつも「みんなが選びそうなほう」を選ぶ（多数派になりやすい）
 * - ふつう：自分の好みで選ぶ
 * - つよい：ひとりずつの、これまでの選び方から、少数派になりやすいほうを計算する
 * - ヒント：つよいと同じ
 */

import { SIDES } from './game.js';
import { QUESTIONS } from './questions.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    strong: { kind: 'strong' },
    hint: { kind: 'strong', steady: true }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.round + 1, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);

const popular = (question) => (QUESTIONS[question][3] >= 50 ? 'a' : 'b');

// ほかの人が A を選ぶ見込み。世の中の目安に、その人がこれまで多数派寄りを選んだ割合を混ぜる
function chanceOfA(game, seat) {
    const share = QUESTIONS[game.question][3] / 100;
    const lean = Math.max(share, 1 - share);
    const n = game.history.length;
    const hits = game.history.filter(h => h.picks[seat] === popular(h.question)).length;
    const own = (hits + 1.2) / (n + 2);
    const weight = n / (n + 5);
    const p = (1 - weight) * lean + weight * (own + (lean - 0.6) * 0.5);
    const q = Math.min(0.95, Math.max(0.05, p));
    return popular(game.question) === 'a' ? q : 1 - q;
}

// A・B を選んだときに、少数派になる確率
function odds(game, seat) {
    let dist = [1];
    for (const p of game.players) {
        if (p.id === seat) continue;
        const pa = chanceOfA(game, p.id);
        const next = Array(dist.length + 1).fill(0);
        dist.forEach((v, k) => {
            next[k] += v * (1 - pa);
            next[k + 1] += v * pa;
        });
        dist = next;
    }
    const n = game.players.length;
    const win = (side) => dist.reduce((sum, v, k) => {
        const mine = side === 'a' ? k + 1 : n - k;
        return mine * 2 < n ? sum + v : sum;
    }, 0);
    return SIDES.map(win);
}

function decide(game, seat, profile) {
    const random = cpuRandom(game, seat);
    if (profile.kind === 'easy') return popular(game.question);
    if (profile.kind === 'normal') return random() * 100 < QUESTIONS[game.question][3] ? 'a' : 'b';
    const [a, b] = odds(game, seat);
    // 差が小さいときは、読まれないように散らす
    if (!profile.steady && Math.abs(a - b) < 0.08) return random() < 0.5 ? 'a' : 'b';
    if (a === b) return popular(game.question) === 'a' ? 'b' : 'a';
    return a > b ? 'a' : 'b';
}

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (game.phase === 'reveal') return { type: 'next' };
    return { type: 'choose', side: decide(game, seat, profile) };
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const command = choose(game, seat, profile);
    return command ? game.applyCommand(seat, command) : false;
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint);
}
