/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、ほかの人の札と、この回の動きの記録（誰がいつ、降りた・チェック・コール・上げた）だけ。自分の札は、ゲームの中にあっても見ない（game.observe）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 自分の札の読み方（ベイズの考え方）
 * - 最初の見込み：山札の52枚から、見えている札を引いた残りのうち、どれか。1つずつ、同じ確率
 * - 動いた人の動きを手がかりにして、見込みを直す。動いた人には、自分以外の札が見えている（私の札も見える）。
 *   上げた人は、見えている札が弱いはず（＝自分の札は勝てそう）で、降りた人は、見えている札が強いはず
 *   だから「私の札が強い（弱い）と仮定すると、あの人のあの動きは、どれくらいありそうか」を、札ごとに掛け合わせる
 * - 直した見込みで、「私の札が、見えている残りの人の札より強い確率」を出して、ポットオッズと比べる
 *
 * 強さ
 * - やさしい：始めたばかりの人のような打ち方。動きの記録を見ず、決して降りない。相手の札が強くて分が悪いときほど、
 *   半分は強気に大きく上げる（強いはずのときは、上げない）
 * - ふつう：動きの記録を、半分の重みで使う。コール・フォールド・レイズを、ポットオッズと比べて選ぶ。ブラフと罠はしない
 * - つよい：動きの記録を全部使う。打てる手ごとに、ほかの人が「ふつう」のように動くと見てラウンドの終わりまで読み（search.js）、
 *   残りのラウンドとチップの差から、最後に勝つ見込みがいちばん高くなる手を選ぶ。4人で強気な相手がいるときは、チップの増減をより重く見る
 * - ヒント：つよいと同じ読み方で、ブラフだけを抜いた、いちばん堅い手（選んだ強さには左右されない）
 */

import { COPIES, RANK_COUNT, MAX_PLAYERS, power } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { bestByRollout } from './search.js';

export const PROFILES = {
    // lowAt：勝つ見込みがこれより低いと、bluff の割合で、ポットの size 倍を上げる
    easy: { kind: 'poor', evidence: 0, lowAt: 0.4, bluff: 0.5, size: 2 },
    normal: {
        kind: 'odds', evidence: 0.3, noise: 0.1, margin: 0.04, valueEdge: 0.72, raiseEdge: 0.85, betFreq: 0.7, raiseFreq: 0.55, bluff: 0, trap: 0
    },
    // spread：チップの差を勝つ見込みに直すときの幅（大きいほど、チップの増減をそのまま比べる）。wary：4人で、強気な相手がいるときに広げる分
    strong: { kind: 'search', evidence: 1, model: 'modeled', noise: 0, spread: 3, raises: [0.5, 1, 2], wary: 3 },
    // ヒントは、つよいから、ブラフと罠（ばくちの手）を抜いたもの
    hint: {
        kind: 'odds', evidence: 1, model: 'modeled', noise: 0, margin: 0, valueEdge: 0.6, raiseEdge: 0.8, betFreq: 1, raiseFreq: 1, bluff: 0, trap: 0
    },
    random: { kind: 'random' } // でたらめに動く（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// 今動かす CPU の席：手番の CPU か、ラウンドの結果の「次へ」を押していない CPU
export function cpuActors(game) {
    if (game.isOver()) return [];
    if (game.phase === 'bet') return game.players[game.turn]?.isCPU ? [game.turn] : [];
    return game.actors().filter(id => game.players[id].isCPU).slice(0, 1);
}

function cpuRandom(game, seat, salt = 0) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + salt * 7919), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round5 = (x) => Math.round(x / 5) * 5;

// ---- 自分の札を読む ----

// 画面のビュー（オンライン対戦でも使える）から、game.observe と同じ形の「見える情報」を作る。自分の札は入れない
export function observationFromView(view) {
    return {
        seat: view.you,
        cards: view.cards.map((card, i) => (i === view.you ? null : card)),
        inHand: view.players.map(p => p.inHand),
        history: view.history
    };
}

