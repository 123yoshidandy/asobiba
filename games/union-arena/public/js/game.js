// ルールの本体。状態は JSON にできる値だけで持ち、乱数は seed 付き。
// カードの定義はここに持たず、createGame に { カード番号: 定義 } の表を渡す。
//
// 定義の形：
//   { type: 'character'|'field'|'event', name, work, color, need, ap, energy, bp,
//     traits: [], keywords: { impact, impactPlus, impactNull, damage, sniper, attacks, blocks, step },
//     raid: { name } または { trait }, trigger: 'get'|'draw'|'active'|'raid'|'special'|'final'|'colorGreen',
//     onPlay: [手順], onLeave: [手順], effect: [手順], main: { rest, once, steps: [手順] },
//     aura: [{ when, energy | bp | keywords }]（常時の効果。状態には書かず、その場で計算する）, enterActive }
//   手順と when の書き方は cards/README.md
import { nextRandom } from './random.js';

export const LINE_SIZE = 4;
export const LIFE = 7;
export const HAND_LIMIT = 8;
export const DECK_SIZE = 50;
// 対局の版。新しい対局は options.rules に入れる（版のない記録は 1 のまま再現する）
export const RULES_VERSION = 2;
const LIMITED_TRIGGERS = ['special', 'color', 'final'];

export const triggerKind = (trigger) => (trigger?.startsWith('color') ? 'color' : trigger);

export function deckProblems(cards, ids) {
    const problems = [];
    if (ids.length !== DECK_SIZE) problems.push(`枚数が${DECK_SIZE}枚でない`);
    if (ids.some((id) => !cards[id])) return [...problems, '知らないカードがある'];
    if (new Set(ids.map((id) => cards[id].work)).size > 1) problems.push('作品が混ざっている');
    const count = (list) => list.reduce((map, key) => map.set(key, (map.get(key) ?? 0) + 1), new Map());
    for (const [id, n] of count(ids)) if (n > 4) problems.push(`${id} が5枚以上ある`);
    const kinds = count(ids.map((id) => triggerKind(cards[id].trigger)));
    for (const kind of LIMITED_TRIGGERS) if (kinds.get(kind) > 4) problems.push(`${kind} のトリガーが5枚以上ある`);
    return problems;
}

export const apFor = (seat, first, turnNo) => (seat === first ? Math.min(turnNo, 3) : [2, 2, 3][Math.min(turnNo, 3) - 1]);

const fail = (message) => { throw new Error(message); };
const need = (condition, message) => condition || fail(message);
const other = (seat) => 1 - seat;

// sfc32。4語の状態をその場で進める
function wide(words) {
    const [a, b, c, d] = words;
    const t = (a + b + d) >>> 0;
    words[0] = (b ^ (b >>> 9)) >>> 0;
    words[1] = (c + (c << 3)) >>> 0;
    words[2] = (((c << 21) | (c >>> 11)) + t) >>> 0;
    words[3] = (d + 1) >>> 0;
    return t / 4294967296;
}

function random(state) {
    if (Array.isArray(state.rng)) return wide(state.rng);
    const { value, state: next } = nextRandom(state.rng);
    state.rng = next;
    return value;
}

// 伏せて置くライフ。版2からは、番号が中身と結び付かないように付け直す（置いた順は、列の並びで元から見えている）
const conceal = (state, cards) => (state.rules >= 2 ? cards.map((card) => ({ uid: state.nextUid++, id: card.id })) : cards);

// salt（3語）を渡すと、seed と合わせた4語の乱数で配る（オンライン用。配り方を推し量りにくくする）
export function createGame({ seed, cards, decks, first = 0, rules = 1, salt = null }) {
    const state = {
        seed: seed >>> 0, rng: seed >>> 0, cards, first, turn: first, turnCount: 0,
        phase: 'mulligan', players: [], pending: null, queue: [], attack: null, winner: null,
        nextUid: 1, nextChoice: 1, log: []
    };
    if (rules >= 2) state.rules = rules;
    if (salt) {
        state.rng = [state.seed, ...salt.map((word) => word >>> 0)];
        for (let i = 0; i < 12; i++) wide(state.rng);
    }
    for (const [seat, ids] of decks.entries()) {
        need(deckProblems(cards, ids).length === 0, deckProblems(cards, ids).join('、'));
        const deck = ids.map((id) => ({ uid: state.nextUid++, id }));
        for (let i = deck.length - 1; i > 0; i--) {
            const j = Math.floor(random(state) * (i + 1));
            [deck[i], deck[j]] = [deck[j], deck[i]];
        }
        state.players[seat] = {
            deck, hand: deck.splice(0, 7), life: [], front: [], energy: [], removed: [], outside: [],
            ap: 0, apRested: 0, turns: 0, mulligan: null
        };
    }
    ask(state, first, 'mulligan', {});
    return state;
}

