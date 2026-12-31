/**
 * 試合の進め方（総合ルール v1.02）。DOM にもゲームの記録にも依存しない小さな状態と、手を当てる関数
 * CPU の読みでも同じものを使うので、状態は数と配列だけで持ち、cloneMatch で写せる
 *
 * phase：mulligan → serve → （start → block）か（start → draw → receive → toss → attack）
 * wait：今の番の人が決めること。mulligan・mode（ブロックかレシーブか）・enter（登場）・skill（登場したときのスキル）・free（イベント）・look（山札の上を見る）・choose（効果の中の選択。中身は choice）
 * 決めることは、いつも turn の人だけにある（相手のイベントで手札を落とすときも、番の人が自分の番に選ぶ）
 *
 * 結果の変わらない選択は聞かない：強くするキャラ（その段のキャラだけに意味がある）、山札の下に置く順
 * 払うガッツは下の札から自動で選ぶ（払った札の学校を見るスキルは、その学校の札を先に払う）
 */

import { CARDS, POINT, deckCards, nameOf, schoolOf } from './cards.js';
import { shuffle } from './random.js';

export const HAND_SIZE = 6;
export const SET_CARDS = 2;
export const MAX_BLOCKERS = 3;
export const LOOK_CARDS = 3;
export const PAY_GUTS = 4;       // 「優勝候補」で払うガッツ
const SEARCH_NAMES = ['灰羽 リエーフ', '犬岡 走'];
const HAIBA = CARDS.find(c => c.skill?.kind === 'join');
const THOUGHT = CARDS.find(c => c.kind === 'thought');
const KUROO = '黒尾 鉄朗';

const noEffect = () => ({ attackDown: 0, blockLimit: MAX_BLOCKERS, tossDown: 0, tax: 0, rally: 0, centerDown: 0, muted: false, noMB: false });
const SEIJOH = '青葉城西';
export const areasOf = (skill) => [].concat(skill.area);
// areasOf(skill).includes(area) と同じ（CPU の読みで何度も呼ぶので、配列を作らない）
export const hasArea = (skill, area) => (Array.isArray(skill.area) ? skill.area.includes(area) : skill.area === area);
const noMods = () => ({ serve: 0, block: 0, receive: 0, toss: 0, attack: 0 });

const createSide = (deck) => ({
    deck, hand: [], sets: [], drop: [], events: [],
    court: { serve: [], block: [], receive: [], toss: [], attack: [] },   // 最後の札がキャラ、ほかはガッツ
    wing: [],            // サイドブロッカー
    next: noEffect()     // 相手のスキルで、次の自分のターンにかかる効果
});

export function createMatch(deckKeys, random, first) {
    const m = {
        // 要素は既製デッキの名前か、札の番号の列（自分で組んだデッキ）
        sides: deckKeys.map(deck => createSide(shuffle(Array.isArray(deck) ? deck.slice() : deckCards(deck), random))),
        first, turn: first, phase: 'mulligan', wait: 'mulligan',
        set: 1, turns: 0,
        op: null,            // { value, from }：相手が受けるオフェンスポイント
        mods: noMods(),      // このターンの間、番の人のキャラにかかる増減
        now: noEffect(),     // このターンにかかっている、相手のスキルの効果
        shut: 0,             // ドシャットの数（0はなし）
        queue: [],           // 使うかを聞いているスキルの札
        look: 0,             // 見ている山札の枚数
        choice: null,        // wait が choose のとき：{ kind, card, options }
        sealed: [],          // このターン、もう使えないイベント名
        shown: null,         // このターンに公開した札：{ seat, card }
        debt: 0,             // 「俺も思った」で、番の人がこれから落とす手札の枚数
        judge: null,         // 直前の判定：{ seat, area, dp, op, ok }
        over: null           // { winner }
    };
    m.sides.forEach(side => draw(side, HAND_SIZE));
    return m;
}

const cloneSide = (s) => ({
    deck: s.deck.slice(), hand: s.hand.slice(), sets: s.sets.slice(), drop: s.drop.slice(), events: s.events.slice(),
    court: { serve: s.court.serve.slice(), block: s.court.block.slice(), receive: s.court.receive.slice(), toss: s.court.toss.slice(), attack: s.court.attack.slice() },
    wing: s.wing.slice(), next: { ...s.next }
});

