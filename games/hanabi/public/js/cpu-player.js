/**
 * CPU（DOM に依存しない）。協力ゲームなので、人が読みやすい決まった約束事で動く
 *
 * 約束事（遊び方の画面にも書く）
 *   1. 出せる合図：色か数字のヒントで「新しく指された札」のうち一番左の札は、今出せる
 *      （新しく指された札がなければ、指された一番左の札）
 *   2. 取っておく合図：5 のヒントと、今は出せないと分かる札へのヒントは「捨てないで」
 *   3. 捨てるときは、一番左のまだヒントのない札（捨て札候補）を捨てる
 *   4. ヒントで指した札は、まだ要る札で、ほかに指されている札と同じではない（CPU は要らない札・重なる札をなるべく指さない）
 *
 * 手番でやること（上から順に、できるものを1つ）
 *   1. 次の人の捨て札候補が 5 か残り1枚の大事な札で、次の人に出せる札がなければ、取っておく合図（か、出せる札を教えるヒント）を出す
 *   2. 出せると分かる札・出せる合図をもらった札を出す
 *   3. ミスがあと1回は許されるときは、出せる見込みが高い札に賭ける
 *   4. 誰かの出せる札を教える（読み違えそうな人がいれば直す）
 *   5. ヒントが多いか山札が少なければ、まだ要る札を教える
 *   6. 捨てる（もう要らないと分かる札、なければ捨て札候補）。捨てられなければ、読み違えの起きないヒントを出す
 *
 * CPU は自分の手札の中身を見ない（ヒントで分かったことと、見えている札の数だけで考える）。
 * ヒントを出すときは、受け取る人が知っていることだけで約束事どおりに読めるかを確かめてから出す。
 * CPU の判断に乱数は使わない
 * 虹色（6色目）のバリアント：色のヒントは虹色の札も指す。受け取る人は「その色か虹色」と読む（game.js の colorsAfterClue）ので、
 * 約束事の読み方も、ヒントを出す前の確かめも、そのままで読み違えない
 */

import { BASE_COLORS, COPIES, MAX_CLUES, bitsToColors, bitsToRanks, colorsAfterClue, rankBit, touches } from './game.js';

const key = (color, rank) => color * 10 + rank;

// 見えている札の数（color*10+rank → 枚数）。hidden の席の手札は数えない
function visibleCounts(game, hiddenSeats) {
    const counts = new Map();
    const add = card => counts.set(key(card.color, card.rank), (counts.get(key(card.color, card.rank)) ?? 0) + 1);
    for (const order of game.discards) add(game.cards[order]);
    game.fireworks.forEach((top, color) => {
        for (let rank = 1; rank <= top; rank++) add({ color, rank });
    });
    for (const player of game.players) {
        if (hiddenSeats.includes(player.seat)) continue;
        for (const order of game.hands[player.seat]) add(game.cards[order]);
    }
    return counts;
}

// 札の候補（ヒントで分かったことと、残りの枚数から）
function possibilities(colors, ranks, counts) {
    const list = [];
    for (const color of bitsToColors(colors)) {
        for (const rank of bitsToRanks(ranks)) {
            if ((counts.get(key(color, rank)) ?? 0) < COPIES[rank]) list.push({ color, rank });
        }
    }
    return list;
}

const isPlayable = (fireworks, { color, rank }) => fireworks[color] === rank - 1;
const isDead = (fireworks, { color, rank }) => rank <= fireworks[color];

// 一番左のまだヒントのない札（捨て札候補）
export const chopOf = (game, seat) => game.hands[seat].find(order => !game.knowledge[order].clued) ?? null;

// ヒントの焦点：新しく指された一番左の札（なければ、指された一番左の札）
const focusOf = entry => entry.newly[0] ?? entry.touched[0];

// その札が受け取った合図。{ type: 'play', set } / { type: 'save' } / null
function signalOf(game, seat, order, poss) {
    for (let i = game.clueLog.length - 1; i >= 0; i--) {
        const entry = game.clueLog[i];
        if (entry.target !== seat || focusOf(entry) !== order) continue;
        if (entry.kind === 'rank' && entry.value === 5) return { type: 'save' };
        const set = poss.filter(id => isPlayable(entry.fireworks, id));
        return set.length ? { type: 'play', set } : { type: 'save' };
    }
    return null;
}

// 読み方と選び方の調整値（scripts/cpu-match.mjs の平均点を見て決めた）
export const W = { stallAt: 7, endClueDeck: 6, risk: 0.75, lastRisk: 0.35, careful: 0.5 };

