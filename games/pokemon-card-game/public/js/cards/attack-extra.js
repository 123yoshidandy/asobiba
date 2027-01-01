/**
 * ワザの効果の読み替え（追加分）
 *
 * attack-effects.js で読み替えられないワザだけに使う（card-data.js が、読み替えに失敗したときにここを足して読み直す）。
 * そのため、ここの規則は、前から動いていたワザには当たらない。
 *
 *   EXTRA_RULES    ：1文ずつの読み替え（attack-effects.js の規則の後ろに足す）
 *   extraWholeText ：文が前後で関わり合うワザを、文全体で読み替える
 *
 * 割り切り
 *   - 手札・トラッシュ・山札の「〜エネルギー」でタイプがあるものは、基本エネルギーだけ（特殊エネルギーは、ついているかぎりそのタイプになる）
 *   - 「好きなだけ」「〜まで」で、CPU は、きぜつさせられるならその最小の数、できなければ最大の数を選ぶ
 *
 * まだ書いていないもの（本体に仕組みが要る・文の意味が確かめられない）
 *   - 次の番の終わりにきぜつ・ダメカンをのせる（番の終わりに遅れて働く効果がない）
 *   - 相手のワザをこのワザとして使う・前に持っていたワザを使う
 *   - 次の相手の番の、コストを増やす・進化させない・特定のトレーナーズを止める などの新しい残る効果
 *   - ベンチにいても使えるワザ、ロストゾーンを使うワザの一部、「古代」「未来」を見るワザ
 *   - 山札を好きな順番に入れ替える（並べ替える画面がない）
 *   - 文からタイプの記号が抜けていて、どのタイプか分からないもの
 */

import { chooseEnergyUnits, needsUnitChoice, compileSentence, sentencesOf, discardEnergies } from './attack-effects.js';

const TYPES = {
    草: 'grass', 炎: 'fire', 水: 'water', 雷: 'lightning', 超: 'psychic', 闘: 'fighting', 悪: 'darkness', 鋼: 'metal', ドラゴン: 'dragon', 無色: 'colorless',
    '[G]': 'grass', '[R]': 'fire', '[W]': 'water', '[L]': 'lightning', '[P]': 'psychic', '[F]': 'fighting', '[D]': 'darkness', '[M]': 'metal', '[C]': 'colorless', '[N]': 'dragon'
};
const T = '(草|炎|水|雷|超|闘|悪|鋼|ドラゴン|無色|\\[[GRWLPFDMCN]\\])';
const CONDITIONS = { どく: 'poisoned', やけど: 'burned', マヒ: 'paralyzed', ねむり: 'asleep', こんらん: 'confused' };

const before = (run, expected) => ({ phase: 'before', run, expected });
const after = run => ({ phase: 'after', run });

const isPokemon = card => card.kind === 'pokemon';
const isBasicEnergy = (card, type) => card.kind === 'energy' && card.basic && (!type || card.energyType === type);
const isTool = card => card.kind === 'trainer' && card.trainerType === 'tool';
const isSupporter = card => card.kind === 'trainer' && card.trainerType === 'supporter';
const canAffect = (ctx, pokemon, kind = 'effect') => Boolean(pokemon) && ctx.game.canAffectByAttack(ctx, pokemon) && ctx.game.canAffect(pokemon, kind);
const counters = pokemon => Math.floor(pokemon.damage / 10);
const hpLeft = (ctx, pokemon) => ctx.game.maxHp(pokemon) - pokemon.damage;
const top = (ctx, pokemon) => ctx.game.topCard(pokemon);
const cardsOf = (ctx, list, filter) => list.filter(inst => filter(ctx.game.cardOf(inst)));
const firstIndices = n => Array.from({ length: n }, (_, index) => index);
const flips = (game, times) => firstIndices(times).filter(() => game.flipCoin()).length;
const flipUntilTails = game => {
    let heads = 0;
    while (game.flipCoin()) heads++;
    return heads;
};
const addConditions = (ctx, pokemon, names) => {
    if (canAffect(ctx, pokemon, 'condition')) names.split('と').forEach(name => ctx.game.addCondition(pokemon, CONDITIONS[name]));
};
const knockOut = (ctx, pokemon) => {
    if (canAffect(ctx, pokemon, 'counters') && hpLeft(ctx, pokemon) > 0) ctx.game.putDamage(pokemon, hpLeft(ctx, pokemon));
};

// 好きな数を選ぶときの CPU：きぜつさせられる最小の数、できなければ全部
const enoughToKnockOut = (ctx, base, per, max) => {
    const need = ctx.defender && per > 0 ? Math.ceil((hpLeft(ctx, ctx.defender) - base) / per) : max;
    return firstIndices(need > max ? max : Math.max(need, 0));
};

function chooseCards(ctx, { cards, min = 0, max, title, purpose, cpu, done, player = ctx.player, hints = {} }) {
    const n = Math.min(max, cards.length);
    if (n === 0) return;
    ctx.game.promptCards({
        ...hints, player, cards, min: Math.min(min, n), max: n, title, purpose,
        cpuAnswer: cpu ?? (() => firstIndices(n)), cpuDefault: !cpu,
        callback: done
    });
}

function choosePokemon(ctx, { pokemon, count = 1, title, purpose, cpu, done, player = ctx.player, amount }) {
    const list = pokemon.filter(Boolean);
    const n = Math.min(count, list.length);
    if (n === 0) return;
    if (n === list.length) {
        done(list);
        return;
    }
    ctx.game.promptPokemon({ player, pokemon: list, min: n, max: n, title, purpose, amount, ...(cpu ? { cpuAnswer: cpu } : {}), callback: done });
}

// このポケモンについているエネルギーを count 個選んで、to へ
function dropEnergies(ctx, count, type, to, done = () => {}) {
    const { game, attacker, player } = ctx;
    if (!game.inPlay(player).includes(attacker)) return;
    const candidates = type ? game.energiesOfType(attacker, type) : attacker.energies;
    const finish = selected => done(selected.filter(inst => game.removeEnergy(attacker, inst, to)));
    if ((type || count >= 2) && needsUnitChoice(game, attacker, type)) {
        chooseEnergyUnits(game, attacker, { type, count, chooser: player, title: 'エネルギーを選ぶ', purpose: 'discard-own-energy', done: finish });
        return;
    }
    const n = Math.min(count, candidates.length);
    if (n === candidates.length) finish([...candidates]);
    else chooseCards(ctx, { cards: candidates, min: n, max: n, title: `エネルギーを${n}個選ぶ`, purpose: 'discard-own-energy', done: finish });
}