// 見えていない札の残り枚数（添字は札の数字 1〜13）
function unseenCounts(visible) {
    const counts = Array(RANK_COUNT + 1).fill(COPIES);
    counts[0] = 0;
    visible.forEach(card => { if (card) counts[card]--; });
    return counts;
}

// 勝つと思っている確率 w の人が、この動きをする確からしさ（ふつうの CPU の動き方を、おおまかにまねたもの。ブラフや気まぐれの分は、床を敷く）
function actionLikelihood(entry, w) {
    const s = clamp((w - 0.25) / 0.7, 0, 1);
    if (!entry.facing) {
        const bet = 0.06 + 0.7 * s;
        return entry.kind === 'raise' ? bet : 1 - bet;
    }
    const fold = 0.75 - 0.7 * s;
    const raise = 0.04 + 0.4 * s * s;
    if (entry.kind === 'fold') return fold;
    if (entry.kind === 'raise') return raise;
    return Math.max(0.05, 1 - fold - raise);
}

// 動いた人 j から見た、勝つ確率の目安。j に見える札（自分の札は仮に r）のうち、まだ降りていない人の最高の札を超える確率
function winSeenBy(known, entry, seat, r) {
    const j = entry.seat;
    const cards = known.map((card, i) => (i === seat ? r : card));
    let best = 0;
    entry.alive.forEach(k => { if (k !== j && cards[k]) best = Math.max(best, power(cards[k])); });
    const counts = unseenCounts(cards.filter((card, i) => i !== j));
    let win = 0;
    let total = 0;
    for (let v = 1; v <= RANK_COUNT; v++) {
        total += counts[v];
        if (power(v) > best) win += counts[v];
        else if (power(v) === best) win += counts[v] / 2;
    }
    return total > 0 ? win / total : 0.5;
}

// 相手が「ふつう」の CPU だと仮定したときの、動きの確からしさ（つよいが使う）
// 動いた人の勝つ確率 w から、その人がフォールド・チェック／コール・上げる、をどう選ぶかを、ふつうの CPU の決め方（しきい値と気まぐれの幅）で計算する
function modeledLikelihood(entry, w) {
    const model = PROFILES.normal;
    const spread = Math.max(0.02, model.noise);
    const reach = (threshold) => clamp((w - threshold) / (2 * spread) + 0.5, 0, 1);
    let p;
    if (!entry.facing) {
        const bet = reach(model.valueEdge) * model.betFreq;
        p = entry.kind === 'raise' ? bet : 1 - bet;
    } else {
        const need = entry.toCall / (entry.pot + entry.toCall) + model.margin;
        const stay = reach(need);
        const raise = stay * reach(model.raiseEdge) * model.raiseFreq;
        p = entry.kind === 'fold' ? 1 - stay : entry.kind === 'raise' ? raise : stay - raise;
    }
    return MODEL_FLOOR + (1 - MODEL_FLOOR) * clamp(p, 0, 1); // ブラフや気まぐれで、読みが外れる分
}
const MODEL_FLOOR = 0.06;

// 自分の札が、数字ごとにどれくらいありそうか（添字は 1〜13。合計 1）。evidence は、動きの記録をどれだけ重く使うか（0 なら使わない）
// model が 'modeled' なら、動いた人が考えていたことを、その人の見えている札から、ふつうの CPU の決め方で計算し直す（相手の読みを読む）
export function posterior(obs, evidence = 1, model = 'simple') {
    const { seat, cards, history } = obs;
    const known = cards.map((card, i) => (i === seat ? null : card));
    const prior = unseenCounts(known);
    const post = Array(RANK_COUNT + 1).fill(0);
    for (let r = 1; r <= RANK_COUNT; r++) {
        if (prior[r] <= 0) continue;
        let logL = 0;
        if (evidence > 0) {
            history.forEach((entry, index) => {
                if (entry.seat === seat) return;
                if (model === 'modeled') {
                    // 動いた人（j）の目に映る札：自分の札を r と仮定したもの。j が、そこまでの動きから自分の札をどう読むか（浅い読み）で、勝つ確率を出す
                    const j = entry.seat;
                    const seenByJ = { seat: j, cards: known.map((card, i) => (i === seat ? r : card)).map((card, i) => (i === j ? null : card)), inHand: obs.inHand.map((_, i) => entry.alive.includes(i)), history: history.slice(0, index) };
                    const wJ = winChance(seenByJ, posterior(seenByJ, PROFILES.normal.evidence));
                    logL += Math.log(modeledLikelihood(entry, wJ));
                } else {
                    logL += Math.log(actionLikelihood(entry, winSeenBy(known, entry, seat, r)));
                }
            });
        }
        post[r] = prior[r] * Math.exp(evidence * logL);
    }
    const sum = post.reduce((a, b) => a + b, 0);
    return sum > 0 ? post.map(p => p / sum) : prior.map(c => c / prior.reduce((a, b) => a + b, 0));
}

