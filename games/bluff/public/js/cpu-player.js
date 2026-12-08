/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（自分のダイス、ほかの人が見せたダイスとカップの中の数、宣言の流れ）だけを見て決める。
 * ほかの人のカップの中はのぞかない
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。迷いとはったりは、ゲームが持つ cpuSalt と状態から作った別の乱数で決める
 *
 * ふつう：宣言が当たっている確率を、自分のダイスと見えているダイスと、カップの中の数から二項分布で出す
 *   - ほかの人がこのラウンドで同じ目を宣言していれば、その人のカップに多めにあるとみなす
 *   - 「疑って当たる確率」と「上げた宣言が当たる確率」を比べて、疑うか上げるかを決める
 *   - 上げるときは、当たる確率が高く、上げ幅の小さい宣言。ときどき持っていない目ではったりを打つ
 *   - 自分の宣言が当たりにくいときは、合うダイスを見せて残りを振り直す
 * つよい：ふつうの判断で、同じ目を宣言した人のカップを多めに読み、合うダイスを見せる条件を広げる（TUNE）
 * やさしい：1割ほどだけふつうの手。あとは、宣言（打てる範囲）からでたらめに選び、3割で疑う
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { STAR, matches, legalBids, position } from './bids.js';

export const CPU_LEVELS = ['easy', 'normal', 'strong'];
const EASY_SENSIBLE = 0.1;

// 強さの名前を今の3つへ読み替える（保存・設定から読むとき）。知らない名前は normal
export function normalizeLevel(id) {
    if (id === 'easy' || id === 'practice' || id === 'novice' || id === '見習い') return 'easy';
    if (id === 'strong' || id === 'hard' || id === 'expert' || id === 'master') return 'strong';
    return 'normal';
}

// ふつう・つよいの判断の重み。noise：選ぶときの迷い、step：上げ幅の減点、open：開くときに欲しい確率、bluff：はったりの確率、doubt：疑うときに上乗せを求める確率、hint：同じ目を宣言した人を多めに見る度合い
export const TUNE = {
    // ヒント：CPU の強さによらない（前のふつうと同じ）
    hint: { noise: 0.04, step: 0.03, open: 0.62, bluff: 0.12, doubt: 0.08, hint: 1, reveal: 0.55 },
    // ふつう：同じ目を宣言した人のカップを読む度合いを半分にし、合うダイスを見せるのは当たる確率が 0.4 未満のときだけ
    normal: { noise: 0.04, step: 0.03, open: 0.62, bluff: 0.12, doubt: 0.08, hint: 0.5, reveal: 0.4 },
    // つよい：同じ目を宣言した人のカップを多めに読み（hint）、当たる確率が 0.7 未満なら合うダイスを見せる（reveal）。cpu-match で、ふつうに2人戦 67%・3人戦の1席 50.5%・4人戦の1席 39.8%
    strong: { noise: 0.04, step: 0.03, open: 0.62, bluff: 0.12, doubt: 0.08, hint: 1.4, reveal: 0.7 }
};

const cpuRandom = (game, seat) => createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ Math.imul(seat + 1, 0x85EBCA6B)) >>> 0);

// 二項分布で、n 個のうち k 個以上が当たる確率
export function atLeast(n, p, k) {
    if (k <= 0) return 1;
    if (k > n) return 0;
    let total = 0;
    let c = 1;
    for (let i = 0; i <= n; i++) {
        if (i > 0) c = c * (n - i + 1) / i;
        if (i >= k) total += c * p ** i * (1 - p) ** (n - i);
    }
    return Math.min(1, total);
}

// 宣言 bid が当たっている確率（view の席から見て）
export function probability(view, bid, { readBids = true, hintScale = 1 } = {}) {
    const me = view.players[view.you];
    const p = bid.face === STAR ? 1 / 6 : 1 / 3;
    let known = me.dice.filter(d => matches(d.value, bid.face)).length;
    let unknown = 0;
    let hint = 0;
    view.players.forEach(o => {
        if (o.id === view.you) return;
        known += o.shown.filter(v => matches(v, bid.face)).length;
        unknown += o.hidden;
        // 同じ目（星の宣言なら星）を宣言した人は、カップに多めに持っているとみなす（カップ1個につき 0.3 個、多くて 1.5 個）
        if (readBids && o.hidden && view.history.some(h => h.seat === o.id && h.face === bid.face)) hint += Math.min(1.5, 0.3 * o.hidden) * hintScale;
    });
    // 読む分は、全員を合わせて2個まで（大勢が同じ目を宣言しても、吊り上がりすぎないように）
    return atLeast(unknown, p, Math.ceil(bid.qty - known - Math.min(hint, 2)));
}

