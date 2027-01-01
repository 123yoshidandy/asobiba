/**
 * ほかの読み替えがどれも使えないワザの効果（そのc）。ワザの文の全体（空白をのぞく）で引く。同じ文のワザは、1つの定義を使う
 * { before(ctx), after(ctx), expected(ctx), canUse(game, player, pokemon), costFor(game, pokemon) }。書き方は cards/HOOKS.md
 * 「次の相手の番」などに残る効果は、ポケモンに目印の効果を付け（ベンチにもどる・進化すると消える）、
 * プレイヤーにかかる効果のフックで働かせる（lasting）
 */

import { createRandom } from '../random.js';
import { useAttackAsThis, avoidDead } from './attack-overrides-a.js';
import { extraPrizesOnKnockout } from './attack-overrides-v.js';
import { needsUnitChoice, chooseEnergyUnits, cpuSmart } from './attack-effects.js';

const FOREVER = 1e9;
// 「ポケモンV」にふくまれるルール（card-data.js の V_RULES と同じ）
const V_RULES = ['v', 'vmax', 'vstar', 'vunion'];
const SPECIAL = [['どく', 'poisoned'], ['やけど', 'burned'], ['ねむり', 'asleep'], ['マヒ', 'paralyzed'], ['こんらん', 'confused']];

// ===== 道具 =====

const range = n => Array.from({ length: n }, (_, index) => index);
const isPokemon = card => card.kind === 'pokemon';
const isEnergy = card => card.kind === 'energy';
const isBasicEnergy = (card, type = null) => card.kind === 'energy' && card.basic && (!type || card.energyType === type);
const trainerOf = type => card => card.kind === 'trainer' && card.trainerType === type;
const compact = name => name.replace(/\s/g, '');
const top = (game, pokemon) => game.topCard(pokemon);
const hpLeft = (game, pokemon) => game.maxHp(pokemon) - pokemon.damage;
const flips = (game, times) => range(times).filter(() => game.flipCoin()).length;
const canAffect = (ctx, pokemon, kind = 'effect') => Boolean(pokemon) && ctx.game.canAffectByAttack(ctx, pokemon) && ctx.game.canAffect(pokemon, kind);
const counter = (ctx, pokemon, count) => { if (count > 0 && canAffect(ctx, pokemon, 'counters')) ctx.game.putDamage(pokemon, count * 10); };
const fail = ctx => { ctx.failed = true; ctx.game.log('ワザは失敗した'); };
const namesOf = (game, insts) => insts.map(inst => game.cardName(inst)).join('・');

const perCount = (count, each) => ({
    before: ctx => { ctx.damage = count(ctx) * each; },
    expected: ctx => count(ctx) * each
});
const bonus = (test, amount) => ({
    before: ctx => { if (test(ctx)) ctx.damage += amount; },
    expected: ctx => ctx.damage + (test(ctx) ? amount : 0)
});

// カードを選ぶ（候補がなければ done([])）
function pickCards(ctx, cards, { min = 0, max = cards.length, title, purpose = 'search-card', player = ctx.player, cpu }, done) {
    const n = Math.min(max, cards.length);
    if (n === 0) {
        done([]);
        return;
    }
    ctx.game.promptCards({ player, cards, min: Math.min(min, n), max: n, title, purpose, cpuAnswer: cpu ?? (() => range(n)), cpuDefault: !cpu, callback: done });
}

// ポケモンを count 匹選ぶ（候補が count 匹以下なら選ばせない）
function pickPokemon(ctx, list, { count = 1, title, purpose = 'snipe-target', player = ctx.player, amount }, done) {
    const pokemon = list.filter(Boolean);
    const n = Math.min(count, pokemon.length);
    if (n === 0) return;
    if (n === pokemon.length) {
        done(pokemon);
        return;
    }
    ctx.game.promptPokemon({ player, pokemon, min: n, max: n, title, purpose, amount, callback: done });
}

// 選択肢から1つ
function pickOption(ctx, options, { title, purpose = 'choose-option', player = ctx.player, cpu = () => 0, ...extra }, done) {
    ctx.game.promptChoose({ ...extra, player, options, min: 1, max: 1, title, purpose, cpuAnswer: () => [cpu()], callback: ([index]) => done(index) });
}

const confirm = (ctx, title, purpose, cpu, done) => ctx.game.promptConfirm({
    player: ctx.player, title, purpose, cpuAnswer: cpu, callback: yes => { if (yes) done(); }
});

const snipe = (ctx, list, amount, count = 1) => pickPokemon(ctx, list, { count, amount, title: `${amount}ダメージを与えるポケモンを選ぶ` },
    targets => targets.forEach(target => ctx.game.dealAttackDamage(ctx, target, amount)));

// 弱点・抵抗力と、受けるポケモンの効果を計算しないで、相手のポケモン1匹にダメージ
const piercing = amount => ({
    after: ctx => {
        ctx.ignoreWeakness = true;
        ctx.ignoreResistance = true;
        ctx.ignoreEffects = true;
        snipe(ctx, ctx.game.inPlay(ctx.opponent), amount);
    }
});

// 残る効果。hooks は (is) => フックの定義。is(game, pokemon) は、目印の付いたポケモンかどうか
function lasting(ctx, pokemon, name, untilTurn, hooks) {
    const { game, player } = ctx;
    const kind = `${name}:${game.turn}:${pokemon.id}`;
    game.addEffect(pokemon, kind, untilTurn);
    if (!game.hasEffect(pokemon, kind)) return;
    const is = (g, other) => other?.id === pokemon.id && g.hasEffect(other, kind);
    game.addPlayerEffect(player, kind, untilTurn, { hooks: hooks(is, pokemon) });
}
const onDefender = (ctx, name, untilTurn, hooks) => { if (canAffect(ctx, ctx.defender)) lasting(ctx, ctx.defender, name, untilTurn, hooks); };

// 次の相手の番、条件に合う相手のポケモンからワザのダメージを受けない
const shield = (name, from) => ({
    after: ctx => lasting(ctx, ctx.attacker, name, ctx.game.turn + 1, is => ({
        preventDamage: (g, source, attackCtx, target) => !attackCtx.ignoreEffects && is(g, target) && from(g, attackCtx.attacker)
    }))
});

// 次の相手の番の終わりに働く
const delayed = (name, run) => ({
    after: ctx => {
        const due = ctx.game.turn + 1;
        const { opponent } = ctx;
        onDefender(ctx, name, due, (is, target) => ({
            onTurnEnd: g => {
                const pokemon = g.local(target);
                if (g.turn !== due || !g.inPlay(g.local(opponent)).includes(pokemon) || !is(g, pokemon)) return;
                run(g, pokemon);
            }
        }));
    }
});

// ポケモンと、ついているすべてのカードを、持ち主の zone（'discard'・'deck'・'lostZone'）へ
function removeAll(ctx, pokemon, zone) {
    const { game } = ctx;
    const owner = game.ownerOf(pokemon);
    if (!owner) return false;
    if (owner !== ctx.player && !canAffect(ctx, pokemon, 'return')) return false;
    const name = top(game, pokemon).name;
    if (owner.active === pokemon) owner.active = null;
    else game.removeCard(owner.bench, pokemon);
    const cards = [...pokemon.cards, ...pokemon.energies, ...game.toolsOf(pokemon)];
    game.resetForms(pokemon.cards);
    owner[zone].push(...cards);
    if (zone === 'deck') game.shuffleDeck(owner);
    game.log(`${owner.name}の${name}と、ついているカードを${{ discard: 'トラッシュした', deck: '山札にもどした', lostZone: 'ロストゾーンに置いた' }[zone]}`);
    return true;
}

// おたがいのバトルポケモンを場から離し、自分から次のポケモンを出す
const bothLeave = zone => ({
    after: ctx => {
        const { game, player, opponent, attacker } = ctx;
        if (opponent.active) removeAll(ctx, opponent.active, zone);
        removeAll(ctx, attacker, zone);
        game.runNext(() => game.promptPromote(player), () => game.promptPromote(opponent));
    }
});

// このポケモンについているエネルギーのうち、条件に合うものを選んで to へ
function dropOwn(ctx, filter, { min = 0, max = 99, to = 'discard', title }, done) {
    const { game, attacker } = ctx;
    if (!game.ownerOf(attacker)) return;
    pickCards(ctx, attacker.energies.filter(filter), { min, max, title, purpose: 'discard-own-energy' },
        selected => done(selected.filter(inst => game.removeEnergy(attacker, inst, to))));
}
// このポケモンのエネルギーを count 個トラッシュする（版5からは、何個ぶんかで数える）
function dropUnits(ctx, count, title, done) {
    const { game, attacker, player } = ctx;
    if (!game.ownerOf(attacker) || !needsUnitChoice(game, attacker, null)) {
        dropOwn(ctx, () => true, { min: count, max: count, title }, done);
        return;
    }
    chooseEnergyUnits(game, attacker, {
        type: null, count, chooser: player, title, purpose: 'discard-own-energy',
        done: selected => done(selected.filter(inst => game.removeEnergy(attacker, inst, 'discard')))
    });
}
const ofType = (ctx, type) => inst => ctx.game.energiesOfType(ctx.attacker, type, [inst]).length > 0;

// エネルギー insts（どこからも抜いた後）を、条件に合う自分のポケモン1匹に全部つける
function attachAll(ctx, insts, list) {
    if (insts.length === 0 || list.length === 0) return;
    pickPokemon(ctx, list, { title: 'エネルギーをつけるポケモンを選ぶ', purpose: 'attach-energy-target' }, ([target]) => {
        target.energies.push(...insts);
        ctx.game.log(`${top(ctx.game, target).name}に${namesOf(ctx.game, insts)}をつけた`);
    });
}

// 山札を上から count 枚見て、基本エネルギーを好きなだけ選んで attach に渡し、残りを山札にもどして切る
function energiesFromTop(ctx, count, attach) {
    const { game, player } = ctx;
    const seen = player.deck.slice(0, count);
    if (seen.length === 0) return;
    game.log(`見たカード：${namesOf(game, seen)}`, { to: player.id });
    pickCards(ctx, seen.filter(inst => isBasicEnergy(game.cardOf(inst))), { title: 'つける基本エネルギーを選ぶ', purpose: 'attach-energy-card' }, selected => {
        selected.forEach(inst => game.removeCard(player.deck, inst));
        game.shuffleDeck(player);
        attach(selected);
    });
}

// 山札から、key がそれぞれ違うカードを max 枚まで選ぶ（最後に山札を切る）
function searchDistinct(ctx, filter, key, max, title, done, chosen = []) {
    const { game, player } = ctx;
    const candidates = player.deck.filter(inst => filter(game.cardOf(inst)) && !chosen.some(other => key(game.cardOf(other)) === key(game.cardOf(inst))));
    const finish = () => {
        done(chosen);
        game.runNext(() => game.shuffleDeck(player));
    };
    if (chosen.length >= max || candidates.length === 0) {
        finish();
        return;
    }
    pickCards(ctx, candidates, { max: 1, title }, ([inst]) => {
        if (!inst) {
            finish();
            return;
        }
        game.removeCard(player.deck, inst);
        searchDistinct(ctx, filter, key, max, title, done, [...chosen, inst]);
    });
}

const search = (ctx, filter, max, title, done, purpose = 'search-card') =>
    ctx.game.searchDeck({ player: ctx.player, filter, max, title, purpose, onSelected: done });

// トラッシュから条件に合うカードを max 枚まで選ぶ
function fromDiscard(ctx, filter, max, title, done, purpose = 'search-card') {
    const { game, player } = ctx;
    pickCards(ctx, player.discard.filter(inst => filter(game.cardOf(inst)) && !game.isDiscardLocked(inst)), { min: game.followsCardPickup ? 1 : 0, max, title, purpose }, done);
}

function toHandFromDiscard(ctx, filter, max, title) {
    fromDiscard(ctx, filter, max, title, selected => {
        selected.forEach(inst => ctx.game.removeCard(ctx.player.discard, inst));
        if (selected.length) ctx.game.addToHand(ctx.player, selected, { reveal: true });
    });
}

function putOnBench(ctx, owner, list, inst) {
    const { game } = ctx;
    game.removeCard(list, inst);
    const pokemon = game.createPokemon(inst);
    owner.bench.push(pokemon);
    game.log(`${owner.name}のベンチに${game.cardName(inst)}を出した`);
    game.announceBenched(owner, pokemon);
    return pokemon;
}

