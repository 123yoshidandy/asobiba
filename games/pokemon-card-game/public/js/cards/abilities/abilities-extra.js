/**
 * 特性の効果（追加分）。特性の文の形から作る
 *
 * 名前で引く abilities-*.js に書いていない特性だけに使う（card-data.js が、名前で引けなかったときに extraAbility(文) を呼ぶ）。
 * そのため、前から動いていたカードには当たらない。文から作るので、同じ名前で文の違う特性を取りちがえない。
 *
 * 割り切り
 *   - 手札・トラッシュ・山札の「〜エネルギー」でタイプがあるものは、基本エネルギーだけ
 *   - 「このポケモンがバトル場できぜつしたとき」などの「ワザを使ったポケモンに…」は、ワザのダメージできぜつする値まで受けたときに働く
 *   - 文からタイプの記号が抜けている特性は、どのタイプか分からないので書かない
 *   - CPU は、損になりうる特性（手札を山札にもどす・自分の山札をトラッシュする・エネルギーを動かすだけ、など）は使わないか、条件を満たすときだけ使う
 *
 * まだ書いていないもの（本体に仕組みが要る）
 *   ポケモンチェックのたびに働くもの・ロストゾーンに置くサイド・場のポケモンの出し直し・カードの入れ替え・
 *   サイドや山札から引いたときに使うもの・トラッシュされたときに働くもの・回復させないもの・
 *   ベンチの数を減らすもの・どうぐを4枚つけるもの・持っているワザを増やすもの など
 */

import { normalizeText } from '../text.js';
import { cpuSmart, cpuReady, cpuGuardSaves } from '../attack-effects.js';

const TYPES = {
    草: 'grass', 炎: 'fire', 水: 'water', 雷: 'lightning', 超: 'psychic', 闘: 'fighting', 悪: 'darkness', 鋼: 'metal',
    '[G]': 'grass', '[R]': 'fire', '[W]': 'water', '[L]': 'lightning', '[P]': 'psychic', '[F]': 'fighting', '[D]': 'darkness', '[M]': 'metal', '[C]': 'colorless', '[N]': 'dragon'
};
const T = '(草|炎|水|雷|超|闘|悪|鋼|\\[[GRWLPFDMCN]\\])';
const CONDITIONS = { どく: 'poisoned', やけど: 'burned', マヒ: 'paralyzed', ねむり: 'asleep', こんらん: 'confused' };
const COND = '(?:どく|やけど|マヒ|ねむり|こんらん)';

const isPokemon = card => card.kind === 'pokemon';
const isBasicEnergy = (card, type) => card.kind === 'energy' && card.basic && (!type || card.energyType === type);
const isEnergy = card => card.kind === 'energy';
const isSupporter = card => card.kind === 'trainer' && card.trainerType === 'supporter';
const isTool = card => card.kind === 'trainer' && card.trainerType === 'tool';
const isItem = card => card.kind === 'trainer' && card.trainerType === 'item';
const isEx = card => card.rule === 'ex' || card.rule === 'mega';
const isV = card => ['v', 'vmax', 'vstar', 'vunion'].includes(card.rule);

const top = (game, pokemon) => game.topCard(pokemon);
const hpLeft = (game, pokemon) => game.maxHp(pokemon) - pokemon.damage;
const inActive = (game, pokemon) => game.ownerOf(pokemon)?.active === pokemon;
const onBench = (game, pokemon) => Boolean(game.ownerOf(pokemon)) && !inActive(game, pokemon);
const mine = (game, source, pokemon) => game.ownerOf(pokemon) === source.player;
const theirs = (game, source, pokemon) => Boolean(game.ownerOf(pokemon)) && !mine(game, source, pokemon);
const hasEnergy = (game, pokemon, type) => (type ? game.countEnergyOfType(pokemon, type) > 0 : pokemon.energies.length > 0);
const attackerInPlay = (game, ctx) => Boolean(ctx.attacker) && Boolean(game.ownerOf(ctx.attacker));
const cardsOf = (game, list, filter) => list.filter(inst => filter(game.cardOf(inst)));
const hasCard = (game, list, filter) => list.some(inst => filter(game.cardOf(inst)));
const room = (game, player) => game.benchLimit(player) - player.bench.length;
const allIndices = n => Array.from({ length: n }, (_, index) => index);
const canTouch = (game, pokemon, kind) => Boolean(pokemon) && game.canAffect(pokemon, kind);
const afterCounters = game => game.runNext(() => game.checkKnockouts());

const named = (name, written) => normalizeText(name) === written;
// 同じ特性が何匹いても重ならない効果は、最初の1匹だけが値を返す
const firstOfName = (game, source) => {
    const name = top(game, source.pokemon).ability.name;
    return game.inPlay(source.player).find(pk => top(game, pk).ability?.name === name && !game.abilitySuppressed(pk)) === source.pokemon;
};

function chooseCards(game, player, { cards, min = 0, max = cards.length, title, purpose, cpu, done }) {
    const n = Math.min(max, cards.length);
    if (n === 0) return;
    game.promptCards({ player, cards, min: Math.min(min, n), max: n, title, purpose, cpuAnswer: cpu ?? (() => allIndices(n)), cpuDefault: !cpu, callback: done });
}

function choosePokemon(game, player, { pokemon, count = 1, title, purpose, amount, cpu, done }) {
    const n = Math.min(count, pokemon.length);
    if (n === 0) return;
    if (n === pokemon.length) {
        done(pokemon);
        return;
    }
    game.promptPokemon({ player, pokemon, min: n, max: n, title, purpose, amount, ...(cpu ? { cpuAnswer: cpu } : {}), callback: done });
}

const search = (game, player, filter, max, title, purpose, done, hints = {}) => game.searchDeck({ player, filter, max, title, purpose, onSelected: done, ...hints });
const searchToHand = (game, player, filter, max, title, reveal = true) =>
    search(game, player, filter, max, title, 'search-card', found => game.addToHand(player, found, { reveal }));

// エネルギーを1枚ずつ好きなポケモンへ（fromHand なら、手札からつけた効果も働く）
function attachEach(game, player, cards, filter = () => true, fromHand = false) {
    if (cards.length) game.attachAnyWay(player, cards, filter, 'attach-energy-target', { fromHand });
}
// names の名前のカードを、それぞれ1枚まで、順に選んで手札に加える（版8から：合わせて1枚は選ぶ）
function takeOneEach(game, player, names, taken = 0) {
    const [name, ...rest] = names;
    if (!name) return;
    const has = wanted => player.discard.some(inst => named(game.cardName(inst), wanted) && !game.isDiscardLocked(inst));
    const next = count => takeOneEach(game, player, rest, count);
    if (!has(name)) {
        next(taken);
        return;
    }
    const least = game.followsCardPickup && taken === 0 && !rest.some(has) ? 1 : 0;
    takeFrom(game, player, 'discard', card => named(card.name, name), 1, cards => {
        game.addToHand(player, cards, { reveal: true });
        game.runNext(() => next(taken + cards.length));
    }, least);
}
// エネルギーをまとめて1匹へ
function attachToOne(game, player, cards, targets, fromHand = false) {
    if (!cards.length || !targets.length) return;
    choosePokemon(game, player, {
        pokemon: targets, title: 'エネルギーをつけるポケモンを選ぶ', purpose: 'attach-energy-target',
        done: ([target]) => cards.forEach(inst => {
            game.attachFromOutside(target, inst);
            if (fromHand) game.afterAttachFromHand(player, target, inst);
        })
    });
}

// zone（'hand'・'discard'）から filter のカードを選んで取り出し、done(取り出したカード)
function takeFrom(game, player, zone, filter, max, done, min = 0) {
    chooseCards(game, player, {
        cards: cardsOf(game, player[zone], filter).filter(inst => zone !== 'discard' || !game.isDiscardLocked(inst)),
        min, max, title: 'カードを選ぶ', purpose: 'attach-energy',
        done: selected => {
            selected.forEach(inst => game.removeCard(player[zone], inst));
            done(selected);
        }
    });
}

function discardFromHand(game, player, filter, then) {
    chooseCards(game, player, {
        cards: cardsOf(game, player.hand, filter), min: 1, max: 1, title: 'トラッシュするカードを選ぶ', purpose: 'discard-hand', cpu: () => [0],
        done: ([inst]) => {
            game.moveCard(player.hand, player.discard, inst);
            then(inst);
        }
    });
}

function drawUpTo(game, player, size) {
    if (size > player.hand.length) game.draw(player, size - player.hand.length);
}
// 山札が少ないときは、CPU は引かない
const safeDraw = (player, count) => player.deck.length > count + 3;

const conditionsOn = (game, pokemon, names) => {
    if (!canTouch(game, pokemon, 'condition')) return;
    // 版5までは区切りの文字で分ける（「やけど」の「や」でも切れる）
    const list = game.followsCardRecheck ? names.match(new RegExp(COND, 'g')) : names.split(/[とや]/);
    list.forEach(name => game.addCondition(pokemon, CONDITIONS[name]));
};

function gustByOpponent(game, player) {
    const opponent = game.opponentOf(player);
    if (!opponent.bench.length) return;
    game.promptPokemon({
        player: opponent, pokemon: opponent.bench, min: 1, max: 1, title: 'バトル場に出すポケモンを選ぶ', purpose: 'forced-switch',
        callback: ([target]) => game.switchActive(opponent, target)
    });
}

function counterOpponent(game, player, { pokemon, count, targets = 1 }) {
    choosePokemon(game, player, {
        pokemon: pokemon.filter(pk => canTouch(game, pk, 'counters')), count: targets, title: `ダメカンを${count}個のせるポケモンを選ぶ`,
        purpose: 'snipe-target', amount: count * 10,
        done: list => {
            list.forEach(pk => game.putDamage(pk, count * 10));
            afterCounters(game);
        }
    });
}

// 相手のバトルポケモンが使えるワザがなく、入れ替えると困る、などは見ないで、CPU は「エネルギーが多いバトルポケモン」を下げさせる
const worthSwitching = (game, player) => {
    const opponent = game.opponentOf(player);
    return opponent.bench.length > 0 && opponent.active?.energies.length >= 2;
};

// ===== 文の形 =====
const forms = [];
const form = (re, make) => forms.push([re, make]);

const passive = hooks => ({ type: 'passive', hooks });
const activated = (canUse, use, extra = {}) => ({ type: 'activated', canUse, use, ...extra });
const onEvolve = (canUse, use, extra = {}) => ({ type: 'onEvolve', canUse, use, ...extra });
const onBenchPlay = (canUse, use, extra = {}) => ({ type: 'onBench', canUse, use, ...extra });
const onActive = (canUse, use, extra = {}) => ({ type: 'onActive', canUse, use, ...extra });

const EVOLVE = '^自分の番に、このカードを手札から出して進化させたとき、1回使える。';
const BENCHED = '^自分の番に、このカードを手札からベンチに出したとき、1回使える。';
const MOVED = '^自分の番に、このポケモンがベンチからバトル場に出たとき、1回使える。';
const ONCE = '^自分の番に1回使える。';
const ANY = '^自分の番に何回でも使える。';
const evolveForm = (body, make) => form(new RegExp(`${EVOLVE}${body}$`), make);
const benchForm = (body, make) => form(new RegExp(`${BENCHED}${body}$`), make);
const onceForm = (body, make) => form(new RegExp(`${ONCE}${body}$`), make);
const anyForm = (body, make) => form(new RegExp(`${ANY}${body}$`), make);

// --- 受けるワザのダメージ ---
const reduce = (amount, when, once = false) => passive({
    damageTaken: (game, source, ctx, target) => (when(game, source, ctx, target) && (!once || firstOfName(game, source)) ? -amount : 0)
});
const self = (game, source, ctx, target) => target === source.pokemon;

form(/^このポケモンが受けるワザのダメージは「-(\d+)」される。$/, m => reduce(Number(m[1]), self));
form(/^このポケモンがいるかぎり、自分のポケモン全員が、相手のポケモンから受けるワザのダメージは「-(\d+)」される。$/, m =>
    reduce(Number(m[1]), (game, source, ctx, target) => mine(game, source, target)));