// ヒントで指した札は「指した時点でまだ要る札で、ほかに指されている札と同じではない」とみなして、候補をしぼる
// 指したあとに打ち終えた札かもしれないので、次のミスで終わるときは、今の花火ではなく指した時点の花火で比べる
function usefulOnly(game, seat, order, raw, rawAll, hidden) {
    if (!game.knowledge[order].clued) return raw;
    const taken = new Set();
    for (const player of game.players) {
        if (hidden.includes(player.seat)) continue;
        for (const other of game.hands[player.seat]) {
            if (game.knowledge[other].clued) taken.add(key(game.cards[other].color, game.cards[other].rank));
        }
    }
    game.hands[seat].forEach((other, i) => {
        if (other !== order && game.knowledge[other].clued && rawAll[i].length === 1) taken.add(key(rawAll[i][0].color, rawAll[i][0].rank));
    });
    const then = (game.mistakes >= 2 && game.clueLog.find(e => e.target === seat && e.newly.includes(order))?.fireworks) || game.fireworks;
    const list = raw.filter(id => !isDead(then, id) && !taken.has(key(id.color, id.rank)));
    return list.length ? list : raw;
}

// 手札について、その持ち主から分かること。hidden は、数に入れない手札の席
export function ownCardInfo(game, seat, hidden = [seat]) {
    const counts = visibleCounts(game, hidden);
    const rawAll = game.hands[seat].map(order => {
        const k = game.knowledge[order];
        return possibilities(k.colors, k.ranks, counts);
    });
    return game.hands[seat].map((order, index) => {
        const k = game.knowledge[order];
        const raw = rawAll[index];
        const poss = usefulOnly(game, seat, order, raw, rawAll, hidden);
        const signal = signalOf(game, seat, order, poss);
        const playable = poss.length > 0 && poss.every(id => isPlayable(game.fireworks, id));
        const dead = raw.length > 0 && raw.every(id => isDead(game.fireworks, id));
        let play = playable;
        if (!play && signal?.type === 'play') {
            const live = signal.set.filter(id => !isDead(game.fireworks, id) && poss.some(p => p.color === id.color && p.rank === id.rank));
            play = live.length > 0 && live.every(id => isPlayable(game.fireworks, id));
        }
        const signalDead = signal?.type === 'play' && signal.set.every(id => isDead(game.fireworks, id));
        // 出せる見込み（残りの枚数で重みを付ける）
        let total = 0;
        let good = 0;
        for (const id of poss) {
            const left = COPIES[id.rank] - (counts.get(key(id.color, id.rank)) ?? 0);
            total += left;
            if (isPlayable(game.fireworks, id)) good += left;
        }
        return { order, clued: k.clued, poss, signal, play: play && !dead && !signalDead, dead: dead || signalDead, odds: total ? good / total : 0 };
    });
}

// 残り1枚の大事な札か（まだ出していない、捨てると出せなくなる）
function isCritical(game, card) {
    if (isDead(game.fireworks, card)) return false;
    const discarded = game.discards.filter(o => game.cards[o].color === card.color && game.cards[o].rank === card.rank).length;
    return COPIES[card.rank] - discarded === 1;
}

// ヒントを出したあとの、手がかりだけを写した状態
function afterClue(game, giver, target, kind, value, touched, newly) {
    const knowledge = game.knowledge.slice();
    for (const order of game.hands[target]) {
        const k = knowledge[order];
        const hit = touched.includes(order);
        knowledge[order] = {
            colors: kind === 'color' ? colorsAfterClue(k.colors, value, hit) : k.colors,
            ranks: kind !== 'rank' ? k.ranks : hit ? rankBit(value) : k.ranks & ~rankBit(value),
            clued: k.clued || hit
        };
    }
    const entry = { giver, target, kind, value, touched, newly, fireworks: [...game.fireworks] };
    return {
        players: game.players, hands: game.hands, cards: game.cards, discards: game.discards, fireworks: game.fireworks, mistakes: game.mistakes,
        knowledge, clueLog: [...game.clueLog, entry]
    };
}