// ダメカン total 個を、相手のポケモンに好きなようにのせる（前から順に個数を選び、最後の1匹に残りを全部）
function spreadCounters(ctx, total, done = () => {}) {
    const { game, opponent } = ctx;
    const list = game.inPlay(opponent).filter(pokemon => canAffect(ctx, pokemon, 'counters'));
    const step = (index, rest) => {
        if (rest <= 0 || index >= list.length) {
            done();
            return;
        }
        if (index === list.length - 1) {
            game.putDamage(list[index], rest * 10);
            done();
            return;
        }
        const need = Math.ceil(hpLeft(game, list[index]) / 10);
        pickOption(ctx, range(rest + 1).map(n => `${n}個`), {
            title: `${top(game, list[index]).name}にのせるダメカンの数を選ぶ（残り${rest}個）`,
            purpose: 'choose-count',
            cpu: () => (need > 0 && need <= rest ? need : 0)
        }, count => {
            if (count > 0) game.putDamage(list[index], count * 10);
            step(index + 1, rest - count);
        });
    };
    step(0, total);
}

// 山札を上から count 枚見て、好きな順番に入れ替えて、山札の上にもどす
function reorder(ctx, owner, count) {
    const { game, player } = ctx;
    const rest = owner.deck.splice(0, count);
    if (rest.length === 0) return;
    game.log(`山札の上：${namesOf(game, rest)}`, { to: player.id });
    const ordered = [];
    const step = () => {
        if (rest.length <= 1) {
            owner.deck.unshift(...ordered, ...rest);
            game.log(`${player.name}は${owner.name}の山札の上の${ordered.length + rest.length}枚を並べ替えた`);
            return;
        }
        pickCards(ctx, rest, { min: 1, max: 1, title: `山札の上から${ordered.length + 1}枚目にするカードを選ぶ`, purpose: 'order-deck' }, ([inst]) => {
            game.removeCard(rest, inst);
            ordered.push(inst);
            step();
        });
    };
    step();
}

const reorderEither = count => ({
    after: ctx => pickOption(ctx, ['自分の山札', '相手の山札'], { title: 'どちらの山札を見るか選ぶ' },
        index => reorder(ctx, index === 0 ? ctx.player : ctx.opponent, count))
});

// ダメカンを max 個までのせて、のせた数×20
const selfCounters = max => {
    const best = ctx => Math.max(0, Math.min(max, Math.ceil(hpLeft(ctx.game, ctx.attacker) / 10) - 1));
    const enough = ctx => Math.min(best(ctx), ctx.defender ? Math.ceil(hpLeft(ctx.game, ctx.defender) / 20) : 0);
    return {
        before: ctx => {
            ctx.damage = 0;
            pickOption(ctx, range(max + 1).map(n => `${n}個`), { title: 'このポケモンにのせるダメカンの数を選ぶ（1個につき20ダメージ）', purpose: 'choose-count', cpu: () => enough(ctx) }, count => {
                if (count > 0) ctx.game.putDamage(ctx.attacker, count * 10);
                ctx.damage = count * 20;
            });
        },
        expected: ctx => enough(ctx) * 20
    };
};

// 相手のバトルポケモンのワザを1つ選び、次の相手の番は使えなくする
const lockAttack = {
    after: ctx => {
        const { game, defender } = ctx;
        if (!canAffect(ctx, defender)) return;
        const attacks = top(game, defender).attacks;
        if (attacks.length === 0) return;
        pickOption(ctx, attacks.map(attack => attack.name), {
            title: '次の相手の番に使えなくするワザを選ぶ',
            cpu: () => attacks.reduce((best, attack, index) => (attack.damage > attacks[best].damage ? index : best), 0)
        }, index => game.addEffect(defender, 'cannotUseAttack', game.turn + 1, { attack: attacks[index].name }));
    }
};

// ほかのワザを、このワザとして使う（ワザを選び続けないように、ほかのワザを使うワザは選べない）
function copyAttack(candidates, { chooser = ctx => ctx.player, coin = false } = {}) {
    return {
        copiesAttack: true,
        before: ctx => {
            ctx.damage = 0;
            if (coin && !ctx.game.flipCoin()) return;
            const list = candidates(ctx).filter(attack => attack.supported && !attack.copiesAttack);
            if (list.length === 0) return;
            const player = chooser(ctx);
            pickOption(ctx, list.map(attack => attack.name), {
                title: 'このワザとして使うワザを選ぶ',
                purpose: 'copy-attack',
                player,
                // 自分が選ぶときだけ（相手が選ぶときは、何も起きないワザを選ぶのは相手の得）
                ...(player === ctx.player ? avoidDead(ctx, list) : {}),
                // 相手が選ぶときは、いちばん弱いもの。自分が選ぶときは、いちばん強いもの
                cpu: () => list.reduce((best, attack, index) => ((player === ctx.player ? attack.damage > list[best].damage : attack.damage < list[best].damage) ? index : best), 0)
            }, index => useAttackAsThis(ctx, list[index]));
        },
        after: ctx => { if (ctx.copied && !ctx.copied.copiesAttack) ctx.copied.after?.(ctx); }
    };
}
const attacksInPlay = (ctx, player) => ctx.game.inPlay(player).flatMap(pokemon => top(ctx.game, pokemon).attacks);

// 前の自分の番に、name のポケモンが attack を使っていたか（record は player.lastAttack か previousAttack）
const usedBefore = (game, record, attack, name = null) => Boolean(record) && record.turn < game.turn && record.turn >= game.turn - 2
    && record.attack === attack && (!name || game.cardOf({ id: record.cardId }).name === name);
const needsPartner = (name, attack) => (game, player) => usedBefore(game, player.lastAttack, attack, name);

// 相手のバトルポケモンのエネルギー1個を、相手のベンチポケモンにつけ替える
function shiftDefenderEnergy(ctx) {
    const { game, opponent, defender } = ctx;
    if (!canAffect(ctx, defender, 'energy') || opponent.active !== defender || opponent.bench.length === 0) return;
    pickCards(ctx, defender.energies, { min: 1, max: 1, title: 'つけ替える相手のエネルギーを選ぶ', purpose: 'discard-opponent-energy' }, ([inst]) => {
        if (inst) pickPokemon(ctx, opponent.bench, { title: 'つけ替える先の相手のベンチポケモンを選ぶ', purpose: 'move-energy-target' }, ([target]) => game.moveEnergy(defender, target, inst));
    });
}

// エネルギーを1個、ロストゾーンなどへ
function takeDefenderEnergy(ctx, to) {
    const { game, defender } = ctx;
    if (!canAffect(ctx, defender, 'energy') || !game.inPlay(ctx.opponent).includes(defender)) return;
    pickCards(ctx, defender.energies, { min: 1, max: 1, title: '相手のエネルギーを選ぶ', purpose: 'discard-opponent-energy' },
        ([inst]) => { if (inst) game.removeEnergy(defender, inst, to); });
}


const both = ctx => [ctx.player, ctx.opponent];

// 「次の相手の番、ワザを使うためのエネルギー・にげるためのエネルギーが増える」
const heavier = (attackUp, retreatUp) => ({
    after: ctx => {
        if (attackUp && canAffect(ctx, ctx.defender)) ctx.game.addEffect(ctx.defender, 'attackCostUp', ctx.game.turn + 1, { amount: attackUp });
        if (retreatUp) onDefender(ctx, 'retreatUp', ctx.game.turn + 1, is => ({ retreatCost: (g, source, pokemon) => (is(g, pokemon) ? retreatUp : 0) }));
    }
});

// ===== ワザ =====