export const cloneMatch = (m) => ({
    ...m, sides: m.sides.map(cloneSide), op: m.op && { ...m.op }, mods: { ...m.mods }, now: { ...m.now }, queue: m.queue.slice(),
    choice: m.choice && { ...m.choice, options: m.choice.options.slice() }, sealed: m.sealed.slice()
});

// 山札がなければ、引けるだけ引く（山札切れの負けはない）
function draw(side, count) {
    const n = Math.min(count, side.deck.length);
    for (let i = 0; i < n; i++) side.hand.push(side.deck.shift());
    return n;
}

export const topOf = (pile) => (pile.length ? pile[pile.length - 1] : null);
export const gutsOf = (side, area) => Math.max(0, side.court[area].length - 1);
export const blockersOf = (side) => [topOf(side.court.block), ...side.wing];

function take(list, code) {
    const at = list.indexOf(code);
    if (at < 0) return false;
    list.splice(at, 1);
    return true;
}

// ガッツを払い、払った札を返す（下から。school があれば、その学校の札を先に）
function payGuts(side, area, count, school = null) {
    const pile = side.court[area];
    let paid;
    if (school) {
        const guts = pile.slice(0, -1).map((code, i) => ({ code, i }));
        const chosen = [...guts.filter(g => schoolOf(g.code, school)), ...guts.filter(g => !schoolOf(g.code, school))].slice(0, count);
        paid = chosen.map(g => g.code);
        chosen.map(g => g.i).sort((a, b) => b - a).forEach(i => pile.splice(i, 1));
    } else paid = pile.splice(0, count);
    side.drop.push(...paid);
    return paid;
}

// ---- できるかどうか ----

// 画面（ビュー）でも同じ条件を使う
export const enterable = (phase, court, noMB, code) => {
    if ((POINT[phase]?.[code] ?? null) === null) return false;
    if (phase === 'attack' && noMB && CARDS[code].position === 'MB') return false;
    if (phase === 'toss') return nameOf(code) !== nameOf(topOf(court.receive));
    if (phase === 'attack') return nameOf(code) !== nameOf(topOf(court.toss));
    return true;
};
export const canEnter = (m, code) => code !== undefined && enterable(m.phase, m.sides[m.turn].court, m.now.noMB, code);

// 番の人のエリアのキャラが、その学校か
const charaIs = (m, area, school) => {
    const code = topOf(m.sides[m.turn].court[area]);
    return code !== null && schoolOf(code, school);
};

// 条件があって、条件を満たさなければ使えないイベント
const EVENT_CONDITIONS = {
    today: (m) => ['宮 侑', '宮 治'].includes(nameOfTop(m, 'toss')),
    surely: (m) => m.phase === 'attack' || charaIs(m, 'serve', SEIJOH),
    captain: (m) => m.sides[m.turn].deck.length > 0 || charaIs(m, 'receive', SEIJOH),
    recover: (m) => recoverable(m.sides[m.turn]).length > 0,
    thought: (m) => nameOfTop(m, m.phase) === '及川 徹',
    strong: (m) => m.sides[m.turn].deck.length > 0 || charaIs(m, 'receive', SEIJOH),
    manager: (m) => m.phase === 'receive' || ['attack', 'toss'].some(area => charaIs(m, area, '烏野')),
    forward: (m) => charaIs(m, 'receive', '烏野'),
    run: (m) => nameOfTop(m, 'toss') === '孤爪 研磨'
};
// ドロップにある青葉城西のキャラ
const recoverable = (side) => [...new Set(side.drop.filter(code => !CARDS[code].event && schoolOf(code, SEIJOH)))];
const nameOfTop = (m, area) => {
    const code = topOf(m.sides[m.turn].court[area]);
    return code === null ? null : nameOf(code);
};

// コートにいるキャラ（各エリアのいちばん上と、サイドブロッカー）
const onCourt = (side) => [...Object.values(side.court).filter(pile => pile.length).map(topOf), ...side.wing];

// 手札から使うイベントと、手札のキャラのスキル（レシーブの段で、レシーブキャラの学校が合うとき）
export function canPlayEvent(m, code) {
    const card = CARDS[code];
    if (card.skill?.kind === 'hand') return m.phase === 'receive' && charaIs(m, 'receive', card.skill.handSchool);
    if (card.event !== true || !card.timing.includes(m.phase) || m.sealed.includes(card.name)) return false;
    return EVENT_CONDITIONS[card.kind]?.(m) ?? true;
}