// 「〜の数」
const COUNTS = [
    [/^自分のベンチの、ワザ「(.+)」を持つポケモンの数$/, (ctx, m) => ctx.player.bench.filter(pk => ctx.game.attacksOf(pk).some(a => a.name === m[1])).length],
    [/^自分の場の「(れんげき|いちげき|フュージョン)」のポケモンの数$/, (ctx, m) => ctx.game.inPlay(ctx.player)
        .filter(pk => top(ctx, pk).strike === { いちげき: 'single', れんげき: 'rapid', フュージョン: 'fusion' }[m[1]]).length],
    [/^自分のトラッシュにある、ワザ「(.+)」を持つポケモンの枚数$/, (ctx, m) => cardsOf(ctx, ctx.player.discard,
        card => isPokemon(card) && card.attacks.some(a => a.name === m[1])).length],
    [new RegExp(`^自分のトラッシュにある${T}ポケモンの枚数$`), (ctx, m) => cardsOf(ctx, ctx.player.discard, card => isPokemon(card) && card.type === TYPES[m[1]]).length],
    [/^自分のトラッシュにある「(れんげき|いちげき)」のポケモンの枚数$/, (ctx, m) => cardsOf(ctx, ctx.player.discard,
        card => isPokemon(card) && card.strike === (m[1] === 'いちげき' ? 'single' : 'rapid')).length],
    [new RegExp(`^自分のトラッシュにある${T}エネルギーの枚数$`), (ctx, m) => cardsOf(ctx, ctx.player.discard, card => isBasicEnergy(card, TYPES[m[1]])).length],
    [/^相手のトラッシュにあるエネルギーの枚数$/, ctx => cardsOf(ctx, ctx.opponent.discard, card => card.kind === 'energy').length],
    [/^相手のトラッシュにあるポケモンの枚数$/, ctx => cardsOf(ctx, ctx.opponent.discard, isPokemon).length],
    [/^自分のベンチのダメカンがのっているポケモンの数$/, ctx => ctx.player.bench.filter(pk => pk.damage > 0).length],
    [/^自分の場の進化ポケモンの数$/, ctx => ctx.game.inPlay(ctx.player).filter(pk => top(ctx, pk).stage > 0).length],
    [/^自分の場のポケモンについている「ポケモンのどうぐ」の数$/, ctx => ctx.game.inPlay(ctx.player).reduce((sum, pk) => sum + ctx.game.toolsOf(pk).length, 0)],
    [/^自分の場のポケモンについている「(.+エネルギー)」の数$/, (ctx, m) => ctx.game.inPlay(ctx.player)
        .reduce((sum, pk) => sum + pk.energies.filter(inst => ctx.game.cardName(inst) === m[1]).length, 0)],
    [/^相手の場のポケモンにのっているダメカンの数$/, ctx => ctx.game.inPlay(ctx.opponent).reduce((sum, pk) => sum + counters(pk), 0)],
    [/^自分の(?:場|ベンチ)の「(.+?)」全員にのっているダメカンの数$/, (ctx, m) => ctx.game.inPlay(ctx.player)
        .filter(pk => top(ctx, pk).name === m[1] && (!m[0].startsWith('自分のベンチ') || pk !== ctx.player.active)).reduce((sum, pk) => sum + counters(pk), 0)],
    [/^相手がすでにとったサイドの枚数$/, ctx => ctx.game.prizesTaken(ctx.opponent)],
    [/^前の相手の番に、相手がとったサイドの枚数$/, ctx => (ctx.opponent.prizesTakenLog?.turn === ctx.game.turn - 1 ? ctx.opponent.prizesTakenLog.count : 0)],
    [/^このポケモンにのっているダメカンの数$/, ctx => counters(ctx.attacker)],
    [/^このポケモンについているエネルギーの数$/, ctx => ctx.game.energyTotal(ctx.attacker)]
];

function countOf(phrase) {
    for (const [re, fn] of COUNTS) {
        const m = phrase.match(re);
        if (m) return ctx => fn(ctx, m);
    }
    return null;
}

// 「〜なら」の条件
const CONDITION_TABLE = [
    [/^このポケモンにエネルギーがついている$/, ctx => ctx.attacker.energies.length > 0],
    [new RegExp(`^このポケモンに${T}エネルギーがついている$`), (ctx, m) => ctx.game.countEnergyOfType(ctx.attacker, TYPES[m[1]]) > 0],
    [/^自分の手札が1枚もない$/, ctx => ctx.player.hand.length === 0],
    [/^自分の手札の枚数が、相手の手札の枚数より多い$/, ctx => ctx.player.hand.length > ctx.opponent.hand.length],
    [/^このポケモンが特殊状態$/, ctx => ctx.game.hasAnyCondition(ctx.attacker)],
    [/^相手のバトルポケモンが特殊状態$/, ctx => Boolean(ctx.defender) && ctx.game.hasAnyCondition(ctx.defender)],
    [/^相手のサイドの残り枚数が([\d枚・]+)$/, (ctx, m) => (m[1].match(/\d+/g) ?? []).map(Number).includes(ctx.opponent.prizes.length)],
    [/^相手のバトルポケモンに特殊エネルギーがついている$/, ctx => Boolean(ctx.defender) && ctx.defender.energies.some(inst => !ctx.game.cardOf(inst).basic)],
    [/^相手のバトルポケモンに「ポケモンのどうぐ」がついている$/, ctx => Boolean(ctx.defender?.tool)],
    [/^このポケモンに「ポケモンのどうぐ」がついている$/, ctx => Boolean(ctx.attacker.tool)],
    [/^自分がすでにVSTARパワーを使っていた$/, ctx => ctx.player.vstarUsed],
    [/^相手がすでにVSTARパワーを使っていた$/, ctx => ctx.opponent.vstarUsed],
    [/^自分のベンチポケモンと相手のベンチポケモンの数が同じ$/, ctx => ctx.player.bench.length === ctx.opponent.bench.length],
    [/^自分の山札の残り枚数が(\d+)枚以下$/, (ctx, m) => ctx.player.deck.length <= Number(m[1])],
    [/^この番、手札から「(.+)」を出して使っていた$/, (ctx, m) => ctx.game.turnState.supporterNames.includes(m[1])],
    [new RegExp(`^相手のバトルポケモンが${T}ポケモン$`), (ctx, m) => Boolean(ctx.defender) && ctx.game.typesOf(ctx.defender).includes(TYPES[m[1]])],
    [/^前の相手の番に、ワザのダメージで、自分のポケモンがきぜつしていた$/, ctx => ctx.player.knockedOutByAttackTurn === ctx.game.turn - 1],
    [/^この番、このポケモンのHPを回復していた$/, ctx => ctx.attacker.healedTurn === ctx.game.turn],
    [/^自分のトラッシュにサポートが1枚もない$/, ctx => cardsOf(ctx, ctx.player.discard, isSupporter).length === 0],
    [/^自分のベンチの「(.+)」にダメカンがのっている$/, (ctx, m) => ctx.player.bench.some(pk => top(ctx, pk).name === m[1] && pk.damage > 0)],
    [/^前の相手の番に、相手のバトルポケモンが、ベンチからバトル場に出ていた$/, ctx => ctx.defender?.movedToActiveTurn === ctx.game.turn - 1]
];

function conditionOf(phrase) {
    for (const [re, fn] of CONDITION_TABLE) {
        const m = phrase.match(re);
        if (m) return ctx => fn(ctx, m);
    }
    return null;
}

export const EXTRA_RULES = [];
const rule = (re, make) => EXTRA_RULES.push({ re, make });

// 追加分の規則もふくめて、1文を読み替える
const inner = sentence => compileSentence(sentence, EXTRA_RULES);