export const TEXT_ATTACKS = {
    // あざやかなねいろ
    '自分の山札から特殊エネルギーを2枚まで選び、相手に見せて、手札に加える。そして山札を切る。': {
        after: ctx => search(ctx, card => isEnergy(card) && !card.basic, 2, '手札に加える特殊エネルギーを選ぶ', selected => ctx.game.addToHand(ctx.player, selected, { reveal: true }))
    },
    // あばれてゆらす
    'このポケモンについているエネルギーの数ぶん、相手の山札を上からトラッシュする。': { after: ctx => ctx.game.millDeck(ctx.opponent, ctx.game.energyUnits(ctx.attacker).length) },
    // いたずらテール
    '相手の山札を上から1枚見て、もとにもどす。のぞむなら、その山札を切る。': {
        after: ctx => {
            const { game, player, opponent } = ctx;
            if (opponent.deck.length === 0) return;
            game.log(`相手の山札の上：${game.cardName(opponent.deck[0])}`, { to: player.id });
            confirm(ctx, `相手の山札の上は${game.cardName(opponent.deck[0])}。山札を切りますか？`, 'optional-shuffle', () => false, () => game.shuffleDeck(opponent));
        }
    },
    // いなずまれんだん
    'ダメカンがのっている相手のベンチポケモン1匹にも、90ダメージ。［ベンチは弱点・抵抗力を計算しない。］': { after: ctx => snipe(ctx, ctx.opponent.bench.filter(pokemon => pokemon.damage > 0), 90) },
    // いろいろパレット
    '自分の山札を上から5枚見て、その中から基本エネルギーを好きなだけ選び、自分のポケモン1匹につける。残りのカードは山札にもどして切る。': { after: ctx => energiesFromTop(ctx, 5, insts => attachAll(ctx, insts, ctx.game.inPlay(ctx.player))) },
    // うずまきテール
    'コインを1回投げオモテなら、相手のバトルポケモンと、ついているすべてのカードを、相手の手札にもどす。': {
        after: ctx => { if (ctx.game.flipCoin() && canAffect(ctx, ctx.defender, 'return')) ctx.game.returnToHand(ctx.opponent, ctx.defender); }
    },
    // えりすぐり
    'コインを3回投げ、オモテの数ぶんまで、自分のトラッシュから好きなカードを選び、相手に見せて、手札に加える。': {
        after: ctx => toHandFromDiscard(ctx, () => true, flips(ctx.game, 3), 'トラッシュから手札に加えるカードを選ぶ')
    },
    // おおばんぶるまい
    '自分の手札から「基本{M}エネルギー」を好きなだけ選び、自分のポケモンに好きなようにつける。': {
        after: ctx => {
            const { game, player } = ctx;
            pickCards(ctx, player.hand.filter(inst => isBasicEnergy(game.cardOf(inst), 'metal')), { title: 'つける基本鋼エネルギーを選ぶ', purpose: 'attach-from-hand' }, selected => {
                selected.forEach(inst => game.removeCard(player.hand, inst));
                game.attachAnyWay(player, selected, () => true, 'attach-energy-target', { fromHand: true });
            });
        }
    },
    // おしつけさいせい
    '相手のトラッシュからたねポケモンの「ポケモンV」を1枚選び、相手のベンチに出す。その後、そのポケモンの残りHPが「30」になるように、ダメカンをのせる。': {
        after: ctx => {
            const { game, opponent } = ctx;
            if (opponent.bench.length >= game.benchLimit(opponent)) return;
            const candidates = opponent.discard.filter(inst => { const card = game.cardOf(inst); return card.stage === 0 && card.rule === 'v' && game.canBePutOnBench(card); });
            pickCards(ctx, candidates, { min: 1, max: 1, title: '相手のベンチに出す「ポケモンV」を選ぶ' }, ([inst]) => {
                if (!inst) return;
                const pokemon = putOnBench(ctx, opponent, opponent.discard, inst);
                counter(ctx, pokemon, Math.ceil((hpLeft(game, pokemon) - 30) / 10));
            });
        }
    },
    // おぼれだま
    'コインを1回投げオモテなら、相手のバトルポケモンをマヒにする。さらに、そのポケモンについているエネルギーを1個選び、トラッシュする。': {
        after: ctx => {
            if (!ctx.game.flipCoin()) return;
            if (canAffect(ctx, ctx.defender, 'condition')) ctx.game.addCondition(ctx.defender, 'paralyzed');
            takeDefenderEnergy(ctx, 'discard');
        }
    },
    // かくごのうらみ
    'このポケモンにダメカンを7個までのせ、のせた数×20ダメージ。': selfCounters(7),
    // かくしわざ
    'このポケモンが進化前に持っていたワザを1つ選び、このワザとして使う。': copyAttack(ctx => ctx.attacker.cards.slice(0, -1).flatMap(inst => ctx.game.cardOf(inst).attacks ?? [])),
    // かじりまくる
    '自分の場の「イッカネズミ」の数ぶんのダメカンを、相手のポケモン全員に、それぞれのせる。': {
        after: ctx => {
            const count = ctx.game.inPlay(ctx.player).filter(pokemon => top(ctx.game, pokemon).name === 'イッカネズミ').length;
            ctx.game.inPlay(ctx.opponent).forEach(pokemon => counter(ctx, pokemon, count));
        }
    },
    // かせきおとし
    'のぞむなら、自分の手札から「なぞの化石」を1枚選び、トラッシュする。その場合、120ダメージ追加。': {
        before: ctx => {
            const { game, player } = ctx;
            const fossil = player.hand.find(inst => game.cardName(inst) === 'なぞの化石');
            if (!fossil) return;
            confirm(ctx, '手札の「なぞの化石」をトラッシュして、120ダメージ追加しますか？', 'optional-discard', () => true, () => {
                game.moveCard(player.hand, player.discard, fossil);
                ctx.damage += 120;
            });
        },
        expected: ctx => ctx.damage + (ctx.player.hand.some(inst => ctx.game.cardName(inst) === 'なぞの化石') ? 120 : 0)
    },
    // かせきたんさく
    '自分のトラッシュから「なぞの化石」と「めずらしい化石」を合計4枚まで選び、相手に見せて、山札にもどして切る。': {
        after: ctx => {
            const { game, player } = ctx;
            const candidates = player.discard.filter(inst => ['なぞの化石', 'めずらしい化石'].includes(game.cardName(inst)));
            pickCards(ctx, candidates, { min: game.followsCardPickup ? 1 : 0, max: 4, title: '山札にもどす化石を選ぶ' }, selected => {
                selected.forEach(inst => game.moveCard(player.discard, player.deck, inst));
                if (selected.length) {
                    game.log(`山札にもどしたカード：${namesOf(game, selected)}`);
                    game.shuffleDeck(player);
                }
            });
        }
    },
    // かたきうち
    '前の相手の番に、自分のポケモンがきぜつしていたなら、120ダメージ追加。': bonus(ctx => ctx.player.knockedOutOnOpponentTurn === ctx.game.turn - 1, 120),
    // がんくつタックル
    '次の相手の番、このポケモンはワザのダメージを受けない。前の自分の番に、自分のポケモンが「がんくつタックル」を使っていたなら、このワザは使えない。': {
        canUse: (game, player) => !usedBefore(game, player.lastAttack, 'がんくつタックル'),
        after: ctx => ctx.game.addEffect(ctx.attacker, 'preventDamage', ctx.game.turn + 1)
    },
    // がんぺきバッシュ
    '次の相手の番、このポケモンが進化ポケモンから受けるワザのダメージは「-100」される。': {
        after: ctx => lasting(ctx, ctx.attacker, 'bash', ctx.game.turn + 1, is => ({
            damageTaken: (g, source, attackCtx, target) => (!attackCtx.ignoreEffects && is(g, target) && top(g, attackCtx.attacker).stage > 0 ? -100 : 0)
        }))
    },
    // きしにはこぶ
    '自分または相手のトラッシュからたねポケモンを1枚選び、持ち主のベンチに出す。': {
        after: ctx => {
            const { game } = ctx;
            const fits = owner => owner.discard.filter(inst => { const card = game.cardOf(inst); return card.stage === 0 && game.canBePutOnBench(card); });
            const candidates = both(ctx).filter(owner => owner.bench.length < game.benchLimit(owner)).flatMap(fits);
            pickCards(ctx, candidates, { min: 1, max: 1, title: '持ち主のベンチに出すたねポケモンを選ぶ', purpose: 'bench-basic' }, ([inst]) => {
                if (!inst) return;
                const owner = both(ctx).find(player => player.discard.includes(inst));
                putOnBench(ctx, owner, owner.discard, inst);
            });
        }
    },
    // きゅういんショック
    '相手のベンチポケモンを1匹選び、バトルポケモンと入れ替える。その後、新しく出てきたポケモンに60ダメージ。コインを1回投げオモテなら、そのポケモンをマヒにする。': {
        after: ctx => {
            const { game, opponent } = ctx;
            pickPokemon(ctx, opponent.bench, { title: 'バトル場に出す相手のベンチポケモンを選ぶ', purpose: 'boss-target' }, ([target]) => {
                game.switchActive(opponent, target);
                if (opponent.active !== target) return;
                ctx.defender = target;
                game.dealAttackDamage(ctx, target, 60);
                if (game.flipCoin() && canAffect(ctx, target, 'condition')) game.addCondition(target, 'paralyzed');
            });
        }
    },
    // くいあらす
    '自分の場の「アイアント」の数ぶん、相手の山札を上からトラッシュする。': {
        after: ctx => ctx.game.millDeck(ctx.opponent, ctx.game.inPlay(ctx.player).filter(pokemon => top(ctx.game, pokemon).name === 'アイアント').length)
    },
    // こうきあつブラスト
    '場に出ている「スタジアム」をトラッシュする。トラッシュできないなら、このワザは失敗。': {
        before: ctx => {
            if (!ctx.game.stadium) fail(ctx);
            else ctx.game.discardStadium();
        },
        expected: ctx => (ctx.game.stadium ? ctx.damage : 0)
    },
    // こっとうあつめ
    '自分のトラッシュから「グッズ」と「ポケモンのどうぐ」を合計2枚まで選び、相手に見せて、手札に加える。': {
        after: ctx => toHandFromDiscard(ctx, card => trainerOf('item')(card) || trainerOf('tool')(card), 2, 'トラッシュから手札に加えるグッズ・どうぐを選ぶ')
    },
    // ごうわんラリアット
    'のぞむなら、100ダメージ追加。その場合、次の自分の番、このポケモンはワザが使えない。': {
        before: ctx => confirm(ctx, '100ダメージ追加しますか？（次の自分の番、ワザが使えなくなる）', 'optional-bonus',
            () => Boolean(ctx.defender) && hpLeft(ctx.game, ctx.defender) > ctx.damage, () => {
                ctx.damage += 100;
                ctx.game.addEffect(ctx.attacker, 'cannotAttack', ctx.game.turn + 2);
            }),
        expected: ctx => ctx.damage + 100
    },
    // ごっつあんプリファイ
    'このワザのダメージで、相手のポケモンがきぜつしたなら、サイドを1枚多くとる。': { after: ctx => extraPrizesOnKnockout(ctx, ctx.defender, 1) },
    // さくしのぐんばい
    '相手のバトルポケモンが持っているワザを1つ選ぶ。次の相手の番、このワザを受けたポケモンは、選ばれたワザが使えない。': lockAttack,
    // さじんふんしゃ
    'このポケモンについているエネルギーを2個選び、トラッシュする。その後、相手のバトルポケモンと、ついているすべてのカードを、相手の山札にもどして切る。': {
        after: ctx => dropUnits(ctx, 2, 'トラッシュするエネルギーを2個選ぶ',
            () => { if (ctx.defender && ctx.opponent.active === ctx.defender) removeAll(ctx, ctx.defender, 'deck'); })
    },
    // さるしばい
    '相手のトラッシュにあるサポートを1枚選び、その効果を、このワザの効果として使う。': {
        after: ctx => {
            const { game, player, opponent } = ctx;
            const supporters = opponent.discard.filter(inst => {
                const card = game.cardOf(inst);
                return trainerOf('supporter')(card) && card.supported && card.canPlay(game, player);
            });
            pickCards(ctx, supporters, { min: 1, max: 1, title: 'このワザの効果として使うサポートを選ぶ', purpose: 'copy-supporter' }, ([inst]) => {
                if (!inst) return;
                const card = game.cardOf(inst);
                game.log(`${card.name}の効果を、このワザの効果として使う`);
                card.play(game, player, inst);
            });
        }
    },
    // しっぽづり
    'コインを1回投げオモテなら、自分の山札から好きなカードを1枚選び、手札に加える。そして山札を切る。ウラなら、自分の手札を1枚選び、トラッシュする。': {
        after: ctx => {
            const { game, player } = ctx;
            if (game.flipCoin()) {
                search(ctx, () => true, 1, '手札に加えるカードを選ぶ', selected => game.addToHand(player, selected));
                return;
            }
            pickCards(ctx, player.hand, { min: 1, max: 1, title: 'トラッシュする手札を選ぶ', purpose: 'discard-hand' },
                selected => selected.forEach(inst => game.moveCard(player.hand, player.discard, inst)));
        }
    },
    // しゅうげきしれい
    '自分のベンチの「ミツハニー」を1匹選び、そのポケモンと、ついているすべてのカードを、山札にもどして切る。山札にもどせないなら、このワザは失敗。': {
        canUse: (game, player) => player.bench.some(pokemon => top(game, pokemon).name === 'ミツハニー'),
        before: ctx => {
            const list = ctx.player.bench.filter(pokemon => top(ctx.game, pokemon).name === 'ミツハニー');
            if (list.length === 0) {
                fail(ctx);
                return;
            }
            pickPokemon(ctx, list, { title: '山札にもどす「ミツハニー」を選ぶ', purpose: 'return-own' }, ([target]) => removeAll(ctx, target, 'deck'));
        }
    },
    // じょおうのかかと
    '次の相手の番、このワザを受けたポケモンは、手札から出すポケモンに進化できない。': {
        after: ctx => onDefender(ctx, 'noEvolve', ctx.game.turn + 1, is => ({
            blockEvolve: (g, source, player, target) => (is(g, target) ? 'このポケモンは、この番、手札から出すポケモンに進化できません' : null)
        }))
    },
    // じわじわおとす
    '次の相手の番の終わりに、このワザを受けたポケモンはきぜつする。': delayed('dropKnockout', (game, target) => { if (hpLeft(game, target) > 0) game.putDamage(target, hpLeft(game, target)); }),
    // ディレイドアシッド
    '次の相手の番の終わりに、このワザを受けたポケモンにダメカンを12個のせる。': delayed('delayedAcid', (game, target) => game.putDamage(target, 120)),
    // そだてじょうず
    '自分の場のポケモン1匹から進化するカードを、自分の山札から1枚選び、そのポケモンにのせて進化させる。そして山札を切る。': {
        after: ctx => evolveFromDeck(ctx, 1)
    },
    // つきよのきせき
    'コインを3回投げ、オモテの数ぶんまで自分のポケモンを選ぶ。その後、選んだポケモンから進化するカードを、自分の山札から1枚ずつ選び、それぞれにのせて進化させる。そして山札を切る。': {
        after: ctx => evolveFromDeck(ctx, flips(ctx.game, 3), { upTo: true })
    },
    // たいかこうせん
    '相手の進化しているバトルポケモンから、「進化カード」を1枚はがして退化させる。はがしたカードは、相手の手札にもどす。': {
        after: ctx => {
            const { game, defender } = ctx;
            if (!defender || defender.cards.length < 2 || !canAffect(ctx, defender, 'devolve')) return;
            if (game.devolve(defender, 1, 'hand').length > 0) defender.evolvedFrom = null;
        }
    },
    // だましうち
    '相手のポケモン1匹に、50ダメージ。このワザのダメージは、弱点・抵抗力と、ダメージを受けるポケモンにかかっている効果を計算しない。': piercing(50),
    // つかみほうだい
    'ウラが出るまでコインを投げ、オモテの数ぶんまで、自分の山札から好きなカードを選び、手札に加える。そして山札を切る。': {
        after: ctx => {
            let heads = 0;
            while (ctx.game.flipCoin()) heads++;
            if (heads > 0) search(ctx, () => true, heads, '手札に加えるカードを選ぶ', selected => ctx.game.addToHand(ctx.player, selected));
        }
    },
    // つっぱりニードル
    '次の相手の番、このポケモンは特性を持つポケモン（「ヤナッキー」をのぞく）からワザのダメージを受けない。': shield('needle', (game, pokemon) => Boolean(top(game, pokemon).ability) && !game.abilitySuppressed(pokemon) && top(game, pokemon).name !== 'ヤナッキー'),
    // つむじかぜ
    '相手のバトルポケモンと、ついているすべてのカードを、相手の山札にもどして切る。': {
        after: ctx => { if (ctx.defender) removeAll(ctx, ctx.defender, 'deck'); }
    },
    // てらす
    '自分の山札を上から1枚見て、もとにもどす。のぞむなら、そのカードを山札の下にもどす。': {
        after: ctx => {
            const { game, player } = ctx;
            if (player.deck.length === 0) return;
            const name = game.cardName(player.deck[0]);
            game.log(`山札の上：${name}`, { to: player.id });
            confirm(ctx, `山札の上は${name}。山札の下にもどしますか？`, 'optional-bottom', () => false, () => player.deck.push(player.deck.shift()));
        }
    },
    // とのさまおんど
    '自分のベンチにそれぞれ、「ニョロモ」がいるなら60ダメージ追加、「ニョロゾ」がいるなら90ダメージ追加、「ニョロボン」がいるなら120ダメージ追加。': {
        before: ctx => { ctx.damage += songBonus(ctx); },
        expected: ctx => ctx.damage + songBonus(ctx)
    },
    // とびこみアッパー
    '次の相手の番、このポケモンが受けるワザのダメージは「+50」される。': { after: ctx => ctx.game.addEffect(ctx.attacker, 'damageIncrease', ctx.game.turn + 1, { amount: 50 }) },
    // どせきほう
    '自分の山札を上から1枚トラッシュし、そのカードがエネルギーなら、100ダメージ追加。その後、トラッシュしたエネルギーをこのポケモンにつける。': {
        before: ctx => {
            const { game, player, attacker } = ctx;
            const inst = player.deck[0];
            if (!inst) return;
            game.millDeck(player, 1);
            if (!isEnergy(game.cardOf(inst)) || !player.discard.includes(inst)) return;
            ctx.damage += 100;
            game.removeCard(player.discard, inst);
            attacker.energies.push(inst);
            game.log(`${top(game, attacker).name}に${game.cardName(inst)}をつけた`);
        }
    },
    // どっすんなだれ
    '自分の山札を上から5枚トラッシュし、その中にあるにげるためのエネルギーが4個のポケモンの枚数×80ダメージ。': {
        before: ctx => {
            const { game, player } = ctx;
            const milled = player.deck.slice(0, 5);
            game.millDeck(player, 5);
            ctx.damage = milled.filter(inst => { const card = game.cardOf(inst); return isPokemon(card) && card.retreat === 4; }).length * 80;
        },
        expected: () => 80
    },
    // どっちかフェイス
    '自分または相手のどちらかを選び、選ばれたプレイヤーは、手札をすべて山札にもどして切る。その後、選ばれたプレイヤーは山札を4枚引く。': {
        after: ctx => pickOption(ctx, ['自分', '相手'], {
            title: '手札を入れ替えるプレイヤーを選ぶ', cpu: () => (ctx.opponent.hand.length > 4 ? 1 : 0)
        }, index => {
            const target = both(ctx)[index];
            ctx.game.shuffleHandIntoDeck(target);
            ctx.game.draw(target, 4);
        })
    },
    // はじけるいななき
    '相手がすでにとったサイドの枚数ぶんまで、自分のトラッシュから「基本エネルギー」を選び、自分のポケモンに好きなようにつける。': {
        after: ctx => fromDiscard(ctx, card => isBasicEnergy(card), ctx.game.prizesTaken(ctx.opponent), 'つける基本エネルギーを選ぶ', selected => {
            selected.forEach(inst => ctx.game.removeCard(ctx.player.discard, inst));
            ctx.game.attachAnyWay(ctx.player, selected, () => true, 'attach-energy-target');
        }, 'attach-energy-card')
    },
    // はりきりキック
    '相手の場に「ポケモンVMAX」がいるなら、90ダメージ追加。': bonus(ctx => ctx.game.inPlay(ctx.opponent).some(pokemon => top(ctx.game, pokemon).rule === 'vmax'), 90),
    // オラクルプレス
    '次の相手の番、このポケモンは相手のポケモンが使うワザの効果を受けない。': {
        after: ctx => lasting(ctx, ctx.attacker, 'oracle', ctx.game.turn + 1, is => ({
            preventEffects: (g, source, attackCtx, target) => is(g, target)
        }))
    },
    // ひじょうのつばさ
    'のぞむなら、このポケモンをベンチの「ヤミカラス」と入れ替える。': {
        after: ctx => {
            const { game, player, attacker } = ctx;
            const list = player.bench.filter(pokemon => top(game, pokemon).name === 'ヤミカラス');
            if (list.length === 0 || player.active !== attacker) return;
            confirm(ctx, 'ベンチの「ヤミカラス」と入れ替えますか？', 'optional-switch', () => false,
                () => pickPokemon(ctx, list, { title: '入れ替える「ヤミカラス」を選ぶ', purpose: 'switch' }, ([target]) => game.switchActive(player, target)));
        }
    },
    // ひっかきまわす
    'コインを2回投げる。オモテが出たなら、相手の手札を見て、その中からカードをオモテの数ぶん選び、選んだカードを好きな順番に入れ替えて、相手の山札の下にもどす。': {
        after: ctx => {
            const { game, player, opponent } = ctx;
            const heads = flips(game, 2);
            if (heads === 0) return;
            game.revealHand(opponent, player);
            const step = rest => {
                if (rest === 0 || opponent.hand.length === 0) return;
                pickCards(ctx, [...opponent.hand], { min: 1, max: 1, title: '相手の山札の下にもどすカードを選ぶ', purpose: 'opponent-hand-to-bottom' }, ([inst]) => {
                    if (!inst) return;
                    game.moveCard(opponent.hand, opponent.deck, inst);
                    step(rest - 1);
                });
            };
            step(heads);
        }
    },
    // ひゃっきやこう
    '自分の山札を上から6枚オモテにする。その中にある[超]ポケモンの数×60ダメージ。オモテにした[超]ポケモンは山札にもどして切る。残りのカードはトラッシュする。': {
        before: ctx => {
            const { game, player } = ctx;
            const revealed = player.deck.splice(0, 6);
            game.log(`山札を上から${revealed.length}枚オモテにした（${namesOf(game, revealed)}）`);
            const ghosts = revealed.filter(inst => { const card = game.cardOf(inst); return isPokemon(card) && card.type === 'psychic'; });
            ctx.damage = ghosts.length * 60;
            player.discard.push(...revealed.filter(inst => !ghosts.includes(inst)));
            player.deck.push(...ghosts);
            game.shuffleDeck(player);
        },
        expected: () => 60
    },
    // ふきつなことだま
    '相手の手札を見る。相手の手札が4枚以上あるなら、その枚数が3枚になるまでカードを選び、選んだカードを相手の山札にもどして切る。': {
        after: ctx => {
            const { game, player, opponent } = ctx;
            game.revealHand(opponent, player);
            const count = opponent.hand.length - 3;
            if (count <= 0) return;
            pickCards(ctx, [...opponent.hand], { min: count, max: count, title: `相手の山札にもどすカードを${count}枚選ぶ`, purpose: 'discard-opponent-hand' }, selected => {
                selected.forEach(inst => game.moveCard(opponent.hand, opponent.deck, inst));
                game.shuffleDeck(opponent);
            });
        }
    },
    // ふたこぶボルト
    'のぞむなら、このポケモンについている[L]エネルギーを2枚までトラッシュし、その枚数×80ダメージ追加。': {
        before: ctx => dropOwn(ctx, ofType(ctx, 'lightning'), { max: 2, title: 'トラッシュする雷エネルギーを選ぶ（1枚につき80ダメージ追加）' },
            moved => { ctx.damage += moved.length * 80; }),
        expected: ctx => ctx.damage + Math.min(2, ctx.game.countEnergyOfType(ctx.attacker, 'lightning')) * 80
    },
    // ふりこであやつる
    'コインを1回投げオモテなら、相手の場のポケモンが持っているワザを1つ選び、このワザとして使う。': copyAttack(ctx => attacksInPlay(ctx, ctx.opponent), { coin: true }),
    // ふんか
    'おたがいの山札を上から1枚ずつトラッシュし、その中にあるエネルギーの枚数×100ダメージ追加。': {
        before: ctx => {
            const { game } = ctx;
            const tops = both(ctx).map(player => ({ player, inst: player.deck[0] })).filter(entry => entry.inst);
            tops.forEach(entry => game.millDeck(entry.player, 1));
            // 効果でトラッシュされなかったカードは数えない
            ctx.damage += tops.filter(entry => entry.player.discard.includes(entry.inst) && isEnergy(game.cardOf(entry.inst))).length * 100;
        }
    },
    // ふんばりクロー
    '次の相手の番、このポケモンのHPがまんたんの状態で、このポケモンがワザのダメージを受けてきぜつするとき、このポケモンはきぜつせず、残りHPが「10」の状態で場に残る。': {
        after: ctx => lasting(ctx, ctx.attacker, 'endure', ctx.game.turn + 1, is => ({
            preventKnockout: (g, source, pokemon, player, { byAttack }) => {
                const hit = g.currentAttack?.dealt ?? 0;
                // ダメージを受ける前の HP がまんたんのときだけ
                if (!byAttack || !is(g, pokemon) || g.currentAttack?.defender !== pokemon || pokemon.damage !== hit) return false;
                pokemon.damage = g.maxHp(pokemon) - 10;
                return true;
            }
        }))
    },
    // ぶきみなうたごえ
    '相手のポケモン全員に、それぞれダメカンを2個のせる。': { after: ctx => ctx.game.inPlay(ctx.opponent).forEach(pokemon => counter(ctx, pokemon, 2)) },
    // トリックステップ
    'のぞむなら、相手のバトルポケモンについているエネルギーを1個選び、相手のベンチポケモンにつけ替える。': {
        after: ctx => confirm(ctx, '相手のエネルギーをつけ替えますか？', 'optional-move-energy', () => true, () => shiftDefenderEnergy(ctx))
    },
    // データはじき
    'コインを1回投げオモテなら、相手のバトルポケモンについているエネルギーを1個選び、相手のベンチポケモンにつけ替える。': { after: ctx => { if (ctx.game.flipCoin()) shiftDefenderEnergy(ctx); } },
    // ぶちまける
    '自分の手札をすべてトラッシュし、トラッシュした枚数が5枚以上なら、150ダメージ追加。': {
        before: ctx => {
            const count = ctx.player.hand.length;
            ctx.game.discardHand(ctx.player);
            if (count >= 5) ctx.damage += 150;
        },
        expected: ctx => ctx.damage + (ctx.player.hand.length >= 5 ? 150 : 0)
    },
    // ぶんきけいさん
    '自分または相手の山札を上から4枚見て、好きな順番に入れ替えて、山札の上にもどす。': reorderEither(4),
    // みらいよち
    '自分または相手の山札を上から3枚見て、好きな順番に入れ替えて、山札の上にもどす。': reorderEither(3),
    // レーダー
    '自分の山札を上から4枚見て、好きな順番に入れ替えて、山札の上にもどす。': { after: ctx => reorder(ctx, ctx.player, 4) },
    // べっとりプレス
    '次の相手の番、このワザを受けたポケモンは、にげるためのエネルギーが、1個ぶん多くなる。': heavier(0, 1),
    // ほうふく
    '次の相手の番、このポケモンがワザのダメージを受けたとき、受けたダメージぶんのダメカンを、ワザを使ったポケモンにのせる。': {
        after: ctx => lasting(ctx, ctx.attacker, 'revenge', ctx.game.turn + 1, is => ({
            onDamaged: (g, source, attackCtx, target, damage) => { if (is(g, target) && g.ownerOf(attackCtx.attacker)) g.putDamage(attackCtx.attacker, damage); }
        }))
    },
    // ほねふうじ
    '次の相手の番、このワザを受けたポケモンは、手札からポケモンを出して進化できない。': {
        after: ctx => onDefender(ctx, 'noEvolve', ctx.game.turn + 1, is => ({
            blockEvolve: (g, source, player, target) => (is(g, target) ? 'このポケモンは、この番、手札からポケモンを出して進化できません' : null)
        }))
    },
    // まきこみダイブ
    'おたがいのバトルポケモンと、ついているすべてのカードを、トラッシュする。［バトル場に次のポケモンを出すのは自分から。］': bothLeave('discard'),
    // まきこみトラップ
    'おたがいのバトルポケモンと、ついているすべてのカードを、それぞれの山札にもどして切る。［バトル場に次のポケモンを出すのは自分から。］': bothLeave('deck'),
    // まるのみほきゅう
    '自分の山札を上から5枚見て、その中から基本エネルギーを好きなだけ選び、このポケモンにつける。残りのカードは山札にもどして切る。': {
        after: ctx => energiesFromTop(ctx, 5, insts => {
            if (!ctx.game.inPlay(ctx.player).includes(ctx.attacker)) return;
            ctx.attacker.energies.push(...insts);
            if (insts.length) ctx.game.log(`${top(ctx.game, ctx.attacker).name}に${namesOf(ctx.game, insts)}をつけた`);
        })
    },
    // みたまのぼり
    '自分のトラッシュにある基本エネルギーをすべて相手に見せ、その枚数×20ダメージ。その後、見せたエネルギーを山札にもどして切る。': {
        ...perCount(ctx => ctx.player.discard.filter(inst => isBasicEnergy(ctx.game.cardOf(inst))).length, 20),
        after: ctx => {
            const { game, player } = ctx;
            const energies = player.discard.filter(inst => isBasicEnergy(game.cardOf(inst)));
            if (energies.length) game.log(`見せて山札にもどしたカード：${namesOf(game, energies)}`);
            energies.forEach(inst => game.moveCard(player.discard, player.deck, inst));
            game.shuffleDeck(player);
        }
    },
    // みんなでほうでん
    '自分のベンチの{L}ポケモンの数×20ダメージ追加。このワザのダメージは弱点を計算しない。': {
        before: ctx => {
            ctx.damage += ctx.player.bench.filter(pokemon => ctx.game.typesOf(pokemon).includes('lightning')).length * 20;
            ctx.ignoreWeakness = true;
        },
        expected: ctx => ctx.damage + ctx.player.bench.filter(pokemon => ctx.game.typesOf(pokemon).includes('lightning')).length * 20
    },
    // むれのれんけい
    '自分のベンチの「デルビル」全員に、山札から「基本エネルギー」を1枚ずつつける。そして山札を切る。': {
        after: ctx => {
            const { game, player } = ctx;
            const targets = player.bench.filter(pokemon => top(game, pokemon).name === 'デルビル');
            if (targets.length === 0) return;
            search(ctx, card => isBasicEnergy(card), targets.length, 'デルビルにつける基本エネルギーを選ぶ', selected => selected.forEach((inst, index) => {
                targets[index].energies.push(inst);
                game.log(`デルビルに${game.cardName(inst)}をつけた`);
            }), 'attach-energy-card');
        }
    },
    // むれよびのうた
    '自分の山札から[草]ポケモンを1枚選び、相手に見せて、手札に加える。そして山札を切る。後攻プレイヤーの最初の番なら、手札に加えられる[草]ポケモンの枚数は3枚までになる。': {
        after: ctx => {
            const { game, player } = ctx;
            const max = player.turnsTaken === 1 && game.turn === 2 ? 3 : 1;
            search(ctx, card => isPokemon(card) && card.type === 'grass', max, '手札に加える草ポケモンを選ぶ', selected => game.addToHand(player, selected, { reveal: true }));
        }
    },
    // もうじゃのさけび
    '相手のトラッシュにあるポケモンの枚数ぶんのダメカンを、相手のポケモンに好きなようにのせる。その後、相手のトラッシュにあるポケモンをすべて、相手の山札にもどして切る。': {
        after: ctx => {
            const { game, opponent } = ctx;
            const dead = () => opponent.discard.filter(inst => isPokemon(game.cardOf(inst)));
            spreadCounters(ctx, dead().length, () => {
                dead().forEach(inst => game.moveCard(opponent.discard, opponent.deck, inst));
                game.shuffleDeck(opponent);
            });
        }
    },
    // やぶれとっぷう
    'このポケモンと、ついているすべてのカードを、ロストゾーンに置く。': { after: ctx => removeAll(ctx, ctx.attacker, 'lostZone') },
    // やまあさり
    '自分の山札を上から1枚見る。そのカードを手札に加える。または、そのカードをトラッシュし、自分の山札を1枚引く。': {
        after: ctx => {
            const { game, player } = ctx;
            if (player.deck.length === 0) return;
            const name = game.cardName(player.deck[0]);
            game.log(`山札の上：${name}`, { to: player.id });
            pickOption(ctx, ['手札に加える', 'トラッシュして、山札を1枚引く'], { title: `山札の上は${name}` }, index => {
                if (index === 0) game.addToHand(player, [player.deck.shift()]);
                else {
                    game.millDeck(player, 1);
                    game.draw(player, 1);
                }
            });
        }
    },
    // ゆめみのねいろ
    '次の相手の番、このワザを受けたポケモンに、相手が手札からエネルギーをつけたなら、そのポケモンをねむりにする。': {
        after: ctx => onDefender(ctx, 'lullaby', ctx.game.turn + 1, is => ({
            onAttachEnergy: (g, source, player, pokemon) => { if (is(g, pokemon)) g.addCondition(pokemon, 'asleep'); }
        }))
    },
    // らせんごうか
    '自分の山札を上から5枚オモテにする。その中にあるエネルギーの枚数×80ダメージ。オモテにしたエネルギーはトラッシュし、残りのカードは山札にもどして切る。': {
        before: ctx => {
            const { game, player } = ctx;
            const revealed = player.deck.splice(0, 5);
            game.log(`山札を上から${revealed.length}枚オモテにした（${namesOf(game, revealed)}）`);
            const energies = revealed.filter(inst => isEnergy(game.cardOf(inst)));
            ctx.damage = energies.length * 80;
            player.discard.push(...energies);
            player.deck.push(...revealed.filter(inst => !energies.includes(inst)));
            game.shuffleDeck(player);
        },
        expected: () => 80
    },
    // れんけいボルト
    '前の自分の番、このポケモン以外の「れんげき」のポケモンがワザを使っていたなら、90ダメージ追加。': bonus(ctx => {
        const { game, player, attacker } = ctx;
        const last = player.lastAttack?.turn === game.turn ? player.previousAttack : player.lastAttack;
        return Boolean(last) && last.turn < game.turn && last.turn >= game.turn - 2 && last.pokemonId !== attacker.id && game.cardOf({ id: last.cardId }).strike === 'rapid';
    }, 90),
    // れんげきテンタクル
    '自分の手札から「れんげき」のカードを好きなだけ相手に見せて、その枚数×40ダメージ。その後、見せた「れんげき」のカードを山札にもどして切る。': {
        before: ctx => {
            const { game, player } = ctx;
            const rapid = player.hand.filter(inst => game.cardOf(inst).strike === 'rapid');
            pickCards(ctx, rapid, { title: '見せて山札にもどす「れんげき」のカードを選ぶ（1枚につき40ダメージ）', purpose: 'reveal-hand' }, selected => {
                ctx.damage = selected.length * 40;
                selected.forEach(inst => game.moveCard(player.hand, player.deck, inst));
                if (selected.length) {
                    game.log(`見せたカード：${namesOf(game, selected)}`);
                    game.shuffleDeck(player);
                }
            });
        },
        expected: ctx => ctx.player.hand.filter(inst => ctx.game.cardOf(inst).strike === 'rapid').length * 40
    },
    // れんぞくはどうだん
    'このポケモンについている[F]エネルギーをすべてトラッシュし、その枚数×60ダメージ追加。': {
        before: ctx => dropOwn(ctx, ofType(ctx, 'fighting'), { min: 99, title: 'トラッシュする闘エネルギー' }, moved => { ctx.damage += moved.length * 60; }),
        expected: ctx => ctx.damage + ctx.game.countEnergyOfType(ctx.attacker, 'fighting') * 60
    },
    // れんだんスター
    'このポケモンについている[水]エネルギーを好きなだけトラッシュし、その枚数ぶん、相手のポケモンを選ぶ（1匹を2回以上選べる）。その後、選んだポケモン全員に、弱点・抵抗力を計算せず、選んだ回数×30ダメージ。': {
        after: ctx => dropOwn(ctx, ofType(ctx, 'water'), { title: 'トラッシュする水エネルギーを選ぶ（1枚につき1回30ダメージ）' }, moved => {
            const { game, opponent } = ctx;
            const hits = new Map();
            const step = rest => {
                if (rest === 0) {
                    ctx.ignoreWeakness = true;
                    ctx.ignoreResistance = true;
                    hits.forEach((count, pokemon) => game.dealAttackDamage(ctx, pokemon, count * 30));
                    return;
                }
                pickPokemon(ctx, game.inPlay(opponent), { title: `30ダメージを与えるポケモンを選ぶ（残り${rest}回）`, amount: 30 }, ([target]) => {
                    hits.set(target, (hits.get(target) ?? 0) + 1);
                    step(rest - 1);
                });
            };
            step(moved.length);
        })
    },
    // わらわらあつまる
    '自分の山札から「ケムッソ」「カラサリス」「アゲハント」「マユルド」「ドクケイル」を好きなだけ選び、相手に見せて、手札に加える。そして山札を切る。': {
        after: ctx => search(ctx, card => ['ケムッソ', 'カラサリス', 'アゲハント', 'マユルド', 'ドクケイル'].includes(card.name), 60, '手札に加えるポケモンを選ぶ',
            selected => ctx.game.addToHand(ctx.player, selected, { reveal: true }))
    },
    // アイシクルソール
    '相手のポケモン1匹に、そのポケモンの残りHPが「30」になるように、ダメカンをのせる。': {
        after: ctx => pickPokemon(ctx, ctx.game.inPlay(ctx.opponent).filter(pokemon => hpLeft(ctx.game, pokemon) > 30), { title: '残りHPを30にするポケモンを選ぶ' },
            ([target]) => counter(ctx, target, Math.ceil((hpLeft(ctx.game, target) - 30) / 10)))
    },
    // アレルギーストーム
    'コインを1回投げオモテなら、次の相手の番、相手は手札からサポートを出して使えない。ウラなら、次の相手の番、相手は手札からグッズを出して使えない。': {
        after: ctx => ctx.game.addPlayerEffect(ctx.opponent, ctx.game.flipCoin() ? 'supporterLock' : 'itemLock', ctx.game.turn + 1)
    },
    // アンガーグラッジ
    'このポケモンにダメカンを12個までのせ、のせた数×20ダメージ。': selfCounters(12),
    // エナジーガーデン
    '自分の山札から、それぞれちがうタイプの基本エネルギーを3枚まで選び、自分のポケモンに好きなようにつける。そして山札を切る。': {
        after: ctx => searchDistinct(ctx, card => isBasicEnergy(card), card => card.energyType, 3, 'つける基本エネルギーを選ぶ（それぞれ違うタイプ）',
            chosen => ctx.game.attachAnyWay(ctx.player, chosen, () => true, 'attach-energy-target'))
    },
    // エネしゃりん
    'このポケモンについているエネルギーを2個選び、ベンチポケモン1匹につけ替える。': {
        after: ctx => {
            const { game, player, attacker } = ctx;
            if (player.bench.length === 0 || !game.ownerOf(attacker)) return;
            const move = selected => {
                if (selected.length) pickPokemon(ctx, player.bench, { title: 'つけ替える先を選ぶ', purpose: 'energy-switch-target' },
                    ([target]) => selected.forEach(inst => game.moveEnergy(attacker, target, inst)));
            };
            if (needsUnitChoice(game, attacker, null)) {
                chooseEnergyUnits(game, attacker, { type: null, count: 2, chooser: player, title: 'つけ替えるエネルギーを選ぶ', purpose: 'move-energy', done: move });
                return;
            }
            pickCards(ctx, attacker.energies, { min: 2, max: 2, title: 'つけ替えるエネルギーを2個選ぶ', purpose: 'move-energy' }, move);
        }
    },
    // カラフルグラフィティ
    '自分の手札から基本エネルギーを好きなだけトラッシュし、トラッシュした基本エネルギーのタイプの数×40ダメージ。': {
        before: ctx => {
            const { game, player } = ctx;
            const basics = player.hand.filter(inst => isBasicEnergy(game.cardOf(inst)));
            const onePerType = () => basics.map((inst, index) => ({ type: game.cardOf(inst).energyType, index }))
                .filter((entry, i, list) => list.findIndex(other => other.type === entry.type) === i).map(entry => entry.index);
            pickCards(ctx, basics, { title: 'トラッシュする基本エネルギーを選ぶ（タイプの数×40ダメージ）', purpose: 'discard-hand-energy', cpu: onePerType }, selected => {
                ctx.damage = new Set(selected.map(inst => game.cardOf(inst).energyType)).size * 40;
                selected.forEach(inst => game.moveCard(player.hand, player.discard, inst));
            });
        },
        expected: ctx => new Set(ctx.player.hand.map(inst => ctx.game.cardOf(inst)).filter(card => isBasicEnergy(card)).map(card => card.energyType)).size * 40
    },
    // カラフルフレンズ
    '自分の山札から、それぞれちがうタイプのポケモンを3枚まで選び、相手に見せて、手札に加える。そして山札を切る。': {
        after: ctx => searchDistinct(ctx, isPokemon, card => card.type, 3, '手札に加えるポケモンを選ぶ（それぞれ違うタイプ）',
            chosen => { if (chosen.length) ctx.game.addToHand(ctx.player, chosen, { reveal: true }); })
    },
    // ガイアパンク
    '自分の場のポケモンについているエネルギーを3個選び、トラッシュする。': {
        after: ctx => {
            const { game, player } = ctx;
            const entries = game.inPlay(player).flatMap(pokemon => pokemon.energies.map(inst => ({ pokemon, inst })));
            const drop = selected => selected.forEach(inst => game.removeEnergy(entries.find(entry => entry.inst === inst).pokemon, inst, 'discard'));
            const holders = game.inPlay(player).filter(pokemon => pokemon.energies.length > 0);
            if (needsUnitChoice(game, holders, null)) {
                chooseEnergyUnits(game, holders, { type: null, count: 3, chooser: player, title: 'トラッシュするエネルギーを選ぶ', purpose: 'discard-own-energy', done: drop });
                return;
            }
            pickCards(ctx, entries.map(entry => entry.inst), { min: 3, max: 3, title: 'トラッシュするエネルギーを3個選ぶ', purpose: 'discard-own-energy' }, drop);
        }
    },
    // ガベージアタック
    'おたがいのロストゾーンにある「ポケモンのどうぐ」の枚数×20ダメージ。': perCount(ctx => both(ctx).flatMap(player => player.lostZone).filter(inst => trainerOf('tool')(ctx.game.cardOf(inst))).length, 20),
    // ギガントバッシュ
    '次の相手の番、このポケモンは「ポケモンVMAX」からワザのダメージを受けない。': shield('noVmax', (game, pokemon) => top(game, pokemon).rule === 'vmax'),
    // フロストウォール
    '次の相手の番、このポケモンは進化ポケモンからワザのダメージを受けない。': shield('noEvolved', (game, pokemon) => top(game, pokemon).stage > 0),
    // クラッドローリング
    'のぞむなら、ダメージを与えたあとに、このポケモンについている「ブーストエナジー未来」をトラッシュする。その場合、次の相手の番、このポケモンが受けるワザのダメージは「-150」される。': {
        after: ctx => {
            const { game, attacker } = ctx;
            const booster = game.toolsOf(attacker).find(inst => compact(game.cardName(inst)) === 'ブーストエナジー未来');
            if (!booster) return;
            confirm(ctx, '「ブーストエナジー 未来」をトラッシュしますか？（次の相手の番、受けるダメージ-150）', 'optional-discard', () => true, () => {
                game.discardTool(attacker, booster);
                game.addEffect(attacker, 'damageReduction', game.turn + 1, { amount: 150 });
            });
        }
    },
    // クリティカルバイト
    '相手のポケモン1匹に、30ダメージ。このワザのダメージで、相手のポケモンがきぜつしたなら、サイドを2枚多くとる。［ベンチは弱点・抵抗力を計算しない。］': {
        after: ctx => pickPokemon(ctx, ctx.game.inPlay(ctx.opponent), { title: '30ダメージを与えるポケモンを選ぶ', amount: 30 }, ([target]) => {
            ctx.game.dealAttackDamage(ctx, target, 30);
            extraPrizesOnKnockout(ctx, target, 2);
        })
    },
    // クレセントグロウ
    '自分の山札から[超]エネルギーを1枚選び、自分のポケモンにつける。そして山札を切る。後攻プレイヤーの最初の番なら、つけられる枚数は3枚までになり、自分のポケモン1匹につける。': {
        after: ctx => {
            const { game, player } = ctx;
            const max = player.turnsTaken === 1 && game.turn === 2 ? 3 : 1;
            search(ctx, card => isBasicEnergy(card, 'psychic'), max, 'つける超エネルギーを選ぶ', selected => attachAll(ctx, selected, game.inPlay(player)), 'attach-energy-card');
        }
    },
    // グラグラウェーブ
    '次の相手の番、このワザを受けたポケモンは、ワザを使うためのエネルギーとにげるためのエネルギーが、それぞれ【無】エネルギー1個ぶん多くなる。': heavier(1, 1),
    // ベトベトジェイル
    '次の相手の番、このワザを受けたポケモンは、ワザを使うためのエネルギーとにげるためのエネルギーが、それぞれ[C]エネルギー1個ぶん多くなる。': heavier(1, 1),
    // グリッターアイズ
    '自分のトラッシュに「リップ」があるなら、70ダメージ追加。': bonus(ctx => ctx.player.discard.some(inst => ctx.game.cardName(inst) === 'リップ'), 70),
    // ゲノムハック
    '相手のバトルポケモンが持っているワザを1つ選び、このワザとして使う。': copyAttack(ctx => (ctx.defender ? top(ctx.game, ctx.defender).attacks : [])),
    // マネマネごっこ
    '相手は相手自身の場のポケモンが持っているワザを1つ選ぶ。選ばれたワザをこのワザとして使う。': copyAttack(ctx => attacksInPlay(ctx, ctx.opponent), { chooser: ctx => ctx.opponent }),
    // コロニーラッシュ
    '自分のベンチの{G}エネルギーがついているポケモンの数×40ダメージ追加。': {
        before: ctx => { ctx.damage += grassBench(ctx) * 40; },
        expected: ctx => ctx.damage + grassBench(ctx) * 40
    },
    // ゴージャスサーフ
    'このポケモンについている{M}エネルギーの数ぶんコインを投げ、オモテの数×80ダメージ。': {
        before: ctx => { ctx.damage = flips(ctx.game, ctx.game.countEnergyOfType(ctx.attacker, 'metal')) * 80; },
        expected: ctx => ctx.game.countEnergyOfType(ctx.attacker, 'metal') * 40
    },
    // サイコレーザー
    'このポケモンについている[超]エネルギーをすべてトラッシュし、相手のポケモン1匹に、120ダメージ。［ベンチは弱点・抵抗力を計算しない。］': {
        after: ctx => dropOwn(ctx, ofType(ctx, 'psychic'), { min: 99, title: 'トラッシュする超エネルギー' }, () => snipe(ctx, ctx.game.inPlay(ctx.opponent), 120))
    },
    // サドンシャウト
    '相手のバトルポケモンと、ついているすべてのカードを、トラッシュする。この番、このポケモンが「ドゴーム」から進化していないなら、このワザは失敗。': {
        after: ctx => {
            if (ctx.game.evolvedThisTurnFrom(ctx.attacker, 'ドゴーム') && ctx.defender) removeAll(ctx, ctx.defender, 'discard');
            else fail(ctx);
        }
    },
    // サンサンビーム
    'のぞむなら、自分の手札からエネルギーを3枚までトラッシュし、その枚数×70ダメージ追加。': {
        before: ctx => {
            const { game, player } = ctx;
            pickCards(ctx, player.hand.filter(inst => isEnergy(game.cardOf(inst))), { max: 3, title: 'トラッシュするエネルギーを選ぶ（1枚につき70ダメージ追加）', purpose: 'discard-hand-energy' }, selected => {
                ctx.damage += selected.length * 70;
                selected.forEach(inst => game.moveCard(player.hand, player.discard, inst));
            });
        },
        expected: ctx => ctx.damage + Math.min(3, ctx.player.hand.filter(inst => isEnergy(ctx.game.cardOf(inst))).length) * 70
    },
    // ザッパーキック
    'のぞむなら、このポケモンについているエネルギーを、すべてトラッシュする。その場合、相手のバトルポケモンをマヒにする。': {
        after: ctx => confirm(ctx, 'エネルギーをすべてトラッシュして、相手をマヒにしますか？', 'optional-discard',
            () => Boolean(ctx.defender) && hpLeft(ctx.game, ctx.defender) > 0, () => dropOwn(ctx, () => true, { min: 99, title: 'トラッシュするエネルギー' }, () => {
                if (canAffect(ctx, ctx.defender, 'condition')) ctx.game.addCondition(ctx.defender, 'paralyzed');
            }))
    },
    // パラライズボール
    'のぞむなら、このポケモンについているエネルギーを2個トラッシュし、相手のバトルポケモンをマヒにする。': {
        after: ctx => {
            if (ctx.game.energyTotal(ctx.attacker) < 2) return;
            // CPU は、相手がきぜつせず、次の番にエネルギーを1つつければ、また使えるときだけ
            const keeps = () => cpuSmart(ctx.game, ctx.player) && Boolean(ctx.defender) && ctx.game.maxHp(ctx.defender) > ctx.defender.damage
                && ctx.game.energyTotal(ctx.attacker) - 2 >= ctx.attack.cost.length - 1;
            confirm(ctx, 'エネルギーを2個トラッシュして、相手をマヒにしますか？', 'optional-discard', keeps,
                () => dropUnits(ctx, 2, 'トラッシュするエネルギーを2個選ぶ', () => {
                    if (canAffect(ctx, ctx.defender, 'condition')) ctx.game.addCondition(ctx.defender, 'paralyzed');
                }));
        }
    },
    // シンクロキネシス
    'おたがいの手札を見せ合い、その中にそれぞれ同じ名前のカードがあるなら、90ダメージ追加。': {
        before: ctx => {
            const { game, player, opponent } = ctx;
            game.revealHand(opponent, player);
            game.revealHand(player, opponent);
            const mine = new Set(player.hand.map(inst => game.cardName(inst)));
            if (opponent.hand.some(inst => mine.has(game.cardName(inst)))) ctx.damage += 90;
        }
    },
    // スクリームサークル
    '相手のベンチポケモンの数×2個ぶんのダメカンを、相手のバトルポケモンにのせる。': { after: ctx => counter(ctx, ctx.defender, ctx.opponent.bench.length * 2) },
    // セルフォーク
    '相手のベンチポケモン2匹に、それぞれダメカンを3個のせる。': {
        after: ctx => pickPokemon(ctx, ctx.opponent.bench, { count: 2, title: 'ダメカンを3個ずつのせるポケモンを選ぶ', amount: 30 },
            targets => targets.forEach(target => counter(ctx, target, 3)))
    },
    // テクスチャー4
    '[G][R][W][L][P][F][D][M][N]の中からタイプを1つ選ぶ。このワザを受けたポケモンの弱点は、選んだタイプになる。この効果は、このワザを受けたポケモンがバトル場をはなれるまで続く。［弱点は「×2」でダメージ計算をする。］': {
        after: ctx => {
            const types = [['草', 'grass'], ['炎', 'fire'], ['水', 'water'], ['雷', 'lightning'], ['超', 'psychic'], ['闘', 'fighting'], ['悪', 'darkness'], ['鋼', 'metal'], ['ドラゴン', 'dragon']];
            pickOption(ctx, types.map(entry => entry[0]), {
                title: '相手の弱点にするタイプを選ぶ',
                cpu: () => Math.max(0, types.findIndex(entry => ctx.game.typesOf(ctx.attacker).includes(entry[1])))
            }, index => {
                // 前に付けた弱点は、外してから付ける
                if (canAffect(ctx, ctx.defender)) ctx.defender.effects = ctx.defender.effects.filter(effect => !effect.kind.startsWith('texture:'));
                onDefender(ctx, 'texture', FOREVER, is => ({ weaknessOverride: (g, source, pokemon) => (is(g, pokemon) ? types[index][1] : null) }));
            });
        }
    },
    // テングッバイ
    'ダメカンがのっている相手のバトルポケモンと、ついているすべてのカードを、相手の手札にもどす。': {
        after: ctx => {
            const { game, defender } = ctx;
            if (defender && defender.damage > 0 && canAffect(ctx, defender, 'return')) game.returnToHand(ctx.opponent, defender);
        }
    },
    // デグレードビーム
    '相手の進化しているポケモンを1匹選び、「進化カード」を好きなだけはがして退化させる。はがしたカードは、相手の山札にもどして切る。': {
        after: ctx => {
            const { game, opponent } = ctx;
            const evolved = game.inPlay(opponent).filter(pokemon => pokemon.cards.length > 1 && canAffect(ctx, pokemon, 'devolve'));
            pickPokemon(ctx, evolved, { title: '退化させるポケモンを選ぶ', purpose: 'devolve-target' }, ([target]) => {
                const most = target.cards.length - 1;
                pickOption(ctx, range(most).map(n => `${n + 1}枚`), { title: 'はがす枚数を選ぶ', purpose: 'choose-count', cpu: () => most - 1 }, index => {
                    if (game.devolve(target, index + 1, 'deck').length > 0) target.evolvedFrom = null;
                });
            });
        }
    },
    // デデショート
    'このワザは、前の自分の番に「トゲデマル」が「トゲダッシュ」を使っていなければ使えない。相手のバトルポケモンをマヒにする。': {
        canUse: needsPartner('トゲデマル', 'トゲダッシュ'),
        after: ctx => { if (canAffect(ctx, ctx.defender, 'condition')) ctx.game.addCondition(ctx.defender, 'paralyzed'); }
    },
    // ペコボンバー
    'このワザは、前の自分の番に「デデンネ」が「デデショート」を使っていなければ使えない。相手のポケモン全員に、それぞれ60ダメージ。［ベンチは弱点・抵抗力を計算しない。］': {
        canUse: needsPartner('デデンネ', 'デデショート'),
        after: ctx => ctx.game.inPlay(ctx.opponent).forEach(pokemon => ctx.game.dealAttackDamage(ctx, pokemon, 60))
    },
    // ピカストライク
    '前の自分の番、自分の「デデンネ」が「デデショート」を使っていたなら、180ダメージ追加。': bonus(ctx => {
        const { game, player } = ctx;
        const last = player.lastAttack?.turn === game.turn ? player.previousAttack : player.lastAttack;
        return usedBefore(game, last, 'デデショート', 'デデンネ');
    }, 180),
    // トゲダッシュ
    'コインを1回投げオモテなら、次の相手の番、このポケモンがきぜつしても、相手はサイドをとれない。': {
        after: ctx => {
            if (!ctx.game.flipCoin()) return;
            lasting(ctx, ctx.attacker, 'noPrize', ctx.game.turn + 1, is => ({ prizeModifier: (g, source, pokemon) => (is(g, pokemon) ? -99 : 0) }));
        }
    },
    // トライリチャージ
    'コインを3回投げ、オモテの数ぶんまで、自分のトラッシュから基本エネルギーを選び、ベンチポケモンに好きなようにつける。': {
        after: ctx => {
            if (ctx.player.bench.length === 0) return;
            fromDiscard(ctx, card => isBasicEnergy(card), flips(ctx.game, 3), 'ベンチにつける基本エネルギーを選ぶ', selected => {
                selected.forEach(inst => ctx.game.removeCard(ctx.player.discard, inst));
                ctx.game.attachAnyWay(ctx.player, selected, pokemon => pokemon !== ctx.player.active, 'attach-energy-target');
            }, 'attach-energy-card');
        }
    },
    // トラッシュスケッチ
    '自分のトラッシュから「フュージョン」のトレーナーズを2枚まで選び、相手に見せて、手札に加える。': {
        after: ctx => toHandFromDiscard(ctx, card => card.kind === 'trainer' && card.strike === 'fusion', 2, 'トラッシュから手札に加える「フュージョン」のトレーナーズを選ぶ')
    },
    // ドミネートエコー
    '次の相手の番、相手は手札から特殊エネルギーを出してつけられず、スタジアムも出せない。': {
        after: ctx => ctx.game.addPlayerEffect(ctx.opponent, 'specialEnergyStadiumLock', ctx.game.turn + 1, {
            hooks: {
                blockTrainer: (g, source, player, card) => (player === source.player && card.kind === 'trainer' && card.trainerType === 'stadium'
                    ? '次の番は、手札からスタジアムを出せません' : undefined),
                blockAttachEnergy: (g, source, player, pokemon, card) => (player === source.player && !card.basic
                    ? '次の番は、手札から特殊エネルギーをつけられません' : undefined)
            }
        })
    },
    // ドラゴンランチャー
    '自分のベンチの「ドラメシヤ」を、相手の場のポケモンの数ぶんまでトラッシュし、トラッシュした数ぶん、相手のポケモンを選ぶ。その後、選んだポケモン全員に、弱点・抵抗力を計算せず、それぞれ100ダメージ。': {
        after: ctx => {
            const { game, player, opponent } = ctx;
            const bench = player.bench.filter(pokemon => top(game, pokemon).name === 'ドラメシヤ');
            const max = Math.min(bench.length, game.inPlay(opponent).length);
            if (max === 0) return;
            game.promptPokemon({
                player, pokemon: bench, min: 0, max, title: 'トラッシュする「ドラメシヤ」を選ぶ', purpose: 'discard-own-bench',
                // CPU は、エネルギーの少ないものから、できるだけ多く
                cpuAnswer: () => range(bench.length).sort((x, y) => bench[x].energies.length - bench[y].energies.length || x - y).slice(0, max).sort((x, y) => x - y),
                callback: chosen => {
                    if (chosen.length === 0) return;
                    chosen.forEach(pokemon => removeAll(ctx, pokemon, 'discard'));
                    ctx.ignoreWeakness = true;
                    ctx.ignoreResistance = true;
                    snipe(ctx, game.inPlay(opponent), 100, chosen.length);
                }
            });
        }
    },
    // ドローセンス
    '自分の手札が5枚になるように、山札を引く。のぞむなら、山札を引く前に、自分の手札を好きなだけトラッシュする。': {
        after: ctx => {
            const { game, player } = ctx;
            pickCards(ctx, [...player.hand], { title: 'トラッシュする手札を選ぶ（このあと手札が5枚になるまで引く）', purpose: 'discard-own-hand', cpu: () => [] }, selected => {
                selected.forEach(inst => game.moveCard(player.hand, player.discard, inst));
                if (player.hand.length < 5) game.draw(player, 5 - player.hand.length);
            });
        }
    },
    // ニンジャトルネード
    'この番、このポケモンがベンチからバトル場に出ていたなら、このワザは【草】エネルギー1個で使える。': {
        costFor: (game, pokemon) => (pokemon.movedToActiveTurn === game.turn ? ['grass'] : undefined)
    },
    // ハイドロショット
    '相手のポケモン1匹に、このポケモンについている[W]エネルギーの数×20ダメージ。［ベンチは弱点・抵抗力を計算しない。］': {
        after: ctx => {
            const amount = ctx.game.countEnergyOfType(ctx.attacker, 'water') * 20;
            if (amount > 0) snipe(ctx, ctx.game.inPlay(ctx.opponent), amount);
        }
    },
    // ハニーラッシュ
    '自分の手札から「あまいミツ」を好きなだけ相手に見せて、その枚数×60ダメージ。': {
        before: ctx => {
            const honey = ctx.player.hand.filter(inst => ctx.game.cardName(inst) === 'あまいミツ');
            pickCards(ctx, honey, { title: '見せる「あまいミツ」を選ぶ（1枚につき60ダメージ）', purpose: 'reveal-hand' }, selected => {
                ctx.damage = selected.length * 60;
                if (selected.length) ctx.game.log(`見せたカード：${namesOf(ctx.game, selected)}`);
            });
        },
        expected: ctx => ctx.player.hand.filter(inst => ctx.game.cardName(inst) === 'あまいミツ').length * 60
    },
    // バイタルパウダー
    '自分のベンチポケモンを2匹選び、HPをすべて回復する。': {
        after: ctx => pickPokemon(ctx, ctx.player.bench.filter(pokemon => pokemon.damage > 0), { count: 2, title: 'HPをすべて回復するベンチポケモンを選ぶ', purpose: 'potion' },
            targets => targets.forEach(target => ctx.game.heal(target, target.damage)))
    },
    // バイバイフライト
    'このポケモンと、相手のベンチポケモンを1匹選び、それぞれのポケモンと、ついているすべてのカードを、山札にもどして切る。相手のベンチポケモンがいないなら、このワザは失敗。': {
        before: ctx => {
            if (ctx.opponent.bench.length === 0) {
                fail(ctx);
                return;
            }
            pickPokemon(ctx, ctx.opponent.bench, { title: '山札にもどす相手のベンチポケモンを選ぶ', purpose: 'boss-target' }, ([target]) => {
                removeAll(ctx, target, 'deck');
                removeAll(ctx, ctx.attacker, 'deck');
            });
        }
    },
    // バトルレギオン
    '自分のベンチポケモンの数×10ダメージ追加。このワザのダメージは、弱点と、相手のバトルポケモンにかかっている効果を計算しない。': {
        before: ctx => {
            ctx.damage += ctx.player.bench.length * 10;
            ctx.ignoreWeakness = true;
            ctx.ignoreEffects = true;
        },
        expected: ctx => ctx.damage + ctx.player.bench.length * 10
    },
    // パワーシェア
    '自分の場のポケモンについているエネルギーの数が、相手の場のポケモンについているエネルギーの数と同じになるまで、自分のトラッシュから[超]エネルギーを選び、自分のポケモンに好きなようにつける。': {
        after: ctx => {
            const count = player => ctx.game.inPlay(player).reduce((sum, pokemon) => sum + ctx.game.energyUnits(pokemon).length, 0);
            const need = count(ctx.opponent) - count(ctx.player);
            if (need <= 0) return;
            const psychic = ctx.player.discard.filter(inst => isBasicEnergy(ctx.game.cardOf(inst), 'psychic'));
            const n = Math.min(need, psychic.length);
            pickCards(ctx, psychic, { min: n, max: n, title: 'つける超エネルギー', purpose: 'attach-energy-card' }, selected => {
                selected.forEach(inst => ctx.game.removeCard(ctx.player.discard, inst));
                ctx.game.attachAnyWay(ctx.player, selected, () => true, 'attach-energy-target');
            });
        }
    },
    // ブラインドインク
    '次の相手の番、このワザを受けたポケモンがワザを使うとき、相手はコインを2回投げる。1回でもウラなら、そのワザは失敗。': {
        after: ctx => onDefender(ctx, 'ink', ctx.game.turn + 1, is => ({
            beforeAttack: (g, source, attackCtx) => {
                if (!is(g, attackCtx.attacker)) return;
                if (flips(g, 2) < 2) {
                    attackCtx.failed = true;
                    g.log('ワザは失敗した');
                }
            }
        }))
    },
    // ベロリンチョイス
    '相手は、相手自身の山札を上から3枚トラッシュする。または、相手は相手自身の手札を3枚選び、トラッシュする。': {
        after: ctx => {
            const { game, opponent } = ctx;
            const hand = () => pickCards(ctx, [...opponent.hand], { player: opponent, min: 3, max: 3, title: 'トラッシュする手札を3枚選ぶ', purpose: 'discard-hand' },
                selected => selected.forEach(inst => game.moveCard(opponent.hand, opponent.discard, inst)));
            if (opponent.hand.length < 3) {
                game.millDeck(opponent, 3);
                return;
            }
            pickOption(ctx, ['山札を上から3枚トラッシュする', '手札を3枚トラッシュする'], {
                player: opponent, title: 'どちらかを選ぶ', cpu: () => (opponent.deck.length > 9 ? 0 : 1)
            }, index => (index === 0 ? game.millDeck(opponent, 3) : hand()));
        }
    },
    // ペアルック
    'おたがいのプレイヤーは、それぞれの山札からカードを2枚、オモテを見せ合いながら引く。': {
        after: ctx => both(ctx).forEach(player => {
            const drawn = player.deck.slice(0, 2);
            ctx.game.draw(player, 2);
            if (drawn.length) ctx.game.log(`${player.name}が引いたカード：${namesOf(ctx.game, drawn)}`);
        })
    },
    // ボムボムチェイン
    'ダメージを与える前に、自分の場のポケモンについている「ポケモンのどうぐ」を好きなだけトラッシュし、その枚数×40ダメージ追加。': {
        before: ctx => {
            const { game, player } = ctx;
            const entries = game.inPlay(player).flatMap(pokemon => game.toolsOf(pokemon).map(inst => ({ pokemon, inst })));
            pickCards(ctx, entries.map(entry => entry.inst), { title: 'トラッシュする「ポケモンのどうぐ」を選ぶ（1枚につき40ダメージ追加）', purpose: 'discard-own-tool' }, selected => {
                selected.forEach(inst => game.discardTool(entries.find(entry => entry.inst === inst).pokemon, inst));
                ctx.damage += selected.length * 40;
            });
        }
    },
    // マグネリフト
    '自分の山札から好きなカードを1枚選ぶ。残りの山札を切り、選んだカードを山札の上にもどす。': {
        after: ctx => {
            const { game, player } = ctx;
            pickCards(ctx, [...player.deck], { min: 1, max: 1, title: '山札の上に置くカードを選ぶ' }, ([inst]) => {
                if (!inst) return;
                game.removeCard(player.deck, inst);
                game.shuffleDeck(player);
                player.deck.unshift(inst);
            });
        }
    },
    // マジカルリーフ
    'コインを1回投げオモテなら、30ダメージ追加し、このポケモンのHPを「30」回復する。': {
        before: ctx => {
            ctx.leaf = ctx.game.flipCoin();
            if (ctx.leaf) ctx.damage += 30;
        },
        after: ctx => { if (ctx.leaf) ctx.game.heal(ctx.attacker, 30); }
    },
    // マッドエコー
    '自分はグッズまたはサポートのどちらかを選ぶ。次の相手の番、相手は選ばれたトレーナーズを手札から出して使えない。': {
        after: ctx => pickOption(ctx, ['グッズ', 'サポート'], { title: '次の相手の番に使えなくするものを選ぶ', cpu: () => 1 },
            index => ctx.game.addPlayerEffect(ctx.opponent, index === 0 ? 'itemLock' : 'supporterLock', ctx.game.turn + 1))
    },
    // ミラクルパウダー
    'コインを1回投げオモテなら、特殊状態の中から1つ選び、相手のバトルポケモンをその状態にする。': {
        after: ctx => {
            if (!ctx.game.flipCoin() || !canAffect(ctx, ctx.defender, 'condition')) return;
            pickOption(ctx, SPECIAL.map(entry => entry[0]), { title: '特殊状態を選ぶ', cpu: () => 3 },
                index => ctx.game.addCondition(ctx.defender, SPECIAL[index][1]));
        }
    },
    // ムーンライトリバース
    '自分のポケモン全員にのっているダメカンをそれぞれ2個ずつ選び、相手のポケモン1匹にのせ替える。': {
        after: ctx => {
            const { game, player, opponent } = ctx;
            const sources = game.inPlay(player).filter(pokemon => pokemon.damage > 0);
            if (sources.length === 0) return;
            pickPokemon(ctx, game.inPlay(opponent).filter(pokemon => canAffect(ctx, pokemon, 'moveCounters')), { title: 'ダメカンをのせ替える相手のポケモンを選ぶ' },
                ([target]) => sources.forEach(source => game.moveCounters(source, target, Math.min(20, source.damage))));
        }
    },
    // メロメロウェーブ
    '相手のバトルポケモンをこんらんにする。このこんらんでのせるダメカンの数は6個になる。': {
        after: ctx => {
            const { game, defender } = ctx;
            if (!canAffect(ctx, defender, 'condition')) return;
            game.addCondition(defender, 'confused');
            if (defender.rotation === 'confused') defender.confusionDamage = 60;
        }
    },
    // レインボーフレーバー
    '自分の場のポケモンについている基本エネルギーのタイプの数×40ダメージ追加。': {
        before: ctx => { ctx.damage += basicTypes(ctx) * 40; },
        expected: ctx => ctx.damage + basicTypes(ctx) * 40
    },
    // ロストシュート
    '相手の山札を上から1枚、ロストゾーンに置く。': { after: ctx => ctx.game.lostFromDeck(ctx.opponent, 1) },
    // ロストヘッド
    '相手のバトルポケモンについているエネルギーを1個選び、ロストゾーンに置く。': { after: ctx => takeDefenderEnergy(ctx, 'lost') },
    // ロストボルケーノ
    'このポケモンについているエネルギーをすべて、ロストゾーンに置く。': { after: ctx => [...ctx.attacker.energies].forEach(inst => ctx.game.removeEnergy(ctx.attacker, inst, 'lost')) },
    // ロストマイン
    'このワザは、自分のロストゾーンにカードが10枚以上あるときにしか使えない。ダメカン12個を、相手のポケモンに好きなようにのせる。': {
        canUse: (game, player) => player.lostZone.length >= 10,
        after: ctx => spreadCounters(ctx, 12)
    },
    // ワーニング
    '自分の山札からたねポケモンを1枚選び、ベンチに出す。そして山札を切る。相手のバトルポケモンが「ポケモンV」なら、ベンチに出せるたねポケモンの数は5枚までになる。': {
        after: ctx => {
            const { game, player, defender } = ctx;
            const room = game.benchLimit(player) - player.bench.length;
            const max = Math.min(room, defender && V_RULES.includes(top(game, defender).rule) ? 5 : 1);
            if (max > 0) game.benchFromDeck(player, card => isPokemon(card) && card.stage === 0 && game.canBePutOnBench(card), max, 'bench-basic');
        }
    },
    // ワールタイド
    '自分の山札を上から6枚オモテにして、その中にあるエネルギーの枚数×60ダメージを、相手のポケモン1匹に与える。オモテにしたエネルギーはトラッシュし、残りのカードは山札にもどして切る。［ベンチは弱点・抵抗力を計算しない。］': {
        after: ctx => {
            const { game, player, opponent } = ctx;
            const revealed = player.deck.splice(0, 6);
            game.log(`山札を上から${revealed.length}枚オモテにした（${namesOf(game, revealed)}）`);
            const energies = revealed.filter(inst => isEnergy(game.cardOf(inst)));
            player.discard.push(...energies);
            player.deck.push(...revealed.filter(inst => !energies.includes(inst)));
            game.shuffleDeck(player);
            if (energies.length) snipe(ctx, game.inPlay(opponent), energies.length * 60);
        }
    }
};