form(/^このポケモンがいるかぎり、自分のたねポケモン全員が、相手のポケモンから受けるワザのダメージは「-(\d+)」される。$/, m =>
    reduce(Number(m[1]), (game, source, ctx, target) => mine(game, source, target) && top(game, target).stage === 0));
form(/^このポケモンがいるかぎり、自分の「フュージョン」のポケモン全員が、相手のポケモンから受けるワザのダメージは「-(\d+)」される。この効果は、/, m =>
    reduce(Number(m[1]), (game, source, ctx, target) => mine(game, source, target) && top(game, target).strike === 'fusion', true));
form(new RegExp(`^このポケモンがいるかぎり、自分のポケモン全員が、相手の${T}ポケモンから受けるワザのダメージは「-(\\d+)」される。この効果は、`), m =>
    reduce(Number(m[2]), (game, source, ctx, target) => mine(game, source, target) && game.typesOf(ctx.attacker).includes(TYPES[m[1]]), true));
form(/^このポケモンがいるかぎり、自分のポケモン全員が、相手の「ポケモンV」から受けるワザのダメージは「-(\d+)」される。$/, m =>
    reduce(Number(m[1]), (game, source, ctx, target) => mine(game, source, target) && isV(top(game, ctx.attacker))));
form(/^このポケモンにエネルギーがついているなら、このポケモンが受けるワザのダメージは「-(\d+)」される。$/, m =>
    reduce(Number(m[1]), (game, source, ctx, target) => target === source.pokemon && hasEnergy(game, target)));
form(/^このポケモンのHPがまんたんの状態なら、このポケモンが相手のポケモンから受けるワザのダメージは「-(\d+)」される。$/, m =>
    reduce(Number(m[1]), (game, source, ctx, target) => target === source.pokemon && target.damage === 0));
form(/^このポケモンがバトル場にいるかぎり、相手のバトルポケモンが使うワザのダメージは「-(\d+)」される。$/, m => passive({
    damageDealt: (game, source, ctx) => (inActive(game, source.pokemon) && theirs(game, source, ctx.attacker) ? -Number(m[1]) : 0)
}));

// --- ワザのダメージ・効果を受けない ---
const prevent = when => passive({ preventDamage: (game, source, ctx, target) => when(game, source, ctx, target) });
form(/^このポケモンは、相手のポケモンからワザのダメージを受けない。$/, () => prevent(self));
form(new RegExp(`^このポケモンは、相手の${T}ポケモンからワザのダメージを受けない。$`), m =>
    prevent((game, source, ctx, target) => target === source.pokemon && game.typesOf(ctx.attacker).includes(TYPES[m[1]])));
form(/^このポケモンは、相手の「ポケモンV」からワザのダメージを受けない。$/, () =>
    prevent((game, source, ctx, target) => target === source.pokemon && isV(top(game, ctx.attacker))));
form(/^このポケモンは、相手の「ポケモンex・V」からワザのダメージを受けない。$/, () =>
    prevent((game, source, ctx, target) => target === source.pokemon && (isV(top(game, ctx.attacker)) || isEx(top(game, ctx.attacker)))));
form(/^このポケモンは、ベンチにいるかぎり、ワザのダメージを受けない。$/, () =>
    prevent((game, source, ctx, target) => target === source.pokemon && onBench(game, target)));
form(/^このポケモンがいるかぎり、自分のベンチポケモン全員は、相手のワザのダメージを受けない。$/, () =>
    prevent((game, source, ctx, target) => mine(game, source, target) && onBench(game, target)));
form(/^このポケモンがバトル場にいるかぎり、自分のベンチポケモン全員は、相手のワザのダメージを受けない。$/, () =>
    prevent((game, source, ctx, target) => inActive(game, source.pokemon) && mine(game, source, target) && onBench(game, target)));
form(/^このポケモンと相手のバトルポケモンについているエネルギーの数が同じなら、このポケモンは、相手のポケモンからワザのダメージを受けない。$/, () =>
    prevent((game, source, ctx, target) => target === source.pokemon
        && game.opponentOf(source.player).active && game.energyTotal(game.opponentOf(source.player).active) === game.energyTotal(target)));
form(new RegExp(`^このポケモンがいるかぎり、${T}エネルギーがついている自分のたねポケモン全員は、相手の「ポケモンV」からワザのダメージを受けない。$`), m =>
    prevent((game, source, ctx, target) => mine(game, source, target) && top(game, target).stage === 0
        && hasEnergy(game, target, TYPES[m[1]]) && isV(top(game, ctx.attacker))));
form(/^このポケモンは、相手のポケモンからワザのダメージを受けず、やけどにならない。$/, () => passive({
    preventDamage: (game, source, ctx, target) => target === source.pokemon,
    conditionImmune: (game, source, pokemon, condition) => pokemon === source.pokemon && condition === 'burned'
}));
form(new RegExp(`^このポケモンは、相手の${T}ポケモンからワザのダメージを受けず、やけどにならない。$`), m => passive({
    preventDamage: (game, source, ctx, target) => target === source.pokemon && game.typesOf(ctx.attacker).includes(TYPES[m[1]]),
    conditionImmune: (game, source, pokemon, condition) => pokemon === source.pokemon && condition === 'burned'
}));
form(/^このポケモンは、相手のポケモンが使うワザの効果を受けない。$/, () =>
    passive({ preventEffects: (game, source, ctx, target) => target === source.pokemon }));
form(/^このポケモンがいるかぎり、エネルギーがついている自分のポケモン全員は、相手のポケモンが使うワザの効果を受けない。/, () =>
    passive({ preventEffects: (game, source, ctx, target) => mine(game, source, target) && hasEnergy(game, target) }));

// --- コインでダメージを受けない ---
const coinGuard = when => passive({ preventDamage: (game, source, ctx, target) => when(game, source, target) && game.flipCoin(source.player) });
form(/^このポケモンがワザのダメージを受けるとき、自分はコインを1回投げる。オモテなら、このポケモンはそのダメージを受けない。$/, () =>
    coinGuard((game, source, target) => target === source.pokemon));
form(/^このポケモンがこんらんなら、このポケモンがワザのダメージを受けるとき、自分はコインを1回投げる。オモテなら、このポケモンはそのダメージを受けない。$/, () =>
    coinGuard((game, source, target) => target === source.pokemon && game.hasCondition(target, 'confused')));

// --- 特殊状態にならない ---
const immune = (when, conditions) => {
    const hit = (game, source, pokemon, condition) => when(game, source, pokemon) && (!conditions || conditions.includes(condition));
    return passive({ conditionImmune: hit, conditionCured: hit });
};
form(/^このポケモンは特殊状態にならない。$/, () => immune((game, source, pokemon) => pokemon === source.pokemon));
form(/^このポケモンはマヒにならない。$/, () => immune((game, source, pokemon) => pokemon === source.pokemon, ['paralyzed']));
form(/^このポケモンがいるかぎり、エネルギーがついている自分のポケモン全員は、こんらんにならず、受けているこんらんは、すべて回復する。$/, () =>
    immune((game, source, pokemon) => mine(game, source, pokemon) && hasEnergy(game, pokemon), ['confused']));

// --- にげるためのエネルギー ---
const retreat = change => passive({ retreatCost: (game, source, pokemon) => change(game, source, pokemon) });
const freeIf = when => retreat((game, source, pokemon) => (pokemon === source.pokemon && when(game, pokemon) ? -99 : 0));
form(new RegExp(`^このポケモンに${T}エネルギーがついているなら、このポケモンのにげるためのエネルギーは、すべてなくなる。$`), m =>
    freeIf((game, pokemon) => hasEnergy(game, pokemon, TYPES[m[1]])));
form(/^このポケモンにエネルギーがついているなら、このポケモンのにげるためのエネルギーは、すべてなくなる。$/, () => freeIf((game, pokemon) => hasEnergy(game, pokemon)));
form(/^このポケモンにエネルギーがついていないなら、このポケモンのにげるためのエネルギーは、すべてなくなる。$/, () => freeIf((game, pokemon) => !hasEnergy(game, pokemon)));
form(/^このポケモンにダメカンがのっているなら、このポケモンのにげるためのエネルギーは、すべてなくなる。$/, () => freeIf((game, pokemon) => pokemon.damage > 0));
form(/^このポケモンがいるかぎり、自分のポケモン全員のにげるためのエネルギーは、すべてなくなる。$/, () =>
    retreat((game, source, pokemon) => (mine(game, source, pokemon) ? -99 : 0)));
form(/^このポケモンがベンチにいるかぎり、自分のバトルポケモンのにげるためのエネルギーは、(\d+)個ぶん少なくなる。$/, m => retreat((game, source, pokemon) =>
    (onBench(game, source.pokemon) && mine(game, source, pokemon) && inActive(game, pokemon) ? -Number(m[1]) : 0)));
form(/^このポケモンがバトル場にいるかぎり、相手のバトルポケモンのにげるためのエネルギーは、(\d+)個ぶん多くなる。$/, m => retreat((game, source, pokemon) =>
    (inActive(game, source.pokemon) && theirs(game, source, pokemon) && inActive(game, pokemon) ? Number(m[1]) : 0)));
form(/^このポケモンがいるかぎり、相手のバトルポケモンのにげるためのエネルギーは、(\d+)個ぶん多くなる。$/, m => retreat((game, source, pokemon) =>
    (theirs(game, source, pokemon) && inActive(game, pokemon) ? Number(m[1]) : 0)));
form(/^このポケモンがいるかぎり、相手のどくのポケモンのにげるためのエネルギーは、(\d+)個ぶん多くなる。$/, m => retreat((game, source, pokemon) =>
    (theirs(game, source, pokemon) && pokemon.poisoned ? Number(m[1]) : 0)));
form(/^このポケモンがバトル場にいるかぎり、相手のバトルポケモンは、にげられない。$/, () => passive({
    blockRetreat: (game, source, player, pokemon) => inActive(game, source.pokemon) && theirs(game, source, pokemon)
}));

// --- ワザを使うためのエネルギー ---
const costHook = (when, change) => passive({
    attackCost: (game, source, pokemon, attack, cost) => (when(game, source, pokemon) ? change(cost) : undefined)
});
const freeAttack = when => costHook((game, source, pokemon) => pokemon === source.pokemon && when(game, source), () => []);
// 「エネルギーN個ぶん少なく」は、[C] から減らし、足りなければ後ろから
const fewer = count => cost => {
    const rest = [...cost];
    for (let i = 0; i < count && rest.length; i++) {
        const index = rest.lastIndexOf('colorless');
        rest.splice(index >= 0 ? index : rest.length - 1, 1);
    }
    return rest;
};
const more = count => cost => [...cost, ...Array(count).fill('colorless')];
// m[…] で取り出した名前は、空白を詰めた形になっている（「ブーストエナジー 古代」など）
const has = (game, player, name) => game.inPlay(player).some(pk => named(top(game, pk).name, name));

form(/^自分のトラッシュに「スタジアム」が(\d+)枚以上あるなら、このポケモンがワザを使うためのエネルギーは、すべてなくなる。$/, m => freeAttack((game, source) =>
    cardsOf(game, source.player.discard, card => card.trainerType === 'stadium').length >= Number(m[1])));
form(/^自分のロストゾーンにカードが(\d+)枚以上あるなら、このポケモンがワザを使うためのエネルギーは、すべてなくなる。$/, m =>
    freeAttack((game, source) => source.player.lostZone.length >= Number(m[1])));
form(/^自分の場に((?:「[^」]+」)+)がいるなら、このポケモンがワザを使うためのエネルギーは、すべてなくなる。$/, m => {
    const names = m[1].match(/[^「」]+/g);
    return freeAttack((game, source) => names.every(name => has(game, source.player, name)));
});
form(/^自分の手札の枚数が(\d+)枚なら、このポケモンがワザを使うためのエネルギーは、エネルギー(\d+)個ぶん少なくなる。$/, m => costHook(
    (game, source, pokemon) => pokemon === source.pokemon && source.player.hand.length === Number(m[1]), fewer(Number(m[2]))));