// --- ダメージを増やす・数える ---
rule(/^(.+)なら、(\d+)ダメージ追加$/, m => {
    const condition = conditionOf(m[1]);
    if (!condition) return null;
    const extra = Number(m[2]);
    return before(ctx => { if (condition(ctx)) ctx.damage += extra; }, (ctx, damage) => (condition(ctx) ? damage + extra : damage));
});
rule(/^(.+?)(?:の)?×(\d+)ダメージ(追加)?$/, m => {
    const count = countOf(m[1].replace(/の$/, ''));
    if (!count) return null;
    const amount = ctx => count(ctx) * Number(m[2]);
    return before(ctx => { ctx.damage = m[3] ? ctx.damage + amount(ctx) : amount(ctx); },
        (ctx, damage) => (m[3] ? damage : 0) + amount(ctx));
});
rule(/^相手のベンチポケモン1匹に、(.+?)の?×(\d+)ダメージ$/, m => snipeByCount(m, ctx => ctx.opponent.bench));
rule(/^相手のポケモン1匹に、(.+?)の?×(\d+)ダメージ$/, m => snipeByCount(m, ctx => ctx.game.inPlay(ctx.opponent)));

function snipeByCount(m, targets) {
    const count = countOf(m[1].replace(/の$/, ''));
    if (!count) return null;
    return after(ctx => {
        const amount = count(ctx) * Number(m[2]);
        if (amount <= 0) return;
        choosePokemon(ctx, {
            pokemon: targets(ctx), title: `${amount}ダメージを与えるポケモンを選ぶ`, purpose: 'snipe-target', amount,
            done: ([target]) => ctx.game.dealAttackDamage(ctx, target, amount)
        });
    });
}

// --- コイン ---
rule(/^コインを1回投げオモテなら、(.+)$/, m => {
    const step = inner(m[1]);
    if (!step) return null;
    return {
        phase: step.phase,
        run: ctx => { if (ctx.game.flipCoin()) step.run(ctx); },
        expected: step.expected && ((ctx, damage) => (damage + step.expected(ctx, damage)) / 2)
    };
});
rule(/^ウラが出るまでコインを投げ、オモテの数ぶん、自分の山札を引く$/, () => after(ctx => {
    const heads = flipUntilTails(ctx.game);
    if (heads) ctx.game.draw(ctx.player, heads);
}));
rule(/^ウラが出るまでコインを投げ、オモテの数ぶん、相手の手札からオモテを見ないで選び、トラッシュする$/, () => after(ctx => {
    ctx.game.discardRandomFromHand(ctx.opponent, flipUntilTails(ctx.game));
}));
rule(/^ウラが出るまでコインを投げ、オモテの数ぶん、相手のバトルポケモンについているエネルギーを選び、(トラッシュする|相手の山札にもどして切る)$/, m => after(ctx => {
    const heads = flipUntilTails(ctx.game);
    if (heads) takeFromDefender(ctx, heads, m[1] === 'トラッシュする' ? 'discard' : 'deck');
}));
rule(/^コインを(\d+)回投げ、オモテの数×(\d+)枚ぶん、相手の山札を上からトラッシュする$/, m => after(ctx => {
    const heads = flips(ctx.game, Number(m[1]));
    if (heads) ctx.game.millDeck(ctx.opponent, heads * Number(m[2]));
}));

function takeFromDefender(ctx, count, to, filter = () => true) {
    const { game, defender } = ctx;
    if (!canAffect(ctx, defender, 'energy')) return;
    const finish = selected => {
        const removed = selected.filter(inst => game.removeEnergy(defender, inst, to));
        if (to === 'deck' && removed.length) game.shuffleDeck(ctx.opponent);
    };
    if (count >= 2 && needsUnitChoice(game, defender, null)) {
        chooseEnergyUnits(game, defender, { type: null, count, chooser: ctx.player, title: '相手のエネルギーを選ぶ', purpose: 'discard-opponent-energy', done: finish });
        return;
    }
    const cards = defender.energies.filter(inst => filter(game.cardOf(inst)));
    const n = Math.min(count, cards.length);
    chooseCards(ctx, {
        cards, min: n, max: n, title: `相手のエネルギーを${n}個選ぶ`, purpose: 'discard-opponent-energy',
        done: finish
    });
}
rule(new RegExp(`^相手のバトルポケモンについている${T}エネルギーを(\\d+)個選び、トラッシュする$`), m => after(ctx => {
    // 版5からは、そのタイプになる特殊エネルギーも選べる
    if (ctx.game.followsCardReview) discardEnergies(ctx, ctx.defender, Number(m[2]), { type: TYPES[m[1]] });
    else takeFromDefender(ctx, Number(m[2]), 'discard', card => card.energyType === TYPES[m[1]]);
}));
rule(/^相手のバトルポケモンについているエネルギーを(\d+)個選び、相手の手札にもどす$/, m => after(ctx => takeFromDefender(ctx, Number(m[1]), 'hand')));

// --- 失敗・使える条件 ---
rule(/^相手のバトルポケモンにダメカンがのっていないなら、このワザは失敗$/, () => before(
    ctx => { if (!ctx.defender?.damage) ctx.failed = true; }, (ctx, damage) => (ctx.defender?.damage ? damage : 0)));
rule(/^この番、このポケモンがベンチからバトル場に出ていないなら、このワザは失敗$/, () => before(
    ctx => { if (ctx.attacker.movedToActiveTurn !== ctx.game.turn) ctx.failed = true; },
    (ctx, damage) => (ctx.attacker.movedToActiveTurn === ctx.game.turn ? damage : 0)));
rule(/^この番、このポケモンに進化していたなら、このワザは失敗$/, () => before(
    ctx => { if (ctx.attacker.evolvedFrom?.turn === ctx.game.turn) ctx.failed = true; },
    (ctx, damage) => (ctx.attacker.evolvedFrom?.turn === ctx.game.turn ? 0 : damage)));

const usable = canUse => ({ phase: 'flag', flag: 'canUse', value: canUse, run: () => {} });
rule(/^このワザは、前の自分の番に、このポケモンが「(.+)」を使っていなければ使えない$/, m => usable((game, player, pokemon) =>
    player.lastAttack?.turn === game.turn - 2 && player.lastAttack.pokemonId === pokemon.id && player.lastAttack.attack === m[1]));
rule(/^このワザは、自分のトラッシュにサポートが1枚もないときにしか使えない$/, () => usable((game, player) =>
    !player.discard.some(inst => isSupporter(game.cardOf(inst)))));

// このワザは、〜なら、少ないエネルギーで使える
function cheaper(condition, cost) {
    return { phase: 'flag', flag: 'costFor', value: (game, pokemon) => (condition(game, pokemon) ? cost : undefined), run: () => {} };
}
// 版5からは、名前の空白をのぞいて比べる（「ブーストエナジー 未来」）
const sameName = (game, a, b) => (game.followsCardReview ? a.replace(/\s/g, '') === b.replace(/\s/g, '') : a === b);
const costOf = (type, count) => Array(Number(count ?? 1)).fill(type ? TYPES[type] : 'colorless');
rule(new RegExp(`^このワザは、このポケモンにダメカンがのっているなら、${T}エネルギー1個で使える$`), m => cheaper((game, pk) => pk.damage > 0, costOf(m[1])));
rule(new RegExp(`^このワザは、自分の手札が1枚もないなら、${T}?エネルギー1個で使える$`), m => cheaper((game, pk) => game.ownerOf(pk)?.hand.length === 0, costOf(m[1])));
rule(new RegExp(`^この番、このポケモンがベンチからバトル場に出ていたなら、このワザは${T}エネルギー1個で使える$`), m =>
    cheaper((game, pk) => pk.movedToActiveTurn === game.turn, costOf(m[1])));