// 選択待ち。id で二重の回答を防ぐ
function ask(state, seat, kind, data) {
    state.pending = { id: state.nextChoice++, player: seat, kind, ...data };
}

const def = (state, card) => state.cards[card.id];
const onField = (player) => [...player.front, ...player.energy];
const findOnField = (player, uid) => onField(player).find((card) => card.uid === uid);
const isCharacter = (state, card) => def(state, card).type === 'character';
const charactersOf = (state, seat) => onField(state.players[seat]).filter((card) => isCharacter(state, card));
const seatOf = (state, card) => state.players.findIndex((player) => findOnField(player, card.uid));

// 発生エナジーの色を問わない合計と、残りの AP（画面と CPU でも使う）
export const totalEnergy = (state, seat) => Object.values(energyOf(state, seat)).reduce((sum, n) => sum + n, 0);
export const freeAp = (player) => player.ap - player.apRested;

// 常時の効果の条件。bpAtLeast はキーワード、energyAtLeast は BP の計算だけで使う（計算が循環しない）
function holds(state, seat, when, card) {
    if (!when) return true;
    if (when.ally && !charactersOf(state, seat).some((each) => def(state, each).name === when.ally)) return false;
    if (when.self === 'active' && card?.rested) return false;
    if (when.energyAtLeast && totalEnergy(state, seat) < when.energyAtLeast) return false;
    return !when.bpAtLeast || bpOf(state, card) >= when.bpAtLeast;
}
const auraOf = (state, card, key) => {
    const auras = (def(state, card).aura ?? []).filter((each) => each[key] !== undefined);
    return auras.length ? auras.filter((each) => holds(state, seatOf(state, card), each.when, card)).map((each) => each[key]) : [];
};

// 今の BP（このターンの増減と、常時の効果を含む）
export const bpOf = (state, card) => (def(state, card).bp ?? 0) + (card.boost ?? 0) + auraOf(state, card, 'bp').reduce((sum, n) => sum + n, 0);

// 今のキーワード（もともとの分・このターンに得た分・常時の効果）
export function keywordsOf(state, card) {
    const total = { ...def(state, card).keywords };
    for (const extra of [card.gained ?? {}, ...auraOf(state, card, 'keywords')]) {
        for (const [key, value] of Object.entries(extra)) total[key] = key === 'impactPlus' ? (total[key] ?? 0) + value : value === true ? true : Math.max(total[key] ?? 0, value);
    }
    return total;
}

// 色ごとの発生エナジー。レストでも数える
export function energyOf(state, seat) {
    const total = {};
    for (const card of state.players[seat].energy) {
        const { color, energy = 0 } = def(state, card);
        total[color] = (total[color] ?? 0) + energy + (card.energyPlus ?? 0) + auraOf(state, card, 'energy').reduce((sum, n) => sum + n, 0);
    }
    return total;
}
const enoughEnergy = (state, seat, card) => (energyOf(state, seat)[def(state, card).color] ?? 0) >= (def(state, card).need ?? 0);

function payAp(state, seat, n) {
    const player = state.players[seat];
    need(freeAp(player) >= n, 'AP が足りない');
    player.apRested += n;
}

// 場を離れる。重ねた下のカードも一緒に場外（または指定の置き場）へ
function leave(state, seat, uid, to = 'outside') {
    const player = state.players[seat];
    for (const line of [player.front, player.energy]) {
        const index = line.findIndex((card) => card.uid === uid);
        if (index < 0) continue;
        const [card] = line.splice(index, 1);
        for (const each of [card, ...card.under]) player[to].push({ uid: each.uid, id: each.id });
        return card;
    }
    return fail('場にないカード');
}

// 退場。退場時の効果は、リムーブ（leave を直接呼ぶ）では出ない
function retire(state, seat, uid) {
    const card = leave(state, seat, uid);
    state.queue.unshift(...stepsOf(def(state, card).onLeave, seat, card));
}

// 手順の列に、使う席と、もとの札の番号を付ける
const stepsOf = (steps, seat, card) => (steps ?? []).map((step) => ({ ...step, seat, src: card.uid }));

function draw(state, seat, n = 1) {
    const player = state.players[seat];
    player.hand.push(...player.deck.splice(0, n));
}

function startTurn(state, seat) {
    state.turn = seat;
    state.turnCount++;
    state.phase = 'start';
    const player = state.players[seat];
    player.turns++;
    for (const card of onField(player)) Object.assign(card, { rested: false, used: false, attacked: 0, blocked: 0 });
    player.ap = apFor(seat, state.first, player.turns);
    player.apRested = 0;
    player.extraDrawn = false;
    if (seat === state.first && player.turns === 1) return;
    if (player.deck.length === 0) state.winner = other(seat);
    else draw(state, seat);
}