form(/^相手の場に「ポケモンVMAX」がいるなら、このポケモンがワザを使うためのエネルギーは、\[C\]エネルギー(\d+)個ぶん少なくなる。$/, m => costHook(
    (game, source, pokemon) => pokemon === source.pokemon && game.inPlay(game.opponentOf(source.player)).some(pk => top(game, pk).rule === 'vmax'),
    cost => cost.filter((type, index) => type !== 'colorless' || cost.slice(0, index).filter(t => t === 'colorless').length >= Number(m[1]))));
form(/^このポケモンがいるかぎり、相手の「いちげき」のポケモンは、ワザを使うためのエネルギーが、\[C\]エネルギー1個ぶん多くなる。$|^このポケモンがいるかぎり、相手の「いちげき」のポケモンは、ワザを使うためのエネルギーが、【無】エネルギー1個ぶん多くなる。$/, () =>
    costHook((game, source, pokemon) => theirs(game, source, pokemon) && top(game, pokemon).strike === 'single', more(1)));
form(/^このポケモンがいるかぎり、相手の「ポケモンVSTAR」は、ワザを使うためのエネルギーが、エネルギー(\d+)個ぶん多くなる。この効果は、/, m =>
    passive({
        attackCost: (game, source, pokemon, attack, cost) =>
            (theirs(game, source, pokemon) && top(game, pokemon).rule === 'vstar' && firstOfName(game, source) ? more(Number(m[1]))(cost) : undefined)
    }));
form(/^このポケモンがバトル場にいるかぎり、相手のバトルポケモンは、ワザを使うためのエネルギーが、(?:\[C\])?エネルギー(\d+)個ぶん多くなる。$/, m => costHook(
    (game, source, pokemon) => inActive(game, source.pokemon) && theirs(game, source, pokemon) && inActive(game, pokemon), more(Number(m[1]))));

// --- 最大HP ---
const hp = change => passive({ maxHp: (game, source, pokemon) => change(game, source, pokemon) });
form(/^相手のサイドの残り枚数が(\d+)枚以下なら、このポケモンの最大HPは「(\d+)」大きくなる。$/, m => hp((game, source, pokemon) =>
    (pokemon === source.pokemon && game.opponentOf(source.player).prizes.length <= Number(m[1]) ? Number(m[2]) : 0)));
form(/^このポケモンに特殊エネルギーがついているなら、このポケモンの最大HPは「\+(\d+)」される。$/, m => hp((game, source, pokemon) =>
    (pokemon === source.pokemon && pokemon.energies.some(inst => !game.cardOf(inst).basic) ? Number(m[1]) : 0)));
form(/^このポケモンにエネルギーが(\d+)個以上ついているなら、このポケモンの最大HPは「\+(\d+)」される。$/, m => hp((game, source, pokemon) =>
    (pokemon === source.pokemon && game.energyTotal(pokemon) >= Number(m[1]) ? Number(m[2]) : 0)));
form(new RegExp(`^このポケモンがいるかぎり、自分の場の${T}ポケモン\\(「(.+)」をのぞく\\)全員の最大HPは、それぞれ「(\\d+)」大きくなる。この効果は、`), m =>
    hp((game, source, pokemon) => (mine(game, source, pokemon) && game.typesOf(pokemon).includes(TYPES[m[1]]) && top(game, pokemon).name !== m[2]
        && firstOfName(game, source) ? Number(m[3]) : 0)));
form(/^このポケモンがいるかぎり、自分の場の「いちげき」のポケモン\(「(.+)」をのぞく\)全員の最大HPは、それぞれ「(\d+)」大きくなる。この効果は、/, m =>
    hp((game, source, pokemon) => (mine(game, source, pokemon) && top(game, pokemon).strike === 'single' && top(game, pokemon).name !== m[1]
        && firstOfName(game, source) ? Number(m[2]) : 0)));
form(/^自分の場のポケモン全員が「フュージョン」のポケモンなら、はたらく。このポケモンがいるかぎり、相手の場の「ポケモンVMAX」全員の最大HPは、それぞれ「(\d+)」小さくなる。$/, m =>
    hp((game, source, pokemon) => (theirs(game, source, pokemon) && top(game, pokemon).rule === 'vmax'
        && game.inPlay(source.player).every(pk => top(game, pk).strike === 'fusion') ? -Number(m[1]) : 0)));

// --- 弱点 ---
const noWeakness = when => passive({ weaknessOverride: (game, source, pokemon) => (when(game, source, pokemon) ? 'none' : undefined) });
form(/^自分の場に((?:「[^」]+」)+)がいるなら、自分のポケモン全員の弱点は、すべてなくなる。$/, m => {
    const names = m[1].match(/[^「」]+/g);
    return noWeakness((game, source, pokemon) => mine(game, source, pokemon) && names.every(name => has(game, source.player, name)));
});
form(/^このポケモンがいるかぎり、自分のポケモン全員の弱点は、すべてなくなる。$/, () => noWeakness((game, source, pokemon) => mine(game, source, pokemon)));
form(/^このポケモンがいるかぎり、おたがいの場の【無】ポケモン全員の弱点は、すべてなくなる。$/, () =>
    noWeakness((game, source, pokemon) => game.typesOf(pokemon).includes('colorless')));
form(/^このポケモンがいるかぎり、相手のバトルポケモンの弱点は「×(\d+)」としてダメージ計算をする。$/, m => passive({
    weaknessMultiplier: (game, source, ctx, target) => (theirs(game, source, target) ? Number(m[1]) : undefined)
}));
form(/^このポケモンは、このポケモンについている基本エネルギーと同じタイプになる。/, () => passive({
    extraTypes: (game, source, pokemon) => (pokemon === source.pokemon
        ? [...new Set(cardsOf(game, pokemon.energies, card => isBasicEnergy(card)).map(inst => game.cardOf(inst).energyType))] : undefined)
}));
form(/^このポケモンは、場にいるかぎり\[G\]と\[R\]の2つのタイプになる。$/, () => passive({
    extraTypes: (game, source, pokemon) => (pokemon === source.pokemon ? ['grass', 'fire'] : undefined)
}));

// --- 与えるワザのダメージ ---
const boost = (amount, when, once = false) => passive({
    damageDealt: (game, source, ctx, target) => (mine(game, source, ctx.attacker) && when(game, source, ctx, target)
        && (!once || firstOfName(game, source)) ? (typeof amount === 'function' ? amount(game, source) : amount) : 0)
});
const toActive = (game, source, target) => inActive(game, target);
form(/^このポケモンがいるかぎり、自分の「いちげき」のポケモンが使うワザの、相手のバトルポケモンへのダメージは「\+(\d+)」される。$/, m =>
    boost(Number(m[1]), (game, source, ctx, target) => top(game, ctx.attacker).strike === 'single' && toActive(game, source, target)));
form(/^このポケモンがいるかぎり、自分のたねポケモンが使うワザの、相手のバトル(?:ポケモン|場のポケモン)へのダメージは「\+(\d+)」される。$/, m =>
    boost(Number(m[1]), (game, source, ctx, target) => top(game, ctx.attacker).stage === 0 && toActive(game, source, target)));
form(/^このポケモンがベンチにいるかぎり、自分の「(.+)」が使うワザの、相手のバトルポケモンへのダメージは「\+(\d+)」される。$/, m =>
    boost(Number(m[2]), (game, source, ctx, target) => onBench(game, source.pokemon) && named(top(game, ctx.attacker).name, m[1]) && toActive(game, source, target)));
form(/^このポケモンがいるかぎり、自分の「れんげき」のポケモンが使うワザの、相手のベンチの「ポケモンV・GX」へのダメージは「\+(\d+)」される。この効果は、/, m =>
    boost(Number(m[1]), (game, source, ctx, target) => top(game, ctx.attacker).strike === 'rapid' && onBench(game, target) && isV(top(game, target)), true));
form(/^このポケモンが使うワザの、相手のバトルポケモンへのダメージは、相手がすでにとったサイド1枚につき「\+(\d+)」される。$/, m =>
    boost((game, source) => game.prizesTaken(game.opponentOf(source.player)) * Number(m[1]),
        (game, source, ctx, target) => ctx.attacker === source.pokemon && toActive(game, source, target)));
form(new RegExp(`^このポケモンが使うワザの、相手の${T}ポケモンへのダメージは「\\+(\\d+)」される。$`), m =>
    boost(Number(m[2]), (game, source, ctx, target) => ctx.attacker === source.pokemon && game.typesOf(target).includes(TYPES[m[1]])));

// --- ダメージを受けた・きぜつした ---
// ワザを使ったポケモンに返す効果
const hitBack = (when, effect) => passive({
    onDamaged: (game, source, ctx, target, damage) => {
        if (target === source.pokemon && attackerInPlay(game, ctx) && when(game, target, damage)) effect(game, source, ctx);
    }
});
const knockedInActive = (game, target) => inActive(game, target) && hpLeft(game, target) <= 0;
const counterAttacker = count => (game, source, ctx) => game.putDamage(ctx.attacker, count * 10);

form(/^このポケモンが、バトル場で相手のポケモンからワザのダメージを受けてきぜつしたとき、ワザを使ったポケモンにダメカンを(\d+)個のせる。$/, m =>
    hitBack(knockedInActive, counterAttacker(Number(m[1]))));
form(/^このポケモンのHPがまんたんの状態で、相手のポケモンからワザのダメージを受けてきぜつしたとき、ワザを使ったポケモンにダメカンを(\d+)個のせる。$/, m =>
    hitBack((game, target, damage) => hpLeft(game, target) <= 0 && target.damage === damage, counterAttacker(Number(m[1]))));
form(/^このポケモンが、バトル場で相手のポケモンからワザのダメージを受けてきぜつしたとき、自分はコインを1回投げる。オモテなら、ワザを使ったポケモンをきぜつさせる。$/, () =>
    hitBack(knockedInActive, (game, source, ctx) => {
        if (game.flipCoin(source.player) && canTouch(game, ctx.attacker, 'counters')) game.putDamage(ctx.attacker, Math.max(0, hpLeft(game, ctx.attacker)));
    }));
form(/^このポケモンが、バトル場で相手のポケモンからワザのダメージを受けたとき、このポケモンに「ポケモンのどうぐ」がついているなら、ワザを使ったポケモンにダメカンを(\d+)個のせる。$/, m =>
    hitBack((game, target) => inActive(game, target) && Boolean(target.tool), counterAttacker(Number(m[1]))));
form(/^このポケモンが、バトル場で相手のポケモンからワザのダメージを受けたとき、ワザを使ったポケモンについているエネルギーを1個選び、トラッシュする。$/, () =>
    hitBack((game, target) => inActive(game, target), (game, source, ctx) => chooseCards(game, source.player, {
        cards: ctx.attacker.energies, min: 1, max: 1, title: 'トラッシュするエネルギーを選ぶ', purpose: 'discard-opponent-energy', cpu: () => [0],
        done: ([inst]) => game.removeEnergy(ctx.attacker, inst, 'discard')
    })));
form(/^このポケモンが、バトル場で相手のポケモンからワザのダメージを受けたとき、自分の場の「ワッカネズミ」と「イッカネズミ\(『ポケモンex』をふくむ\)」の数×(\d+)個ぶんのダメカンを、ワザを使ったポケモンにのせる。$/, m =>
    hitBack((game, target) => inActive(game, target), (game, source, ctx) => {
        const n = game.inPlay(source.player).filter(pk => ['ワッカネズミ', 'イッカネズミ', 'イッカネズミex'].includes(top(game, pk).name)).length;
        game.putDamage(ctx.attacker, n * Number(m[1]) * 10);
    }));