// スキルの費用に選ぶ手札。札を選ばないスキルは null
export function skillCards(m, code) {
    const { skill } = CARDS[code];
    const { hand } = m.sides[m.turn];
    if (skill.discardSchool) return [...new Set(hand.filter(c => schoolOf(c, skill.discardSchool)))];
    if (skill.discard || skill.bottom) return [...new Set(hand)];
    if (skill.eventCost) return [...new Set(hand.filter(c => CARDS[c].event))];
    return null;
}
export const isSearchTarget = (code) => SEARCH_NAMES.includes(nameOf(code));

// 登場した札のスキルが、今使えるか
export function skillUsable(m, code) {
    const side = m.sides[m.turn];
    const { skill } = CARDS[code];
    if (skill.kind === 'hand') return false;   // 登場ではなく、手札から使う
    if (skill.needToss && nameOfTop(m, 'toss') !== skill.needToss) return false;
    const toss = topOf(side.court.toss);
    if (skill.needTossSchool && (toss === null || !schoolOf(toss, skill.needTossSchool) || CARDS[toss].position !== skill.needTossPosition)) return false;
    if (skill.handMax !== undefined && side.hand.length > skill.handMax) return false;
    if (skill.opMax !== undefined && !(m.op && m.op.value <= skill.opMax)) return false;
    if (skill.opMin !== undefined && !(m.op && m.op.value >= skill.opMin)) return false;
    if (skill.discardSchool) return skillCards(m, code).length > 0;
    if (skill.discard) return side.hand.length >= skill.discard;
    if (skill.upTo !== undefined && side.hand.length >= skill.upTo) return false;
    // 費用のないワンタッチは、サイドブロッカーでも使える
    if (skill.kind === 'skip' && !skill.guts) return blockersOf(side).includes(code);
    if (skill.bottom || skill.eventCost) return skillCards(m, code).length > 0;
    if (skill.forced) return true;
    if (skill.kind === 'join') {
        const blockers = blockersOf(side);
        // 名前の同じキャラはいっしょにブロックできない（版1の記録は、同じ番号の札だけを断る）
        const already = m.rules === 1 ? blockers.includes(code) : blockers.some(c => nameOf(c) === nameOf(code));
        return topOf(side.court.attack) === code && gutsOf(side, 'attack') >= skill.guts
            && !already && blockers.length < Math.min(MAX_BLOCKERS, m.now.blockLimit);
    }
    // ガッツは、そのキャラの下の札で払う。サイドブロッカーの下には札がない
    const area = areasOf(skill).includes(m.phase) ? m.phase : areasOf(skill)[0];
    if (topOf(side.court[area]) !== code || gutsOf(side, area) < skill.guts) return false;
    return skill.kind !== 'read' || m.op.value <= 4;
}

function enterError(m, cards) {
    if (!Array.isArray(cards) || !cards.length) return '登場させる札を選んでください';
    const limit = m.phase === 'block' ? Math.min(MAX_BLOCKERS, m.now.blockLimit) : 1;
    if (cards.length > limit) return `登場できるのは${limit}人までです`;
    const left = m.sides[m.turn].hand.slice();
    if (!cards.every(code => Number.isInteger(code) && take(left, code))) return '手札にない札です';
    if (!cards.every(code => canEnter(m, code))) return 'そのキャラは、ここに登場できません';
    if (new Set(cards.map(nameOf)).size !== cards.length) return '同じ名前のキャラは、いっしょにブロックできません';
    return null;
}