rule(/^このワザは、このポケモンに「(.+)」がついているなら、エネルギー(\d+)個で使える$/, m =>
    cheaper((game, pk) => game.toolsOf(pk).some(inst => sameName(game, game.cardName(inst), m[1])), costOf(null, m[2])));

// --- 回復・特殊状態 ---
rule(/^おたがいのバトルポケモンを、それぞれ(どく|やけど|マヒ|ねむり|こんらん)にする$/, m => after(ctx => {
    addConditions(ctx, ctx.defender, m[1]);
    ctx.game.addCondition(ctx.attacker, CONDITIONS[m[1]]);
}));
rule(/^このポケモンの特殊状態を、すべて回復する$/, () => after(ctx => ctx.game.clearSpecialConditions(ctx.attacker)));
rule(/^相手のバトルポケモンの特殊状態をすべて回復する$/, () => after(ctx => { if (canAffect(ctx, ctx.defender)) ctx.game.clearSpecialConditions(ctx.defender); }));
rule(/^このポケモンのHPを「(\d+)」回復し、特殊状態もすべて回復する$/, m => after(ctx => {
    ctx.game.heal(ctx.attacker, Number(m[1]));
    ctx.game.clearSpecialConditions(ctx.attacker);
}));
rule(/^このポケモンのHPを、すべて回復する$/, () => after(ctx => ctx.game.heal(ctx.attacker, ctx.attacker.damage)));
rule(/^自分のベンチポケモン(\d+)匹(?:を選び、|の)HPを(?:「(\d+)」|すべて)回復する$/, m => after(ctx => {
    const hurt = ctx.player.bench.filter(pk => pk.damage > 0);
    choosePokemon(ctx, {
        pokemon: hurt, count: Number(m[1]), title: 'HPを回復するポケモンを選ぶ', purpose: 'heal-target',
        done: list => list.forEach(pk => ctx.game.heal(pk, m[2] ? Number(m[2]) : pk.damage))
    });
}));

// --- ダメージ・ダメカン ---
rule(/^相手のベンチポケモン(\d+)匹に、ダメカンを(\d+)個のせる$/, m => after(ctx => choosePokemon(ctx, {
    pokemon: ctx.opponent.bench.filter(pk => canAffect(ctx, pk, 'counters')), count: Number(m[1]), title: 'ダメカンをのせるポケモンを選ぶ', purpose: 'snipe-target',
    done: list => list.forEach(pk => ctx.game.putDamage(pk, Number(m[2]) * 10))
})));
rule(/^ダメカンがのっている相手の(ベンチ)?ポケモン全員に、それぞれダメカンを(\d+)個のせる$/, m => after(ctx =>
    (m[1] ? ctx.opponent.bench : ctx.game.inPlay(ctx.opponent)).filter(pk => pk.damage > 0 && canAffect(ctx, pk, 'counters'))
        .forEach(pk => ctx.game.putDamage(pk, Number(m[2]) * 10))));
rule(/^ダメカンがのっている相手のポケモン(\d+)匹に、それぞれ(\d+)ダメージ$/, m => after(ctx => choosePokemon(ctx, {
    pokemon: ctx.game.inPlay(ctx.opponent).filter(pk => pk.damage > 0), count: Number(m[1]), amount: Number(m[2]),
    title: `${m[2]}ダメージを与えるポケモンを選ぶ`, purpose: 'snipe-target',
    done: list => list.forEach(pk => ctx.game.dealAttackDamage(ctx, pk, Number(m[2])))
})));
rule(/^「ポケモンのどうぐ」がついている相手のポケモン全員に、それぞれ(\d+)ダメージ$/, m => after(ctx =>
    ctx.game.inPlay(ctx.opponent).filter(pk => pk.tool).forEach(pk => ctx.game.dealAttackDamage(ctx, pk, Number(m[1])))));
rule(/^自分のポケモン全員にも、それぞれ(\d+)ダメージ$/, m => after(ctx =>
    ctx.game.inPlay(ctx.player).forEach(pk => ctx.game.putOwnAttackDamage(pk, Number(m[1])))));
rule(/^自分のベンチポケモンを1匹選び、選んだポケモンにのっているダメカンをすべて、相手のバトルポケモンにのせ替える$/, () => after(ctx => {
    if (!canAffect(ctx, ctx.defender, 'moveCounters')) return;
    choosePokemon(ctx, {
        pokemon: ctx.player.bench.filter(pk => pk.damage > 0), title: 'ダメカンをのせ替える元のポケモンを選ぶ', purpose: 'heal-target',
        done: ([source]) => ctx.game.moveCounters(source, ctx.defender, source.damage)
    });
}));
rule(/^自分のベンチポケモンを1匹選び、選んだポケモンにのっているダメカンと同じ数のダメカンを、相手のバトルポケモンにのせる$/, () => after(ctx => {
    if (!canAffect(ctx, ctx.defender, 'counters')) return;
    choosePokemon(ctx, {
        pokemon: ctx.player.bench.filter(pk => pk.damage > 0), title: 'ダメカンの数を見るポケモンを選ぶ', purpose: 'snipe-target',
        done: ([source]) => ctx.game.putDamage(ctx.defender, source.damage)
    });
}));

// --- きぜつさせる ---
rule(/^相手のバトルポケモンの残りHPが「(\d+)」以下なら、そのポケモンをきぜつさせる$/, m => after(ctx => {
    if (ctx.defender && hpLeft(ctx, ctx.defender) <= Number(m[1])) knockOut(ctx, ctx.defender);
}));
rule(/^相手のバトルポケモンにダメカンが(\d+)個以上のっているなら、そのポケモンをきぜつさせる$/, m => after(ctx => {
    if (ctx.defender && counters(ctx.defender) >= Number(m[1])) knockOut(ctx, ctx.defender);
}));
rule(/^相手のバトルポケモンがねむりなら、そのポケモンをきぜつさせる$/, () => after(ctx => {
    if (ctx.defender && ctx.game.hasCondition(ctx.defender, 'asleep')) knockOut(ctx, ctx.defender);
}));
rule(/^相手のバトルポケモンに特殊エネルギーがついているなら、そのポケモンをきぜつさせる$/, () => after(ctx => {
    if (ctx.defender?.energies.some(inst => !ctx.game.cardOf(inst).basic)) knockOut(ctx, ctx.defender);
}));
rule(new RegExp(`^相手のバトルポケモンが${T}ポケモンなら、そのポケモンをマヒにする$`), m => after(ctx => {
    if (ctx.defender && ctx.game.typesOf(ctx.defender).includes(TYPES[m[1]])) addConditions(ctx, ctx.defender, 'マヒ');
}));
rule(/^後攻プレイヤーの最初の番なら、相手のバトルポケモンを(どく|やけど|マヒ|ねむり|こんらん)にする$/, m => after(ctx => {
    if (ctx.game.turn === 2) addConditions(ctx, ctx.defender, m[1]);
}));
rule(/^相手の場の「かがやくポケモン」を1匹選び、きぜつさせる$/, () => after(ctx => choosePokemon(ctx, {
    pokemon: ctx.game.inPlay(ctx.opponent).filter(pk => top(ctx, pk).rule === 'radiant' && canAffect(ctx, pk, 'counters')),
    title: 'きぜつさせるポケモンを選ぶ', purpose: 'snipe-target', done: ([target]) => knockOut(ctx, target)
})));