form(/^このポケモンが、相手のポケモンからワザのダメージを受けてきぜつしたとき、相手の手札からオモテを見ないで(\d+)枚選び、トラッシュする。$/, m =>
    hitBack((game, target) => hpLeft(game, target) <= 0, (game, source) =>
        game.discardRandomFromHand(game.opponentOf(source.player), Number(m[1]))));

const whenKnocked = effect => passive({
    onKnockout: (game, source, pokemon, player, { byAttack }) => {
        if (pokemon === source.pokemon && byAttack) effect(game, source, pokemon, player);
    }
});
form(/^このポケモンが、相手のポケモンからワザのダメージを受けてきぜつしたとき、自分の山札から好きなカードを(\d+)枚(まで)?選び、手札に加える。そして山札を切る。$/, m =>
    whenKnocked((game, source, pokemon, player) => game.runNext(() => searchToHand(game, player, () => true, Number(m[1]), '手札に加えるカードを選ぶ', false))));
form(/^このポケモンが、バトル場で相手のポケモンからワザのダメージを受けてきぜつしたとき、このポケモンについているエネルギーを(\d+)枚まで選び、ベンチポケモン1匹につけ替える。$/, m =>
    whenKnocked((game, source, pokemon, player) => {
        if (!inActive(game, pokemon) || !player.bench.length || !pokemon.energies.length || game.pendingPrompt) return;
        // その場で選ぶ（次のポケモンを出す前）。答えるころには、ついていたカードはトラッシュにあるので、そこから移す
        chooseCards(game, player, {
            cards: [...pokemon.energies], max: Number(m[1]), title: 'ベンチポケモンにつけ替えるエネルギーを選ぶ', purpose: 'move-energy',
            done: selected => {
                if (!selected.length || !player.bench.length) return;
                choosePokemon(game, player, {
                    pokemon: player.bench, title: 'つけ替える先を選ぶ', purpose: 'attach-energy-target',
                    done: ([target]) => selected.filter(inst => player.discard.includes(inst)).forEach(inst => {
                        game.removeCard(player.discard, inst);
                        game.attachFromOutside(target, inst);
                    })
                });
            }
        });
    }));

const fewerPrizes = (when, amount) => passive({
    prizeModifier: (game, source, pokemon, player, info) => (pokemon === source.pokemon && when(game, pokemon, info, source.player) ? -amount : 0)
});
form(/^このポケモンが、相手の「ポケモンV」からワザのダメージを受けてきぜつしても、相手はサイドをとれない。$/, () =>
    fewerPrizes((game, pokemon, { byAttack }) => byAttack && Boolean(game.currentAttack) && isV(top(game, game.currentAttack.attacker)), 9));
form(/^このポケモンがねむりなら、相手のポケモンからワザのダメージを受けてきぜつしても、相手はサイドをとれない。$/, () =>
    fewerPrizes((game, pokemon, { byAttack }) => byAttack && game.hasCondition(pokemon, 'asleep'), 9));
form(/^このポケモンがきぜつしたとき、自分はコインを1回投げる。オモテなら、相手はサイドをとれない。$/, () => fewerPrizes((game, pokemon, info, owner) => game.flipCoin(owner), 9));
form(/^このポケモンが、バトル場できぜつしたとき、自分はコインを1回投げる。オモテなら、とられるサイドは1枚少なくなる。$/, () =>
    fewerPrizes((game, pokemon, info, owner) => inActive(game, pokemon) && game.flipCoin(owner), 1));
form(/^このポケモンが、ワザのダメージを受けてきぜつするとき、自分はコインを1回投げる。オモテなら、このポケモンはきぜつせず、残りHPが「10」の状態で場に残る。$/, () =>
    passive({
        preventKnockout: (game, source, pokemon, player, { byAttack }) => {
            if (pokemon !== source.pokemon || !byAttack || !game.flipCoin(source.player)) return false;
            pokemon.damage = game.maxHp(pokemon) - 10;
            return true;
        }
    }));

// --- 番の終わり ---
form(/^自分の番の終わりに、このポケモンがバトル場にいるなら、必ず1回使う。自分の山札を上から(\d+)枚トラッシュする。$/, m => passive({
    onTurnEnd: (game, source, player) => { if (player === source.player && inActive(game, source.pokemon)) game.millDeck(player, Number(m[1])); }
}));
form(/^自分の番の終わりに1回使える。自分の手札が(\d+)枚になるように、山札を引く。$/, m => passive({
    onTurnEnd: (game, source, player) => {
        const size = Number(m[1]);
        if (player !== source.player || !player.deck.length || player.hand.length >= size) return;
        game.promptConfirm({
            player, title: `手札が${size}枚になるように、山札を引きますか？`, purpose: 'ability-optional',
            cpuAnswer: () => safeDraw(player, size - player.hand.length),
            callback: yes => { if (yes) drawUpTo(game, player, size); }
        });
    }
}));

// --- ほかの特性をなくす・ワザを止める ---
const suppress = when => passive({ suppressAbility: (game, source, pokemon) => pokemon !== source.pokemon && when(game, source, pokemon) });
form(/^このポケモンがいるかぎり、相手の場の「れんげき」のポケモンの特性は、すべてなくなる。$/, () =>
    suppress((game, source, pokemon) => theirs(game, source, pokemon) && top(game, pokemon).strike === 'rapid'));
form(/^このポケモンがいるかぎり、おたがいの場のたねポケモンの「ポケモンV」の特性は、すべてなくなる。$/, () =>
    suppress((game, source, pokemon) => top(game, pokemon).stage === 0 && isV(top(game, pokemon))));
form(/^このポケモンがバトル場にいるかぎり、相手の場のダメカンがのっているポケモン\(ポケモンexをのぞく\)の特性は、すべてなくなる。$/, () =>
    suppress((game, source, pokemon) => inActive(game, source.pokemon) && theirs(game, source, pokemon) && pokemon.damage > 0 && !isEx(top(game, pokemon))));
form(/^このポケモンがバトル場にいるかぎり、おたがいの場のたねポケモンの特性\(「(.+)」をのぞく\)は、すべてなくなる。$/, m =>
    suppress((game, source, pokemon) => inActive(game, source.pokemon) && top(game, pokemon).stage === 0 && top(game, pokemon).ability?.name !== m[1]));
form(/^場にスタジアムが出ているなら、このポケモンはワザが使えない。$/, () => passive({
    blockAttack: (game, source, player, pokemon) => (pokemon === source.pokemon && game.stadium ? 'スタジアムが出ているので、ワザが使えません' : false)
}));
form(/^このポケモンがいるかぎり、残りHPが「(\d+)」以下の相手のポケモンは、ワザが使えない。$/, m => passive({
    blockAttack: (game, source, player, pokemon) => (theirs(game, source, pokemon) && hpLeft(game, pokemon) <= Number(m[1]) ? '残りHPが少ないので、ワザが使えません' : false)
}));
form(/^このポケモンは、最初の自分の番や、出したばかりの番でも進化できる。$/, () =>
    passive({ allowEarlyEvolve: (game, source, player, target) => target === source.pokemon }));
form(/^このポケモンは、後攻プレイヤーの最初の番なら、出したばかりでも進化できる。$/, () =>
    passive({ allowEarlyEvolve: (game, source, player, target) => target === source.pokemon && game.turn === 2 }));

// --- 手札からエネルギーをつけたとき ---
const whenAttached = (when, effect) => passive({
    onAttachEnergy: (game, source, player, pokemon, inst) => { if (when(game, source, player, pokemon, inst)) effect(game, source, player, pokemon); }
});
form(/^自分の番に、自分の手札からエネルギーをこのポケモンにつけるたび、1回使える。相手のバトルポケモンをこんらんにする。$/, () => whenAttached(
    (game, source, player, pokemon) => player === source.player && pokemon === source.pokemon && player.id === game.current,
    (game, source, player) => {
        const use = () => conditionsOn(game, game.opponentOf(player).active, 'こんらん');
        // 版5から：使うかどうかを選ぶ
        if (!game.followsCardReview) {
            use();
            return;
        }
        game.runNext(() => game.promptConfirm({
            player, title: '相手のバトルポケモンをこんらんにしますか？', purpose: 'ability-optional', cpuAnswer: () => true,
            callback: yes => { if (yes) use(); }
        }));
    }));
form(/^自分の番に、このポケモンがベンチにいるなら、自分の手札からエネルギーをこのポケモンにつけるたび、1回使える。このポケモンをバトルポケモンと入れ替える。$/, () => whenAttached(
    (game, source, player, pokemon) => player === source.player && pokemon === source.pokemon && player.id === game.current && onBench(game, pokemon),
    (game, source, player, pokemon) => game.promptConfirm({
        player, title: 'このポケモンをバトル場に出しますか？', purpose: 'ability-optional',
        cpuAnswer: () => pokemon.energies.length > (player.active?.energies.length ?? 0),
        callback: yes => { if (yes) game.switchActive(player, pokemon); }
    })));
form(/^自分の場に「(.+)」がいるなら、はたらく。このポケモンがいるかぎり、相手は手札からエネルギーをポケモンにつけるたび、そのポケモンにダメカンを(\d+)個のせる。この効果は、/, m => whenAttached(
    (game, source, player) => player !== source.player && has(game, source.player, m[1]) && firstOfName(game, source),
    (game, source, player, pokemon) => {
        game.putDamage(pokemon, Number(m[2]) * 10);
        afterCounters(game);
    }));

// --- 進化させたとき ---
evolveForm('自分の山札を(\\d+)枚引く。', m => onEvolve((game, player) => player.deck.length > 0, (game, player) => game.draw(player, Number(m[1])),
    { cpuWants: (game, player) => safeDraw(player, Number(m[1])) }));
evolveForm('自分のバトルポケモンのHPを「(\\d+)」回復する。', m => onEvolve((game, player) => player.active?.damage > 0,
    (game, player) => game.heal(player.active, Number(m[1]))));
evolveForm('自分のポケモン1匹のHPを、すべて回復する。', () => onEvolve((game, player) => game.inPlay(player).some(pk => pk.damage > 0),
    (game, player) => choosePokemon(game, player, {
        pokemon: game.inPlay(player).filter(pk => pk.damage > 0), title: 'HPを回復するポケモンを選ぶ', purpose: 'heal-target', done: ([pk]) => game.heal(pk, pk.damage)
    })));
evolveForm('自分の山札を上から(\\d+)枚見て、その中から基本エネルギーを好きなだけ選び、自分のポケモンに好きなようにつける。残りのカードは山札にもどして切る。', m =>
    onEvolve((game, player) => player.deck.length > 0, (game, player) => lookAttach(game, player, Number(m[1]), card => isBasicEnergy(card), true)));
evolveForm(`自分の山札から((?:「?(?:基本)?${T}?エネルギー」?|基本エネルギー))を(\\d+)枚まで選び、自分のポケモンに好きなようにつける。そして山札を切る。`, m =>
    onEvolve((game, player) => player.deck.length > 0, (game, player) => search(game, player, card => isBasicEnergy(card, m[2] && TYPES[m[2]]), Number(m[3]),
        'つけるエネルギーを選ぶ', 'search-energy', found => attachEach(game, player, found))));
evolveForm(`相手のバトルポケモンを(${COND}(?:[とや]${COND})*)にする。`, m =>
    onEvolve((game, player) => Boolean(game.opponentOf(player).active), (game, player) => conditionsOn(game, game.opponentOf(player).active, m[1])));
evolveForm('おたがいのバトルポケモンを、それぞれどくとねむりにする。', () => onEvolve(() => true, (game, player) => {
    conditionsOn(game, game.opponentOf(player).active, 'どくとねむり');
    conditionsOn(game, player.active, 'どくとねむり');
}, { cpuWants: (game, player) => (game.opponentOf(player).active?.energies.length ?? 0) >= (player.active?.energies.length ?? 0) }));
evolveForm('コインを1回投げオモテなら、相手のバトルポケモンをマヒにする。', () => onEvolve((game, player) => Boolean(game.opponentOf(player).active),
    (game, player) => { if (game.flipCoin()) conditionsOn(game, game.opponentOf(player).active, 'マヒ'); }));
