/**
 * CPU の手を決める（DOM に依存しない）
 * - バックギャモンには隠す情報がないので、盤の状態をそのまま読む。先読みはせず、動かしたあとの局面の値打ちで手を選ぶ（強すぎないように）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 局面の値打ち（コンタクトあり）＝ピップ数の差＋作ったポイント（インナーボード・バーポイント・相手陣のアンカー）＋プライム
 *   − ブロットが次の相手の目で打たれる見込み×打たれたときの損 − 積みすぎ − バーの駒
 * - 競走（すれ違ったあと）は、ピップ数の差とベアオフの数だけで見る
 * - ダブル：評価から勝つ見込みを見積もり、ふつうは 68% 以上（勝ちすぎの見込みなら、ギャモンを狙って続ける）で提案し、25% 以上なら受ける
 * - つよい：通常のバックギャモンは、学習した評価で選ぶ（strong-net.js）。ほかの遊び方は、評価の揺れがなく、
 *   上位の手は、相手の次の目（21通り）への最善の応手まで読んでから選ぶ。キューブの判断は、どの遊び方も同じ手作りの評価
 * - プラコトのふつうは、評価の揺れを大きくする（つよいとの差をつける）
 * - やさしい：通る手からでたらめに選ぶ。1割ほどだけ、ふつうの手を選ぶ。キューブもでたらめ
 */

import { legalPlays, diceList, pipCount, hasContact, mirror, motherResult, pinKey, BAR, OFF, RESERVE } from './rules.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { fitsNet, netSteps } from './strong-net.js';

export const PROFILES = {
    easy: { random: true, sensible: 0.1 },
    normal: { risk: 1.4, noise: 1, plakotoNoise: 9, sloppy: 0, doubleAt: 0.68, takeAt: 0.25, cubeNoise: 0.02 },
    strong: { risk: 1.4, noise: 0, sloppy: 0, doubleAt: 0.68, takeAt: 0.25, cubeNoise: 0, lookahead: 5, net: true },
    random: { random: true } // 通る手からでたらめに選ぶ（強さを測る比較用。選べる強さには出さない）
};

export const LEVELS = ['easy', 'normal', 'strong'];

// 強さの名前を今の3つへ読み替える（保存・部屋の設定・画面の選択から読むとき）。知らない名前は normal
export const normalizeLevel = createNormalizeLevel();

// 作ったポイント（2個以上）の値打ち。自分から見たポイントごと（1〜6 インナーボード、7 バーポイント、19〜24 は相手陣のアンカー）
const POINT_VALUE = [0, 1, 2, 3, 4.5, 6, 5.5, 4.5, 3, 2, 1.5, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.5, 1, 2.5, 4, 4, 2, 1.5, 1];
const ON_ROLL = 8; // 振る番にあることの値打ち（ピップ数で）
const SCALE = 24;  // 評価の差を勝つ見込みに直すときの幅

export const isCpuTurn = (game) => {
    const actors = game.actors();
    return actors.length > 0 && actors.every(seat => game.players[seat].isCPU);
};

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// その人のインナーボードで作ったポイントの数
const homePoints = (side) => {
    let n = 0;
    for (let i = 1; i <= 6; i++) if (side[i] >= 2) n++;
    return n;
};

// 相手のいちばん後ろの駒の位置（自分の向きで。相手のバーは 0）。これより先のポイントだけが、相手の邪魔になる
function oppRear(oppSide) {
    if (oppSide[BAR] > 0 || oppSide[RESERVE] > 0) return 0;
    for (let j = 24; j >= 1; j--) if (oppSide[j] > 0) return 25 - j;
    return 25;
}

// その人の駒の数（ふつうは15、短い対局は8）
const checkerTotal = (side) => side.reduce((sum, n) => sum + n, 0);

// 盤の形の値打ち（ピップ数とブロットの危うさを除く）
function shape(side, oppSide) {
    let score = 0;
    let run = 0;
    let best = 0;
    const rear = oppRear(oppSide);
    // 相手がインナーボードに集まったら、相手陣に残った駒はギャモン・バックギャモンの危うさになる
    if (rear >= 19) {
        for (let i = 19; i <= BAR; i++) score -= side[i] * (4 + oppSide[OFF] * 1.5);
    }
    // 相手の駒がインナーボードに集まるほど、自分の外の駒（後ろほど）を早く戻したい
    let oppHome = 0;
    for (let j = 0; j <= 6; j++) oppHome += oppSide[j];
    const progress = (oppHome / checkerTotal(oppSide)) ** 2;
    for (let i = 7; i <= BAR; i++) score -= side[i] * (i - 6) / 19 * progress * 10;
    for (let i = 1; i <= 24; i++) {
        const n = side[i];
        if (n >= 2 && i > rear) {
            score += POINT_VALUE[i];
            run++;
            best = Math.max(best, run);
        } else {
            run = 0;
        }
        if (n > 4) score -= (n - 4) * 0.8;
    }
    if (best >= 3) score += (best - 2) ** 2 * 2.5;
    // バーの駒：相手のインナーボードが固いほど痛い
    score -= side[BAR] * (5 + homePoints(oppSide) * 2);
    // エイシー・ドゥーシー：まだ入れていない駒は、相手のインナーボードが固いほど入りにくい
    if (side[RESERVE] > 0) score -= side[RESERVE] * (0.5 + homePoints(oppSide) * 0.6);
    return score;
}