// 草エネルギーがついている、自分のベンチポケモンの数
function grassBench(ctx) {
    return ctx.player.bench.filter(pokemon => ctx.game.countEnergyOfType(pokemon, 'grass') > 0).length;
}

// 自分の場のポケモンについている基本エネルギーの、タイプの数
function basicTypes(ctx) {
    const energies = ctx.game.inPlay(ctx.player).flatMap(pokemon => pokemon.energies).map(inst => ctx.game.cardOf(inst));
    return new Set(energies.filter(card => isBasicEnergy(card)).map(card => card.energyType)).size;
}

// 「ニョロモ」などが、ベンチにそれぞれいるぶんの追加
function songBonus(ctx) {
    return [['ニョロモ', 60], ['ニョロゾ', 90], ['ニョロボン', 120]]
        .filter(([name]) => ctx.player.bench.some(pokemon => top(ctx.game, pokemon).name === name))
        .reduce((sum, [, amount]) => sum + amount, 0);
}

// 自分の場のポケモン count 匹まで、そのポケモンから進化するカードを山札から1枚ずつのせて進化させる
function evolveFromDeck(ctx, count, { upTo = false } = {}) {
    const { game, player } = ctx;
    const fits = pokemon => player.deck.filter(inst => { const card = game.cardOf(inst); return isPokemon(card) && card.evolvesFrom === top(game, pokemon).name; });
    const done = new Set();
    const step = rest => {
        const list = game.inPlay(player).filter(pokemon => !done.has(pokemon.id) && fits(pokemon).length > 0);
        if (rest <= 0 || list.length === 0) {
            game.shuffleDeck(player);
            return;
        }
        const evolve = ([target]) => {
            if (!target) {
                game.shuffleDeck(player);
                return;
            }
            done.add(target.id);
            pickCards(ctx, fits(target), { min: 1, max: 1, title: '進化させるカードを選ぶ', purpose: 'search-evolution' }, ([inst]) => {
                if (inst) {
                    game.removeCard(player.deck, inst);
                    game.evolveFromOutside(player, target, inst);
                }
                game.runNext(() => step(rest - 1));
            });
        };
        // 「数ぶんまで」は、何も選ばずに途中でやめられる
        if (upTo) game.promptPokemon({ player, pokemon: list, min: 0, max: 1, title: '進化させるポケモンを選ぶ（選ばなければ終わる）', purpose: 'evolve-target', cpuAnswer: () => [0], callback: evolve });
        else pickPokemon(ctx, list, { title: '進化させるポケモンを選ぶ', purpose: 'evolve-target' }, evolve);
    };
    step(count);
}