evolveForm('相手の山札を上から(\\d+)枚トラッシュする。', m => onEvolve((game, player) => game.opponentOf(player).deck.length > 0,
    (game, player) => game.millDeck(game.opponentOf(player), Number(m[1]))));
evolveForm(`自分のトラッシュから${T}エネルギーを1枚選び、自分のポケモンにつける。`, m => onEvolve(
    (game, player) => hasCard(game, player.discard, card => isBasicEnergy(card, TYPES[m[1]])),
    (game, player) => takeFrom(game, player, 'discard', card => isBasicEnergy(card, TYPES[m[1]]), 1, cards => attachEach(game, player, cards), 1)));
evolveForm('おたがいのプレイヤーは、それぞれ自分の手札をすべてウラにして切り、山札の下にもどす。その後、それぞれ山札を(\\d+)枚引く。', m =>
    onEvolve(() => true, (game, player) => [player, game.opponentOf(player)].forEach(p => {
        game.putHandOnDeckBottom(p);
        game.draw(p, Number(m[1]));
    }), { cpuWants: (game, player) => player.hand.length <= 2 || game.opponentOf(player).hand.length >= Number(m[1]) + 2 }));
evolveForm('この番、自分のたねポケモンが使うワザの、相手のバトルポケモンへのダメージは「\\+(\\d+)」される。', m => onEvolve(() => true,
    (game, player) => game.addPlayerEffect(player, 'abilityBoost', game.turn, {
        hooks: {
            damageDealt: (g, source, ctx, target) => (source.player === g.ownerOf(ctx.attacker) && top(g, ctx.attacker).stage === 0 && inActive(g, target)
                ? Number(m[1]) : 0)
        }
    })));
evolveForm('次の相手の番の終わりまで、このポケモンは、相手のポケモンからワザのダメージや効果を受けない。', () => ({
    type: 'onEvolve',
    canUse: () => true,
    // 進化させたポケモンを知るために、出どころのポケモンを使う
    use: (game, player, pokemon) => game.addEffect(pokemon, 'preventAll', game.turn + 1)
}));
evolveForm('自分のトラッシュから「ポケモンのどうぐ」を(\\d+)枚まで選び、相手に見せて、手札に加える。', m => onEvolve(
    (game, player) => hasCard(game, player.discard, isTool),
    (game, player) => takeFrom(game, player, 'discard', isTool, Number(m[1]), cards => game.addToHand(player, cards, { reveal: true }), game.followsCardPickup ? 1 : 0)));
evolveForm('自分の山札からサポートを(\\d+)枚まで選び、相手に見せて、手札に加える。そして山札を切る。', m => onEvolve(
    (game, player) => player.deck.length > 0, (game, player) => searchToHand(game, player, isSupporter, Number(m[1]), '手札に加えるサポートを選ぶ')));
evolveForm('自分の山札から「ポケモンのどうぐ」を(\\d+)枚まで選び、相手に見せて、手札に加える。そして山札を切る。', m => onEvolve(
    (game, player) => player.deck.length > 0, (game, player) => searchToHand(game, player, isTool, Number(m[1]), '手札に加えるどうぐを選ぶ')));
evolveForm('自分の山札またはトラッシュのどちらかを選ぶ。その中からサポートを1枚選び、相手に見せて、手札に加える。山札を見たなら、山札を切る。', () => onEvolve(
    (game, player) => player.deck.length > 0 || hasCard(game, player.discard, isSupporter),
    (game, player) => {
        const fromDiscard = () => takeFrom(game, player, 'discard', isSupporter, 1, cards => game.addToHand(player, cards, { reveal: true }), 1);
        const fromDeck = () => searchToHand(game, player, isSupporter, 1, '手札に加えるサポートを選ぶ');
        if (!hasCard(game, player.discard, isSupporter)) return fromDeck();
        game.promptChoose({
            player, options: ['山札から', 'トラッシュから'], title: 'どちらから選びますか？', purpose: 'ability-choice', cpuAnswer: () => [1],
            callback: ([index]) => (index === 0 ? fromDeck() : fromDiscard())
        });
    }));
evolveForm('相手のバトルポケモンについているエネルギーを1個選び、相手のベンチポケモンにつけ替える。', () => onEvolve(
    (game, player) => game.opponentOf(player).active?.energies.length > 0 && game.opponentOf(player).bench.length > 0,
    (game, player) => {
        const opponent = game.opponentOf(player);
        const active = opponent.active;
        chooseCards(game, player, {
            cards: active.energies, min: 1, max: 1, title: 'つけ替えるエネルギーを選ぶ', purpose: 'move-energy', cpu: () => [0],
            done: ([inst]) => choosePokemon(game, player, {
                pokemon: opponent.bench, title: 'つけ替える先を選ぶ', purpose: 'attach-energy-target', done: ([target]) => game.moveEnergy(active, target, inst)
            })
        });
    }));
evolveForm('相手の手札を見て、その中からエネルギーを(\\d+)枚選び、相手の山札にもどして切る。', m => onEvolve(
    (game, player) => game.opponentOf(player).hand.length > 0,
    (game, player) => {
        const opponent = game.opponentOf(player);
        game.revealHand(opponent, player);
        const n = Number(m[1]);
        chooseCards(game, player, {
            cards: cardsOf(game, opponent.hand, isEnergy), min: n, max: n, title: '山札にもどすエネルギーを選ぶ', purpose: 'discard-opponent-hand',
            done: selected => {
                selected.forEach(inst => game.moveCard(opponent.hand, opponent.deck, inst));
                game.shuffleDeck(opponent);
            }
        });
    }));
evolveForm('相手のトラッシュからサポートを1枚選び、相手の手札にもどす。', () => onEvolve(
    (game, player) => hasCard(game, game.opponentOf(player).discard, isSupporter),
    (game, player) => {
        const opponent = game.opponentOf(player);
        chooseCards(game, player, {
            cards: cardsOf(game, opponent.discard, isSupporter), min: 1, max: 1, title: '相手の手札にもどすサポートを選ぶ', purpose: 'recover', cpu: () => [0],
            done: ([inst]) => game.moveCard(opponent.discard, opponent.hand, inst)
        });
    }, { cpuWants: () => false }));

// --- ベンチに出したとき ---
benchForm('場に出ているスタジアムをトラッシュする。', () => onBenchPlay(game => Boolean(game.stadium), game => game.discardStadium(),
    { cpuWants: (game, player) => game.stadium.owner !== player.id }));
benchForm(`自分の手札から${T}エネルギーを(\\d+)枚まで選び、このポケモンにつける。`, m => onBenchPlay(
    (game, player) => hasCard(game, player.hand, card => isBasicEnergy(card, TYPES[m[1]])),
    (game, player, pokemon) => takeFrom(game, player, 'hand', card => isBasicEnergy(card, TYPES[m[1]]), Number(m[2]), cards => cards.forEach(inst => {
        game.attachFromOutside(pokemon, inst);
        game.afterAttachFromHand(player, pokemon, inst);
    }))));
benchForm('自分のバトルポケモンのHPを「(\\d+)」回復する。', m => onBenchPlay((game, player) => player.active?.damage > 0,
    (game, player) => game.heal(player.active, Number(m[1]))));
benchForm('相手のバトルポケモンをベンチポケモンと入れ替える。\\[バトル場に出すポケモンは相手が選ぶ。\\]', () => onBenchPlay(
    (game, player) => game.opponentOf(player).bench.length > 0, gustByOpponent, { cpuWants: worthSwitching }));
benchForm('相手のベンチポケモン(\\d+)匹に、それぞれダメカンを(\\d+)個のせる。', m => onBenchPlay(
    (game, player) => game.opponentOf(player).bench.length > 0,
    (game, player) => counterOpponent(game, player, { pokemon: game.opponentOf(player).bench, targets: Number(m[1]), count: Number(m[2]) })));
benchForm('相手のバトルポケモンについている特殊エネルギーを1個選び、トラッシュする。', () => onBenchPlay(
    (game, player) => game.opponentOf(player).active?.energies.some(inst => !game.cardOf(inst).basic),
    (game, player) => {
        const active = game.opponentOf(player).active;
        chooseCards(game, player, {
            cards: cardsOf(game, active.energies, card => !card.basic), min: 1, max: 1, title: 'トラッシュする特殊エネルギーを選ぶ',
            purpose: 'discard-opponent-energy', cpu: () => [0], done: ([inst]) => game.removeEnergy(active, inst, 'discard')
        });
    }));
benchForm('自分のトラッシュから「(.+?)」と「(.+?)」をそれぞれ1枚まで選び、相手に見せて、手札に加える。', m => onBenchPlay(
    (game, player) => player.discard.some(inst => [m[1], m[2]].includes(game.cardName(inst))),
    (game, player) => takeOneEach(game, player, [m[1], m[2]])));
benchForm('自分の山札から「(.+)」を(\\d+)枚まで選び、相手に見せて、手札に加える。そして山札を切る。', m => onBenchPlay(
    (game, player) => player.deck.length > 0, (game, player) => searchToHand(game, player, card => named(card.name, m[1]), Number(m[2]), '手札に加えるカードを選ぶ')));

// --- バトル場に出たとき ---
form(new RegExp(`${MOVED}相手のポケモン1匹に、ダメカンを(\\d+)個のせる。$`), m => onActive(() => true,
    (game, player) => counterOpponent(game, player, { pokemon: game.inPlay(game.opponentOf(player)), count: Number(m[1]) })));
form(new RegExp(`${MOVED}自分の場のポケモンについているエネルギーを好きなだけ選び、このポケモンにつけ替える。$`), () => onActive(
    (game, player) => game.inPlay(player).some(pk => pk.energies.length > 0),
    (game, player, pokemon) => {
        const others = game.inPlay(player).filter(pk => pk !== pokemon);
        const pairs = others.flatMap(pk => pk.energies.map(inst => ({ pk, inst })));
        chooseCards(game, player, {
            cards: pairs.map(pair => pair.inst), title: 'このポケモンにつけ替えるエネルギーを選ぶ', purpose: 'move-energy',
            done: selected => selected.forEach(inst => game.moveEnergy(pairs.find(pair => pair.inst === inst).pk, pokemon, inst))
        });
    }));
form(new RegExp(`${MOVED}相手のベンチのたねポケモンを1匹選び、バトルポケモンと入れ替える。$`), () => onActive(
    (game, player) => game.opponentOf(player).bench.some(pk => top(game, pk).stage === 0),
    (game, player) => {
        const opponent = game.opponentOf(player);
        choosePokemon(game, player, {
            pokemon: opponent.bench.filter(pk => top(game, pk).stage === 0 && canTouch(game, pk, 'switch')), title: 'バトル場に呼び出すポケモンを選ぶ',
            purpose: 'boss-target', done: ([target]) => game.switchActive(opponent, target)
        });
    }, { cpuWants: worthSwitching }));

// --- 自分の番に使う ---
onceForm('自分の手札が(\\d+)枚になるように、山札を引く。', m => activated(
    (game, player) => player.deck.length > 0 && player.hand.length < Number(m[1]),
    (game, player) => drawUpTo(game, player, Number(m[1])),
    { cpuWants: (game, player) => safeDraw(player, Number(m[1]) - player.hand.length) }));
form(/^このポケモンがバトル場にいるなら、自分の番に1回使える。自分の手札が(\d+)枚になるように、山札を引く。この番、すでに別の「.+」を使っていたなら、この特性は使えない。$/, m => activated(
    (game, player, pokemon) => player.active === pokemon && player.deck.length > 0 && player.hand.length < Number(m[1]),
    (game, player) => drawUpTo(game, player, Number(m[1])),
    { oncePerTurnByName: true, cpuWants: (game, player) => safeDraw(player, Number(m[1]) - player.hand.length) }));
form(/^自分の番に、自分の手札を1枚トラッシュするなら、1回使える。自分の山札を(\d+)枚引く。$/, m => activated(
    (game, player) => player.hand.length > 0 && player.deck.length > 0,
    (game, player) => discardFromHand(game, player, () => true, () => game.draw(player, Number(m[1]))),
    { cpuWants: (game, player) => safeDraw(player, Number(m[1])) }));