// 相手の次の目で、me のブロットが打たれるときの損の見込み（36通りの目ごとに、打たれる中で一番痛いブロットを数える）
export function blotRisk(me, opp, hitCost = null) {
    const blots = [];
    for (let i = 1; i <= 24; i++) if (me[i] === 1) blots.push(i);
    if (!blots.length) return 0;
    // 相手の駒の位置を、自分の向きに直す（相手のバーは 0。相手は数の大きい方へ進む）
    const shooters = [];
    if (opp[BAR] > 0) shooters.push(0);
    else {
        if (opp[RESERVE] > 0) shooters.push(0);
        for (let j = 1; j <= 24; j++) if (opp[j] > 0) shooters.push(25 - j);
    }
    const blocked = (k) => k >= 1 && k <= 24 && me[k] >= 2;
    const oppHome = homePoints(opp);
    // 打たれると、そこまで進めたピップ数を失い、相手のインナーボードが固いほど入りにくい
    const cost = hitCost ?? ((i) => (25 - i) + 8 + oppHome * 3);
    let total = 0;
    for (let a = 1; a <= 6; a++) {
        for (let b = 1; b <= 6; b++) {
            let worst = 0;
            for (const i of blots) {
                if (cost(i) <= worst) continue;
                let hit = false;
                for (const k of shooters) {
                    const d = i - k;
                    if (d <= 0) continue;
                    if (a === b) {
                        for (let n = 1; n <= 4 && !hit; n++) {
                            if (blocked(k + a * n) && a * n < d) break;
                            if (a * n === d) hit = true;
                        }
                    } else if (d === a || d === b) {
                        hit = true;
                    } else if (d === a + b && (!blocked(k + a) || !blocked(k + b))) {
                        hit = true;
                    }
                    if (hit) break;
                }
                if (hit) worst = cost(i);
            }
            total += worst;
        }
    }
    return total / 36;
}

// ナルディの形の値打ち：相手の通り道を塞いだポイントと、頭の駒の出し方
function nardiShape(side, other) {
    const total = checkerTotal(other);
    let score = -side[24] * 1.2;
    let run = 0;
    let best = 0;
    for (let i = 1; i <= 24; i++) {
        const n = side[i];
        const at = mirror(i, true);
        let behind = 0;
        for (let j = at + 1; j <= 24; j++) behind += other[j];
        if (n > 0 && behind > 0) {
            score += (behind / total) * (at >= 18 ? 4 : at >= 13 ? 3 : at >= 7 ? 2 : 1);
            run++;
            best = Math.max(best, run);
        } else {
            run = 0;
        }
        if (n > 2 && i !== 24) score -= (n - 2) * 0.7;
    }
    if (best >= 3) score += (best - 2) ** 2 * 2;
    return score;
}

// プラコト：押さえの値打ち（駒の持ち主から見た点 i。出発点に近いほど大きく、元の駒は特に大きい）
const pinValue = (i) => 8 + i * 0.6 + (i === 24 ? 40 : 0);

function plakotoShape(board, p) {
    const me = board[p];
    const rear = oppRear(board[1 - p]);
    let score = -me[24] * 0.3;
    let run = 0;
    let best = 0;
    for (let i = 1; i <= 24; i++) {
        const n = me[i];
        const pin = board[2][pinKey(p, i)];
        if (pin === p + 1) score -= pinValue(i);
        else if (pin) score += pinValue(25 - i) + (n >= 2 ? 2 : 0);
        // 相手の駒がまだ通る所を塞いでいる
        if ((n >= 2 || pin === 2 - p) && i > rear) {
            score += POINT_VALUE[i] * 0.8;
            run++;
            best = Math.max(best, run);
        } else {
            run = 0;
        }
        if (n > 3 && i !== 24) score -= (n - 3) * 0.8;
    }
    if (best >= 3) score += (best - 2) ** 2 * 2;
    return score;
}