// 番の人の手 move が打てなければ、その理由。打てれば null
export function moveError(m, move) {
    const side = m.sides[m.turn];
    if (m.over) return '試合は終わっています';
    if (move.type === 'lost') return ['enter', 'free'].includes(m.wait) ? null : '今はロストできません';
    if (move.type !== ({ free: move.type === 'event' ? 'event' : 'next' }[m.wait] ?? m.wait)) return '今はその操作はできません';
    switch (move.type) {
    case 'mulligan': {
        const left = side.hand.slice();
        return Array.isArray(move.cards) && move.cards.every(code => take(left, code)) ? null : '手札にない札です';
    }
    case 'mode': return ['block', 'receive'].includes(move.mode) ? null : 'ブロックかレシーブを選んでください';
    case 'enter': return enterError(m, move.cards);
    case 'skill': {
        if (typeof move.use !== 'boolean') return '操作が正しくありません';
        const cards = skillCards(m, m.queue[0]);
        if (!move.use || !cards) return null;
        return cards.includes(move.card) ? null : '費用にする手札を選んでください';
    }
    case 'choose': return m.choice.options.includes(move.pick) ? null : 'その選択はできません';
    case 'event': return side.hand.includes(move.card) && canPlayEvent(m, move.card) ? null : 'そのイベントは、今は使えません';
    case 'look': return move.card === null || (side.deck.slice(0, m.look).includes(move.card) && isSearchTarget(move.card)) ? null : 'その札は加えられません';
    default: return null;
    }
}

// ---- 進める ----

// 手を当てる（moveError が null の手だけ渡す）。say(種類, 中身) で、起きたことを知らせる
export function applyMove(m, move, { random = null, say = () => {} } = {}) {
    const seat = m.turn;
    const side = m.sides[seat];
    switch (move.type) {
    case 'mulligan': return doMulligan(m, move.cards, random, say);
    case 'mode':
        say('mode', { seat, mode: move.mode });
        return move.mode === 'block' ? openEnter(m, 'block') : startReceive(m, say);
    case 'lost':
        say('giveUp', { seat });
        return lose(m, say);
    case 'enter': return doEnter(m, move.cards, say);
    case 'skill': {
        const code = m.queue.shift();
        const moved = move.use && useSkill(m, code, move.card, say, random);
        if (moved || m.choice) return undefined;
        return advance(m, say);
    }
    case 'choose': return doChoose(m, move.pick, say);
    case 'event':
        take(side.hand, move.card);
        if (!CARDS[move.card].event) return useHandSkill(m, move.card, say);
        side.events.push(move.card);
        return playEvent(m, move.card, say);
    case 'look': {
        const seen = side.deck.splice(0, m.look);
        m.look = 0;
        if (move.card !== null) {
            take(seen, move.card);
            side.hand.push(move.card);
            gained(m);
        }
        side.deck.push(...seen);
        say('found', { seat, card: move.card });
        return advance(m, say);
    }
    default: return resolve(m, say);   // next
    }
}

function doMulligan(m, cards, random, say) {
    const side = m.sides[m.turn];
    if (cards.length) {
        cards.forEach(code => take(side.hand, code));
        side.deck = shuffle([...side.deck, ...cards], random);
        draw(side, HAND_SIZE - side.hand.length);
    }
    say('mulligan', { seat: m.turn, count: cards.length });
    m.turn = 1 - m.turn;
    if (m.turn !== m.first) return;
    m.sides.forEach(s => { s.sets = s.deck.splice(0, SET_CARDS); });
    say('set', { set: 1, seat: m.turn });
    openEnter(m, 'serve');
}

function openEnter(m, phase) {
    m.phase = phase;
    m.wait = 'enter';
}

function startTurn(m, say) {
    const side = m.sides[m.turn];
    m.turns++;
    m.now = side.next;
    side.next = noEffect();
    // サーブとブロックの返球には、ブロックを選べない。ブロックできる手札がなければ、聞かずにレシーブへ
    if (m.op.from === 'attack' && side.hand.some(code => POINT.block[code] !== null)) {
        m.phase = 'start';
        m.wait = 'mode';
    } else startReceive(m, say);
}

function startReceive(m, say) {
    m.phase = 'draw';
    draw(m.sides[m.turn], 1);
    advance(m, say);
}

function doEnter(m, cards, say) {
    const side = m.sides[m.turn];
    cards.forEach(code => take(side.hand, code));
    side.court[m.phase].push(cards[0]);
    if (m.phase === 'block') side.wing = cards.slice(1);
    if (m.phase === 'attack') m.mods.attack -= m.now.attackDown;
    if (m.phase === 'block') m.mods.block -= m.now.centerDown;
    if (m.phase === 'toss') m.mods.toss -= m.now.tossDown;
    if (m.phase === 'receive' && schoolOf(cards[0], SEIJOH)) m.mods.receive += m.now.rally;
    say('enter', { seat: m.turn, area: m.phase, cards });
    m.queue = cards.filter(code => CARDS[code].skill && areasOf(CARDS[code].skill).includes(m.phase) && CARDS[code].skill.kind !== 'join');
    if (m.now.muted && ['receive', 'toss'].includes(m.phase)) m.queue = [];
    if (m.phase === 'block' && topOf(side.court.attack) === HAIBA.code) m.queue.push(HAIBA.code);
    advance(m, say);
}