// 見えている残りの人の札より、自分の札が強い確率（同じ強さは半分。同じ強さの人が何人かいれば、その分で割る）
export function winChance(obs, post) {
    const rivals = obs.cards.map((card, i) => ({ card, i })).filter(({ card, i }) => i !== obs.seat && card && obs.inHand[i]);
    if (rivals.length === 0) return 1;
    const best = Math.max(...rivals.map(({ card }) => power(card)));
    const tied = rivals.filter(({ card }) => power(card) === best).length;
    let chance = 0;
    for (let r = 1; r <= RANK_COUNT; r++) {
        if (power(r) > best) chance += post[r];
        else if (power(r) === best) chance += post[r] / (1 + tied);
    }
    return chance;
}

// 見える情報（obs）から、勝つ確率と、札ごとの見込みを出す
export function analyzeObservation(obs, evidence = 1, model = 'simple') {
    const post = posterior(obs, evidence, model);
    return { post, equity: winChance(obs, post) };
}

// ---- 手を作る ----

const passive = (lim) => (lim.toCall > 0 ? { type: 'call' } : { type: 'check' });
const giveUp = (lim) => (lim.toCall > 0 ? { type: 'fold' } : { type: 'check' });

// 賭け金の合計を target にする上げ方。最低に満たなければ最低、残りが少なくなるなら、全部出す
function raiseCommand(lim, target) {
    if (!lim.canRaise) return passive(lim);
    const to = Math.max(lim.minTo, round5(target));
    if (to >= lim.maxTo || lim.maxTo - to < 0.35 * to) return { type: 'allin' };
    return { type: 'raise', amount: to };
}

function analyze(game, seat, profile, random) {
    const obs = game.observe(seat);
    const { post, equity } = analyzeObservation(obs, profile.evidence, profile.model);
    const noisy = profile.noise ? clamp(equity + (random() - 0.5) * 2 * profile.noise, 0, 1) : equity;
    return { obs, post, equity: noisy, lim: game.limits(seat), pot: game.potTotal() };
}

// やさしい：降りない。分が悪いときに限って、強気に大きく上げる
function decidePoor(game, seat, profile, random) {
    const a = analyze(game, seat, profile, random);
    const { lim, equity, post } = a;
    const command = equity < profile.lowAt && random() < profile.bluff
        ? raiseCommand(lim, game.currentBet + Math.max(lim.minTo - game.currentBet, a.pot * profile.size))
        : passive(lim);
    return { command, equity, post, note: '' };
}