TEXT_ATTACKS['コインを1回投げオモテなら、特殊状態の中から1つを選び、相手のバトルポケモンをその状態にする。'] = TEXT_ATTACKS['コインを1回投げオモテなら、特殊状態の中から1つ選び、相手のバトルポケモンをその状態にする。'];

// ===== 特別な仕組みのワザ（ここの効果は、付けた目印があるときだけ、本体の動きを変える） =====

// このねむりで投げるコインは2回になり、すべてオモテが出ないと回復しない
function deepSleep(ctx, pokemon) {
    ctx.game.addCondition(pokemon, 'asleep');
    if (pokemon.rotation === 'asleep') pokemon.sleepCoins = 2;
}
TEXT_ATTACKS['このポケモンをねむりにする。このねむりで投げるコインは2回になり、すべてオモテが出ないと回復しない。'] = { after: ctx => deepSleep(ctx, ctx.attacker) };
TEXT_ATTACKS['相手のバトルポケモンをねむりにする。このねむりで投げるコインは2回になり、すべてオモテが出ないと回復しない。'] = {
    after: ctx => { if (canAffect(ctx, ctx.defender, 'condition')) deepSleep(ctx, ctx.defender); }
};

TEXT_ATTACKS['相手のポケモン1匹に、60ダメージ。このワザのダメージは、ベンチでも弱点・抵抗力を計算する。'] = {
    after: ctx => ctx.game.promptPokemon({
        player: ctx.player, pokemon: ctx.game.inPlay(ctx.opponent), min: 1, max: 1, title: '60ダメージを与えるポケモンを選ぶ', purpose: 'snipe-target', amount: 60,
        callback: ([target]) => {
            ctx.benchWeakness = true;
            ctx.game.dealAttackDamage(ctx, target, 60);
        }
    }),
    expected: () => 60
};