// 「引く」以外で手札が増えた
function gained(m) {
    m.debt += m.now.tax;
}

// ブロックを終えて、ドローへ進む（残りのスキル・イベント・判定はしない。センターの札はブロックに残る）
function skipBlock(m, skill, say) {
    const side = m.sides[m.turn];
    m.queue = [];
    m.shut = 0;
    side.drop.push(...side.wing);
    side.wing = [];
    if (skill.minus) m.op = { ...m.op, value: Math.max(0, m.op.value - skill.minus) };
    if (skill.rally) m.now.rally += skill.rally;
    say('skip', { seat: m.turn, value: skill.minus ?? 0 });
    startReceive(m, say);
}

// 手札のキャラをドロップして使う（イベントエリアには置かない）
function useHandSkill(m, code, say) {
    m.sides[m.turn].drop.push(code);
    m.mods.receive += CARDS[code].skill.handPlus;
    say('skill', { seat: m.turn, card: code, discarded: code, bottomed: false, placed: null });
    advance(m, say);
}

// 別の段へ進んだら true
function useSkill(m, code, chosen, say, random) {
    const side = m.sides[m.turn];
    const { skill } = CARDS[code];
    const area = areasOf(skill).includes(m.phase) ? m.phase : areasOf(skill)[0];
    let paid = [];
    if (skill.discard) {
        take(side.hand, chosen);
        side.drop.push(chosen);
    } else if (skill.bottom) {
        take(side.hand, chosen);
        side.deck.push(chosen);
    } else if (skill.eventCost) {
        take(side.hand, chosen);
        side.events.push(chosen);
    } else if (skill.guts) paid = payGuts(side, area, skill.guts, skill.paidSchool);
    if (skill.draw || skill.kind === 'read') draw(side, 1);
    if (skill.kind === 'refill') draw(side, skill.upTo - side.hand.length);
    if (skill.drawIfAll && onCourt(side).every(c => schoolOf(c, skill.drawIfAll))) draw(side, 1);
    const allPaid = !skill.paidSchool || paid.every(c => schoolOf(c, skill.paidSchool));
    if (skill.plus && allPaid && (!skill.plusIf || onCourt(side).some(c => nameOf(c) === skill.plusIf))) {
        const behind = skill.behind && side.sets.length < m.sides[1 - m.turn].sets.length ? skill.behind : 0;
        m.mods[area] += skill.plus + behind;
    }
    if (skill.foeAttack) m.sides[1 - m.turn].next.attackDown += skill.foeAttack;
    if (skill.kind === 'shut') m.shut = skill.op;
    if (skill.kind === 'join') {
        side.court.attack.pop();
        side.wing.push(code);
    }
    say('skill', {
        seat: m.turn, card: code, discarded: skill.discard ? chosen : null,
        bottomed: Boolean(skill.bottom), placed: skill.eventCost ? chosen : null
    });
    if (skill.recall) {
        const found = side.events.find(c => nameOf(c) === skill.recall);
        if (found !== undefined) ask(m, 'recall', code, [found, null]);
    }
    if (skill.kind === 'choose') ask(m, 'option', code, ['serveUp', 'tossDown']);
    if (skill.kind === 'refresh' && allPaid) {
        const foe = m.sides[1 - m.turn];
        foe.deck = shuffle([...foe.deck, ...foe.hand], random);
        foe.hand = [];
        draw(foe, HAND_SIZE);
        say('refresh', { seat: 1 - m.turn });
    }
    const { next } = m.sides[1 - m.turn];
    if (skill.foeBlockLimit) next.blockLimit = Math.min(next.blockLimit, skill.foeBlockLimit);
    if (skill.kind === 'center') next.centerDown += skill.centerDown;
    if (skill.kind === 'mute') next.muted = true;
    if (skill.kind === 'scout' && side.deck.length) scout(m, say);
    if (skill.kind === 'skip') {
        skipBlock(m, skill, say);
        return true;
    }
    return false;
}