function endTurn(state) {
    const player = state.players[state.turn];
    for (const card of onField(player)) card.rested = false;
    for (const each of state.players) for (const card of onField(each)) {
        card.boost = 0;
        for (const key of ['energyPlus', 'gained', 'fading']) delete card[key];
    }
    if (player.hand.length > HAND_LIMIT) {
        state.phase = 'end';
        ask(state, state.turn, 'discard', { count: player.hand.length - HAND_LIMIT });
        return;
    }
    startTurn(state, other(state.turn));
}

const newCard = (card, extra) => ({ uid: card.uid, id: card.id, rested: true, boost: 0, used: false, attacked: 0, blocked: 0, under: [], ...extra });

// 手札から使う。action = { uid, zone, replace, raidOn, toFront }
function play(state, seat, action) {
    const player = state.players[seat];
    const index = player.hand.findIndex((card) => card.uid === action.uid);
    need(index >= 0, '手札にないカード');
    const card = player.hand[index];
    const info = def(state, card);
    need(enoughEnergy(state, seat, card), '必要エナジーが足りない');
    if (info.type === 'event') {
        payAp(state, seat, info.ap ?? 1);
        player.hand.splice(index, 1);
        player.outside.push(card);
        state.queue.push(...stepsOf(info.effect, seat, card));
        return;
    }
    if (action.raidOn !== undefined) {
        raid(state, seat, card, action);
        payAp(state, seat, info.ap ?? 1);
        player.hand.splice(player.hand.findIndex((each) => each.uid === card.uid), 1);
        return;
    }
    const zone = action.zone;
    need(zone === 'front' || zone === 'energy', '置き場の指定がない');
    need(info.type === 'character' || zone === 'energy', 'フィールドはエナジーラインだけ');
    const full = player[zone].length >= LINE_SIZE;
    need(full === (action.replace !== undefined), full ? '埋まっているので、どれかをリムーブする' : '空きがある');
    payAp(state, seat, info.ap ?? 1);
    if (full) {
        need(player[zone].some((each) => each.uid === action.replace), 'その列にないカード');
        // 必要エナジーは上で、リムーブする1枚を含めて数えてある
        leave(state, seat, action.replace, 'removed');
    }
    player.hand.splice(index, 1);
    player[zone].push(newCard(card, { rested: !info.enterActive }));
    state.queue.push(...stepsOf(info.onPlay, seat, card));
}

export function canRaid(state, card, target) {
    const rule = def(state, card).raid;
    if (!rule || target.under.length > 0) return false;
    const info = def(state, target);
    return rule.name ? info.name === rule.name : (info.traits ?? []).includes(rule.trait);
}

// レイド。重ねた2枚で1枚。必ずアクティブになり、フロントへ移ってもよい
function raid(state, seat, card, action) {
    const player = state.players[seat];
    const target = findOnField(player, action.raidOn);
    need(target && canRaid(state, card, target), 'レイドできない');
    const line = player.front.includes(target) ? player.front : player.energy;
    const move = action.toFront && line === player.energy;
    need(!move || player.front.length < LINE_SIZE, 'フロントが埋まっている');
    const stacked = newCard(card, { rested: false, under: [{ uid: target.uid, id: target.id }] });
    line.splice(line.indexOf(target), 1, stacked);
    if (move) player.front.push(...player.energy.splice(player.energy.indexOf(stacked), 1));
    state.queue.push(...stepsOf(def(state, card).onPlay, seat, card));
}

// 起動メインを使えるか（ターン1回のものは1回だけ、レストにして払うものはアクティブのときだけ）
function canActivate(state, card) {
    const { main } = def(state, card);
    return Boolean(main) && !(main.once && card.used) && !(main.rest && card.rested);
}

// 移動フェイズ。同時に好きな数。フロントからエナジーへ戻せるのはステップだけ
function move(state, seat, uids = []) {
    const player = state.players[seat];
    const forward = player.energy.filter((card) => uids.includes(card.uid));
    const back = player.front.filter((card) => uids.includes(card.uid));
    need(forward.length + back.length === uids.length, '場にないカード');
    need(forward.every((card) => def(state, card).type === 'character'), 'フィールドは移せない');
    need(back.every((card) => def(state, card).keywords?.step), 'ステップがないと戻せない');
    const front = [...player.front.filter((card) => !back.includes(card)), ...forward];
    const energy = [...player.energy.filter((card) => !forward.includes(card)), ...back];
    need(front.length <= LINE_SIZE && energy.length <= LINE_SIZE, '列からあふれる');
    Object.assign(player, { front, energy });
}

