/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、自分の手札と、全員に見えるもの（場・賭け金・席ごとの動きの記録）だけ。ほかの人の手札はのぞかない
 * - ゲームの乱数は使わない。勝つ確率の見積もりと判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * パイナップルの捨て札：3通りの残し方の勝つ確率を比べる（やさしいは、場の役だけで選び、3割はでたらめ）
 *
 * 強さ
 * - やさしい：始めたばかりの人のように、すぐ合わせて、なかなか降りない。手の強さ（勝つ確率を、相手の数で割った目安）だけで動き、
 *   上げるのは強い手のときにたまに。ポットオッズも位置も見ない。3割ほどはでたらめに動く
 * - ふつう：勝つ確率と、合わせるのに必要な割合（ポットオッズ）を比べて、コール・フォールド・レイズを選ぶ。位置（あとに動く人が多いほど慎重）、
 *   強い手のバリューベット、ブラインドが上がる終盤の押し出しも使う。相手の手札は「どんな手札でもありうる」として見積もる
 * - つよい：ふつうに加えて、相手の動き（参加する率・上げる率・ベットにフォールドする率）を読む
 *   - 上げた相手の手札は、強いほうの手札に絞って見積もる（上げる人ほど強いはず）
 *   - 相手がベットによくフォールドするなら、弱い手でもブラフを打つ。後ろの人がいない位置から、ブラインドも奪いに行く
 *   - 強い手は、ときどきチェックして罠にかける（スロー）
 *   - チップが少ないときは、合う手で全部押す
 * - ヒント：つよいと同じ考え方で、ブラフと罠だけを抜いた、いちばん堅い手（選んだ強さには左右されない）
 */

import { estimateEquity, holePercentile, evaluateHand, describeHand, keepPair } from './hand.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    // callEdge：降りずに合わせる強さの線。raiseEdge・raiseFreq：強い手で上げる線と割合
    easy: { kind: 'simple', samples: 40, mistake: 0.3, callEdge: 0.5, raiseEdge: 1.7, raiseFreq: 0.2 },
    normal: {
        kind: 'odds', samples: 90, noise: 0.03, margin: 0.03, early: 0.03, valueEdge: 1.5, raiseEdge: 2, betFreq: 0.7, raiseFreq: 0.6,
        read: false, bluff: 0, trap: 0, steal: false, shove: true
    },
    strong: {
        kind: 'odds', samples: 150, noise: 0, margin: 0, early: 0.05, valueEdge: 1.4, raiseEdge: 1.8, betFreq: 0.85, raiseFreq: 0.8,
        read: true, bluff: 0.35, trap: 0.4, steal: true, shove: true
    },
    // ヒントは、つよいから、ブラフと罠（ばくちの手）を抜いたもの
    hint: {
        kind: 'odds', samples: 200, noise: 0, margin: 0, early: 0.05, valueEdge: 1.4, raiseEdge: 1.8, betFreq: 1, raiseFreq: 1,
        read: true, bluff: 0, trap: 0, steal: false, shove: true
    },
    random: { kind: 'random' } // でたらめに動く（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// 今動かす CPU の席：手番の CPU か、ハンドの結果の「次へ」を押していない CPU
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

// 手札4枚は役の組み合わせが多く重いので、試す回数を半分にする
const sampleCount = (game, samples) => (game.rules.omaha ? Math.ceil(samples / 2) : samples);

// ---- 相手の読み ----

// 相手が持っていそうな手札の範囲（最初の2枚の上位何割まで）。読めなければ null（どんな手札でも）
function rangeOf(game, opponent) {
    const s = game.stats[opponent.id];
    const hands = s.hands + 6;
    const vpip = (s.vpip + 2) / hands;
    const pfr = (s.pfr + 1) / hands;
    const aggFreq = (s.aggr + 1) / (s.aggr + s.passive + 3);
    if (opponent.aggressive) {
        const base = clamp(pfr * 1.5 + 0.1, 0.12, 0.5);
        return game.street === 'preflop' ? base : clamp(base * (0.6 + 0.8 * aggFreq), 0.1, 0.6);
    }
    if (opponent.voluntary) return clamp(vpip * 1.2, 0.25, 0.85);
    return null;
}