// 山札の上を1枚公開して下へ。烏野なら、次の相手のトスを下げる
function scout(m, say) {
    const side = m.sides[m.turn];
    const code = side.deck.shift();
    side.deck.push(code);
    const hit = schoolOf(code, '烏野');
    if (hit) m.sides[1 - m.turn].next.tossDown += 2;
    // サーブの直後にターンが移るので、m.shown ではなく出来事（game.js の plays）で見せる
    say('scout', { seat: m.turn, card: code, hit });
}

function ask(m, kind, card, options) {
    m.choice = { kind, card, options };
    m.wait = 'choose';
}

// 効果の中の選択
function doChoose(m, pick, say) {
    const seat = m.turn;
    const side = m.sides[seat];
    const { kind, card } = m.choice;
    m.choice = null;
    if (kind === 'recall' && pick !== null) {
        take(side.events, pick);
        side.hand.push(pick);
        gained(m);
        say('recall', { seat, card: pick });
        return ask(m, 'bottom', card, [...new Set(side.hand)]);
    }
    if (kind === 'bottom') {
        take(side.hand, pick);
        side.deck.push(pick);
        say('bottom', { seat });
    } else if (kind === 'option') {
        if (pick === 'serveUp') m.mods.serve += 1;
        else m.sides[1 - seat].next.tossDown += 2;
        say('option', { seat, pick });
    } else if (kind === 'pay' && pick) {
        payGuts(side, 'receive', PAY_GUTS);
        draw(side, 1);
        say('pay', { seat, guts: PAY_GUTS });
    } else if (kind === 'reveal' && pick) reveal(m, say);
    else if (kind === 'recover') {
        take(side.drop, pick);
        side.hand.push(pick);
        gained(m);
        say('recover', { seat, card: pick });
    } else if (kind === 'draw') {
        if (pick) {
            draw(side, 1);
            say('drew', { seat });
        }
        cheer(m);
    } else if (kind === 'drop') {
        take(side.hand, pick);
        side.drop.push(pick);
        say('taxed', { seat, card: pick });
    }
    return advance(m, say);
}

// 山札の上を1枚公開する。青葉城西なら手札へ、ほかは山札の下へ。イベントなら1枚引く
function reveal(m, say) {
    const side = m.sides[m.turn];
    const code = side.deck.shift();
    const hit = schoolOf(code, SEIJOH);
    (hit ? side.hand : side.deck).push(code);
    if (hit) gained(m);
    if (CARDS[code].event) draw(side, 1);
    m.shown = { seat: m.turn, card: code };
    say('reveal', { seat: m.turn, card: code, hit });
}

// 「お前達は 強いよ」：引いたあとの手札の枚数で決まる
function cheer(m) {
    if (charaIs(m, 'receive', SEIJOH)) m.mods.receive += m.sides[m.turn].hand.length <= 3 ? 2 : 1;
}

// イベントエリアに、その段で使える札が5枚以上あるか
const stocked = (side, timings) => side.events.filter(c => CARDS[c].timing?.some(t => timings.includes(t))).length >= 5;