function attack(state, seat, { uid, target }) {
    const card = state.players[seat].front.find((each) => each.uid === uid);
    need(card && !card.rested, '攻撃できないキャラ');
    const keywords = keywordsOf(state, card);
    card.rested = true;
    card.attacked++;
    state.attack = { uid };
    if (target !== undefined) {
        need(keywords.sniper, '狙い撃ちを持っていない');
        need(state.players[other(seat)].front.some((each) => each.uid === target), '相手のフロントにいない');
        battle(state, seat, uid, target);
        return;
    }
    ask(state, other(seat), 'block', {});
}

// ブロックできるキャラ。「BP いくつ以下にはブロックされない」アタックなら、その分を除く
export function blockers(state, seat) {
    const attacker = state.attack && state.players[other(seat)].front.find((card) => card.uid === state.attack.uid);
    const limit = attacker?.gained?.unblockableBelow ?? -1;
    return state.players[seat].front.filter((card) => !card.rested && bpOf(state, card) > limit);
}

function battle(state, seat, uid, blockerUid) {
    const foe = other(seat);
    const attacker = state.players[seat].front.find((card) => card.uid === uid);
    const blocker = state.players[foe].front.find((card) => card.uid === blockerUid);
    if (bpOf(state, attacker) < bpOf(state, blocker)) return;
    const mine = keywordsOf(state, attacker);
    const theirs = keywordsOf(state, blocker);
    const impact = theirs.impactNull ? 0 : (mine.impact ?? 0) + (mine.impactPlus ?? 0);
    // 敗者の退場、退場時の効果、インパクトの順
    if (impact > 0) state.queue.push({ op: 'damage', seat, n: impact });
    retire(state, foe, blockerUid);
}

// アタックの後始末。2回アタックは、1回目のあとにアクティブに戻る
function finishAttack(state) {
    const card = state.players[state.turn].front.find((each) => each.uid === state.attack.uid);
    if (card && card.attacked < (def(state, card).keywords?.attacks ?? 1)) card.rested = false;
    state.attack = null;
}

function takeLife(state, seat, picks) {
    const foe = state.players[other(seat)];
    const revealed = foe.life.filter((card) => picks.includes(card.uid));
    foe.life = foe.life.filter((card) => !picks.includes(card.uid));
    state.queue.unshift(...revealed.map((card) => ({ op: 'trigger', seat: other(seat), card })), { op: 'judge', seat });
}

const maxBpOf = (state, list) => Math.max(-1, ...list.map((card) => bpOf(state, card)));

// 手順の BP の上限。allyMax は自分の場のキャラの最大、otherAllyMax は自分自身を除いた最大
function limitOf(state, seat, step) {
    if (step.maxBp === 'allyMax') return maxBpOf(state, charactersOf(state, seat));
    if (step.maxBp === 'otherAllyMax') return maxBpOf(state, charactersOf(state, seat).filter((card) => card.uid !== step.src));
    return step.maxBp ?? Infinity;
}

const askTarget = (state, seat, step, cards) => {
    if (cards.length) ask(state, seat, 'target', { options: cards.map((card) => card.uid), step, optional: Boolean(step.upTo) });
};

function strengthen(card, step) {
    card.boost += step.bp ?? 0;
    const gained = { ...card.gained, ...step.keywords };
    if (step.impactPlus) gained.impactPlus = (gained.impactPlus ?? 0) + step.impactPlus;
    if (step.unblockableBelow) gained.unblockableBelow = Math.max(gained.unblockableBelow ?? 0, step.unblockableBelow);
    if (Object.keys(gained).length) card.gained = gained;
}

const takes = (state, card, { type, trait, color }) => {
    const info = def(state, card);
    return (!type || info.type === type) && (!trait || (info.traits ?? []).includes(trait)) && (!color || info.color === color);
};

