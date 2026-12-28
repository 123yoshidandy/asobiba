/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 手早い決め方（quickMove）：出せる場所ごとに、その先（同じスートの外側）に自分の札が何枚あるかを数える
 *   - 先に自分の札が多い場所・遠い札がある場所ほど、早く開ける
 *   - 先にほかの人の札しかない場所は、後に回す（出すと、ほかの人を助けるだけ）
 *   - 端の札（先に何もない）は、いつ出しても損がない
 *   - ジョーカーは、残ると上がれないので、手札が少なくなったら急いで手放す
 * - easy（やさしい）は、始めたばかりの人のように、自分の札が先に続かない所から出して、ほかの人の道を開けてしまう。2割はでたらめ
 * - normal（ふつう）は、手早い決め方に揺れと、ときどきの誤りを混ぜる。出せる札があればパスしない
 * - strong（つよい）は、先を読む（ヒントにも使う）：見えていない札を、ほかの人に仮に配り直し、
 *   できる手（出す・ジョーカー・パス）ごとに、手早い決め方で最後まで打ってみて、順位の見込みがいちばんよい手を選ぶ
 *   パスで止めるかどうかも、この見込みで決まる
 */

import Game, { DECK, JOKER, frontier, beyond } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { poor: 0.2 },      // 値打ちのいちばん低い手を選ぶ。値は、でたらめに選ぶ割合
    normal: { noise: 3, blunder: 0.12 },
    strong: { deals: 24 },    // 仮に配り直す回数（手ごとに、この回数だけ最後まで打つ）
    random: { random: true }  // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(seed, moves, seat) {
    let h = (seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ moves, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    return decide(view, cpuRandom(game.options.seed, game.commands.length, seat), profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    const legal = game.legalFor(seat);
    if (legal.cards.length > 0) return game.applyCommand(seat, { type: 'play', card: legal.cards[0] });
    if (legal.joker.length > 0) return game.applyCommand(seat, { type: 'joker', as: legal.joker[0] });
    return game.applyCommand(seat, { type: 'pass' });
}

// ---- 手早い決め方 ----

// ジョーカーを急いで手放す手札の枚数
const JOKER_HURRY = 3;
const PASS = { type: 'pass' };

// slot を埋めたときの値打ち（大きいほど出したい）。先に続く場所のうち、自分の札とほかの人の札を数える
export function slotValue(table, hand, tunnel, slot) {
    const placed = table instanceof Set ? table : new Set(table);
    const suit = slot[1];
    let mine = 0;
    let far = 0;
    let others = 0;
    let gift = false; // すぐ次の場所が、ほかの人の札か
    for (const dir of [-1, 1]) {
        if (frontier(placed, suit, dir, tunnel) !== slot) continue;
        const list = beyond(placed, slot, dir, tunnel);
        list.forEach((card, i) => {
            if (hand.includes(card)) {
                mine++;
                far = Math.max(far, i + 1);
            } else {
                others++;
            }
        });
        if (list.length > 0 && !hand.includes(list[0])) gift = true;
    }
    if (mine + others === 0) return 1;      // 端の札
    return 3 * mine + 0.5 * far - (gift ? 2 + 0.4 * others : 0);
}

// できる手の一覧（出す札と、ジョーカーを出す場所）
const movesOf = (legal) => [
    ...legal.cards.map(card => ({ command: { type: 'play', card }, slot: card, joker: false })),
    ...legal.joker.map(as => ({ command: { type: 'joker', as }, slot: as, joker: true }))
];

// 値打ちのいちばん高い手。出せる札がなければジョーカー、それもなければパス
// noise：値打ちに足す揺れの幅
function quickMove(table, hand, tunnel, legal, random, noise) {
    const moves = movesOf(legal);
    if (moves.length === 0) return PASS;
    const placed = new Set(table);
    // ジョーカーは、出せる札がなくなるか、手札が少なくなるまで取っておく
    const keep = legal.cards.length > 0 && hand.length > JOKER_HURRY;
    let best = null;
    let bestValue = -Infinity;
    for (const move of moves) {
        if (move.joker && keep) continue;
        const value = slotValue(placed, hand, tunnel, move.slot) + (move.joker ? 6 : 0) + (noise ? (random() * 2 - 1) * noise : 0);
        if (value > bestValue) {
            best = move;
            bestValue = value;
        }
    }
    return best.command;
}

// ---- 先を読む ----

// ビューから、ほかの人の手札を仮に配った Game を作る（ルールのコードをそのまま使う。イベントとログは作らない）
function imagine(view, hands) {
    const game = Object.create(Game.prototype);
    Object.assign(game, {
        options: { joker: view.rules.joker, tunnel: view.rules.tunnel, passes: view.rules.maxPasses },
        players: view.players.map(p => ({ id: p.id, name: '', isCPU: true, hand: [...hands[p.id]], passes: p.passes, status: p.status, rank: p.rank })),
        phase: 'play',
        table: [...view.table],
        turn: view.turn,
        finished: view.players.filter(p => p.status === 'done').length,
        dropped: view.players.filter(p => p.status === 'out').length,
        winners: [], result: null, commands: [], logs: [], logDropped: 0, events: [], eventSeq: 0, lastError: null,
        emit() {}, log() {}
    });
    return game;
}

// 見えていない札を、ほかの人の枚数に合わせて配る。ジョーカーは、持ち主が分かっていればその人に
function dealUnseen(view, random) {
    const seen = new Set([...view.table, ...view.hand]);
    const unseen = shuffle(DECK.filter(card => !seen.has(card)), random);
    const others = view.players.filter(p => p.id !== view.you && p.count > 0);
    const total = others.reduce((sum, p) => sum + p.count, 0);
    const hands = view.players.map(() => []);
    hands[view.you] = [...view.hand];
    // 枚数が1枚多ければ、だれかがジョーカーを持っている
    if (total === unseen.length + 1) {
        const known = others.find(p => p.id === view.jokerAt);
        const holder = known ?? others[Math.floor(random() * others.length)];
        hands[holder.id].push(JOKER);
    }
    for (const p of others) {
        while (hands[p.id].length < p.count && unseen.length > 0) hands[p.id].push(unseen.pop());
    }
    return hands;
}

// 最後まで手早い決め方で打ち、seat の順位を返す
function playOut(game, seat, random) {
    for (let i = 0; i < 400 && game.phase === 'play'; i++) {
        const turn = game.turn;
        const legal = game.legalFor(turn);
        const command = quickMove(game.table, game.players[turn].hand, game.options.tunnel, legal, random, 2);
        if (!game.applyCommand(turn, command)) break;
    }
    return game.players[seat].rank ?? game.players.length;
}

// できる手ごとに、仮に配り直して最後まで打ち、順位の見込みがいちばんよい手を返す
function lookAhead(view, random, deals) {
    const candidates = movesOf(view.legal).map(m => m.command);
    if (view.legal.pass) candidates.push(PASS);
    if (candidates.length <= 1) return candidates[0] ?? PASS;
    const count = view.players.length;
    const totals = candidates.map(() => 0);
    for (let d = 0; d < deals; d++) {
        const hands = dealUnseen(view, random);
        const seed = Math.floor(random() * 2 ** 32);
        candidates.forEach((command, i) => {
            const game = imagine(view, hands);
            if (!game.applyCommand(view.you, command)) {
                totals[i] -= 1;
                return;
            }
            const rank = playOut(game, view.you, createRandom(seed)); // どの手も、同じ配り方・同じ乱数で比べる
            totals[i] += (count - rank) / (count - 1) + (rank === 1 ? 0.3 : 0);
        });
    }
    let best = 0;
    totals.forEach((total, i) => { if (total > totals[best]) best = i; });
    return candidates[best];
}

// へたな手：値打ちがいちばん低い手（出せば、ほかの人を助ける手）
function poorMove(table, hand, tunnel, moves, random) {
    const placed = new Set(table);
    let best = null;
    let bestValue = Infinity;
    for (const move of moves) {
        const value = slotValue(placed, hand, tunnel, move.slot) + random() * 0.5;
        if (value < bestValue) {
            best = move;
            bestValue = value;
        }
    }
    return best.command;
}

// ビューから手を決める（その席から見える情報だけ）
export function decide(view, random, profile = PROFILES.normal) {
    const { legal, hand } = view;
    const moves = movesOf(legal);
    if (moves.length === 0) return PASS;
    if (profile.poor) {
        if (random() < profile.poor) return moves[Math.floor(random() * moves.length)].command;
        return poorMove(view.table, hand, view.rules.tunnel, moves, random);
    }
    if (profile.random) {
        // でたらめ：出せるのに、ときどきパスもする
        if (legal.pass && random() < 0.2) return PASS;
        return moves[Math.floor(random() * moves.length)].command;
    }
    if (profile.deals) return lookAhead(view, random, profile.deals);
    if (random() < profile.blunder) return moves[Math.floor(random() * moves.length)].command;
    return quickMove(view.table, hand, view.rules.tunnel, legal, random, profile.noise);
}

// ヒント：人が操作する番に、CPU（つよい）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない。CPU の強さの設定には左右されない
export function suggestFromView(view) {
    if (!view || view.phase !== 'play' || view.you === null || view.turn !== view.you) return null;
    return decide(view, cpuRandom(view.table.length * 131 + view.hand.length, view.moves ?? 0, view.you), PROFILES.strong);
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return suggestFromView(createGameView(game, seat, { since: game.logTotal, events: false }));
}