// giver がヒントを出したとき、target がどう読むか（giver と target の両方に見える情報だけで考える）
export function simulateClue(game, giver, target, kind, value) {
    const touched = game.hands[target].filter(order => touches(game.cards[order], kind, value));
    if (touched.length === 0) return null;
    const newly = touched.filter(order => !game.knowledge[order].clued);
    const focus = newly[0] ?? touched[0];
    const after = afterClue(game, giver, target, kind, value, touched, newly);
    const info = ownCardInfo(after, target, [giver, target]);
    const reading = info.find(c => c.order === focus).play ? 'play' : 'save';
    return { touched, newly, focus, reading, info };
}

const sameCard = (a, b) => a.color === b.color && a.rank === b.rank;

// 誰かがすでに出す予定の札か（ヒントで指された札と同じもの）。giver から見える手札だけで調べる
function alreadyClued(game, giver, card, except) {
    for (const player of game.players) {
        if (player.seat === giver) continue;
        for (const order of game.hands[player.seat]) {
            if (order === except || !game.knowledge[order].clued) continue;
            if (sameCard(game.cards[order], card)) return true;
        }
    }
    return false;
}

function clueCandidates(game, seat) {
    const list = [];
    for (const player of game.players) {
        if (player.seat === seat) continue;
        for (let c = 0; c < BASE_COLORS; c++) list.push({ target: player.seat, kind: 'color', value: c });
        for (let r = 1; r <= 5; r++) list.push({ target: player.seat, kind: 'rank', value: r });
    }
    return list;
}

const distance = (game, from, to) => (to - from + game.players.length) % game.players.length;

// ヒントを1つずつ試して、何が伝わるかを調べる。読み違えが起きるものは除く
function judgeClues(game, seat) {
    const before = new Map();
    for (const player of game.players) {
        if (player.seat !== seat) before.set(player.seat, ownCardInfo(game, player.seat, [seat, player.seat]));
    }
    const right = order => isPlayable(game.fireworks, game.cards[order]);
    const list = [];
    for (const clue of clueCandidates(game, seat)) {
        const sim = simulateClue(game, seat, clue.target, clue.kind, clue.value);
        if (!sim) continue;
        const old = before.get(clue.target);
        const was = order => old.find(c => c.order === order).play;
        if (sim.info.some(c => c.play && !right(c.order) && !was(c.order))) continue;
        if (sim.reading === 'play' && !right(sim.focus)) continue;
        const fix = old.filter(c => c.play && !right(c.order) && !sim.info.find(x => x.order === c.order).play).length;
        const plays = sim.info.filter(c => c.play && right(c.order) && !was(c.order)
            && !alreadyClued(game, seat, game.cards[c.order], c.order));
        let useless = 0;
        let useful = 0;
        sim.newly.forEach((order, i) => {
            const card = game.cards[order];
            const twice = sim.newly.slice(0, i).some(o => sameCard(game.cards[o], card));
            if (twice || isDead(game.fireworks, card) || alreadyClued(game, seat, card, order)) useless++;
            else useful++;
        });
        list.push({ clue, sim, fix, plays, useless, useful });
    }
    return list;
}

// 出せる札を教える（または読み違いを直す）ヒントの中で、いちばん良いもの
function bestPlayClue(game, seat, judged) {
    let best = null;
    let bestScore = -Infinity;
    for (const { clue, fix, plays, useless, useful } of judged) {
        if (!plays.length && !fix) continue;
        let score = fix * 15 - useless * 4 + useful;
        for (const c of plays) score += 10 - game.cards[c.order].rank * 0.3;
        score -= distance(game, seat, clue.target) * 0.2;
        if (score > bestScore) {
            bestScore = score;
            best = clue;
        }
    }
    return best;
}

// 次の人の捨て札候補が大事な札なら、取っておく合図のヒント
function saveClue(game, seat, judged) {
    const next = (seat + 1) % game.players.length;
    const chop = chopOf(game, next);
    if (chop === null) return null;
    const card = game.cards[chop];
    if (!(card.rank === 5 || isCritical(game, card))) return null;
    if (isPlayable(game.fireworks, card)) return null; // 出せるなら、出せる合図で教える
    // 次の人に出せる札があれば、今は捨てない
    const theirs = ownCardInfo(game, next, [seat, next]);
    if (theirs.some(c => c.play || (game.players[next].isCPU && c.dead))) return null;
    let best = null;
    let bestScore = -Infinity;
    for (const { clue, sim, plays, useless, useful } of judged) {
        if (clue.target !== next) continue;
        // 出せる札を教えれば、次の人はそれを出すので、捨て札候補は残る
        const kept = sim.touched.includes(chop) && (clue.kind === 'rank' && card.rank === 5 ? true : !(sim.focus === chop && sim.reading === 'play'));
        if (!kept && !plays.length) continue;
        const byRank = kept && clue.kind === 'rank' && clue.value === card.rank; // 同じなら数字で伝える
        const score = (kept ? 2 : 0) + (byRank ? 0.5 : 0) + plays.length * 5 + useful - useless * 3;
        if (score > bestScore) {
            bestScore = score;
            best = clue;
        }
    }
    return best;
}