TEXT_ATTACKS['次の自分の番、このワザを受けたポケモンは、「れんげき」のポケモンからワザのダメージを受けたらきぜつする。'] = {
    after: ctx => {
        const turn = ctx.game.turn + 2;
        if (canAffect(ctx, ctx.defender, 'effect')) ctx.game.addEffect(ctx.defender, 'rapidDoom', turn, { turn });
    }
};

TEXT_ATTACKS['次の自分の番の終わりまで、このワザを受けたポケモンの弱点は[D]タイプになる。［弱点は「×2」でダメージ計算をする。］'] = {
    after: ctx => { if (canAffect(ctx, ctx.defender, 'effect')) ctx.game.addEffect(ctx.defender, 'weaknessIs', ctx.game.turn + 2, { type: 'darkness' }); }
};

TEXT_ATTACKS['自分のベンチのポケモンの数×20ダメージ追加。このワザのダメージは弱点を計算しない。'] = {
    before: ctx => {
        ctx.damage += ctx.player.bench.length * 20;
        ctx.ignoreWeakness = true;
    },
    expected: ctx => ctx.damage + ctx.player.bench.length * 20
};

TEXT_ATTACKS['次の相手の番、相手が投げるコインは、すべてウラとしてあつかう。'] = {
    after: ctx => ctx.game.addPlayerEffect(ctx.opponent, 'coinsTails', ctx.game.turn + 1)
};