// ふつう・つよい：読んだ札の見込みと、ポットオッズ
function decideOdds(game, seat, profile, random) {
    const a = analyze(game, seat, profile, random);
    const { lim, equity, pot, post } = a;
    const percent = Math.round(equity * 100);
    const result = (command, note) => ({ command, equity, post, note });
    const facing = lim.toCall > 0;

    if (!facing) {
        if (equity >= profile.valueEdge) {
            // 強いと読んだ：罠にかけることもある（相手が打ってくれそうなとき）
            if (equity >= 0.93 && random() < profile.trap) return result({ type: 'check' }, '強い札：罠のチェック');
            if (random() < profile.betFreq) {
                const frac = equity >= 0.9 ? 0.8 : equity >= 0.75 ? 0.6 : 0.45;
                return result(raiseCommand(lim, pot * frac), `強い札：勝つ確率 ${percent}%`);
            }
            return result({ type: 'check' }, '強い札');
        }
        if (profile.bluff > 0 && equity < 0.4 && random() < profile.bluff) {
            return result(raiseCommand(lim, pot * 0.5), 'ブラフ');
        }
        return result({ type: 'check' }, 'チェック');
    }

    // ベットを受けている：必要な割合より、勝つ確率が高ければ続ける
    const need = lim.toCall / (pot + lim.toCall) + profile.margin;
    if (equity >= need) {
        if (equity >= profile.raiseEdge && lim.canRaise && random() < profile.raiseFreq) {
            return result(raiseCommand(lim, game.currentBet + Math.max(game.minRaise, (pot + lim.toCall) * 0.7)), `レイズ：勝つ確率 ${percent}%`);
        }
        return result({ type: 'call' }, `コール：勝つ確率 ${percent}% ＞ 必要な ${Math.round(need * 100)}%`);
    }
    // ほとんど払わなくてよいなら、見る
    if (lim.toCall <= game.ante && lim.toCall <= pot * 0.1 && equity >= need * 0.7) return result({ type: 'call' }, '安く見られる');
    return result({ type: 'fold' }, `フォールド：勝つ確率 ${percent}% ＜ 必要な ${Math.round(need * 100)}%`);
}

// でたらめ（比較用）
function decideRandom(game, seat, profile, random) {
    const lim = game.limits(seat);
    const roll = random();
    if (roll < 0.2) return { command: giveUp(lim), equity: 0, post: null, note: '' };
    if (roll < 0.85) return { command: passive(lim), equity: 0, post: null, note: '' };
    return { command: raiseCommand(lim, game.currentBet + Math.max(lim.minTo - game.currentBet, game.potTotal() * 0.5)), equity: 0, post: null, note: '' };
}

// ほかの人の打ち方が、どれだけ強気か（0〜1）。この対局でここまでの操作の記録（全員に見える情報）だけから、勝負に残っている相手のうち一番の人で決める
// 誰も賭けていないときに賭けた割合が高いか、賭けられても降りないほど、強気と見る。数が少ないうちは「ふつう」の割合に寄せる
export function wildness(game, seat) {
    const seats = game.players.map(() => ({ open: 0, bet: 0, facing: 0, fold: 0 }));
    let betting = false;
    for (const { playerId, command: { type } } of game.commands) {
        if (type === 'ready') betting = false; // ラウンドの区切り
        if (type === 'ready' || type === 'timeout') continue;
        const n = seats[playerId];
        const aggressive = type === 'raise' || type === 'allin';
        if (type === 'check' || (aggressive && !betting)) {
            n.open++;
            if (aggressive) n.bet++;
        } else {
            n.facing++;
            if (type === 'fold') n.fold++;
        }
        if (aggressive) betting = true;
    }
    return Math.max(0, ...seats.map((n, id) => {
        if (id === seat || game.players[id].out) return 0;
        const bet = (n.bet + 3 * 0.12) / (n.open + 3);
        const fold = (n.fold + 3 * 0.48) / (n.facing + 3);
        return clamp(Math.max((bet - 0.15) / 0.15, (0.4 - fold) / 0.2), 0, 1);
    }));
}

// つよい：打てる手ごとに、ラウンドの終わりまで読んで選ぶ（search.js）
function decideSearch(game, seat, profile, random) {
    const a = analyze(game, seat, profile, random);
    const { lim, equity, pot, post } = a;
    const candidates = lim.toCall > 0 ? [{ type: 'fold' }, { type: 'call' }] : [{ type: 'check' }];
    if (lim.canRaise) {
        const sized = [lim.minTo, ...profile.raises.map(f => raiseCommand(lim, game.currentBet + (pot + lim.toCall) * f).amount)];
        [...new Set(sized)].forEach(amount => { if (amount && amount < lim.maxTo) candidates.push({ type: 'raise', amount }); });
        candidates.push({ type: 'allin' });
    }
    // 4人で強気な相手がいると、生き残りを重く見すぎて降りすぎるので、チップの増減をそのまま比べる方へ寄せる
    const spread = profile.spread + (game.players.length === MAX_PLAYERS ? profile.wary * wildness(game, seat) : 0);
    const best = bestByRollout(game, seat, post, candidates, { others: normalMoves, mine: plainMove, spread });
    return { command: candidates[best], equity, post, note: '' };
}