// 急がないヒント：読み違えが起きず、まだ要る札を新しく教える
function quietClue(game, seat, judged) {
    let best = null;
    let bestScore = 0;
    for (const { clue, useful, useless } of judged) {
        const score = useful * 2 - useless * 3 - distance(game, seat, clue.target) * 0.1;
        if (score > bestScore) {
            bestScore = score;
            best = clue;
        }
    }
    return best;
}

// 捨てる札。捨て札候補がないときは、大事な札の見込みがいちばん低いもの
function discardChoice(game, seat, info) {
    const trash = info.find(c => c.dead);
    if (trash) return trash.order;
    const chop = chopOf(game, seat);
    if (chop !== null) return chop;
    const risk = c => c.poss.filter(id => isCritical(game, id)).length / Math.max(1, c.poss.length) + (c.signal?.type === 'save' ? 0.5 : 0)
        - Math.min(...c.poss.map(id => id.rank), 5) * 0.01;
    return info.reduce((a, b) => (risk(b) < risk(a) ? b : a)).order;
}

// CPU の手（操作）を決める
export function chooseCommand(game, seat = game.current) {
    const info = ownCardInfo(game, seat);
    const judged = game.clues > 0 ? judgeClues(game, seat) : [];
    const save = game.clues > 0 ? saveClue(game, seat, judged) : null;

    // 1. 次の人の大事な札が捨てられそうなら、自分の札を出すより先に止める
    if (save) return { type: 'clue', ...save };

    // 2. 出せる札を出す（分かっている札を先に、小さい数字を先に）
    const low = c => Math.min(...c.poss.map(id => id.rank));
    const sure = info.filter(c => c.play && c.poss.every(id => isPlayable(game.fireworks, id))).sort((a, b) => low(a) - low(b))[0];
    // 次のミスで終わるときは、合図だけの札は見込みが高いときに限る
    const signaled = info.find(c => c.play && (game.mistakes < 2 || c.odds >= W.careful));
    if (sure || signaled) return { type: 'play', order: (sure ?? signaled).order };

    // ミスの余裕があるときは、出せる見込みの高い札に賭ける
    const likely = info.reduce((a, b) => (b.odds > a.odds ? b : a));
    const spare = game.mistakes < 2;
    if (spare && likely.odds >= (game.deck.length === 0 ? W.lastRisk : W.risk) && !likely.dead) return { type: 'play', order: likely.order };

    // 3. 出せる札を教える
    const play = game.clues > 0 ? bestPlayClue(game, seat, judged) : null;
    if (play) return { type: 'clue', ...play };

    // 4. ヒントに余裕があるとき・山札が少ないときは、捨てずに知らせる
    if (game.clues > 0 && (game.clues >= W.stallAt || game.deck.length <= W.endClueDeck)) {
        const quiet = quietClue(game, seat, judged);
        if (quiet) return { type: 'clue', ...quiet };
    }

    // 5. 捨てる
    if (game.clues < MAX_CLUES) return { type: 'discard', order: discardChoice(game, seat, info) };

    // 6. ヒントが8つ：読み違えの起きないヒント
    const clue = quietClue(game, seat, judged) ?? judged[0]?.clue;
    if (clue) return { type: 'clue', ...clue };
    return { type: 'play', order: likely.order };
}

export const isCpuTurn = game => game.phase !== 'end' && game.players[game.current].isCPU;

// CPU の番なら1手進める。進めたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    if (game.applyCommand(seat, chooseCommand(game, seat))) return true;
    // 想定していない形で断られたら、いちばん単純な答えで必ず進める
    const first = game.hands[seat][0];
    return game.applyCommand(seat, game.clues < MAX_CLUES ? { type: 'discard', order: first } : { type: 'play', order: first });
}

// ヒント：人の番に、CPU が選ぶ手を返す。CPU と同じく、自分の札はヒントで分かったことだけで考える（のぞかない）
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.phase === 'end' || game.current !== seat) return null;
    return chooseCommand(game, seat);
}