// 相手がベットにフォールドする割合（ブラフが通りそうか）
function foldRate(game, opponents) {
    if (opponents.length === 0) return 0;
    const rates = opponents.map(o => {
        const s = game.stats[o.id];
        return (s.foldedToBet + 1) / (s.faced + 3);
    });
    return Math.min(...rates);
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

// 勝つ確率の目安など、判断の元になる数
function analyze(game, seat, profile, random) {
    const me = game.players[seat];
    const lim = game.limits(seat);
    const opponents = game.players.filter(p => !p.folded && p.id !== seat);
    const n = opponents.length;
    const ranges = profile.read ? opponents.map(o => rangeOf(game, o)) : null;
    let equity = estimateEquity({ hole: me.hole, board: game.board, opponents: n, samples: sampleCount(game, profile.samples), random, ranges, rules: game.rules });
    if (profile.noise) equity = clamp(equity + (random() - 0.5) * 2 * profile.noise, 0, 1);
    const pot = game.potTotal();
    // まだ動いていない（自分のあとに動く）人の割合：多いほど不利な位置
    const behind = game.needAct.filter((need, i) => need && i !== seat && !game.players[i].folded && !game.players[i].allIn).length;
    return {
        me, lim, opponents, n, equity, pot,
        edge: equity * (n + 1),
        potOdds: lim.toCall / (pot + lim.toCall),
        earliness: behind / Math.max(1, n),
        bb: game.blinds.bb,
        stackBB: (me.chips + me.bet) / game.blinds.bb,
        percentile: game.street === 'preflop' ? holePercentile(me.hole) : null
    };
}

// やさしい：手の強さだけ
function decideSimple(game, seat, profile, random) {
    const a = analyze(game, seat, profile, random);
    const { lim } = a;
    if (random() < profile.mistake) {
        const roll = random();
        if (roll < 0.35) return { command: giveUp(lim), equity: a.equity, note: 'でたらめ' };
        if (roll < 0.8) return { command: passive(lim), equity: a.equity, note: 'でたらめ' };
        return { command: raiseCommand(lim, game.currentBet + Math.max(lim.minTo - game.currentBet, a.pot * 0.5)), equity: a.equity, note: 'でたらめ' };
    }
    if (a.edge >= profile.raiseEdge && random() < profile.raiseFreq) return { command: raiseCommand(lim, game.currentBet + a.pot * 0.6), equity: a.equity, note: '強い手' };
    if (a.edge >= profile.callEdge || lim.toCall === 0) return { command: passive(lim), equity: a.equity, note: 'まあまあの手' };
    return { command: giveUp(lim), equity: a.equity, note: '弱い手' };
}

// ふつう・つよい：勝つ確率とポットオッズ
function decideOdds(game, seat, profile, random) {
    const a = analyze(game, seat, profile, random);
    const { lim, equity, edge, pot, n } = a;
    const preflop = game.street === 'preflop';
    const facing = lim.toCall > 0;
    const result = (command, note) => ({ command, equity, note });

    // チップが少ない：合う手で全部押す（ブラインドに削られる前に）
    if (profile.shove && a.stackBB <= 9 && lim.canRaise) {
        const strong = preflop ? a.percentile >= 0.55 : equity >= 0.5;
        if (strong && edge >= 1.15) return result({ type: 'allin' }, 'チップが少ない：押し出し');
    }

    if (!facing) {
        // 先に打てる（チェックもできる）
        const late = a.earliness < 0.35;
        if (preflop && profile.steal && late && game.currentBet <= a.bb && a.percentile >= 0.5 && n >= 1 && random() < 0.8) {
            return result(raiseCommand(lim, a.bb * 2.5), 'ブラインドを奪う');
        }
        if (edge >= profile.valueEdge) {
            // 強い手：罠にかけることもある（相手が打ってくれそうなとき）
            if (!preflop && equity >= 0.9 && n <= 2 && game.street !== 'river' && random() < profile.trap) return result({ type: 'check' }, '強い手：罠のチェック');
            if (random() < profile.betFreq) {
                const frac = equity >= 0.8 ? 0.75 : equity >= 0.6 ? 0.55 : 0.4;
                return result(raiseCommand(lim, preflop ? Math.max(a.bb * 3, pot * frac) : pot * frac), '強い手：ベットで稼ぐ');
            }
            return result({ type: 'check' }, '強い手');
        }
        if (profile.bluff > 0 && !preflop && n <= 2 && late && equity < 0.4 && foldRate(game, a.opponents) > 0.45 && random() < profile.bluff) {
            return result(raiseCommand(lim, pot * 0.55), '相手が降りやすい：ブラフ');
        }
        return result({ type: 'check' }, 'チェック');
    }

    // ベットを受けている：必要な割合より、勝つ確率が高ければ続ける
    const need = a.potOdds + profile.margin + a.earliness * profile.early;
    if (equity >= need) {
        if (edge >= profile.raiseEdge && lim.canRaise && random() < profile.raiseFreq) {
            return result(raiseCommand(lim, game.currentBet + Math.max(game.minRaise, (pot + lim.toCall) * 0.7)), '強い手：レイズ');
        }
        return result({ type: 'call' }, `コール：勝つ確率 ${Math.round(equity * 100)}% ＞ 必要な ${Math.round(need * 100)}%`);
    }
    // ほとんど払わなくてよいなら、見る
    if (lim.toCall <= a.bb && lim.toCall <= a.pot * 0.1 && equity >= need * 0.75) return result({ type: 'call' }, '安く見られる');
    return result({ type: 'fold' }, `フォールド：勝つ確率 ${Math.round(equity * 100)}% ＜ 必要な ${Math.round(need * 100)}%`);
}

// でたらめ（比較用）
function decideRandom(game, seat, profile, random) {
    const lim = game.limits(seat);
    const roll = random();
    if (roll < 0.2) return { command: giveUp(lim), equity: 0, note: '' };
    if (roll < 0.85) return { command: passive(lim), equity: 0, note: '' };
    return { command: raiseCommand(lim, game.currentBet + Math.max(lim.minTo - game.currentBet, game.potTotal() * 0.5)), equity: 0, note: '' };
}

function decide(game, seat, profile, random) {
    if (profile.kind === 'random') return decideRandom(game, seat, profile, random);
    if (profile.kind === 'simple') return decideSimple(game, seat, profile, random);
    return decideOdds(game, seat, profile, random);
}

// パイナップル：捨てる札を選ぶ。3通りとも同じ乱数の並びで試して比べる
function decideDiscard(game, seat, profile) {
    const { hole } = game.players[seat];
    const n = game.players.filter(p => !p.folded && p.id !== seat).length;
    const drop = (kept) => hole.find(card => !kept.includes(card));
    if (profile.kind !== 'odds') {
        const random = cpuRandom(game, seat, 5);
        const card = profile.kind === 'random' || random() < profile.mistake ? hole[Math.floor(random() * 3)] : drop(keepPair(hole, game.board.slice(0, 3), game.rules));
        return { command: { type: 'discard', card }, equity: null, note: '' };
    }
    let best = null;
    for (const card of hole) {
        const equity = estimateEquity({ hole: hole.filter(c => c !== card), board: game.board, opponents: n, samples: profile.samples * 2, random: cpuRandom(game, seat, 5), rules: game.rules });
        if (!best || equity > best.equity) best = { command: { type: 'discard', card }, equity, note: `残すと勝つ確率 ${Math.round(equity * 100)}%` };
    }
    return best;
}

// 席が今打てる手を決める。操作を適用しない（求めるだけでは、状態を変えない）
function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (game.phase === 'showdown') return { command: { type: 'ready' }, equity: null, note: '' };
    if (game.phase === 'discard') return decideDiscard(game, seat, profile);
    return decide(game, seat, profile, cpuRandom(game, seat));
}