// 読みの中で、ほかの人がしそうな動きと割合（「ふつう」の決め方を、気まぐれの幅を割合にして写したもの）
function normalMoves(game, seat) {
    const model = PROFILES.normal;
    const { equity } = analyzeObservation(game.observe(seat), model.evidence);
    const lim = game.limits(seat);
    const pot = game.potTotal();
    const spread = model.noise;
    const reach = (threshold) => clamp((equity + spread - threshold) / (2 * spread), 0, 1);
    if (lim.toCall === 0) {
        const bet = lim.canRaise ? reach(model.valueEdge) * model.betFreq : 0;
        const frac = equity >= 0.9 ? 0.8 : equity >= 0.75 ? 0.6 : 0.45;
        return [[{ type: 'check' }, 1 - bet], [raiseCommand(lim, pot * frac), bet]];
    }
    const need = lim.toCall / (pot + lim.toCall) + model.margin;
    let stay = reach(need);
    const raise = lim.canRaise ? reach(Math.max(need, model.raiseEdge)) * model.raiseFreq : 0;
    let call = stay - raise;
    if (lim.toCall <= game.ante && lim.toCall <= pot * 0.1) {
        const cheap = reach(need * 0.7) - stay; // 安く見られるときは、少し分が悪くても付き合う
        call += cheap;
        stay += cheap;
    }
    const moves = [[{ type: 'fold' }, 1 - stay], [{ type: 'call' }, call]];
    if (raise > 0) moves.push([raiseCommand(lim, game.currentBet + Math.max(game.minRaise, (pot + lim.toCall) * 0.7)), raise]);
    return moves;
}

// 読みの中の自分：見えている札と動きから読んで、コールかフォールド
function plainMove(game, seat) {
    const lim = game.limits(seat);
    if (lim.toCall === 0) return { type: 'check' };
    const { equity } = analyzeObservation(game.observe(seat), 1);
    return equity >= lim.toCall / (game.potTotal() + lim.toCall) ? { type: 'call' } : { type: 'fold' };
}

function decide(game, seat, profile, random) {
    if (profile.kind === 'search') return decideSearch(game, seat, profile, random);
    if (profile.kind === 'random') return decideRandom(game, seat, profile, random);
    if (profile.kind === 'poor') return decidePoor(game, seat, profile, random);
    return decideOdds(game, seat, profile, random);
}

// 席が今打てる手を決める。操作を適用しない（求めるだけでは、状態を変えない）
function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (game.phase === 'showdown') return { command: { type: 'ready' }, equity: null, post: null, note: '' };
    return decide(game, seat, profile, cpuRandom(game, seat));
}

// CPU が1手打つ。打てたら true。profile は PROFILES のどれか。at は、オンライン対戦のサーバーの時刻
export function runCpuStep(game, seat, profile = PROFILES.normal, { at = null } = {}) {
    const picked = choose(game, seat, profile);
    if (!picked) return false;
    if (game.applyCommand(seat, { ...picked.command, at })) return true;
    // 万一断られても止まらないように、いちばん無難な手に切り替える
    const lim = game.phase === 'bet' ? game.limits(seat) : null;
    const safe = lim ? giveUp(lim) : { type: 'ready' };
    return game.applyCommand(seat, { ...safe, at });
}

// ---- ヒント ----

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint)?.command ?? null;
}

// おすすめと、その理由：{ equity, post, command, note }。自分の札は使わず、見えている札と動きだけから読む
export function advise(game, seat) {
    const me = game.players[seat];
    if (!me || me.out || me.folded) return null;
    const picked = choose(game, seat, PROFILES.hint);
    const { post, equity } = analyzeObservation(game.observe(seat), PROFILES.hint.evidence, PROFILES.hint.model);
    return { equity, post, command: picked?.command ?? null, note: picked?.note ?? '' };
}