// ---- 手を選ぶ ----

export function chooseCommand(game, seat, level = game.players[seat].cpuLevel ?? 'normal') {
    return choose(game, seat, normalizeLevel(level));
}

function choose(game, seat, level) {
    const view = createGameView(game, seat);
    if (!view.actors.includes(seat)) return null;
    if (view.phase === 'reveal') return { type: 'next' };
    const rand = cpuRandom(game, seat);
    // やさしい：1割ほどはふつうの手。あとは打てる手（宣言・疑う）からでたらめに選ぶ
    if (level === 'easy') return rand() < EASY_SENSIBLE ? chooseNormal(view, rand, TUNE.normal) : chooseRandom(view, rand);
    return chooseNormal(view, rand, TUNE[level]);
}

// やさしい：疑える（宣言があるとき）なら、3割で疑う。あとは打てる宣言からでたらめに選ぶ。振り直しもでたらめ
function chooseRandom(view, rand) {
    const current = view.bid;
    if (current && rand() < 0.3) return { type: 'challenge' };
    const options = legalBids(current);
    if (options.length === 0) return { type: 'challenge' };
    const pick = options[Math.floor(rand() * options.length)];
    const command = { type: 'bid', qty: pick.qty, face: pick.face };
    if (view.options.reroll && rand() < 0.5) {
        const cup = view.players[view.you].dice.map((d, i) => ({ d, i })).filter(x => !x.d.shown);
        const hit = cup.filter(x => matches(x.d.value, pick.face)).map(x => x.i);
        if (hit.length && cup.length - hit.length >= 1) command.reveal = hit;
    }
    return command;
}

function chooseNormal(view, rand, tune) {
    const me = view.players[view.you];
    const current = view.bid;
    const candidates = legalBids(current).filter(b => !current || position(b) - position(current) <= 6);
    const own = (face) => me.dice.filter(d => matches(d.value, face)).length;
    const scored = candidates.map(b => {
        const p = probability(view, b, { hintScale: tune.hint });
        const step = current ? position(b) - position(current) : 0;
        // 当たる確率が高く、上げ幅の小さい宣言。開くときは、確率が十分なうちで大きい数
        const score = current ? p - step * tune.step + rand() * tune.noise : (p >= tune.open ? b.qty * 0.1 + p : p - 1) + rand() * tune.noise;
        return { bid: b, p, score };
    }).sort((a, b) => b.score - a.score);
    let choice = scored[0] ?? null;
    // はったり：ときどき、持っていない目で上げる（当たる確率がそこそこあるもの）
    if (current && choice && rand() < tune.bluff) {
        const bluff = scored.find(s => own(s.bid.face) === 0 && s.p >= 0.35);
        if (bluff) choice = bluff;
    }
    if (current) {
        const doubt = 1 - probability(view, current, { hintScale: tune.hint });
        if (!choice || doubt > choice.p + tune.doubt) return { type: 'challenge' };
    }
    const command = { type: 'bid', qty: choice.bid.qty, face: choice.bid.face };
    // 当たりにくいときは、合うダイスを見せて残りを振り直す
    if (view.options.reroll && choice.p < tune.reveal) {
        const cup = me.dice.map((d, i) => ({ d, i })).filter(x => !x.d.shown);
        const hit = cup.filter(x => matches(x.d.value, choice.bid.face)).map(x => x.i);
        if (hit.length && cup.length - hit.length >= 1) command.reveal = hit;
    }
    return command;
}

// ---- 進める ----

// ヒント：人の番に、CPU（ふつう）が選ぶ操作。CPU と同じく、その人のビュー（見えるダイス）だけで決める。手は打たない
export function suggest(game, seat) {
    return choose(game, seat, 'hint');
}

export function nextCpuSeat(game) {
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export function isCpuTurn(game) {
    return !game.isOver() && nextCpuSeat(game) !== null;
}

// 待っている CPU に1手打たせる。思わぬ形なら、いちばん単純な答えで進める
export function runCpuStep(game, seat = nextCpuSeat(game), level) {
    if (seat === null) return null;
    let command = null;
    try {
        command = chooseCommand(game, seat, level);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return command;
    const fallback = simplestCommand(game);
    return fallback && game.applyCommand(seat, fallback) ? fallback : null;
}

// いちばん単純な答え（結果のあとは次へ、宣言があれば疑う、なければ 1 の1個）
export function simplestCommand(game) {
    if (game.phase === 'reveal') return { type: 'next' };
    if (game.bid) return { type: 'challenge' };
    return { type: 'bid', qty: 1, face: 1 };
}