// CPU が1手打つ。打てたら true。profile は PROFILES のどれか。at は、オンライン対戦のサーバーの時刻
export function runCpuStep(game, seat, profile = PROFILES.normal, { at = null } = {}) {
    const picked = choose(game, seat, profile);
    if (!picked) return false;
    if (game.applyCommand(seat, { ...picked.command, at })) return true;
    // 万一断られても止まらないように、いちばん無難な手に切り替える
    const lim = game.phase === 'bet' ? game.limits(seat) : null;
    const safe = lim ? giveUp(lim) : game.phase === 'discard' ? { type: 'discard', card: game.players[seat].hole[0] } : { type: 'ready' };
    return game.applyCommand(seat, { ...safe, at });
}

// ---- ヒントと、手の強さの表示 ----

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint)?.command ?? null;
}

// 勝つ確率の目安：今の手札と場で、相手の手札を何でもありとして見積もる（0〜1）。観戦者・フォールドした人は null
export function winChance(game, seat, samples = 300) {
    const me = game.players[seat];
    if (!me || me.folded || me.out || me.hole.length < 2) return null;
    const opponents = game.players.filter(p => !p.folded && p.id !== seat).length;
    return estimateEquity({ hole: me.hole, board: game.board, opponents, samples: sampleCount(game, samples), random: cpuRandom(game, seat, 3), rules: game.rules });
}

// 今の手の強さとおすすめ：{ handName, equity, command, note }
export function advise(game, seat) {
    const me = game.players[seat];
    if (!me || me.hole.length < 2 || me.folded || me.out) return null;
    const discarding = game.phase === 'discard' && me.hole.length === 3;
    const handName = discarding ? '捨てる札を選ぶ' : describeHand(evaluateHand(me.hole, game.board, game.rules));
    const picked = choose(game, seat, PROFILES.hint);
    return { handName, equity: discarding ? picked?.equity ?? null : winChance(game, seat), command: picked?.command ?? null, note: picked?.note ?? '' };
}
