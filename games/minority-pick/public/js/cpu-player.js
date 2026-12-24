/**
 * CPU の答えを決める（DOM に依存しない）
 * 使うのは、お題と、これまでに開いた答えだけ。今の問いでほかの人が選んだ答えは見ない
 * ゲームの乱数は使わず、迷いは、シードと手数と席から作った別の乱数を使う
 *
 * 性格
 * CPU は、席とシードで決まる性格（好み・裏の読みの深さ・迷う幅・裏の裏をかく割合）を持つ。
 * どの強さも、確率で答えを混ぜる。全員が同じ考えで同じ答えになり、少数派が出ないのを避けるため
 *
 * 強さ
 * - やさしい：「みんなが選びそうなほう」を選びやすい（多数派になりやすい）
 * - ふつう：自分の好みで選ぶ
 * - つよい：ひとりずつの、これまでの選び方から、少数派になりやすいほうを計算して、そちらに寄せる
 * - ヒント：つよいと同じ読み（CPU とは別の乱数で混ぜる）
 */

import { SIDES } from './game.js';
import { QUESTIONS } from './questions.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    strong: { kind: 'strong' },
    hint: { kind: 'strong', salt: 0x5bd1e995 }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat, salt = 0) => createRandom((game.options.seed ^ Math.imul(game.round + 1, 2654435761) ^ Math.imul(seat + 1, 40503) ^ salt) >>> 0);

// 対局のあいだ変わらない性格
function persona(game, seat) {
    const random = createRandom((game.options.seed ^ Math.imul(seat + 1, 2246822519)) >>> 0);
    return {
        taste: random() * 0.16 - 0.08,   // 答え A を好む向き
        read: 0.7 + random() * 0.6,      // 読みをどれだけ信じるか
        floor: 0.2 + random() * 0.12,    // 読みがはっきりしても、逆を選ぶ最低の割合
        twist: random() * 0.12           // 裏の裏をかいて、読みと逆に寄せる割合
    };
}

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

// 答え A を選ぶ確率
function chanceToPickA(game, seat, profile, random) {
    const self = persona(game, seat);
    const share = QUESTIONS[game.question][3] / 100;
    const toward = popular(game.question) === 'a' ? 1 : -1;
    if (profile.kind === 'easy') return 0.5 + toward * 0.22 + self.taste;
    if (profile.kind === 'normal') return 0.5 + (share - 0.5) * 1 + self.taste;
    const [a, b] = odds(game, seat);
    const lean = (a - b) * self.read * 0.4 * (random() < self.twist ? -1 : 1);
    return Math.min(1 - self.floor, Math.max(self.floor, 0.5 + lean + self.taste / 2));
}

function decide(game, seat, profile) {
    const random = cpuRandom(game, seat, profile.salt);
    const p = chanceToPickA(game, seat, profile, random);
    return random() < p ? 'a' : 'b';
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