// --- 入れ替え・場から ---
rule(/^相手は相手自身のベンチポケモンを1匹選び、バトルポケモンと入れ替える$/, () => inner('相手のバトルポケモンをベンチポケモンと入れ替える'));
rule(/^相手は相手自身のバトルポケモンをベンチポケモンと入れ替える$/, () => inner('相手のバトルポケモンをベンチポケモンと入れ替える'));
rule(/^のぞむなら、相手のバトルポケモンをベンチポケモンと入れ替える$/, () => after(ctx => {
    if (!ctx.opponent.bench.length) return;
    const swap = inner('相手のバトルポケモンをベンチポケモンと入れ替える');
    ctx.game.promptConfirm({
        player: ctx.player, title: '相手のバトルポケモンを入れ替えますか？', purpose: 'attack-optional',
        cpuAnswer: () => Boolean(ctx.defender) && ctx.defender.energies.length > 0,
        callback: yes => { if (yes) swap.run(ctx); }
    });
}));
rule(/^新しく出てきたポケモンを(どく|やけど|マヒ|ねむり|こんらん)にする$/, m => after(ctx => {
    if (ctx.switchedIn) addConditions(ctx, ctx.opponent.active, m[1]);
}));
rule(/^場に出ている相手のスタジアムをトラッシュする$/, () => after(ctx => {
    if (!ctx.game.stadium || ctx.game.stadium.owner === ctx.player.id) return;
    ctx.game.discardStadium();
    ctx.discardedStadium = true;
}));
rule(/^トラッシュした場合、相手のバトルポケモンについているエネルギーを(\d+)個選び、トラッシュする$/, m => after(ctx => {
    if (ctx.discardedStadium) takeFromDefender(ctx, Number(m[1]), 'discard');
}));

// --- 次の番 ---
rule(/^次の相手の番、このポケモンは特性を持つポケモンからワザのダメージを受けない$/, () => after(ctx =>
    ctx.game.addEffect(ctx.attacker, 'preventDamageFromAbility', ctx.game.turn + 1)));
rule(/^次の相手の番、このワザを受けた「ポケモンV」は、ワザが使えない$/, () => after(ctx => {
    const rules = ctx.game.followsCardReview ? ['v', 'vmax', 'vstar', 'vunion'] : ['v', 'vmax', 'vstar'];
    if (canAffect(ctx, ctx.defender) && rules.includes(top(ctx, ctx.defender).rule)) ctx.game.addEffect(ctx.defender, 'cannotAttack', ctx.game.turn + 1);
}));

// --- 手札・山札 ---
rule(/^相手の手札の枚数ぶん、自分の山札を引く$/, () => after(ctx => ctx.game.draw(ctx.player, ctx.opponent.hand.length)));
rule(/^自分の手札が、相手の手札と同じ枚数になるように、山札を引く$/, () => after(ctx => {
    const n = ctx.opponent.hand.length - ctx.player.hand.length;
    if (n > 0) ctx.game.draw(ctx.player, n);
}));
rule(/^後攻プレイヤーの最初の番なら、さらに(\d+)枚引く$/, m => after(ctx => { if (ctx.game.turn === 2) ctx.game.draw(ctx.player, Number(m[1])); }));
rule(/^おたがいのプレイヤーは、それぞれ山札を(\d+)枚引く$/, m => after(ctx => {
    ctx.game.draw(ctx.player, Number(m[1]));
    ctx.game.draw(ctx.opponent, Number(m[1]));
}));
rule(/^おたがいのベンチポケモンの数ぶん、山札を引く$/, () => after(ctx => ctx.game.draw(ctx.player, ctx.player.bench.length + ctx.opponent.bench.length)));
rule(/^相手は相手自身の手札をすべて山札にもどして切る$/, () => after(ctx => ctx.game.shuffleHandIntoDeck(ctx.opponent)));
rule(/^相手は山札を(\d+)枚引く$/, m => after(ctx => ctx.game.draw(ctx.opponent, Number(m[1]))));
rule(/^相手の手札からオモテを見ないで(\d+)枚選び、そのカードのオモテを見て(?:から)?、相手の山札にもどして切る$/, m => after(ctx => {
    const { game, opponent } = ctx;
    const taken = [];
    for (let i = 0; i < Number(m[1]) && opponent.hand.length > 0; i++) {
        const inst = opponent.hand[Math.floor(game.random() * opponent.hand.length)];
        game.moveCard(opponent.hand, opponent.deck, inst);
        taken.push(game.cardName(inst));
    }
    if (!taken.length) return;
    game.log(`${opponent.name}の手札の${taken.join('と')}を山札にもどした`);
    game.shuffleDeck(opponent);
}));
rule(/^相手の手札を見て、その中から(サポート|カード)を1枚選び、相手の山札の下にもどす$/, m => after(ctx => {
    const { game, player, opponent } = ctx;
    game.revealHand(opponent, player);
    chooseCards(ctx, {
        cards: m[1] === 'サポート' ? cardsOf(ctx, opponent.hand, isSupporter) : [...opponent.hand], min: 1, max: 1,
        title: '相手の山札の下にもどすカードを選ぶ', purpose: 'discard-opponent-hand',
        done: selected => selected.forEach(inst => game.moveCard(opponent.hand, opponent.deck, inst))
    });
}));
rule(/^相手の手札を見て、その中にあるサポートの枚数×(\d+)ダメージ$/, m => before(ctx => {
    ctx.game.revealHand(ctx.opponent, ctx.player);
    ctx.damage = cardsOf(ctx, ctx.opponent.hand, isSupporter).length * Number(m[1]);
}, ctx => ctx.opponent.hand.length * Number(m[1]) / 5));
rule(/^相手の手札を見て、その中にエネルギーがあるなら、(\d+)ダメージ追加$/, m => before(ctx => {
    ctx.game.revealHand(ctx.opponent, ctx.player);
    if (cardsOf(ctx, ctx.opponent.hand, card => card.kind === 'energy').length) ctx.damage += Number(m[1]);
}, (ctx, damage) => damage + (ctx.opponent.hand.length ? Number(m[1]) / 2 : 0)));

// --- エネルギー ---
// 「基本エネルギー」「[W]エネルギー」「基本[W]エネルギー」
function energyFilter(word) {
    const m = word.match(new RegExp(`^「?(?:基本)?${T}?エネルギー」?$`));
    if (!m) return null;
    // 版5からは、タイプも「基本」も書いていない「エネルギー」は、特殊エネルギーもふくむ
    const any = !m[1] && !word.includes('基本');
    return game => card => (any && game.followsCardReview ? card.kind === 'energy' : isBasicEnergy(card, m[1] ? TYPES[m[1]] : null));
}