// 効果の手順。選ぶものがなければ、何もせずに次へ進む
const EFFECTS = {
    draw: (state, seat, step) => draw(state, seat, step.n ?? 1),
    boost(state, seat, step) {
        if (step.same) {
            const card = state.lastTarget && state.players.map((player) => findOnField(player, state.lastTarget)).find(Boolean);
            if (card) strengthen(card, step);
            return;
        }
        state.lastTarget = null;
        const owner = step.side === 'foe' ? other(seat) : seat;
        const player = state.players[owner];
        const list = (step.area === 'front' ? player.front : onField(player)).filter((card) => isCharacter(state, card));
        askTarget(state, seat, step, list.filter((card) => !(step.other && card.uid === step.src) && bpOf(state, card) >= (step.minBp ?? -Infinity)));
    },
    boostAll(state, seat, step) {
        for (const card of charactersOf(state, seat)) if (takes(state, card, { trait: step.trait })) strengthen(card, step);
    },
    gain(state, seat, step) {
        const card = findOnField(state.players[seat], step.src);
        if (card) strengthen(card, step);
    },
    retire(state, seat, step) {
        const limit = limitOf(state, seat, step);
        askTarget(state, seat, step, state.players[other(seat)].front.filter((card) => bpOf(state, card) <= limit));
    },
    bounce(state, seat, step) {
        const op = step.orRetireIf && holds(state, seat, step.orRetireIf) ? 'retire' : 'bounce';
        const limit = limitOf(state, seat, step);
        askTarget(state, seat, { ...step, op }, state.players[other(seat)].front.filter((card) => bpOf(state, card) <= limit));
    },
    returnAlly(state, seat, step) {
        const list = charactersOf(state, seat).filter((card) => card.uid !== step.src && (def(state, card).need ?? 0) <= step.maxNeed);
        if (list.length) askTarget(state, seat, step, list);
        else if (step.elseSelf && findOnField(state.players[seat], step.src)) leave(state, seat, step.src, 'hand');
    },
    readyAp(state, seat, step) {
        const player = state.players[seat];
        player.apRested = Math.max(0, player.apRested - step.n);
    },
    // 見ている札は、選び終わるまで山札の上に置いたままにする
    look(state, seat, step) {
        const cards = state.players[seat].deck.slice(0, step.n).map((card) => ({ ...card }));
        const options = cards.filter((card) => takes(state, card, step.take)).map((card) => card.uid);
        if (cards.length) ask(state, seat, 'look', { cards, options, count: Math.min(step.take.upTo, options.length), step });
    },
    peek(state, seat, step) {
        const cards = state.players[seat].deck.slice(0, 1).map((card) => ({ ...card }));
        if (cards.length) ask(state, seat, 'peek', { cards, step });
    },
    recover: (state, seat, step) => askTarget(state, seat, step, state.players[seat].outside.filter((card) => takes(state, card, step))),
    selfEnergy(state, seat, step) {
        const card = findOnField(state.players[seat], step.src);
        if (card) card.energyPlus = (card.energyPlus ?? 0) + step.n;
    },
    retireSelfAtMainEnd(state, seat, step) {
        const card = findOnField(state.players[seat], step.src);
        if (card) card.fading = true;
    },
    drop(state, seat, step) {
        const { hand } = state.players[seat];
        if (hand.length) ask(state, seat, 'drop', { count: Math.min(step.n, hand.length) });
    }
};

function applyTarget(state, seat, step, uid) {
    if (step.op === 'retire') retire(state, other(seat), uid);
    else if (step.op === 'bounce') leave(state, other(seat), uid, 'hand');
    else if (step.op === 'returnAlly') leave(state, seat, uid, 'hand');
    else if (step.op === 'recover') {
        const player = state.players[seat];
        player.hand.push(...player.outside.splice(player.outside.findIndex((card) => card.uid === uid), 1));
    } else {
        strengthen(findOnField(state.players[step.side === 'foe' ? other(seat) : seat], uid), step);
        state.lastTarget = uid;
    }
}

function takeLooked(state, seat, { cards, step }, picks) {
    const player = state.players[seat];
    const looked = player.deck.splice(0, cards.length);
    const taken = looked.filter((card) => picks.includes(card.uid));
    player.hand.push(...taken);
    player.deck.push(...looked.filter((card) => !picks.includes(card.uid)));
    const next = [];
    if (step.drawIfName && taken.some((card) => def(state, card).name === step.drawIfName)) next.push({ op: 'draw', n: 1, seat });
    if (step.discardIfTaken && taken.length) next.push({ op: 'drop', n: step.discardIfTaken, seat });
    state.queue.unshift(...next);
}

// 手順の列を、選択待ちか終わりまで進める
function run(state) {
    while (!state.pending && state.winner === null && state.queue.length > 0) {
        const step = state.queue.shift();
        const { seat } = step;
        const player = state.players[seat];
        if (step.if && !holds(state, seat, step.if)) continue;
        if (EFFECTS[step.op]) EFFECTS[step.op](state, seat, step);
        else if (step.op === 'damage') {
            const life = state.players[other(seat)].life;
            const count = Math.min(step.n, life.length);
            if (count > 0) ask(state, seat, 'life', { count, options: life.map((card) => card.uid) });
        } else if (step.op === 'trigger') {
            if (step.card && def(state, step.card).trigger) ask(state, seat, 'trigger', { card: step.card });
            else player.outside.push(step.card);
        } else if (step.op === 'judge') {
            // すべてのトリガーのあとで敗北を見る
            if (state.players[other(seat)].life.length === 0) state.winner = seat;
        }
    }
    if (!state.pending && state.winner === null && state.attack) finishAttack(state);
}