form(/^自分の番に、自分の手札からエネルギーを1枚トラッシュするなら、1回使える。自分の手札が(\d+)枚になるように、山札を引く。$/, m => activated(
    (game, player) => hasCard(game, player.hand, isEnergy) && player.deck.length > 0,
    (game, player) => discardFromHand(game, player, isEnergy, () => drawUpTo(game, player, Number(m[1]))),
    { cpuWants: (game, player) => player.hand.length <= 3 && safeDraw(player, Number(m[1])) }));
form(/^自分の番に、自分の手札からエネルギーを1枚トラッシュするなら、1回使える。この番、自分のポケモンが使うワザの、相手のバトルポケモンへのダメージは「\+(\d+)」される。$/, m => activated(
    (game, player) => hasCard(game, player.hand, isEnergy),
    (game, player) => discardFromHand(game, player, isEnergy, () => game.addPlayerEffect(player, 'abilityBoost', game.turn, {
        hooks: { damageDealt: (g, source, ctx, target) => (source.player === g.ownerOf(ctx.attacker) && inActive(g, target) ? Number(m[1]) : 0) }
    })),
    // 足すと倒せるときだけ
    {
        cpuWants: (game, player) => {
            const target = game.opponentOf(player).active;
            const best = Math.max(0, ...(player.active ? top(game, player.active).attacks.map(a => a.damage ?? 0) : []));
            return Boolean(target) && !game.turnState.attacked && best < hpLeft(game, target) && best + Number(m[1]) >= hpLeft(game, target);
        }
    }));
form(new RegExp(`^自分の番に、自分の手札から${T}エネルギーを1枚トラッシュするなら、1回使える。相手のバトルポケモンを(${COND}(?:[とや]${COND})*)にする。$`), m => activated(
    (game, player) => hasCard(game, player.hand, card => isBasicEnergy(card, TYPES[m[1]])) && Boolean(game.opponentOf(player).active),
    (game, player) => discardFromHand(game, player, card => isBasicEnergy(card, TYPES[m[1]]), () => conditionsOn(game, game.opponentOf(player).active, m[2])),
    { cpuWants: (game, player) => !game.hasAnyCondition(game.opponentOf(player).active) }));
form(/^自分の番に、自分の手札から「?基本(\[[GRWLPFDM]\])?エネルギー」?を1枚トラッシュするなら、1回使える。相手のベンチポケモン1匹に、ダメカンを(\d+)個のせる。$/, m => activated(
    (game, player) => hasCard(game, player.hand, card => isBasicEnergy(card, m[1] && TYPES[m[1]])) && game.opponentOf(player).bench.length > 0,
    (game, player) => discardFromHand(game, player, card => isBasicEnergy(card, m[1] && TYPES[m[1]]),
        () => counterOpponent(game, player, { pokemon: game.opponentOf(player).bench, count: Number(m[2]) }))));

// 山札の上を count 枚見て、条件のエネルギーを好きなだけつける（rest：残りを山札にもどすか、トラッシュするか）
function lookAttach(game, player, count, filter, shuffleRest, { target = null, rest = 'deck' } = {}) {
    const looked = player.deck.slice(0, count);
    const finish = selected => {
        selected.forEach(inst => game.removeCard(player.deck, inst));
        if (rest === 'discard' || rest === 'hand') {
            looked.filter(inst => !selected.includes(inst)).forEach(inst => game.moveCard(player.deck, player[rest], inst));
        } else if (shuffleRest) game.shuffleDeck(player);
        if (target) selected.forEach(inst => game.attachFromOutside(target, inst));
        else attachEach(game, player, selected);
    };
    const cards = cardsOf(game, looked, filter);
    if (!cards.length) finish([]);
    else chooseCards(game, player, { cards, title: 'つけるエネルギーを選ぶ', purpose: 'attach-energy', done: finish });
}
onceForm(`自分の山札を上から(\\d+)枚見て、その中から${T}エネルギーを好きなだけ選び、自分のポケモンに好きなようにつける。残りのカードは山札にもどして切る。`, m => activated(
    (game, player) => player.deck.length > 0,
    (game, player) => lookAttach(game, player, Number(m[1]), card => isBasicEnergy(card, TYPES[m[2]]), true)));
onceForm('自分の山札を上から(\\d+)枚見て、その中からエネルギーを好きなだけ選び、自分のポケモンに好きなようにつける。残りのカードはトラッシュする。', m => activated(
    (game, player) => player.deck.length > 0,
    (game, player) => lookAttach(game, player, Number(m[1]), isEnergy, false, { rest: 'discard' }),
    { cpuWants: (game, player) => player.deck.length > 10 }));
onceForm('自分の山札を上から(\\d+)枚見て、その中から基本エネルギーを好きなだけ選び、自分のポケモンに好きなようにつける。残りのカードは手札に加える。', m => activated(
    (game, player) => player.deck.length > 0,
    (game, player) => lookAttach(game, player, Number(m[1]), card => isBasicEnergy(card), false, { rest: 'hand' })));
onceForm(`このポケモンにダメカンを(\\d+)個のせる。その後、自分の山札から${T}エネルギーを1枚選び、このポケモンにつける。そして山札を切る。`, m => activated(
    (game, player, pokemon) => player.deck.length > 0 && hpLeft(game, pokemon) > Number(m[1]) * 10,
    (game, player, pokemon) => {
        game.putDamage(pokemon, Number(m[1]) * 10);
        search(game, player, card => isBasicEnergy(card, TYPES[m[2]]), 1, 'つけるエネルギーを選ぶ', 'search-energy',
            found => found.forEach(inst => game.attachFromOutside(pokemon, inst)), { energyTargets: [pokemon] });
    }, { cpuWants: (game, player, pokemon) => hpLeft(game, pokemon) > 60 && pokemon.energies.length < 3 }));
onceForm('自分の山札から「?基本(\\[[GRWLPFDM]\\])?エネルギー」?を1枚選び、このポケモンにつける。そして山札を切る。', m => activated(
    (game, player) => player.deck.length > 0,
    (game, player, pokemon) => search(game, player, card => isBasicEnergy(card, m[1] && TYPES[m[1]]), 1, 'つけるエネルギーを選ぶ', 'search-energy',
        found => found.forEach(inst => game.attachFromOutside(pokemon, inst)), { energyTargets: [pokemon] })));
onceForm('自分の山札から特殊エネルギーを(\\d+)枚まで選び、自分のポケモン1匹につける。そして山札を切る。', m => activated(
    (game, player) => player.deck.length > 0,
    (game, player) => search(game, player, card => card.kind === 'energy' && !card.basic, Number(m[1]), 'つけるエネルギーを選ぶ', 'search-energy',
        found => attachToOne(game, player, found, game.inPlay(player)), { energyOne: true })));
form(/^このポケモンがバトル場にいるなら、自分の番に1回使える。自分のベンチの「(.+)」全員に、山札から(\[[GRWLPFDM]\]|草|炎|水|雷|超|闘|悪|鋼)エネルギーを1枚ずつつける。そして山札を切る。$/, m => activated(
    (game, player, pokemon) => player.active === pokemon && player.deck.length > 0 && player.bench.some(pk => named(top(game, pk).name, m[1])),
    (game, player) => {
        const targets = player.bench.filter(pk => named(top(game, pk).name, m[1]));
        search(game, player, card => isBasicEnergy(card, TYPES[m[2]]), targets.length, 'つけるエネルギーを選ぶ', 'search-energy',
            found => game.attachOneEach(player, found, targets, null), { energyTargets: targets, energyEach: true });
    }));
onceForm('自分の山札からサポートを1枚選び、相手に見せて、手札に加える。そして山札を切る。', () => activated(
    (game, player) => player.deck.length > 0, (game, player) => searchToHand(game, player, isSupporter, 1, '手札に加えるサポートを選ぶ')));
onceForm('自分の山札から「(.+)」を1枚選び、相手に見せて、手札に加える。そして山札を切る。', m => activated(
    (game, player) => player.deck.length > 0, (game, player) => searchToHand(game, player, card => named(card.name, m[1]), 1, `手札に加える${m[1]}を選ぶ`)));
onceForm('自分の山札から「れんげき」のカードを1枚選び、相手に見せて、手札に加える。そして山札を切る。この番、すでに別の「.+」を使っていたなら、この特性は使えない。', () => activated(
    (game, player) => player.deck.length > 0, (game, player) => searchToHand(game, player, card => card.strike === 'rapid', 1, '手札に加えるカードを選ぶ'),
    { oncePerTurnByName: true }));
onceForm(`自分の山札から${T}ポケモンを1枚選び、相手に見せて、手札に加える。そして山札を切る。`, m => activated(
    (game, player) => player.deck.length > 0,
    (game, player) => searchToHand(game, player, card => isPokemon(card) && card.type === TYPES[m[1]], 1, '手札に加えるポケモンを選ぶ')));
onceForm('自分の山札から好きなカードを1枚選び、手札に加える。そして山札を切る。この番、すでに別の「.+」を使っていたなら、この特性は使えない。', () => activated(
    (game, player) => player.deck.length > 0, (game, player) => searchToHand(game, player, () => true, 1, '手札に加えるカードを選ぶ', false),
    { oncePerTurnByName: true }));
form(/^このポケモンがバトル場にいるなら、自分の番に1回使える。自分の山札から「?基本(\[[GRWLPFDM]\])?エネルギー」?を(\d+)枚まで選び、相手に見せて、手札に加える。そして山札を切る。$/, m => activated(
    (game, player, pokemon) => player.active === pokemon && player.deck.length > 0,
    (game, player) => searchToHand(game, player, card => isBasicEnergy(card, m[1] && TYPES[m[1]]), Number(m[2]), '手札に加えるエネルギーを選ぶ')));
onceForm('自分のトラッシュから「(.+)」を(\\d+)枚まで選び、相手に見せて、手札に加える。', m => activated(
    (game, player) => player.discard.some(inst => named(game.cardName(inst), m[1])),
    (game, player) => takeFrom(game, player, 'discard', card => named(card.name, m[1]), Number(m[2]), cards => game.addToHand(player, cards, { reveal: true }), game.followsCardPickup ? 1 : 0)));
form(/^このポケモンがバトル場にいるなら、自分の番に1回使える。自分の山札を上から(\d+)枚見る。その中からグッズを1枚選び、相手に見せて、手札に加える。残りのカードは山札にもどして切る。$/, m => activated(
    (game, player, pokemon) => player.active === pokemon && player.deck.length > 0,
    (game, player) => {
        const cards = cardsOf(game, player.deck.slice(0, Number(m[1])), isItem);
        if (!cards.length) {
            game.shuffleDeck(player);
            return;
        }
        chooseCards(game, player, {
            cards, max: 1, title: '手札に加えるグッズを選ぶ', purpose: 'search-card',
            done: selected => {
                selected.forEach(inst => game.removeCard(player.deck, inst));
                game.addToHand(player, selected, { reveal: true });
                game.shuffleDeck(player);
            }
        });
    }));
onceForm(`自分のトラッシュから${T}エネルギーを1枚選び、自分の「(.+)」につける。`, m => activated(
    (game, player) => has(game, player, m[2]) && hasCard(game, player.discard, card => isBasicEnergy(card, TYPES[m[1]])),
    (game, player) => takeFrom(game, player, 'discard', card => isBasicEnergy(card, TYPES[m[1]]), 1,
        cards => attachEach(game, player, cards, pk => named(top(game, pk).name, m[2])), 1)));
onceForm(`自分の手札から${T}エネルギーを1枚選び、自分の「(.+)」につける。`, m => activated(
    (game, player) => has(game, player, m[2]) && hasCard(game, player.hand, card => isBasicEnergy(card, TYPES[m[1]])),
    (game, player) => takeFrom(game, player, 'hand', card => isBasicEnergy(card, TYPES[m[1]]), 1,
        cards => attachEach(game, player, cards, pk => named(top(game, pk).name, m[2]), true), 1)));