function playEvent(m, code, say) {
    const side = m.sides[m.turn];
    say('event', { seat: m.turn, card: code });
    const { kind, name } = CARDS[code];
    // 「決める」はアタックのときだけ引き、「主将悲しい」は引かずに公開する
    // 「決める」はアタック、「清水」はレシーブのときだけ引く。「前のめり」は西谷のとき（下で引く）
    const drawsIn = { surely: 'attack', manager: 'receive' }[kind];
    if (!['captain', 'recover', 'strong', 'forward'].includes(kind) && (!drawsIn || m.phase === drawsIn)) draw(side, 1);
    if (kind === 'recover') return ask(m, 'recover', code, recoverable(side));
    if (kind === 'strong') {
        if (side.deck.length) return ask(m, 'draw', code, [true, false]);
        cheer(m);
    } else if (kind === 'thought') {
        if (m.phase === 'toss') m.mods.toss += 1;
        m.sides[1 - m.turn].next.tax += 1;
    } else if (kind === 'manager') {
        const area = (m.phase === 'receive' ? ['receive'] : ['attack', 'toss']).find(a => charaIs(m, a, '烏野'));
        if (area) m.mods[area] += 1;
    } else if (kind === 'forward') {
        m.mods.receive += 2;
        m.sealed.push(name);
        if (nameOfTop(m, 'receive') === '西谷 夕') draw(side, 1);
    } else if (kind === 'coach') m.mods.attack += 1 + (stocked(side, ['draw', 'receive']) ? 2 : 0);
    else if (kind === 'neko') m.mods.receive += 1 + (stocked(side, ['toss', 'attack']) ? 2 : 0);
    else if (kind === 'connect') {
        if (charaIs(m, 'receive', '音駒')) {
            // +1か、5以上を7にするか。高いほうで困ることはないので、聞かない
            const value = pointOf(m, 'receive');
            m.mods.receive += value >= 5 && value + 1 < 7 ? 7 - value : 1;
        }
    } else if (kind === 'run') {
        m.mods.toss += 1;
        m.sides[1 - m.turn].next.noMB = true;
    } else if (kind === 'finalist') {
        if (charaIs(m, 'receive', '稲荷崎')) m.mods.receive += 1;
        if (gutsOf(side, 'receive') >= PAY_GUTS) return ask(m, 'pay', code, [true, false]);
    } else if (kind === 'today') m.mods.toss += 1;
    else if (kind === 'surely') {
        const area = (m.phase === 'serve' ? ['serve'] : ['attack', 'toss']).find(a => charaIs(m, a, SEIJOH));
        if (area) m.mods[area] += 1;
        m.sealed.push(name);
    } else if (kind === 'captain') {
        if (charaIs(m, 'receive', SEIJOH)) m.mods.receive += 1;
        if (side.deck.length) return ask(m, 'reveal', code, [true, false]);
    } else if (kind === 'lookUp') {
        m.mods.receive += 1;
        if (POINT.receive[topOf(side.court.receive)] + m.mods.receive <= 4) m.mods.receive += 1;
    } else if (kind === 'broad') {
        const [toss, attack] = [topOf(side.court.toss), topOf(side.court.attack)];
        if (schoolOf(attack, '烏野')) m.mods.attack += 1;
        if (nameOf(toss) === '影山 飛雄' && nameOf(attack) === '日向 翔陽') m.sides[1 - m.turn].next.blockLimit = 1;
    } else if (kind === 'hands') {
        if (m.phase === 'receive') m.mods.receive += 1;
        else if (blockersOf(side).some(c => nameOf(c) === KUROO)) m.mods.block += 1;
    } else if (kind === 'search') {
        m.look = Math.min(LOOK_CARDS, side.deck.length);
        if (m.look) {
            m.wait = 'look';
            return;
        }
    }
    advance(m, say);
}

// 次に決めることまで進める：使えるスキル → 使えるイベント → その段の終わり
function advance(m, say) {
    // 手札を落とすのが残っていれば、先に選ぶ
    if (m.debt > 0 && m.sides[m.turn].hand.length) {
        m.debt--;
        return ask(m, 'drop', THOUGHT.code, unique(m.sides[m.turn].hand));
    }
    m.debt = 0;
    while (m.queue.length) {
        if (skillUsable(m, m.queue[0])) {
            if (!CARDS[m.queue[0]].skill.forced) {
                m.wait = 'skill';
                return;
            }
            useSkill(m, m.queue.shift(), null, say);   // 強制のスキルは聞かない
        } else m.queue.shift();
    }
    if (m.sides[m.turn].hand.some(code => canPlayEvent(m, code))) {
        m.wait = 'free';
        return;
    }
    resolve(m, say);
}

// エリアに出ているキャラの数の合計（増減は含まない）。side は court と wing を持つもの（ビューの players でもよい）
export const baseOf = (side, area) => (area === 'block' ? blockersOf(side).filter(code => code !== null) : [topOf(side.court[area])])
    .reduce((sum, code) => sum + POINT[area][code], 0);

// 番の人の、今のポイント（登場しているキャラと、このターンの増減）
export function pointOf(m, area = m.phase) {
    return baseOf(m.sides[m.turn], area) + m.mods[area];
}