function useTrigger(state, seat, { use, target, zone, raidOn, toFront }) {
    const { card } = state.pending;
    const player = state.players[seat];
    const info = def(state, card);
    let kept = false;
    if (use && info.trigger === 'active') {
        const chosen = findOnField(player, target);
        need(chosen && def(state, chosen).type === 'character', '自分のキャラを選ぶ');
        chosen.rested = false;
        chosen.boost += 3000;
    } else if (use && info.trigger === 'raid') {
        // 手札に加えるか、必要エナジーを満たしていれば AP なしでレイド
        if (raidOn === undefined) player.hand.push(card);
        else {
            need(enoughEnergy(state, seat, card), '必要エナジーが足りない');
            raid(state, seat, card, { raidOn, toFront });
        }
        kept = true;
    } else if (use && info.trigger === 'get') {
        player.hand.push(card);
        kept = true;
    } else if (use && info.trigger === 'draw') draw(state, seat);
    else if (use && info.trigger === 'special') state.queue.unshift({ op: 'retire', seat });
    else if (use && info.trigger === 'final') {
        if (player.life.length === 0) player.life.push(...conceal(state, player.deck.splice(0, 1)));
    } else if (use && info.trigger === 'colorGreen') {
        const chosen = player.hand.find((each) => each.uid === target);
        const picked = chosen && def(state, chosen);
        need(picked && picked.type === 'character' && picked.color === 'green' && picked.need <= 2 && (picked.ap ?? 1) === 1, '条件に合う緑のキャラを選ぶ');
        need((zone === 'front' || zone === 'energy') && player[zone].length < LINE_SIZE, '空いている列を選ぶ');
        player.hand.splice(player.hand.indexOf(chosen), 1);
        player[zone].push(newCard(chosen, { rested: false }));
        state.queue.unshift(...stepsOf(picked.onPlay, seat, chosen));
    }
    if (!kept) player.outside.push(card);
}

// count 個までの選び方を、空のものも含めて全部（1〜2個しか選ばない場面で使う）
function subsets(list, count) {
    let level = [[]];
    const all = [[]];
    for (let n = 0; n < count; n++) {
        level = level.flatMap((picks) => list.slice(picks.length ? list.indexOf(picks.at(-1)) + 1 : 0).map((uid) => [...picks, uid]));
        all.push(...level);
    }
    return all;
}

const distinct = (picks, count, options) => Array.isArray(picks) && picks.length === count
    && new Set(picks).size === count && picks.every((uid) => options.includes(uid));

function answer(state, seat, action) {
    const pending = state.pending;
    need(action.choice === pending.id, '古い選択への回答');
    const player = state.players[seat];
    if (pending.kind === 'mulligan') {
        if (action.redraw) {
            player.deck.push(...player.hand.splice(0));
            for (let i = player.deck.length - 1; i > 0; i--) {
                const j = Math.floor(random(state) * (i + 1));
                [player.deck[i], player.deck[j]] = [player.deck[j], player.deck[i]];
            }
            draw(state, seat, 7);
        }
        player.mulligan = Boolean(action.redraw);
        state.pending = null;
        if (seat === state.first) return ask(state, other(seat), 'mulligan', {});
        for (const each of state.players) each.life = conceal(state, each.deck.splice(0, LIFE));
        return startTurn(state, state.first);
    }
    if (pending.kind === 'discard') {
        need(distinct(action.picks, pending.count, player.hand.map((card) => card.uid)), '枚数か選び方が違う');
        player.removed.push(...player.hand.filter((card) => action.picks.includes(card.uid)));
        player.hand = player.hand.filter((card) => !action.picks.includes(card.uid));
        state.pending = null;
        return startTurn(state, other(state.turn));
    }
    if (pending.kind === 'block') {
        const card = action.uid === undefined ? null : blockers(state, seat).find((each) => each.uid === action.uid);
        need(card !== undefined, 'ブロックできないキャラ');
        state.pending = null;
        if (card) {
            card.blocked++;
            card.rested = card.blocked >= (def(state, card).keywords?.blocks ?? 1);
            return battle(state, state.turn, state.attack.uid, card.uid);
        }
        const attacker = state.players[state.turn].front.find((each) => each.uid === state.attack.uid);
        return state.queue.push({ op: 'damage', seat: state.turn, n: keywordsOf(state, attacker).damage ?? 1 });
    }
    if (pending.kind === 'life') {
        need(distinct(action.picks, pending.count, pending.options), '枚数か選び方が違う');
        state.pending = null;
        return takeLife(state, seat, action.picks);
    }
    if (pending.kind === 'target') {
        const skip = pending.optional && action.skip === true;
        need(skip || pending.options.includes(action.uid), '選べないカード');
        state.pending = null;
        return skip ? undefined : applyTarget(state, seat, pending.step, action.uid);
    }
    if (pending.kind === 'look') {
        need(Array.isArray(action.picks) && action.picks.length <= pending.count && distinct(action.picks, action.picks.length, pending.options), '枚数か選び方が違う');
        state.pending = null;
        return takeLooked(state, seat, pending, action.picks);
    }
    if (pending.kind === 'peek') {
        if (action.bottom) player.deck.push(player.deck.shift());
        state.pending = null;
        return undefined;
    }
    if (pending.kind === 'drop') {
        need(distinct(action.picks, pending.count, player.hand.map((card) => card.uid)), '枚数か選び方が違う');
        player.outside.push(...player.hand.filter((card) => action.picks.includes(card.uid)));
        player.hand = player.hand.filter((card) => !action.picks.includes(card.uid));
        state.pending = null;
        return undefined;
    }
    useTrigger(state, seat, action);
    state.pending = null;
    return null;
}