// つける先
function attachTargets(word) {
    const table = {
        このポケモン: ctx => [ctx.attacker],
        自分のポケモン: ctx => ctx.game.inPlay(ctx.player),
        ベンチポケモン: ctx => ctx.player.bench
    };
    return table[word] ?? null;
}

// cards を1匹につける（spread なら、1枚ずつ好きなポケモンへ）
function attachTo(ctx, cards, targets, spread, fromHand = false) {
    const { game, player } = ctx;
    const list = () => targets(ctx).filter(pk => game.inPlay(player).includes(pk));
    if (!cards.length || !list().length) return;
    const ids = new Set(list().map(pk => pk.id));
    if (spread) {
        game.attachAnyWay(player, cards, pk => ids.has(pk.id), 'attach-energy-target', { fromHand });
        return;
    }
    const put = target => cards.forEach(inst => {
        game.attachFromOutside(target, inst);
        if (fromHand) game.afterAttachFromHand(player, target, inst);
    });
    if (list().length === 1) {
        put(list()[0]);
        return;
    }
    game.promptPokemon({
        player, pokemon: list(), min: 1, max: 1, title: 'エネルギーをつけるポケモンを選ぶ', purpose: 'attach-energy-target', energy: cards[0],
        callback: ([target]) => put(target)
    });
}

rule(/^(のぞむなら、)?自分の(手札|トラッシュ)から(.+?)を(\d+)枚(まで)?選び、(このポケモン|自分のポケモン|ベンチポケモン)(1匹)?に(好きなように)?つける$/, m => {
    const filter = energyFilter(m[3]);
    const targets = attachTargets(m[6]);
    if (!filter || !targets) return null;
    const fromHand = m[2] === '手札';
    return after(ctx => {
        const { game, player } = ctx;
        if (!targets(ctx).length) return;
        const zone = fromHand ? player.hand : player.discard;
        const max = Number(m[4]);
        // 版8から：トラッシュから「まで」選ぶなら、1枚以上（手札からは、0枚でもよい）
        chooseCards(ctx, {
            cards: cardsOf(ctx, zone, filter(ctx.game)),
            min: m[1] ? 0 : m[5] ? (!fromHand && game.followsCardPickup ? 1 : 0) : max, max, title: 'つけるエネルギーを選ぶ', purpose: 'attach-energy', hints: { energyTargets: targets(ctx) },
            done: selected => {
                selected.forEach(inst => game.removeCard(zone, inst));
                // 版5からは、つけたときに「手札からつけた」効果を働かせる（選んでつける場合は、選んだ後になるため）
                const later = game.followsCardReview;
                attachTo(ctx, selected, targets, Boolean(m[8]), fromHand && later);
                if (fromHand && !later) selected.forEach(inst => {
                    const host = game.inPlay(player).find(pk => pk.energies.includes(inst));
                    if (host) game.afterAttachFromHand(player, host, inst);
                });
            }
        });
    });
});
rule(/^自分の山札から(.+?)を(\d+)枚(まで)?選び、自分の(たねポケモン)?(?:ポケモン)?1匹につける$/, m => {
    const filter = energyFilter(m[1]);
    if (!filter) return null;
    const targets = ctx => ctx.game.inPlay(ctx.player).filter(pk => !m[4] || top(ctx, pk).stage === 0);
    return after(ctx => {
        if (!targets(ctx).length) return;
        ctx.game.searchDeck({
            player: ctx.player, filter: filter(ctx.game), max: Number(m[2]), title: 'つけるエネルギーを選ぶ', purpose: 'search-energy', energyTargets: targets(ctx), energyOne: true,
            onSelected: found => attachTo(ctx, found, targets, false)
        });
    });
});
rule(/^自分のベンチポケモンを(\d+)匹まで選び、山札から(.+?)を1枚ずつつける$/, m => {
    const filter = energyFilter(m[2]);
    if (!filter) return null;
    return after(ctx => {
        const max = Math.min(Number(m[1]), ctx.player.bench.length);
        if (!max) return;
        const bench = [...ctx.player.bench];
        ctx.game.searchDeck({
            player: ctx.player, filter: filter(ctx.game), max, title: 'つけるエネルギーを選ぶ', purpose: 'search-energy', energyTargets: bench, energyEach: true,
            onSelected: found => {
                const used = new Set();
                ctx.game.runNext(...found.map(inst => () => choosePokemon(ctx, {
                    pokemon: bench.filter(pk => !used.has(pk.id)), title: 'エネルギーをつけるベンチポケモンを選ぶ', purpose: 'attach-energy-target',
                    done: ([target]) => {
                        used.add(target.id);
                        ctx.game.attachFromOutside(target, inst);
                    }
                })));
            }
        });
    });
});
rule(new RegExp(`^このポケモンについている${T}?エネルギーを(\\d+)個選び、トラッシュする$`), m => after(ctx =>
    dropEnergies(ctx, Number(m[2]), m[1] ? TYPES[m[1]] : null, 'discard')));
rule(/^このポケモンについているエネルギーを、すべて手札にもどす$/, () => after(ctx =>
    [...ctx.attacker.energies].forEach(inst => ctx.game.removeEnergy(ctx.attacker, inst, 'hand'))));
rule(new RegExp(`^このポケモンについている${T}?エネルギーを(\\d+)個(?:まで)?(トラッシュし|手札にもどし)、相手の(ベンチ)?ポケモン1匹に、(\\d+)ダメージ$`), m => after(ctx => {
    const amount = Number(m[5]);
    dropEnergies(ctx, Number(m[2]), m[1] ? TYPES[m[1]] : null, m[3] === 'トラッシュし' ? 'discard' : 'hand', () => choosePokemon(ctx, {
        pokemon: m[4] ? ctx.opponent.bench : ctx.game.inPlay(ctx.opponent), amount, title: `${amount}ダメージを与えるポケモンを選ぶ`, purpose: 'snipe-target',
        done: ([target]) => ctx.game.dealAttackDamage(ctx, target, amount)
    }));
}));
rule(/^このポケモンについているエネルギーをすべて、ベンチポケモン(1匹に|に好きなように)つけ替える$/, m => after(ctx => {
    const { game, player, attacker } = ctx;
    if (!player.bench.length || !attacker.energies.length || !game.inPlay(player).includes(attacker)) return;
    const move = target => [...attacker.energies].forEach(inst => game.moveEnergy(attacker, target, inst));
    if (m[1] === '1匹に' || player.bench.length === 1) {
        choosePokemon(ctx, { pokemon: player.bench, title: 'エネルギーをつけ替える先を選ぶ', purpose: 'attach-energy-target', done: ([target]) => move(target) });
        return;
    }
    game.runNext(...attacker.energies.map(inst => () => choosePokemon(ctx, {
        pokemon: player.bench, title: `${game.cardName(inst)}のつけ替え先を選ぶ`, purpose: 'attach-energy-target',
        done: ([target]) => game.moveEnergy(attacker, target, inst)
    })));
}));
rule(/^このポケモンについている基本エネルギーを1個選び、ベンチポケモンにつけ替える$/, () => after(ctx => {
    const { game, player, attacker } = ctx;
    if (!player.bench.length) return;
    chooseCards(ctx, {
        cards: cardsOf(ctx, attacker.energies, card => isBasicEnergy(card)), min: 1, max: 1, title: 'つけ替えるエネルギーを選ぶ', purpose: 'move-energy',
        done: ([inst]) => choosePokemon(ctx, {
            pokemon: player.bench, title: 'つけ替える先を選ぶ', purpose: 'attach-energy-target', done: ([target]) => game.moveEnergy(attacker, target, inst)
        })
    });
}));
rule(new RegExp(`^自分のトラッシュから${T}エネルギーを(\\d+)枚まで選び、相手に見せて、山札にもどして切る$`), m => after(ctx => {
    const { game, player } = ctx;
    chooseCards(ctx, {
        cards: cardsOf(ctx, player.discard, card => isBasicEnergy(card, TYPES[m[1]])), min: game.followsCardPickup ? 1 : 0, max: Number(m[2]), title: '山札にもどすエネルギーを選ぶ', purpose: 'recover',
        done: selected => {
            if (selected.length) game.log(`山札にもどしたカード：${selected.map(inst => game.cardName(inst)).join('・')}`);
            selected.forEach(inst => game.moveCard(player.discard, player.deck, inst));
            game.shuffleDeck(player);
        }
    });
}));
rule(/^自分のトラッシュからエネルギーを(\d+)枚まで選び、相手に見せて、山札にもどして切る$/, m => after(ctx => {
    const { game, player } = ctx;
    chooseCards(ctx, {
        cards: cardsOf(ctx, player.discard, card => card.kind === 'energy'), min: game.followsCardPickup ? 1 : 0, max: Number(m[1]), title: '山札にもどすエネルギーを選ぶ', purpose: 'recover',
        done: selected => {
            if (selected.length) game.log(`山札にもどしたカード：${selected.map(inst => game.cardName(inst)).join('・')}`);
            selected.forEach(inst => game.moveCard(player.discard, player.deck, inst));
            game.shuffleDeck(player);
        }
    });
}));