TEXT_ATTACKS['このワザは、このポケモンがベンチにいても使える。'] = { fromBench: true };

const costUpTwo = {
    after: ctx => { if (canAffect(ctx, ctx.defender, 'effect')) ctx.game.addEffect(ctx.defender, 'attackCostUp', ctx.game.turn + 1, { amount: 2 }); }
};
TEXT_ATTACKS['次の相手の番、このワザを受けたポケモンは、ワザを使うためのエネルギーが、エネルギー2個ぶん多くなる。'] = costUpTwo;

TEXT_ATTACKS['前の相手の番に、ワザのダメージで、自分の{F}ポケモンがきぜつしていたなら、120ダメージ追加。'] = bonus(ctx =>
    ctx.player.knockedOutByAttackTurn === ctx.game.turn - 1 && ctx.player.knockedOutByAttackTypes.includes('fighting'), 120);

TEXT_ATTACKS['この番、手札からこのポケモンに「ポケモンのどうぐ」をつけていたなら、70ダメージ追加。'] = bonus(ctx => ctx.attacker.toolFromHandTurn === ctx.game.turn, 70);

// ジャンケンは、使った人・相手の順に選び、両方が出そろうまで何も記録に出さない（相手の画面には「選んでいます」とだけ出る）
const JANKEN = ['グー', 'チョキ', 'パー'];
function janken(ctx, win) {
    const { game, player, opponent } = ctx;
    const choose = (chooser, done) => game.promptChoose({
        player: chooser, options: [...JANKEN], min: 1, max: 1, title: 'ジャンケン：出す手を選ぶ', purpose: 'janken',
        // CPU の手は、相手の手と関係なく決める（対戦の乱数は進めない）
        cpuAnswer: g => [Math.floor(createRandom((Math.imul(g.seed ^ 0x6a09e667, 31) + g.promptCount * 7919 + chooser.id) >>> 0)() * 3)],
        callback: ([index]) => done(index)
    });
    choose(player, mine => choose(opponent, theirs => {
        game.log(`ジャンケン：${player.name}は${JANKEN[mine]}、${opponent.name}は${JANKEN[theirs]}`);
        if (mine === theirs) {
            game.log('あいこ。もう一度');
            janken(ctx, win);
        } else if ((mine + 1) % 3 === theirs) {
            game.log(`${player.name}の勝ち`);
            win();
        } else {
            game.log(`${opponent.name}の勝ち`);
        }
    }));
}
TEXT_ATTACKS['相手プレイヤーとジャンケンをし、自分が勝ったなら、次の相手の番、このポケモンはワザのダメージや効果を受けない。'] = {
    after: ctx => janken(ctx, () => ctx.game.addEffect(ctx.attacker, 'preventAll', ctx.game.turn + 1))
};