// 1つの操作を当てた新しい状態を返す。反則は例外（元の状態は変わらない）
export function applyAction(previous, seat, action) {
    need(previous.winner === null, '対局は終わっている');
    const { cards, ...rest } = previous;
    const state = { ...structuredClone(rest), cards };
    if (state.pending) {
        need(seat === state.pending.player && action.type === 'answer', '選択の回答を待っている');
        answer(state, seat, action);
    } else {
        need(seat === state.turn, '手番ではない');
        const player = state.players[seat];
        const { phase } = state;
        if (action.type === 'extraDraw' && phase === 'start') {
            need(!player.extraDrawn && player.deck.length > 0, '追加で引けない');
            payAp(state, seat, 1);
            player.extraDrawn = true;
            draw(state, seat);
        } else if (action.type === 'move' && (phase === 'start' || phase === 'move')) {
            move(state, seat, action.uids);
            state.phase = 'main';
        } else if (action.type === 'play' && phase === 'main') play(state, seat, action);
        else if (action.type === 'activate' && phase === 'main') {
            const card = findOnField(player, action.uid);
            need(card && canActivate(state, card), '起動できない');
            const { rest, steps } = def(state, card).main;
            card.used = true;
            if (rest) card.rested = true;
            state.queue.push(...stepsOf(steps, seat, card));
        } else if (action.type === 'attack' && phase === 'attack') attack(state, seat, action);
        else if (action.type === 'next') {
            if (phase === 'start') state.phase = 'move';
            else if (phase === 'move') state.phase = 'main';
            else if (phase === 'main') {
                for (const card of onField(player).filter((each) => each.fading)) retire(state, seat, card.uid);
                state.phase = 'attack';
            }
            else endTurn(state);
        } else fail('今はできない操作');
    }
    run(state);
    // BP が0以下のキャラは退場。退場で常時の効果が変わることがあるので、いなくなるまで見る
    while (!state.pending && state.winner === null) {
        const beaten = [0, 1].flatMap((owner) => charactersOf(state, owner).filter((card) => bpOf(state, card) <= 0).map((card) => [owner, card.uid]));
        if (!beaten.length) break;
        for (const [owner, uid] of beaten) retire(state, owner, uid);
        run(state);
    }
    state.log.push({ seat, action });
    return state;
}

// 座席ごとの見え方。相手の手札・山札・ライフの中身と、乱数の状態は入れない（seat が null なら観戦）
export function viewFor(state, seat) {
    const { pending } = state;
    return {
        first: state.first, turn: state.turn, turnCount: state.turnCount, phase: state.phase, winner: state.winner,
        attack: structuredClone(state.attack),
        pending: pending && (pending.player === seat || pending.kind === 'trigger'
            ? structuredClone(pending)
            : { id: pending.id, player: pending.player, kind: pending.kind }),
        players: state.players.map((player, owner) => structuredClone({
            hand: owner === seat ? player.hand : null,
            handCount: player.hand.length, deckCount: player.deck.length,
            // ライフは伏せ札。選ぶための番号だけを出す
            life: player.life.map(({ uid }) => uid),
            front: player.front, energy: player.energy, removed: player.removed, outside: player.outside,
            ap: player.ap, apRested: player.apRested, extraDrawn: Boolean(player.extraDrawn)
        }))
    };
}

// 投了
export function resign(previous, seat) {
    need(previous.winner === null, '対局は終わっている');
    return { ...previous, winner: other(seat), pending: null, queue: [], attack: null, log: [...previous.log, { seat, action: { type: 'resign' } }] };
}