// --- 手札・場のカードをトラッシュして、その数ぶんのダメージ ---
rule(/^自分の手札から(「ポケモンのどうぐ」|「?基本(?:\[[GRWLPFDMN]\]|草|炎|水|雷|超|闘|悪|鋼)?エネルギー」?|名前に「ボール」とつくグッズ)を(好きなだけ|(\d+)枚まで)トラッシュし、その枚数×(\d+)ダメージ(追加)?$/, m => {
    const filter = m[1] === '「ポケモンのどうぐ」' ? isTool
        : m[1].startsWith('名前に') ? card => card.kind === 'trainer' && card.trainerType === 'item' && card.name.includes('ボール')
            : energyFilter(m[1])?.(null); // 「基本」と書いたものだけなので、版で変わらない
    if (!filter) return null;
    const per = Number(m[4]);
    const limit = m[3] ? Number(m[3]) : Infinity;
    const count = ctx => Math.min(limit, cardsOf(ctx, ctx.player.hand, filter).length);
    return before(ctx => {
        const base = m[5] ? ctx.damage : 0;
        ctx.damage = base;
        chooseCards(ctx, {
            cards: cardsOf(ctx, ctx.player.hand, filter), min: 0, max: limit, title: 'トラッシュするカードを選ぶ', purpose: 'discard-for-damage',
            cpu: (game, prompt) => enoughToKnockOut(ctx, base, per, prompt.max),
            done: selected => {
                selected.forEach(inst => ctx.game.moveCard(ctx.player.hand, ctx.player.discard, inst));
                ctx.damage = base + selected.length * per;
            }
        });
    }, (ctx, damage) => (m[5] ? damage : 0) + count(ctx) * per);
});
rule(new RegExp(`^(?:のぞむなら、)?自分の場のポケモンについている${T}?エネルギーを(好きなだけ|\\d+枚まで)(トラッシュし|山札にもどし)、その枚数×(\\d+)ダメージ$`), m => {
    const type = m[1] ? TYPES[m[1]] : null;
    const limit = m[2] === '好きなだけ' ? Infinity : parseInt(m[2], 10);
    const per = Number(m[4]);
    const ofType = (game, pk) => (game.followsCardReview ? game.energiesOfType(pk, type) : pk.energies.filter(inst => game.cardOf(inst).energyType === type));
    const pairs = ctx => ctx.game.inPlay(ctx.player).flatMap(pk => (type ? ofType(ctx.game, pk) : pk.energies).map(inst => ({ pk, inst })));
    return before(ctx => {
        ctx.damage = 0;
        const list = pairs(ctx);
        chooseCards(ctx, {
            cards: list.map(item => item.inst), min: 0, max: limit, title: 'エネルギーを選ぶ', purpose: 'discard-for-damage',
            cpu: (game, prompt) => enoughToKnockOut(ctx, 0, per, prompt.max),
            done: selected => {
                const to = m[3] === 'トラッシュし' ? 'discard' : 'deck';
                const removed = selected.filter(inst => ctx.game.removeEnergy(list.find(item => item.inst === inst).pk, inst, to));
                ctx.damage = removed.length * per;
                if (to === 'deck' && removed.length) ctx.game.shuffleDeck(ctx.player);
            }
        });
    }, ctx => Math.min(limit, pairs(ctx).length) * per);
});
rule(/^山札を切る$/, () => after(() => {}));
rule(/^自分の山札を上から(\d+)枚トラッシュし、その中にある(.+?)エネルギーの枚数×(\d+)ダメージ$/, m => {
    const type = TYPES[m[2]];
    if (!type) return null;
    return before(ctx => {
        const cards = ctx.player.deck.slice(0, Number(m[1]));
        ctx.game.millDeck(ctx.player, Number(m[1]));
        ctx.damage = cardsOf(ctx, cards, card => isBasicEnergy(card, type)).length * Number(m[3]);
    }, () => Number(m[1]) * Number(m[3]) / 5);
});

// --- ベンチに出す ---
const benchable = (ctx, card) => ctx.game.canBePutOnBench(card);
rule(/^自分の山札から1進化ポケモンを(\d+)枚まで選び、ベンチに出す$/, m => after(ctx =>
    ctx.game.benchFromDeck(ctx.player, card => benchable(ctx, card) && card.stage === 1, Number(m[1]), 'bench-basic')));
rule(new RegExp(`^コインを(\\d+)回投げ、オモテの数ぶんまで、自分の山札から${T}ポケモンを選び、ベンチに出す$`), m => after(ctx => {
    const heads = flips(ctx.game, Number(m[1]));
    if (heads) ctx.game.benchFromDeck(ctx.player, card => benchable(ctx, card) && card.type === TYPES[m[2]], heads, 'bench-basic');
}));
rule(/^このポケモンについているエネルギーの数ぶんまで、自分の山札から2進化ポケモン(?:\(|（)「(.+)」をのぞく(?:\)|）)を選び、ベンチに出す$/, m => after(ctx => {
    const n = ctx.game.energyTotal(ctx.attacker);
    if (n) ctx.game.benchFromDeck(ctx.player, card => benchable(ctx, card) && card.stage === 2 && card.name !== m[1], n, 'bench-basic');
}));
rule(new RegExp(`^自分の山札から(?:${T}タイプの|「(れんげき|いちげき)」の)たねポケモンを(\\d+)枚(?:まで)?選び、ベンチに出す$`), m => after(ctx => {
    const wanted = card => (m[1] ? card.type === TYPES[m[1]] : card.strike === (m[2] === 'いちげき' ? 'single' : 'rapid'));
    ctx.game.benchFromDeck(ctx.player, card => isPokemon(card) && card.stage === 0 && wanted(card), Number(m[3]), 'bench-basic');
}));
rule(/^自分のトラッシュからポケモンを1枚選び、ベンチに出す$/, () => after(ctx => {
    const { game, player } = ctx;
    if (player.bench.length >= game.benchLimit(player)) return;
    chooseCards(ctx, {
        cards: cardsOf(ctx, player.discard, card => benchable(ctx, card)), min: 1, max: 1, title: 'ベンチに出すポケモンを選ぶ', purpose: 'bench-basic',
        done: ([inst]) => {
            game.removeCard(player.discard, inst);
            const pokemon = game.createPokemon(inst);
            player.bench.push(pokemon);
            game.log(`${player.name}は${game.cardName(inst)}をベンチに出した`);
            game.announceBenched(player, pokemon);
        }
    });
}));