onceForm('自分のトラッシュから「?基本エネルギー」?を1枚選び、自分のポケモンにつける。その後、つけたポケモンのHPを「(\\d+)」回復する。', m => activated(
    (game, player) => hasCard(game, player.discard, card => isBasicEnergy(card)),
    (game, player) => takeFrom(game, player, 'discard', card => isBasicEnergy(card), 1, ([inst]) => choosePokemon(game, player, {
        pokemon: game.inPlay(player), title: 'エネルギーをつけるポケモンを選ぶ', purpose: 'attach-energy-target',
        done: ([pk]) => {
            game.attachFromOutside(pk, inst);
            game.heal(pk, Number(m[1]));
        }
    }), 1)));
form(/^相手のサイドの残り枚数が(\d+)枚以下なら、自分の番に1回使える。自分のトラッシュから「基本エネルギー」を1枚選び、このポケモンにつける。$/, m => activated(
    (game, player) => game.opponentOf(player).prizes.length <= Number(m[1]) && hasCard(game, player.discard, card => isBasicEnergy(card)),
    (game, player, pokemon) => takeFrom(game, player, 'discard', card => isBasicEnergy(card), 1,
        cards => cards.forEach(inst => game.attachFromOutside(pokemon, inst)), 1)));
form(/^自分のトラッシュにサポートが1枚もないなら、自分の番に1回使える。自分のトラッシュからエネルギーを1枚選び、自分のポケモンにつける。$/, () => activated(
    (game, player) => !hasCard(game, player.discard, isSupporter) && hasCard(game, player.discard, isEnergy),
    (game, player) => takeFrom(game, player, 'discard', isEnergy, 1, cards => attachEach(game, player, cards), 1)));
form(/^自分の場に((?:「[^」]+」)+)がいるなら、自分の番に1回使える。自分のトラッシュからエネルギーを(\d+)枚まで選び、自分のポケモン1匹につける。$/, m => {
    const names = m[1].match(/[^「」]+/g);
    return activated(
        (game, player) => names.every(name => has(game, player, name)) && hasCard(game, player.discard, isEnergy),
        (game, player) => takeFrom(game, player, 'discard', isEnergy, Number(m[2]), cards => attachToOne(game, player, cards, game.inPlay(player)), game.followsCardPickup ? 1 : 0));
});
form(/^自分の番に1回使えて、使ったなら、番は終わる。自分のトラッシュから「?基本(\[[GRWLPFDM]\])?エネルギー」?を(\d+)枚まで選び、自分の(\[[GRWLPFDM]\])?タイプのたねポケモンに好きなようにつける。$/, m => {
    // タイプの記号が抜けた版は、書かない
    if (!m[3]) return null;
    const energy = card => isBasicEnergy(card, m[1] && TYPES[m[1]]);
    const target = game => pk => top(game, pk).stage === 0 && game.typesOf(pk).includes(TYPES[m[3]]);
    return activated(
        (game, player) => hasCard(game, player.discard, energy) && game.inPlay(player).some(target(game)),
        (game, player) => {
            takeFrom(game, player, 'discard', energy, Number(m[2]), cards => {
                attachEach(game, player, cards, target(game));
                game.runNext(() => game.endTurnByEffect(player));
            }, game.followsCardPickup ? 1 : 0);
        },
        // ワザを使えなくなるので、今のバトルポケモンがワザを使えないときだけ
        { cpuWants: (game, player) => !top(game, player.active).attacks.some(a => game.canPayCost(player.active, game.attackCost(player.active, a))) });
});
form(/^自分の番に1回使えて、使ったなら、このポケモンをきぜつさせる。自分の山札から「?基本(\[[GRWLPFDM]\])?エネルギー」?を(\d+)枚まで選び、自分のポケモンに好きなようにつける。そして山札を切る。$/, m => activated(
    (game, player) => player.deck.length > 0 && game.inPlay(player).length > 1,
    (game, player, pokemon) => {
        search(game, player, card => isBasicEnergy(card, m[1] && TYPES[m[1]]), Number(m[2]), 'つけるエネルギーを選ぶ', 'search-energy', found => {
            attachEach(game, player, found, pk => pk !== pokemon);
            game.runNext(() => {
                pokemon.damage = game.maxHp(pokemon);
                game.checkKnockouts();
            });
        }, { energyTargets: game.inPlay(player).filter(pk => pk !== pokemon) });
    }, { cpuWants: () => false }));
anyForm('自分の手札から「?基本(\\[[GRWLPFDM]\\])?エネルギー」?を1枚選び、自分のポケモンにつける。', m => activated(
    (game, player) => hasCard(game, player.hand, card => isBasicEnergy(card, m[1] && TYPES[m[1]])),
    (game, player) => takeFrom(game, player, 'hand', card => isBasicEnergy(card, m[1] && TYPES[m[1]]), 1, cards => attachEach(game, player, cards, () => true, true), 1),
    { unlimited: true }));
anyForm(`自分の手札から${T}エネルギーを1枚選び、自分のポケモン\\(「ルールを持つポケモン」をのぞく\\)につける。`, m => activated(
    (game, player) => hasCard(game, player.hand, card => isBasicEnergy(card, TYPES[m[1]])) && game.inPlay(player).some(pk => !top(game, pk).rule),
    (game, player) => takeFrom(game, player, 'hand', card => isBasicEnergy(card, TYPES[m[1]]), 1,
        cards => attachEach(game, player, cards, pk => !top(game, pk).rule, true), 1),
    { unlimited: true }));
anyForm(`自分の手札から${T}エネルギーを1枚選び、自分の場にいるワザ「(.+)」を持つポケモンにつける。`, m => {
    const target = game => pk => top(game, pk).attacks.some(a => named(a.name, m[2]));
    return activated(
        (game, player) => hasCard(game, player.hand, card => isBasicEnergy(card, TYPES[m[1]])) && game.inPlay(player).some(target(game)),
        (game, player) => takeFrom(game, player, 'hand', card => isBasicEnergy(card, TYPES[m[1]]), 1,
            cards => attachEach(game, player, cards, target(game), true), 1),
        { unlimited: true });
});
anyForm(`自分のベンチポケモンについている(${T})?エネルギーを1個選び、バトルポケモンにつけ替える。`, m => {
    const type = m[2] && TYPES[m[2]];
    const pairs = (game, player) => player.bench.flatMap(pk => (type ? energiesFor(game, pk, type) : pk.energies).map(inst => ({ pk, inst })));
    return activated(
        (game, player) => Boolean(player.active) && pairs(game, player).length > 0,
        (game, player) => {
            const list = pairs(game, player);
            chooseCards(game, player, {
                cards: list.map(item => item.inst), min: 1, max: 1, title: 'つけ替えるエネルギーを選ぶ', purpose: 'move-energy', cpu: () => [0],
                done: ([inst]) => game.moveEnergy(list.find(item => item.inst === inst).pk, player.active, inst)
            });
        },
        // ワザのエネルギーが足りないときだけ
        {
            unlimited: true,
            cpuWants: (game, player) => !game.turnState.attacked
                && top(game, player.active).attacks.some(a => !game.canPayCost(player.active, game.attackCost(player.active, a)))
        });
});
// タイプのエネルギー。版5からは、そのタイプになる特殊エネルギーもふくむ
const energiesFor = (game, pokemon, type) => (game.followsCardReview ? game.energiesOfType(pokemon, type)
    : pokemon.energies.filter(inst => game.cardOf(inst).energyType === type));

const moveOwnEnergy = pick => activated(
    (game, player) => game.inPlay(player).length > 1 && game.inPlay(player).some(pk => pick(game, pk).length > 0),
    (game, player) => {
        const list = game.inPlay(player).flatMap(pk => pick(game, pk).map(inst => ({ pk, inst })));
        chooseCards(game, player, {
            cards: list.map(item => item.inst), min: 1, max: 1, title: 'つけ替えるエネルギーを選ぶ', purpose: 'move-energy',
            done: ([inst]) => {
                const from = list.find(item => item.inst === inst).pk;
                choosePokemon(game, player, {
                    pokemon: game.inPlay(player).filter(pk => pk !== from), title: 'つけ替える先を選ぶ', purpose: 'attach-energy-target',
                    done: ([to]) => game.moveEnergy(from, to, inst)
                });
            }
        });
    }, { unlimited: true, cpuWants: () => false });
anyForm(`自分の場のポケモンについている${T}エネルギーを1個選び、自分の別のポケモンにつけ替える。`, m => moveOwnEnergy((game, pk) => energiesFor(game, pk, TYPES[m[1]])));
anyForm('自分の場のポケモンについている特殊エネルギーを1個選び、自分の別のポケモンにつけ替える。', () => moveOwnEnergy((game, pk) => pk.energies.filter(inst => !game.cardOf(inst).basic)));
anyForm('自分のトラッシュから「?基本(\\[[GRWLPFDM]\\])?エネルギー」?を1枚選び、自分の(\\[[GRWLPFDM]\\])?(?:ポケモン)につける。その後、つけたポケモンにダメカンを(\\d+)個のせる。\\(きぜつするポケモンに、この特性は使えない。\\)', m => {
    const energy = card => isBasicEnergy(card, m[1] && TYPES[m[1]]);
    const targets = (game, player) => game.inPlay(player).filter(pk => hpLeft(game, pk) > Number(m[3]) * 10
        && (!m[2] || game.typesOf(pk).includes(TYPES[m[2]])));
    return activated(
        (game, player) => hasCard(game, player.discard, energy) && targets(game, player).length > 0,
        (game, player) => takeFrom(game, player, 'discard', energy, 1, ([inst]) => choosePokemon(game, player, {
            pokemon: targets(game, player), title: 'エネルギーをつけるポケモンを選ぶ', purpose: 'attach-energy-target',
            done: ([pk]) => {
                game.attachFromOutside(pk, inst);
                game.putDamage(pk, Number(m[3]) * 10);
            }
        }), 1),
        { unlimited: true, cpuWants: (game, player) => targets(game, player).some(pk => hpLeft(game, pk) > 80 && pk.energies.length < 3) });
});
onceForm('自分の手札から「?基本(\\[[GRWLPFDM]\\])?エネルギー」?を1枚選び、ベンチポケモンにつける。その後、自分の山札を(\\d+)枚引く。', m => activated(
    (game, player) => player.bench.length > 0 && hasCard(game, player.hand, card => isBasicEnergy(card, m[1] && TYPES[m[1]])),
    (game, player) => takeFrom(game, player, 'hand', card => isBasicEnergy(card, m[1] && TYPES[m[1]]), 1, ([inst]) => choosePokemon(game, player, {
        pokemon: player.bench, title: 'エネルギーをつけるポケモンを選ぶ', purpose: 'attach-energy-target',
        done: ([pk]) => {
            game.attachFromOutside(pk, inst);
            if (game.afterAttachFromHand(player, pk, inst)) game.draw(player, Number(m[2]));
        }
    }), 1)));
onceForm('自分の手札から「(.+)」を1枚選び、自分のポケモンにつける。', m => activated(
    (game, player) => player.hand.some(inst => named(game.cardName(inst), m[1])),
    (game, player) => takeFrom(game, player, 'hand', card => named(card.name, m[1]), 1, cards => attachEach(game, player, cards, () => true, true), 1)));
onceForm('コインを1回投げオモテなら、自分のトラッシュから基本エネルギーを(\\d+)枚まで選び、このポケモンにつける。ウラなら、このポケモンについているエネルギーを1個選び、トラッシュする。', m => activated(
    (game, player, pokemon) => hasCard(game, player.discard, card => isBasicEnergy(card)) || pokemon.energies.length > 0,
    (game, player, pokemon) => {
        if (game.flipCoin()) {
            takeFrom(game, player, 'discard', card => isBasicEnergy(card), Number(m[1]), cards => cards.forEach(inst => game.attachFromOutside(pokemon, inst)), game.followsCardPickup ? 1 : 0);
            return;
        }
        chooseCards(game, player, {
            cards: pokemon.energies, min: 1, max: 1, title: 'トラッシュするエネルギーを選ぶ', purpose: 'discard-own-energy', cpu: () => [0],
            done: ([inst]) => game.removeEnergy(pokemon, inst, 'discard')
        });
    }, { cpuWants: (game, player) => hasCard(game, player.discard, card => isBasicEnergy(card)) }));