// その席が今できる操作の一覧。ビュー（viewFor に cards を足したもの）だけで作れる
export function legalActions(state, seat) {
    if (state.winner !== null) return [];
    const { pending } = state;
    const me = state.players[seat];
    const foe = state.players[other(seat)];
    const field = onField(me);
    const characters = field.filter((card) => def(state, card).type === 'character');
    const space = (zone) => me[zone].length < LINE_SIZE;
    const raidTargets = (card) => field.filter((target) => canRaid(state, card, target));
    const raidActions = (card, base) => raidTargets(card).flatMap((target) => [
        { ...base, raidOn: target.uid },
        ...(me.energy.some((each) => each.uid === target.uid) && space('front') ? [{ ...base, raidOn: target.uid, toFront: true }] : [])
    ]);
    if (pending) {
        if (pending.player !== seat) return [];
        const reply = (data) => ({ type: 'answer', choice: pending.id, ...data });
        if (pending.kind === 'mulligan') return [reply({ redraw: false }), reply({ redraw: true })];
        if (pending.kind === 'discard') return [reply({ picks: me.hand.slice(-pending.count).map((card) => card.uid) })];
        if (pending.kind === 'block') return [reply({}), ...blockers(state, seat).map((card) => reply({ uid: card.uid }))];
        if (pending.kind === 'life') return [reply({ picks: pending.options.slice(0, pending.count) })];
        if (pending.kind === 'target') return [...pending.options.map((uid) => reply({ uid })), ...(pending.optional ? [reply({ skip: true })] : [])];
        if (pending.kind === 'look') return subsets(pending.options, pending.count).map((picks) => reply({ picks }));
        if (pending.kind === 'peek') return [reply({ bottom: false }), reply({ bottom: true })];
        if (pending.kind === 'drop') return subsets(me.hand.map((card) => card.uid), pending.count).filter((picks) => picks.length === pending.count).map((picks) => reply({ picks }));
        const { card } = pending;
        const { trigger } = def(state, card);
        const list = [reply({ use: false })];
        if (trigger === 'active') list.push(...characters.map((each) => reply({ use: true, target: each.uid })));
        if (['final', 'get', 'draw', 'special'].includes(trigger)) list.push(reply({ use: true }));
        if (trigger === 'raid') list.push(reply({ use: true }), ...(enoughEnergy(state, seat, card) ? raidActions(card, reply({ use: true })) : []));
        if (trigger === 'colorGreen') {
            for (const each of me.hand) {
                const info = def(state, each);
                if (info.type !== 'character' || info.color !== 'green' || !(info.need <= 2) || (info.ap ?? 1) !== 1) continue;
                list.push(...['front', 'energy'].filter(space).map((zone) => reply({ use: true, target: each.uid, zone })));
            }
        }
        return list;
    }
    if (seat !== state.turn) return [];
    const list = [{ type: 'next' }];
    const free = freeAp(me);
    const { phase } = state;
    if (phase === 'start' && !me.extraDrawn && free >= 1 && (me.deckCount ?? me.deck.length) > 0) list.push({ type: 'extraDraw' });
    if (phase === 'start' || phase === 'move') {
        const forward = me.energy.filter((card) => def(state, card).type === 'character').map((card) => card.uid);
        const room = LINE_SIZE - me.front.length;
        if (room > 0) list.push(...forward.map((uid) => ({ type: 'move', uids: [uid] })));
        if (room > 1 && forward.length > 1) list.push({ type: 'move', uids: forward.slice(0, room) });
        if (space('energy')) list.push(...me.front.filter((card) => def(state, card).keywords?.step).map((card) => ({ type: 'move', uids: [card.uid] })));
    }
    if (phase === 'main') {
        for (const card of me.hand) {
            const info = def(state, card);
            if (!enoughEnergy(state, seat, card) || (info.ap ?? 1) > free) continue;
            const base = { type: 'play', uid: card.uid };
            if (info.type === 'event') {
                list.push(base);
                continue;
            }
            for (const zone of info.type === 'field' ? ['energy'] : ['front', 'energy']) {
                if (space(zone)) list.push({ ...base, zone });
                else list.push(...me[zone].map((old) => ({ ...base, zone, replace: old.uid })));
            }
            list.push(...raidActions(card, base));
        }
        list.push(...field.filter((card) => canActivate(state, card)).map((card) => ({ type: 'activate', uid: card.uid })));
    }
    if (phase === 'attack') {
        for (const card of me.front.filter((each) => !each.rested)) {
            list.push({ type: 'attack', uid: card.uid });
            if (def(state, card).keywords?.sniper) list.push(...foe.front.map((target) => ({ type: 'attack', uid: card.uid, target: target.uid })));
        }
    }
    return list;
}