// --- 文全体で読み替えるもの ---
const whole = [];
const wholeText = (re, make) => whole.push([re, make]);

wholeText(/^相手のバトルポケモンが特殊状態なら、(\d+)ダメージ追加。相手のバトルポケモンの特殊状態をすべて回復する$/, m => ({
    before: ctx => { if (ctx.defender && ctx.game.hasAnyCondition(ctx.defender)) ctx.damage += Number(m[1]); },
    after: ctx => { if (canAffect(ctx, ctx.defender)) ctx.game.clearSpecialConditions(ctx.defender); },
    expected: ctx => ctx.damage + (ctx.defender && ctx.game.hasAnyCondition(ctx.defender) ? Number(m[1]) : 0)
}));
wholeText(/^コインを(\d+)回投げ、オモテの数×(\d+)ダメージ。オモテが(\d+)回以上なら、相手のバトルポケモンを(どく|やけど|マヒ|ねむり|こんらん)にする$/, m => ({
    before: ctx => {
        ctx.heads = flips(ctx.game, Number(m[1]));
        ctx.damage = ctx.heads * Number(m[2]);
    },
    after: ctx => { if (ctx.heads >= Number(m[3])) addConditions(ctx, ctx.defender, m[4]); },
    expected: () => Number(m[1]) * Number(m[2]) / 2
}));
wholeText(/^コインを3回投げる。オモテが1回なら、(\d+)ダメージ追加。オモテが2回なら、(\d+)ダメージ追加。すべてオモテなら、(\d+)ダメージ追加$/, m => ({
    before: ctx => { ctx.damage += [0, Number(m[1]), Number(m[2]), Number(m[3])][flips(ctx.game, 3)]; },
    expected: ctx => ctx.damage + (3 * Number(m[1]) + 3 * Number(m[2]) + Number(m[3])) / 8
}));
wholeText(/^ウラが出るまでコインを投げ、オモテの数×(\d+)ダメージ。最初のコインがウラなら、相手のバトルポケモンを(どく|やけど|マヒ|ねむり|こんらん)にする$/, m => ({
    before: ctx => {
        ctx.heads = flipUntilTails(ctx.game);
        ctx.damage = ctx.heads * Number(m[1]);
    },
    after: ctx => { if (ctx.heads === 0) addConditions(ctx, ctx.defender, m[2]); },
    expected: () => Number(m[1])
}));
wholeText(/^コインを1回投げオモテなら、(\d+)ダメージ追加。ウラなら、このポケモンにも(\d+)ダメージ$/, m => ({
    before: ctx => {
        ctx.heads = ctx.game.flipCoin();
        if (ctx.heads) ctx.damage += Number(m[1]);
    },
    after: ctx => { if (!ctx.heads) ctx.game.putDamage(ctx.attacker, Number(m[2])); },
    expected: ctx => ctx.damage + Number(m[1]) / 2
}));
wholeText(/^コインを1回投げウラなら、このワザは失敗。オモテなら、次の相手の番、このポケモンはワザのダメージや効果を受けない$/, () => ({
    before: ctx => { if (!ctx.game.flipCoin()) ctx.failed = true; },
    after: ctx => ctx.game.addEffect(ctx.attacker, 'preventAll', ctx.game.turn + 1),
    expected: ctx => ctx.damage / 2
}));
wholeText(/^自分の手札を1枚トラッシュする。トラッシュできないなら、このワザは失敗$/, () => ({
    before: ctx => {
        if (!ctx.player.hand.length) {
            ctx.failed = true;
            return;
        }
        chooseCards(ctx, {
            cards: [...ctx.player.hand], min: 1, max: 1, title: 'トラッシュする手札を選ぶ', purpose: 'discard-hand',
            cpu: () => [0],
            done: ([inst]) => ctx.game.moveCard(ctx.player.hand, ctx.player.discard, inst)
        });
    },
    expected: ctx => (ctx.player.hand.length ? ctx.damage : 0)
}));
wholeText(/^のぞむなら、このポケモンについているエネルギーを(\d+)個選び、トラッシュする。(?:その場合、)?(\d+)ダメージ追加$/, m => optionalDiscard(Number(m[1]), Number(m[2])));
wholeText(/^のぞむなら、このポケモンについているエネルギーを、すべてトラッシュする。(\d+)ダメージ追加$/, m => optionalDiscard(Infinity, Number(m[1])));

// 追加したときだけ、ダメージの後に特殊状態にする
wholeText(/^(.+)なら、(\d+)ダメージ追加し、相手のバトルポケモンを((?:どく|やけど|マヒ|ねむり|こんらん)(?:と(?:どく|やけど|マヒ|ねむり|こんらん))*)にする$/, m => {
    const condition = conditionOf(m[1]);
    if (!condition) return null;
    const extra = Number(m[2]);
    return {
        before: ctx => {
            ctx.boosted = condition(ctx);
            if (ctx.boosted) ctx.damage += extra;
        },
        after: ctx => { if (ctx.boosted) addConditions(ctx, ctx.defender, m[3]); },
        expected: ctx => ctx.damage + (condition(ctx) ? extra : 0)
    };
});

// 追加しないと倒せず、追加すれば倒せるときだけ、CPU は使う
function optionalDiscard(count, extra) {
    return {
        before: ctx => {
            if (!ctx.attacker.energies.length || (Number.isFinite(count) && ctx.game.energyTotal(ctx.attacker) < count)) return;
            ctx.game.promptConfirm({
                player: ctx.player, title: 'エネルギーをトラッシュして、ダメージを追加しますか？', purpose: 'attack-optional',
                cpuAnswer: () => Boolean(ctx.defender) && hpLeft(ctx, ctx.defender) > ctx.damage && hpLeft(ctx, ctx.defender) <= ctx.damage + extra,
                callback: yes => {
                    if (!yes) return;
                    ctx.damage += extra;
                    dropEnergies(ctx, Math.min(count, ctx.game.energyTotal(ctx.attacker)), null, 'discard');
                }
            });
        },
        expected: ctx => ctx.damage
    };
}

export function extraWholeText(text) {
    const joined = sentencesOf(text).join('。');
    for (const [re, make] of whole) {
        const m = joined.match(re);
        const effect = m && make(m);
        if (effect) return effect;
    }
    return null;
}