// 版5から：ダメカンのないポケモンも選べる（ウラで、ダメカンをのせる）
const coinHealTargets = (game, player) => game.inPlay(player).filter(pk => game.followsCardReview || pk.damage > 0);
form(new RegExp(`${ONCE}自分のポケモンを1匹選び、コインを1回投げる。オモテなら、そのポケモンのHPを「(\\d+)」回復する。ウラなら、そのポケモンにダメカンを(\\d+)個のせる。$`), m => activated(
    (game, player) => coinHealTargets(game, player).length > 0,
    (game, player) => choosePokemon(game, player, {
        pokemon: coinHealTargets(game, player), title: 'ポケモンを選ぶ', purpose: 'heal-target',
        done: ([pk]) => {
            if (game.flipCoin()) game.heal(pk, Number(m[1]));
            else {
                game.putDamage(pk, Number(m[2]) * 10);
                afterCounters(game);
            }
        }
    }), { cpuWants: (game, player) => game.inPlay(player).some(pk => pk.damage >= 60 && hpLeft(game, pk) > 30) }));
form(/^このポケモンがバトル場にいるなら、自分の番に1回使える。自分のポケモン1匹のHPを「(\d+)」回復する。$/, m => activated(
    (game, player, pokemon) => player.active === pokemon && game.inPlay(player).some(pk => pk.damage > 0),
    (game, player) => choosePokemon(game, player, {
        pokemon: game.inPlay(player).filter(pk => pk.damage > 0), title: 'HPを回復するポケモンを選ぶ', purpose: 'heal-target',
        done: ([pk]) => game.heal(pk, Number(m[1]))
    })));
onceForm('自分のポケモン全員のHPを、それぞれ「(\\d+)」回復する。', m => activated(
    (game, player) => game.inPlay(player).some(pk => pk.damage > 0),
    (game, player) => game.inPlay(player).filter(pk => pk.damage > 0).forEach(pk => game.heal(pk, Number(m[1])))));
onceForm('自分のバトル場の進化ポケモンのHPを「(\\d+)」回復する。', m => activated(
    (game, player) => player.active?.damage > 0 && top(game, player.active).stage > 0, (game, player) => game.heal(player.active, Number(m[1]))));
onceForm('自分のバトルポケモンの特殊状態を、すべて回復する。', () => activated(
    (game, player) => Boolean(player.active) && game.hasAnyCondition(player.active), (game, player) => game.clearSpecialConditions(player.active)));
form(/^このポケモンに「(.+)」がついているなら、自分の番に1回使える。おたがいのバトルポケモンを、それぞれどくにする。$/, m => activated(
    (game, player, pokemon) => game.toolsOf(pokemon).some(inst => named(game.cardName(inst), m[1])),
    (game, player) => {
        conditionsOn(game, game.opponentOf(player).active, 'どく');
        conditionsOn(game, player.active, 'どく');
    }, { cpuWants: (game, player) => !game.opponentOf(player).active?.poisoned }));
form(/^場にスタジアムが出ているなら、自分の番に1回使える。相手のバトルポケモンをどくにする。$/, () => activated(
    (game, player) => Boolean(game.stadium) && Boolean(game.opponentOf(player).active),
    (game, player) => conditionsOn(game, game.opponentOf(player).active, 'どく'),
    { cpuWants: (game, player) => !game.opponentOf(player).active.poisoned }));
onceForm('相手のポケモン1匹に、ダメカンを(\\d+)個のせる。', m => activated(
    () => true, (game, player) => counterOpponent(game, player, { pokemon: game.inPlay(game.opponentOf(player)), count: Number(m[1]) })));
onceForm('相手のポケモン1匹に、ダメカンを(\\d+)個のせる。その後、このポケモンと、ついているすべてのカードを、トラッシュする。', m => activated(
    (game, player) => game.inPlay(player).length > 1,
    (game, player, pokemon) => choosePokemon(game, player, {
        pokemon: game.inPlay(game.opponentOf(player)).filter(pk => canTouch(game, pk, 'counters')), title: 'ダメカンをのせるポケモンを選ぶ',
        purpose: 'snipe-target', amount: Number(m[1]) * 10,
        done: ([target]) => {
            game.putDamage(target, Number(m[1]) * 10);
            game.removeFromPlay(player, pokemon);
            afterCounters(game);
        }
    }),
    // きぜつさせられるときだけ
    { cpuWants: (game, player) => game.inPlay(game.opponentOf(player)).some(pk => hpLeft(game, pk) <= Number(m[1]) * 10) }));
onceForm('自分の場のポケモンにのっているダメカンを1個選び、相手の場のポケモンにのせ替える。', () => activated(
    (game, player) => game.inPlay(player).some(pk => pk.damage > 0),
    (game, player) => choosePokemon(game, player, {
        pokemon: game.inPlay(player).filter(pk => pk.damage > 0), title: 'ダメカンをのせ替える元を選ぶ', purpose: 'heal-target',
        done: ([from]) => choosePokemon(game, player, {
            pokemon: game.inPlay(game.opponentOf(player)).filter(pk => canTouch(game, pk, 'moveCounters')), title: 'のせ替える先を選ぶ',
            purpose: 'snipe-target', amount: 10,
            done: ([to]) => {
                game.moveCounters(from, to, 10);
                afterCounters(game);
            }
        })
    })));
anyForm('自分の場のポケモンにのっているダメカンを1個選び、このポケモンにのせ替える。', () => activated(
    (game, player, pokemon) => game.inPlay(player).some(pk => pk !== pokemon && pk.damage > 0) && hpLeft(game, pokemon) > 10,
    (game, player, pokemon) => choosePokemon(game, player, {
        pokemon: game.inPlay(player).filter(pk => pk !== pokemon && pk.damage > 0), title: 'ダメカンをのせ替える元を選ぶ', purpose: 'heal-target',
        done: ([from]) => game.moveCounters(from, pokemon, 10)
    }), { unlimited: true, cpuWants: () => false }));
onceForm('相手のバトルポケモンをベンチポケモンと入れ替える。\\[バトル場に出すポケモンは相手が選ぶ。\\]', () => activated(
    (game, player) => game.opponentOf(player).bench.length > 0, gustByOpponent, { cpuWants: worthSwitching }));
form(/^このポケモンがベンチにいるなら、自分の番に1回使える。相手のバトルポケモンをベンチポケモンと入れ替える\(バトル場に出すポケモンは相手が選ぶ\)。その後、このポケモンと、ついているすべてのカードを、トラッシュする。$/, () => activated(
    (game, player, pokemon) => onBench(game, pokemon) && game.opponentOf(player).bench.length > 0,
    (game, player, pokemon) => {
        gustByOpponent(game, player);
        game.removeFromPlay(player, pokemon);
    }, { cpuWants: () => false }));
onceForm('自分のバトルポケモンをベンチポケモンと入れ替える。', () => activated(
    (game, player) => player.bench.length > 0, (game, player) => game.promptSwitchOwnActive(player, 'switch'), {
        // バトルポケモンがワザを使えない・きぜつしそうで、ベンチにワザを使えるポケモンがいるとき
        cpuWants: (game, player) => cpuSmart(game, player) && player.bench.some(pokemon => cpuReady(game, pokemon))
            && (!cpuReady(game, player.active) || cpuGuardSaves(game, player, Infinity))
    }));
onceForm('このポケモンにダメカンを(\\d+)個のせる。その後、自分の山札を(\\d+)枚引く。', m => activated(
    (game, player, pokemon) => player.deck.length > 0 && hpLeft(game, pokemon) > Number(m[1]) * 10,
    (game, player, pokemon) => {
        game.putDamage(pokemon, Number(m[1]) * 10);
        game.draw(player, Number(m[2]));
    }, { cpuWants: (game, player, pokemon) => hpLeft(game, pokemon) > 40 && safeDraw(player, Number(m[2])) }));
onceForm('自分の山札を1枚引く。このポケモンがバトル場にいるなら、さらに1枚引く。', () => activated(
    (game, player) => player.deck.length > 0, (game, player, pokemon) => game.draw(player, player.active === pokemon ? 2 : 1),
    { cpuWants: (game, player) => safeDraw(player, 2) }));
onceForm('自分の手札をすべてウラにして切り、山札の下にもどす。その後、山札を(\\d+)枚引く。', m => activated(
    (game, player) => player.hand.length > 0,
    (game, player) => {
        game.putHandOnDeckBottom(player);
        game.draw(player, Number(m[1]));
    }, { cpuWants: () => false }));
form(/^最初の自分の番にだけ1回使える。自分の手札をすべてトラッシュし、山札を(\d+)枚引く。この番、すでに別の「.+」を使っていたなら、この特性は使えない。$/, m => activated(
    (game, player) => player.turnsTaken === 1,
    (game, player) => {
        game.discardHand(player);
        game.draw(player, Number(m[1]));
    }, { oncePerTurnByName: true, cpuWants: (game, player) => player.hand.length <= 2 }));
onceForm('自分または相手のどちらかを選び、選ばれたプレイヤーは、手札をすべてウラにして切り、山札の下にもどす。その後、選ばれたプレイヤーは山札を(\\d+)枚引く。', m => activated(
    () => true,
    (game, player) => game.promptChoose({
        player, options: ['自分', '相手'], title: 'どちらのプレイヤーを選びますか？', purpose: 'ability-choice',
        cpuAnswer: () => [player.hand.length <= 2 ? 0 : 1],
        callback: ([index]) => {
            const chosen = index === 0 ? player : game.opponentOf(player);
            game.putHandOnDeckBottom(chosen);
            game.draw(chosen, Number(m[1]));
        }
    }), { cpuWants: (game, player) => player.hand.length <= 2 || game.opponentOf(player).hand.length >= Number(m[1]) + 3 }));
form(/^このポケモンがバトル場にいるなら、自分の番に1回使える。相手の手札を見る。$/, () => activated(
    (game, player, pokemon) => player.active === pokemon && game.opponentOf(player).hand.length > 0,
    (game, player) => game.revealHand(game.opponentOf(player), player), { cpuWants: () => false }));
form(/^このカードが手札にあるなら、自分の番に1回使える。このカードを山札の下にもどす。その後、自分の山札を(\d+)枚引く。この番、すでに別の「.+」を使っていたなら、この特性は使えない。$/, m => ({
    type: 'hand',
    canUse: (game, player) => !game.turnState.abilityNamesUsed.includes('ナマコブシなげ') && player.deck.length > 0,
    use: (game, player, inst) => {
        game.turnState.abilityNamesUsed.push('ナマコブシなげ');
        game.moveCard(player.hand, player.deck, inst);
        game.draw(player, Number(m[1]));
    },
    cpuWants: () => true
}));
form(new RegExp(`${ONCE}自分の山札から(\\[[GRWLPFDM]\\])タイプのたねポケモンを(\\d+)枚まで選び、ベンチに出す。そして山札を切る。$`), m => activated(
    (game, player) => room(game, player) > 0 && player.deck.length > 0,
    (game, player) => game.benchFromDeck(player, card => isPokemon(card) && card.stage === 0 && card.type === TYPES[m[1]], Number(m[2]), 'bench-basic')));

export function extraAbility(text) {
    const plain = normalizeText(text).replace(/\{([GRWLPFDMCN])\}/g, '[$1]').replace(/\[(草|炎|水|雷|超|闘|悪|鋼)\]/g, '$1');
    for (const [re, make] of forms) {
        const m = plain.match(re);
        const ability = m && make(m);
        if (ability) return ability;
    }
    return null;
}