// p の1個の駒が、相手の次の目で押さえられる見込みの損
function pinRisk(board, p) {
    const me = board[p].map((n, i) => {
        const pin = i >= 1 && i <= 24 ? board[2][pinKey(p, i)] : 0;
        return !pin ? n : pin === p + 1 ? 0 : Math.max(2, n);
    });
    const opp = board[1 - p].map((n, i) => (i >= 1 && i <= 24 && board[2][pinKey(1 - p, i)] === 2 - p ? 0 : n));
    return blotRisk(me, opp, (i) => 8 + i * 0.6 + (i === 24 ? 25 : 0));
}

// 局面の値打ち（seat から見て）。onRoll：seat がこれから振る（ダブルの判断）か、相手が振る（動かしたあと）か
export function evaluate(board, seat, { onRoll = false, risk = 1, nardi = false } = {}) {
    const me = board[seat];
    const opp = board[1 - seat];
    if (me[OFF] === checkerTotal(me)) return 1000;
    if (opp[OFF] === checkerTotal(opp)) return -1000;
    const mother = motherResult(board);
    if (mother !== null) return mother === 'draw' ? 0 : mother === seat ? 1000 : -1000;
    const pipDiff = pipCount(opp) - pipCount(me);
    if (!hasContact(board, nardi)) return pipDiff + (onRoll ? ON_ROLL : -ON_ROLL) + (me[OFF] - opp[OFF]) * 0.5;
    if (board.length > 2) {
        const value = pipDiff * 0.6 + plakotoShape(board, seat) - plakotoShape(board, 1 - seat);
        return onRoll ? value + ON_ROLL + pinRisk(board, 1 - seat) * 0.5 : value - ON_ROLL - pinRisk(board, seat) * risk;
    }
    if (nardi) return pipDiff * 0.6 + (onRoll ? ON_ROLL : -ON_ROLL) * 0.6 + nardiShape(me, opp) - nardiShape(opp, me);
    let score = pipDiff + shape(me, opp) - shape(opp, me);
    if (onRoll) score += ON_ROLL + blotRisk(opp, me) * 0.5;
    else score -= ON_ROLL + blotRisk(me, opp) * risk;
    return score;
}

const logistic = (x) => 1 / (1 + Math.exp(-x));

// seat が振る前の、勝つ見込み（0〜1）
export function winChance(board, seat) {
    if (!hasContact(board)) {
        const mine = pipCount(board[seat]);
        const theirs = pipCount(board[1 - seat]);
        return logistic((theirs - mine + 4) / (0.08 * mine + 3));
    }
    return logistic(evaluate(board, seat, { onRoll: true }) / SCALE);
}

// 手ごとの値打ち（行き着く盤が同じ手は1つ）。lookahead があれば、上位の手だけ、相手の21通りの目への応手まで読む
export function scorePlays(board, seat, dice, profile = PROFILES.normal) {
    const risk = profile.risk ?? 1;
    const nardi = !!profile.nardi;
    const scored = legalPlays(board, seat, dice, nardi).plays.map(p => ({ steps: p.steps, board: p.board, score: evaluate(p.board, seat, { risk, nardi }) }));
    if (!profile.lookahead) return scored.map(({ steps, score }) => ({ steps, score }));
    scored.sort((a, b) => b.score - a.score);
    // 勝ち（1000）が見えているときは、先を読まずにそのまま
    if (scored[0].score >= 1000) return scored.slice(0, 1).map(({ steps, score }) => ({ steps, score }));
    return scored.slice(0, profile.lookahead).map(x => ({ steps: x.steps, score: replyScore(x.board, seat, risk, nardi) }))
        .sort((a, b) => b.score - a.score);
}

// 相手が21通りの目（ゾロ目は1/36、ほかは2/36）を振ったとき、相手が（自分の評価で）選ぶ手のあとの、自分の値打ちの平均
function replyScore(board, seat, risk, nardi) {
    const opp = 1 - seat;
    let total = 0;
    for (let a = 1; a <= 6; a++) {
        for (let b = a; b <= 6; b++) {
            const weight = a === b ? 1 : 2;
            const plays = legalPlays(board, opp, [a, b], nardi).plays;
            let value;
            if (!plays.length) {
                value = evaluate(board, seat, { onRoll: true, nardi });
            } else {
                let best = null;
                let bestOpp = -Infinity;
                for (const p of plays) {
                    const v = evaluate(p.board, opp, { risk, nardi });
                    if (v > bestOpp) { bestOpp = v; best = p; }
                }
                value = evaluate(best.board, seat, { onRoll: true, nardi });
            }
            total += weight * value;
        }
    }
    return total / 36;
}

// クロフォードのあと、相手がマッチの1点前で自分が届いていないなら、すぐダブルする（相手はもう失うものがない）
function postCrawfordTrailer(game, seat) {
    const target = game.options.matchLength;
    return game.crawfordDone && !game.state.crawford && game.score[1 - seat] === target - 1 && game.score[seat] < target - 1;
}