function resolve(m, say) {
    const seat = m.turn;
    const side = m.sides[seat];
    switch (m.phase) {
    case 'serve': return endTurn(m, { value: pointOf(m), from: 'serve' }, say);
    case 'draw': return openEnter(m, 'receive');
    case 'toss': return openEnter(m, 'attack');
    case 'attack': return endTurn(m, { value: pointOf(m, 'toss') + pointOf(m, 'attack'), from: 'attack' }, say);
    default: {
        const dp = pointOf(m);
        const ok = dp >= m.op.value;
        m.judge = { seat, area: m.phase, dp, op: m.op.value, ok };
        say('judge', m.judge);
        if (!ok) return lose(m, say);
        m.op = null;
        if (m.phase === 'receive') return openEnter(m, 'toss');
        side.drop.push(...side.wing);
        side.wing = [];
        if (m.shut) say('shut', { seat, value: m.shut });
        return endTurn(m, { value: m.shut, from: 'block' }, say);
    }
    }
}

function clearTurn(m) {
    m.mods = noMods();
    m.now = noEffect();
    m.shut = 0;
    m.queue = [];
    m.choice = null;
    m.sealed = [];
    m.shown = null;
    m.debt = 0;
}

function endTurn(m, op, say) {
    m.op = op;
    say('op', { seat: m.turn, ...op });
    clearTurn(m);
    m.turn = 1 - m.turn;
    startTurn(m, say);
}

// 番の人のロスト。セットカードがなければ負け。あれば、インターバルのあと、相手のサーブで次のセット
function lose(m, say) {
    const seat = m.turn;
    const side = m.sides[seat];
    side.drop.push(...side.wing);
    side.wing = [];
    m.op = null;
    clearTurn(m);
    if (!side.sets.length) {
        m.over = { winner: 1 - seat };
        m.wait = null;
        say('lose', { seat, left: null });
        return;
    }
    m.sides.forEach(s => {
        draw(s, HAND_SIZE - s.hand.length);
        s.next = noEffect();
    });
    side.hand.push(side.sets.shift());
    say('lose', { seat, left: side.sets.length });
    m.turn = 1 - seat;
    m.set++;
    say('set', { set: m.set, seat: m.turn });
    openEnter(m, 'serve');
}

// ---- 打てる手 ----

const unique = (list) => [...new Set(list)];

// ブロックの組（先頭がセンター）。同じ顔ぶれでも、センターが違えば別の手。ブロックを選ぶ前にも使うので、今の段は見ない
export function blockGroups(m) {
    const cards = unique(m.sides[m.turn].hand).filter(code => POINT.block[code] !== null);
    const limit = Math.min(MAX_BLOCKERS, m.now.blockLimit);
    const groups = [];
    cards.forEach(a => {
        groups.push([a]);
        if (limit < 2) return;
        cards.forEach((b, i) => {
            if (b === a) return;
            groups.push([a, b]);
            if (limit < 3) return;
            cards.slice(i + 1).forEach(c => { if (c !== a) groups.push([a, b, c]); });
        });
    });
    // 同じ名前のキャラは、いっしょに出せない（札の番号が違っても）
    return groups.filter(group => new Set(group.map(nameOf)).size === group.length);
}

// 番の人の打てる手（引き直しは「戻さない」だけ、ロストは登場できるキャラがいないときも含めて最後に）
export function legalMoves(m) {
    const side = m.sides[m.turn];
    switch (m.wait) {
    case 'mulligan': return [{ type: 'mulligan', cards: [] }];
    case 'mode': return ['receive', 'block'].map(mode => ({ type: 'mode', mode }));
    case 'enter': {
        const groups = m.phase === 'block' ? blockGroups(m) : unique(side.hand).filter(code => canEnter(m, code)).map(code => [code]);
        return [...groups.map(cards => ({ type: 'enter', cards })), { type: 'lost' }];
    }
    case 'skill': {
        const uses = (skillCards(m, m.queue[0]) ?? [null]).map(card => ({ type: 'skill', use: true, card }));
        return [...uses, { type: 'skill', use: false, card: null }];
    }
    case 'choose': return m.choice.options.map(pick => ({ type: 'choose', pick }));
    case 'free': return [...unique(side.hand).filter(code => canPlayEvent(m, code)).map(card => ({ type: 'event', card })), { type: 'next' }];
    case 'look': return [...unique(side.deck.slice(0, m.look)).filter(isSearchTarget).map(card => ({ type: 'look', card })), { type: 'look', card: null }];
    default: return [];
    }
}