export function shouldDouble(game, seat, profile, random) {
    if (!game.canDouble(seat)) return false;
    if (postCrawfordTrailer(game, seat)) return true;
    const p = winChance(game.state.board, seat) + (random() - 0.5) * 2 * (profile.cubeNoise ?? 0);
    if (p < profile.doubleAt) return false;
    // 勝ちすぎの見込みなら、相手は降りるので、ギャモンを狙って続ける（競走ではギャモンがないので提案する）
    return !hasContact(game.state.board) || p < 0.88;
}

export function shouldTake(game, seat, profile, random) {
    const doubler = 1 - seat;
    if (postCrawfordTrailer(game, doubler)) return true;
    // 降りるとマッチが終わるなら、受けるしかない
    if (game.score[doubler] + game.state.cube.value >= game.options.matchLength) return true;
    const p = winChance(game.state.board, seat);
    // 相手が振る番なので、自分の見込みは振る番の分を引いて見る
    const mine = 1 - winChance(game.state.board, doubler);
    return Math.min(p, mine) + (random() - 0.5) * 2 * (profile.cubeNoise ?? 0) >= profile.takeAt;
}

export function chooseCpuCommand(game, seat = game.actors()[0], profile = PROFILES.normal) {
    const s = game.state;
    const random = cpuRandom(game, seat);
    // やさしい：1割ほどはふつうの手。あとはでたらめ
    const rnd = !!profile.random && random() >= (profile.sensible ?? 0);
    if (profile.random && !rnd) profile = PROFILES.normal;
    if (s.phase === 'between') return { type: 'next' };
    if (s.phase === 'double') {
        if (rnd) return { type: random() < 0.6 ? 'take' : 'drop' };
        return { type: shouldTake(game, seat, profile, random) ? 'take' : 'drop' };
    }
    if (s.phase === 'roll') {
        if (rnd) return { type: 'roll' };
        return { type: shouldDouble(game, seat, profile, random) ? 'double' : 'roll' };
    }
    if (s.phase === 'choose') return { type: 'choose', value: rnd ? 1 + Math.floor(random() * 6) : chooseDoubles(s.board, seat, profile) };
    if (s.phase !== 'move') return null;
    const plays = game.legal().plays;
    if (!plays.length) return null;
    if (rnd) return { type: 'play', steps: plays[Math.floor(random() * plays.length)].steps };
    if (profile.net && !game.options.nardi && fitsNet(s.board)) {
        return { type: 'play', steps: netSteps(s.board, s.turn, s.dice, game.options.matchLength > 1) };
    }
    const noisy = scorePlays(s.board, s.turn, s.dice, { ...profile, nardi: game.options.nardi })
        .map(x => ({ ...x, score: x.score + (random() - 0.5) * 2 * ((s.board.length > 2 ? profile.plakotoNoise : null) ?? profile.noise ?? 0) }))
        .sort((a, b) => b.score - a.score);
    if (random() < (profile.sloppy ?? 0)) {
        const top = noisy.slice(0, 3);
        return { type: 'play', steps: top[Math.floor(random() * top.length)].steps };
    }
    return { type: 'play', steps: noisy[0].steps };
}

const EXTRA_ROLL = 12; // 目を全部使えて、もう一度振れることの値打ち

// エイシー・ドゥーシー：1と2のあとに選ぶゾロ目。それぞれの一番よい手の値打ちで比べる
export function chooseDoubles(board, seat, profile = PROFILES.normal) {
    let best = 6;
    let bestScore = -Infinity;
    for (let v = 6; v >= 1; v--) {
        const legal = legalPlays(board, seat, [v, v]);
        let score = -Infinity;
        for (const p of legal.plays) score = Math.max(score, evaluate(p.board, seat, { risk: profile.risk ?? 1 }));
        if (!legal.plays.length) score = evaluate(board, seat, { risk: profile.risk ?? 1 });
        if (legal.max === 4) score += EXTRA_ROLL;
        if (score > bestScore) {
            best = v;
            bestScore = score;
        }
    }
    return best;
}

// ヒント：人の番に、CPU（ふつう）が選ぶ操作（盤はすべて見えている）。手は打たない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat) || game.state.phase === 'between') return null;
    return chooseCpuCommand(game, seat, { ...PROFILES.normal, plakotoNoise: null });
}

// CPU の1手を進める。選んだ手が通らなければ、いちばん単純な手で進める（止まらないように）
export function runCpuStep(game, seat = game.actors()[0], profile = PROFILES.normal) {
    if (game.isOver() || !game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    const s = game.state;
    const fallback = s.phase === 'between' ? { type: 'next' } : s.phase === 'double' ? { type: 'take' } : s.phase === 'roll' ? { type: 'roll' }
        : { type: 'play', steps: game.legal().plays[0]?.steps ?? [] };
    return game.applyCommand(seat, fallback);
}

export { diceList };
