/**
 * ワザの効果の文を、決まった形に読み替えて動かす
 *
 * 文を「。」で区切り、1文ずつ RULES の形に当てはめる。すべての文が当てはまれば、そのワザは動く
 * 1文は「手順」{ phase, run(ctx), expected(ctx, damage) } になる
 *   phase：'before'（ダメージの前。ダメージの増減・失敗の判定）か 'after'（ダメージの後）
 *   expected：CPU の見積もり（乱数を使わない。コインはオモテ・ウラの平均で見る）
 * ctx はワザの ctx（game・player・opponent・attacker・defender・attack・damage・failed）に、
 *   ignoreWeakness・ignoreResistance・ignoreEffects（ダメージの計算の指定）と dealt（相手のバトルポケモンに与えたダメージ）が加わる
 */

import { normalizeText } from './text.js';

const TYPE_WORDS = {
    草: 'grass', 炎: 'fire', 水: 'water', 雷: 'lightning', 超: 'psychic', 闘: 'fighting', 悪: 'darkness', 鋼: 'metal', ドラゴン: 'dragon', 無色: 'colorless',
    '[G]': 'grass', '[R]': 'fire', '[W]': 'water', '[L]': 'lightning', '[P]': 'psychic', '[F]': 'fighting', '[D]': 'darkness', '[M]': 'metal', '[C]': 'colorless', '[N]': 'dragon'
};
const TYPE_PATTERN = '(草|炎|水|雷|超|闘|悪|鋼|ドラゴン|無色|\\[[GRWLPFDMCN]\\])';
const CONDITIONS = { どく: 'poisoned', やけど: 'burned', マヒ: 'paralyzed', ねむり: 'asleep', こんらん: 'confused' };

// 文の注意書き（効果は変わらないもの）
const REMINDERS = [/\[ベンチは弱点・抵抗力を計算しない。\]/g, /\[バトル場に出すポケモンは相手が選ぶ。\]/g, /\[対戦中、自分はVSTARパワーを1回しか使えない。\]/g];

const before = (run, expected) => ({ phase: 'before', run, expected });
const after = run => ({ phase: 'after', run });
const noop = () => ({ phase: 'after', run: () => {} });

// ===== 効果の道具 =====

const isEx = card => card.rule === 'ex' || card.rule === 'mega';
// 「ポケモンV」はV・VMAX・VSTAR（V-UNION もふくむが、データにはない）。「ポケモンex・V」は、ex と V の両方
const isV = card => ['v', 'vmax', 'vstar', 'vunion'].includes(card.rule);
const isExV = card => isEx(card) || isV(card);
const V_FILTERS = { ポケモンV: isV, ポケモンVMAX: card => card.rule === 'vmax', ポケモンVSTAR: card => card.rule === 'vstar' };
const counters = pokemon => Math.floor(pokemon.damage / 10);
const energyCount = (game, pokemon, type) => (type ? game.countEnergyOfType(pokemon, type) : game.energyTotal(pokemon));

// 相手のポケモンに、ワザの効果を与えられるか（「ワザの効果を受けない」と、相手の効果を受けない特性・スタジアムなど）
//   kind は game.canAffect の effectKind（'counters' 'condition' 'switch' 'energy' 'tool' 'devolve' 'moveCounters' 'other' など）
//   自分のポケモンなら、いつも true
const canAffect = (ctx, pokemon, kind = 'effect') => Boolean(pokemon) && ctx.game.canAffectByAttack(ctx, pokemon) && ctx.game.canAffect(pokemon, kind);

// 相手のバトルポケモンとベンチポケモンを入れ替えられるか（入れ替わる2匹のどちらも、効果を受けるか）
const switchTargets = (ctx, player) => (!player.active || canAffect(ctx, player.active, 'switch') ? player.bench.filter(pk => canAffect(ctx, pk, 'switch')) : []);

// type のエネルギーを count 個ぶんになるまで1つずつ選ぶ（2個ぶん以上になる特殊エネルギーは、1つでその数ぶん）
//   type が null ならタイプを問わない。pokemon に配列を渡すと、そのポケモン全員のエネルギーから選ぶ
export function chooseEnergyUnits(game, pokemon, { type, count, chooser, title, purpose, done }) {
    const list = [pokemon].flat();
    const holder = inst => list.find(pk => pk.energies.includes(inst)) ?? list[0];
    const units = inst => (type ? game.energyUnitsOfType(holder(inst), [type], [inst]) : game.energyUnits(holder(inst), [inst]).length);
    const chosen = [];
    // CPU：自分のエネルギーは、1個ぶんのものが足りるならそれを出す。足りないときと相手のエネルギーは、多いものから
    const pick = (cards, rest) => {
        const single = cards.findIndex(inst => units(inst) === 1);
        if (game.ownerOf(list[0]) === chooser && single >= 0 && cards.filter(inst => units(inst) === 1).length >= rest) return single;
        return cards.reduce((best, inst, index) => (units(inst) > units(cards[best]) ? index : best), 0);
    };
    const step = () => {
        const rest = count - chosen.reduce((sum, inst) => sum + units(inst), 0);
        const cards = list.flatMap(pk => (type ? game.energiesOfType(pk, type) : pk.energies)).filter(inst => !chosen.includes(inst));
        if (rest <= 0 || cards.length === 0) {
            done(chosen);
            return;
        }
        // タイプの指定がなく、残り全部を出しても足りないか、ちょうどなら、選ばせない
        if (!type && cards.reduce((sum, inst) => sum + units(inst), 0) <= rest) {
            chosen.push(...cards);
            done(chosen);
            return;
        }
        if (list.length === 1 && new Set(cards.map(inst => inst.id)).size === 1) {
            chosen.push(cards[0]);
            step();
            return;
        }
        game.promptCards({
            player: chooser,
            cards,
            min: 1,
            max: 1,
            title: `${title}（あと${rest}個）`,
            purpose,
            cpuAnswer: () => [pick(cards, rest)],
            callback: ([inst]) => {
                chosen.push(inst);
                step();
            }
        });
    };
    step();
}

// 1つで2個ぶん以上になるエネルギーがあり、個数で選ぶ必要があるか（タイプの指定ありは版4から、なしは版5から）
export const needsUnitChoice = (game, pokemon, type) => (type
    ? game.followsCardDetails && game.energiesOfType(pokemon, type).some(inst => game.energyUnitsOfType(pokemon, [type], [inst]) > 1)
    : game.followsCardReview && [pokemon].flat().some(pk => pk.energies.some(inst => game.energyUnits(pk, [inst]).length > 1)));

// ===== CPU の使いどころ（見えているもの：場・自分の手札・トラッシュ。山札は、入っているカードの種類だけで、並びは見ない） =====

// 使いどころを考える CPU か（「やさしい」は、これまでどおり）
export const cpuSmart = (game, player) => game.level !== 'easy';

// 今のエネルギーより extra 個少なくても払えるワザがあるか（extra：これからつけられる数）
export const cpuReady = (game, pokemon, extra = 0) => Boolean(pokemon) && game.attacksOf(pokemon).some(attack => {
    const cost = game.attackCost(pokemon, attack);
    return game.canPayCost(pokemon, cost.slice(0, Math.max(0, cost.length - extra)));
});

// 払えるワザのうち、いちばん大きいダメージ（ダメージのないワザは 1。払えるワザがなければ 0）
export const cpuBestDamage = (game, pokemon) => game.attacksOf(pokemon).reduce((best, attack) => (
    game.canPayCost(pokemon, game.attackCost(pokemon, attack)) ? Math.max(best, attack.damage || 1) : best), 0);

// sources（エネルギーをはがす元の組。組ごとに別に考える）から2個までを target に移して、ワザがよくなる移し方
export function cpuEnergyMove(game, target, sources) {
    if (!target) return null;
    const now = cpuBestDamage(game, target);
    let best = null;
    sources.forEach(group => {
        const entries = group.flatMap(pokemon => pokemon.energies.map(inst => ({ pokemon, inst, units: game.energyTotal({ ...pokemon, energies: [inst] }) })));
        entries.forEach((first, i) => {
            [[first], ...entries.slice(i + 1).filter(second => first.units + second.units <= 2).map(second => [first, second])].forEach(chosen => {
                const gain = cpuBestDamage(game, { ...target, energies: [...target.energies, ...chosen.map(entry => entry.inst)] }) - now;
                if (gain <= 0 || (best && (gain < best.gain || (gain === best.gain && chosen.length >= best.insts.length)))) return;
                best = { gain, source: chosen[0].pokemon, insts: chosen.map(entry => entry.inst) };
            });
        });
    });
    return best;
}

// 次の相手の番に、バトルポケモンが受けそうなダメージ（相手のエネルギーは1つ増えるとして見る）
export function cpuThreat(game, player) {
    const enemy = game.opponentOf(player).active;
    const mine = player.active;
    if (!enemy || !mine) return 0;
    const types = game.typesOf(enemy);
    const weakness = game.weaknessOf(mine);
    const resistance = game.topCard(mine).resistance;
    return game.attacksOf(enemy).reduce((best, attack) => {
        const cost = game.attackCost(enemy, attack);
        if (!attack.damage || !game.canPayCost(enemy, cost.slice(0, Math.max(0, cost.length - 1)))) return best;
        const damage = attack.damage * (types.includes(weakness) ? 2 : 1) - (types.includes(resistance) ? 30 : 0);
        return Math.max(best, damage);
    }, 0);
}

// ダメージを amount 減らせば、バトルポケモンがきぜつせずにすむ見込みか
export function cpuGuardSaves(game, player, amount) {
    if (!player.active) return false;
    const rest = game.maxHp(player.active) - player.active.damage;
    const threat = cpuThreat(game, player);
    return threat >= rest && threat - amount < rest;
}

// ダメージが半分以上たまっていて、代わりに出すポケモンがいる（手札や山札にもどせば、サイドを取られずにすむ）
export const cpuShouldRetire = (game, player, pokemon) => pokemon.damage * 2 >= game.maxHp(pokemon)
    && game.inPlay(player).some(other => other !== pokemon && cpuReady(game, other, 1));

// トラッシュにあってこそ使えるカードか
export const cpuUsableFromDiscard = card => Boolean(card.fromDiscard ?? card.ability?.fromDiscard);

// 「count 個まで」：count 個ぶんを超えないように1つずつ選ぶ（やめてもよい。最初の1つは、count 個より多いぶんの札でもよい）
export function chooseEnergyUpTo(game, pokemon, { count, chooser, title, purpose, done, cpu = () => 0 }) {
    const list = [pokemon].flat();
    const units = inst => game.energyUnits(list.find(pk => pk.energies.includes(inst)) ?? list[0], [inst]).length;
    const chosen = [];
    const step = () => {
        const rest = count - chosen.reduce((sum, inst) => sum + units(inst), 0);
        const cards = list.flatMap(pk => pk.energies).filter(inst => !chosen.includes(inst) && (chosen.length === 0 || units(inst) <= rest));
        if (rest <= 0 || cards.length === 0) {
            done(chosen);
            return;
        }
        game.promptCards({
            player: chooser,
            cards,
            min: 0,
            max: 1,
            title: `${title}（あと${rest}個まで）`,
            purpose,
            // cpu は、選ぶ札の番号（-1 なら、ここでやめる）
            cpuAnswer: () => (cpu(cards) < 0 ? [] : [cpu(cards)]),
            callback: ([inst]) => {
                if (!inst) {
                    done(chosen);
                    return;
                }
                chosen.push(inst);
                step();
            }
        });
    };
    step();
}

// ポケモンについているエネルギーを count 個選んでトラッシュする（選ぶ人は chooser）
export function discardEnergies(ctx, pokemon, count, { type = null, chooser = ctx.player, to = 'discard' } = {}) {
    const { game } = ctx;
    if (!pokemon || !canAffect(ctx, pokemon, 'energy')) return;
    const owner = game.ownerOf(pokemon);
    const candidates = type ? game.energiesOfType(pokemon, type) : pokemon.energies;
    const n = Math.min(count, candidates.length);
    if (n === 0) return;
    const finish = selected => {
        // はがすのは本体の removeEnergy（相手の効果を受けない・手札にもどせない、を確かめる）
        const removed = selected.filter(inst => game.removeEnergy(pokemon, inst, to)).length;
        if (removed) game.log(`${game.topCard(pokemon).name}のエネルギーを${removed}個${to === 'hand' ? '手札にもどした' : 'トラッシュした'}`);
    };
    // 「N個」は、版5からは何個ぶんかで数える
    if ((type || count >= 2) && needsUnitChoice(game, pokemon, type)) {
        chooseEnergyUnits(game, pokemon, {
            type,
            count,
            chooser,
            title: `${game.topCard(pokemon).name}の${to === 'hand' ? '手札にもどす' : 'トラッシュする'}エネルギーを選ぶ`,
            purpose: chooser === ctx.player && owner === ctx.player ? 'discard-own-energy' : 'discard-opponent-energy',
            done: finish
        });
        return;
    }
    const kinds = new Set(candidates.map(inst => inst.id));
    if (n === candidates.length || kinds.size === 1) {
        finish(candidates.slice(0, n));
        return;
    }
    game.promptCards({
        player: chooser,
        cards: candidates,
        min: n,
        max: n,
        title: `${game.topCard(pokemon).name}の${to === 'hand' ? '手札にもどす' : 'トラッシュする'}エネルギーを${n}個選ぶ`,
        purpose: chooser === ctx.player && owner === ctx.player ? 'discard-own-energy' : 'discard-opponent-energy',
        callback: finish
    });
}

// 選んだポケモン（count 匹まで、違うポケモン）にダメージ
function damageChosen(ctx, list, count, amount, purpose = 'snipe-target') {
    const { game } = ctx;
    const targets = list.filter(Boolean);
    const n = Math.min(count, targets.length);
    if (n === 0) return;
    const deal = selected => selected.forEach(target => game.dealAttackDamage(ctx, target, amount));
    if (n === targets.length) {
        deal(targets);
        return;
    }
    game.promptPokemon({ player: ctx.player, pokemon: targets, min: n, max: n, title: `${amount}ダメージを与えるポケモンを${n}匹選ぶ`, purpose, amount, callback: deal });
}

function putCountersChosen(ctx, list, count, amount) {
    const { game } = ctx;
    // ダメカンがのらないポケモン（相手の効果を受けない・ベンチにのらない、など）は選べない
    const targets = list.filter(pk => canAffect(ctx, pk, 'counters'));
    const n = Math.min(count, targets.length);
    if (n === 0) return;
    const put = selected => selected.forEach(target => game.putDamage(target, amount));
    if (n === targets.length) {
        put(targets);
        return;
    }
    game.promptPokemon({ player: ctx.player, pokemon: targets, min: n, max: n, title: `ダメカンをのせるポケモンを${n}匹選ぶ`, purpose: 'snipe-target', callback: put });
}

function flipCoins(game, times) {
    let heads = 0;
    for (let i = 0; i < times; i++) if (game.flipCoin()) heads++;
    return heads;
}

function flipUntilTails(game) {
    let heads = 0;
    while (game.flipCoin()) heads++;
    return heads;
}

// 山札から探すカードの条件
function searchFilter(text) {
    const word = text.replace(/^、/, '');
    const resistance = word.match(new RegExp(`^抵抗力が${TYPE_PATTERN}タイプのポケモン$`));
    if (resistance) return card => card.kind === 'pokemon' && card.resistance === TYPE_WORDS[resistance[1]];
    const quoted = word.match(/^「(.+)」$/);
    if (quoted) {
        const name = quoted[1];
        if (name === 'ポケモンex') return card => card.kind === 'pokemon' && isEx(card);
        const energy = name.match(new RegExp(`^基本${TYPE_PATTERN}エネルギー$`));
        if (energy) return card => card.kind === 'energy' && card.basic && card.energyType === TYPE_WORDS[energy[1]];
        return card => card.name === name;
    }
    const typedEnergy = word.match(new RegExp(`^基本${TYPE_PATTERN}エネルギー$`));
    if (typedEnergy) return card => card.kind === 'energy' && card.basic && card.energyType === TYPE_WORDS[typedEnergy[1]];
    const typedAnyEnergy = word.match(new RegExp(`^${TYPE_PATTERN}エネルギー$`));
    if (typedAnyEnergy) return card => card.kind === 'energy' && card.basic && card.energyType === TYPE_WORDS[typedAnyEnergy[1]];
    const typedPokemon = word.match(new RegExp(`^${TYPE_PATTERN}ポケモン$`));
    if (typedPokemon) return card => card.kind === 'pokemon' && card.type === TYPE_WORDS[typedPokemon[1]];
    return {
        ポケモン: card => card.kind === 'pokemon',
        たねポケモン: card => card.kind === 'pokemon' && card.stage === 0,
        進化ポケモン: card => card.kind === 'pokemon' && card.stage > 0,
        基本エネルギー: card => card.kind === 'energy' && card.basic,
        エネルギー: card => card.kind === 'energy',
        グッズ: card => card.kind === 'trainer' && card.trainerType === 'item',
        サポート: card => card.kind === 'trainer' && card.trainerType === 'supporter',
        スタジアム: card => card.kind === 'trainer' && card.trainerType === 'stadium',
        ポケモンのどうぐ: card => card.kind === 'trainer' && card.trainerType === 'tool',
        トレーナーズ: card => card.kind === 'trainer',
        好きなカード: () => true
    }[word] ?? null;
}

// 「〜の数×N」の数え方
function counter(phrase) {
    const table = [
        [/^相手のバトルポケモンについているエネルギーの数$/, ctx => (ctx.defender ? energyCount(ctx.game, ctx.defender) : 0)],
        [/^このポケモンについているエネルギーの数$/, ctx => energyCount(ctx.game, ctx.attacker)],
        [new RegExp(`^このポケモンについている${TYPE_PATTERN}エネルギーの数$`), (ctx, m) => energyCount(ctx.game, ctx.attacker, TYPE_WORDS[m[1]])],
        [/^このポケモンにのっているダメカンの数$/, ctx => counters(ctx.attacker)],
        [/^相手のバトルポケモンにのっているダメカンの数$/, ctx => (ctx.defender ? counters(ctx.defender) : 0)],
        [/^相手のベンチポケモンの数$/, ctx => ctx.opponent.bench.length],
        [/^自分のベンチポケモンの数$/, ctx => ctx.player.bench.length],
        [/^おたがいのベンチポケモンの数$/, ctx => ctx.opponent.bench.length + ctx.player.bench.length],
        [/^相手のポケモン全員についているエネルギーの数$/, ctx => ctx.game.inPlay(ctx.opponent).reduce((sum, pk) => sum + ctx.game.energyTotal(pk), 0)],
        [/^自分のポケモン全員についているエネルギーの数$/, ctx => ctx.game.inPlay(ctx.player).reduce((sum, pk) => sum + ctx.game.energyTotal(pk), 0)],
        [new RegExp(`^自分のポケモン全員についている「基本${TYPE_PATTERN}エネルギー」の数$`), (ctx, m) => ctx.game.inPlay(ctx.player).reduce((sum, pk) => sum + pk.energies.map(inst => ctx.game.cardOf(inst)).filter(card => card.basic && card.energyType === TYPE_WORDS[m[1]]).length, 0)],
        [new RegExp(`^自分のポケモン全員についている${TYPE_PATTERN}エネルギーの数$`), (ctx, m) => ctx.game.inPlay(ctx.player).reduce((sum, pk) => sum + energyCount(ctx.game, pk, TYPE_WORDS[m[1]]), 0)],
        [/^相手の手札の枚数$/, ctx => ctx.opponent.hand.length],
        [/^自分の手札の枚数$/, ctx => ctx.player.hand.length],
        [/^相手がすでにとったサイドの枚数$/, ctx => ctx.game.prizesTaken(ctx.opponent)],
        [/^自分がすでにとったサイドの枚数$/, ctx => ctx.game.prizesTaken(ctx.player)],
        [/^自分のトラッシュにある「(.+)」の枚数$/, (ctx, m) => ctx.player.discard.filter(inst => ctx.game.cardName(inst) === m[1]).length],
        [/^自分の場の「(.+)」の数$/, (ctx, m) => ctx.game.inPlay(ctx.player).filter(pk => ctx.game.topCard(pk).name === m[1]).length],
        [/^相手の場の「ポケモンex」の数$/, ctx => ctx.game.inPlay(ctx.opponent).filter(pk => isEx(ctx.game.topCard(pk))).length],
        [/^相手のポケモン全員にのっているダメカンの数$/, ctx => ctx.game.inPlay(ctx.opponent).reduce((sum, pk) => sum + counters(pk), 0)],
        [/^自分のトラッシュにあるエネルギーの枚数$/, ctx => ctx.player.discard.filter(inst => ctx.game.cardOf(inst).kind === 'energy').length],
        [/^自分のトラッシュにある基本エネルギーの枚数$/, ctx => ctx.player.discard.filter(inst => { const card = ctx.game.cardOf(inst); return card.kind === 'energy' && card.basic; }).length],
        [/^自分の場のポケモンの数$/, ctx => ctx.game.inPlay(ctx.player).length],
        [/^相手の場のポケモンの数$/, ctx => ctx.game.inPlay(ctx.opponent).length],
        [/^相手のバトルポケモンのにげるためのエネルギーの数$/, ctx => (ctx.defender ? ctx.game.retreatCost(ctx.defender) : 0)],
        [/^自分のポケモン全員についている「ポケモンのどうぐ」の数$/, ctx => ctx.game.inPlay(ctx.player).reduce((sum, pk) => sum + ctx.game.toolCount(pk), 0)],
        [/^相手のトラッシュにある基本エネルギーの枚数$/, ctx => ctx.opponent.discard.filter(inst => { const card = ctx.game.cardOf(inst); return card.kind === 'energy' && card.basic; }).length],
        [/^相手のバトルポケモンが受けている特殊状態の数$/, ctx => (ctx.defender
            ? ['asleep', 'paralyzed', 'confused', 'poisoned', 'burned'].filter(condition => ctx.game.hasCondition(ctx.defender, condition)).length : 0)],
        [/^おたがいのバトルポケモンについているエネルギーの数$/, ctx => ctx.game.energyTotal(ctx.attacker) + ctx.game.energyTotal(ctx.defender)],
        [/^相手の場の「ポケモンex・V」の数$/, ctx => ctx.game.inPlay(ctx.opponent).filter(pk => isExV(ctx.game.topCard(pk))).length],
        [/^相手の場の「(ポケモンV|ポケモンVMAX|ポケモンVSTAR)」の数$/, (ctx, m) => ctx.game.inPlay(ctx.opponent).filter(pk => V_FILTERS[m[1]](ctx.game.topCard(pk))).length],
        [new RegExp(`^自分の場のポケモンについている${TYPE_PATTERN}エネルギーの数$`), (ctx, m) => ctx.game.inPlay(ctx.player).reduce((sum, pk) => sum + energyCount(ctx.game, pk, TYPE_WORDS[m[1]]), 0)],
        [/^自分の場のポケモンについているエネルギーの数$/, ctx => ctx.game.inPlay(ctx.player).reduce((sum, pk) => sum + ctx.game.energyTotal(pk), 0)],
        [/^相手の場のポケモンについているエネルギーの数$/, ctx => ctx.game.inPlay(ctx.opponent).reduce((sum, pk) => sum + ctx.game.energyTotal(pk), 0)],
        [/^自分の場のダメカンがのっているポケモンの数$/, ctx => ctx.game.inPlay(ctx.player).filter(pk => pk.damage > 0).length],
        [/^自分のトラッシュにあるポケモンの枚数$/, ctx => ctx.player.discard.filter(inst => ctx.game.cardOf(inst).kind === 'pokemon').length],
        [/^相手の場の特性を持つポケモンの数$/, ctx => ctx.game.inPlay(ctx.opponent).filter(pk => ctx.game.topCard(pk).ability && !ctx.game.abilitySuppressed(pk)).length],
        [/^自分のベンチポケモンのタイプの数$/, ctx => new Set(ctx.player.bench.map(pk => ctx.game.topCard(pk).type)).size],
        [/^このポケモンが受けている特殊状態の数$/, ctx => ['asleep', 'paralyzed', 'confused', 'poisoned', 'burned'].filter(condition => ctx.game.hasCondition(ctx.attacker, condition)).length],
        [/^このポケモンについている基本エネルギーのタイプの数$/, ctx => new Set(ctx.attacker.energies.map(inst => ctx.game.cardOf(inst)).filter(card => card.basic).map(card => card.energyType)).size],
        [/^相手の場の「ポケモンV」の数ぶん$/, ctx => ctx.game.inPlay(ctx.opponent).filter(pk => isV(ctx.game.topCard(pk))).length],
        [/^自分の場の([12])進化ポケモンの数$/, (ctx, m) => ctx.game.inPlay(ctx.player).filter(pk => ctx.game.topCard(pk).stage === Number(m[1])).length],
        [/^自分のベンチの([12])進化ポケモンの数$/, (ctx, m) => ctx.player.bench.filter(pk => ctx.game.topCard(pk).stage === Number(m[1])).length],
        [/^自分の場の、ワザ「(.+)」を持つポケモンの数$/, (ctx, m) => ctx.game.inPlay(ctx.player).filter(pk => ctx.game.topCard(pk).attacks.some(attack => attack.name === m[1])).length]
    ];
    for (const [re, fn] of table) {
        const m = phrase.match(re);
        if (m) return ctx => fn(ctx, m);
    }
    return null;
}

// 「〜なら」の条件
function condition(phrase) {
    const table = [
        [/^相手のバトルポケモンが「ポケモンex(・V)?」$/, (ctx, m) => Boolean(ctx.defender) && (m[1] ? isExV : isEx)(ctx.game.topCard(ctx.defender))],
        [/^相手のバトルポケモンが「(ポケモンV|ポケモンVMAX|ポケモンVSTAR)」$/, (ctx, m) => Boolean(ctx.defender) && V_FILTERS[m[1]](ctx.game.topCard(ctx.defender))],
        [/^この番、このポケモンがベンチからバトル場に出ていた$/, ctx => ctx.attacker.movedToActiveTurn === ctx.game.turn],
        [/^このポケモンにダメカンが(\d+)個以上のっている$/, (ctx, m) => ctx.attacker.damage >= Number(m[1]) * 10],
        [/^自分の手札と相手の手札が同じ枚数$/, ctx => ctx.player.hand.length === ctx.opponent.hand.length],
        [/^このポケモンに「ポケモンのどうぐ」がついている$/, ctx => Boolean(ctx.attacker.tool)],
        [/^このポケモンに特殊エネルギーがついている$/, ctx => ctx.attacker.energies.some(inst => !ctx.game.cardOf(inst).basic)],
        [/^このポケモンに「(.+)」がついている$/, (ctx, m) => ctx.attacker.energies.some(inst => ctx.game.cardName(inst) === m[1])
            || (ctx.attacker.tool && ctx.game.cardName(ctx.attacker.tool) === m[1])],
        [/^自分の場にエネルギーが(\d+)個以上ある$/, (ctx, m) => ctx.game.inPlay(ctx.player).reduce((sum, pk) => sum + ctx.game.energyTotal(pk), 0) >= Number(m[1])],
        [new RegExp(`^自分のベンチに${TYPE_PATTERN}ポケモンがいる$`), (ctx, m) => ctx.player.bench.some(pk => ctx.game.topCard(pk).type === TYPE_WORDS[m[1]])],
        [/^相手のバトルポケモンが進化ポケモン$/, ctx => Boolean(ctx.defender) && ctx.game.topCard(ctx.defender).stage > 0],
        [/^相手のバトルポケモンがたねポケモン$/, ctx => Boolean(ctx.defender) && ctx.game.topCard(ctx.defender).stage === 0],
        [new RegExp(`^相手のバトルポケモンが${TYPE_PATTERN}ポケモン$`), (ctx, m) => Boolean(ctx.defender) && ctx.game.topCard(ctx.defender).type === TYPE_WORDS[m[1]]],
        [/^相手のバトルポケモンにダメカンがのっている$/, ctx => Boolean(ctx.defender) && ctx.defender.damage > 0],
        [/^相手のバトルポケモンが(どく|やけど|マヒ|ねむり|こんらん)$/, (ctx, m) => Boolean(ctx.defender) && ctx.game.hasCondition(ctx.defender, CONDITIONS[m[1]])],
        [/^相手のバトルポケモンが特殊状態$/, ctx => Boolean(ctx.defender) && ctx.game.hasAnyCondition(ctx.defender)],
        [/^相手のバトルポケモンにエネルギーがついている$/, ctx => Boolean(ctx.defender) && ctx.defender.energies.length > 0],
        [/^相手のサイドの残り枚数が(\d+)枚以下$/, (ctx, m) => ctx.opponent.prizes.length <= Number(m[1])],
        [/^自分のサイドの残り枚数が(\d+)枚以下$/, (ctx, m) => ctx.player.prizes.length <= Number(m[1])],
        [/^自分のサイドの残り枚数が、相手のサイドの残り枚数より多い$/, ctx => ctx.player.prizes.length > ctx.opponent.prizes.length],
        [/^このポケモンにダメカンがのっていない$/, ctx => ctx.attacker.damage === 0],
        [/^このポケモンにダメカンがのっている$/, ctx => ctx.attacker.damage > 0],
        [/^自分のベンチポケモンにダメカンがのっている$/, ctx => ctx.player.bench.some(pk => pk.damage > 0)],
        [/^場にスタジアムが出ている$/, ctx => Boolean(ctx.game.stadium)],
        [/^この番に、このポケモンが「(.+)」から進化していた$/, (ctx, m) => ctx.game.evolvedThisTurnFrom(ctx.attacker, m[1])],
        [/^この番に、このポケモンがベンチからバトル場に出ていた$/, ctx => ctx.attacker.movedToActiveTurn === ctx.game.turn],
        [/^前の相手の番に、ワザのダメージで、自分のポケモンがきぜつしていた$/, ctx => ctx.player.knockedOutByAttackTurn === ctx.game.turn - 1],
        [/^前の相手の番に、ワザのダメージで、自分の「(.+)」がきぜつしていた$/, (ctx, m) => ctx.player.knockedOutByAttackTurn === ctx.game.turn - 1
            && ctx.player.knockedOutByAttackNames.includes(m[1])],
        [/^このワザを使うためのエネルギーより、(\d+)個多くエネルギーがついている$/, (ctx, m) => ctx.game.energyTotal(ctx.attacker) >= ctx.attack.cost.length + Number(m[1])],
        [/^自分のベンチに「(.+)」がいる$/, (ctx, m) => ctx.player.bench.some(pk => ctx.game.topCard(pk).name === m[1])],
        [/^自分の場に「(.+)」がいる$/, (ctx, m) => ctx.game.inPlay(ctx.player).some(pk => ctx.game.topCard(pk).name === m[1])],
        [/^この番に、このポケモンのHPを回復していた$/, ctx => ctx.attacker.healedTurn === ctx.game.turn],
        [/^この番、手札からサポートを出して使っていた$/, ctx => ctx.game.turnState.supporterPlayed],
        [/^自分の手札が(\d+)枚$/, (ctx, m) => ctx.player.hand.length === Number(m[1])],
        [/^相手の手札が(\d+)枚以下$/, (ctx, m) => ctx.opponent.hand.length <= Number(m[1])],
        [/^このポケモンが(どく|やけど|マヒ|ねむり|こんらん)$/, (ctx, m) => ctx.game.hasCondition(ctx.attacker, CONDITIONS[m[1]])],
        [/^相手のバトルポケモンが([12])進化ポケモン$/, (ctx, m) => Boolean(ctx.defender) && ctx.game.topCard(ctx.defender).stage === Number(m[1])],
        [/^自分のサイドの残り枚数が(\d+)枚$/, (ctx, m) => ctx.player.prizes.length === Number(m[1])],
        [/^場に自分のスタジアムが出ている$/, ctx => Boolean(ctx.game.stadium) && ctx.game.stadium.owner === ctx.player.id],
        [/^このポケモンの残りHPが「(\d+)」以下$/, (ctx, m) => ctx.game.maxHp(ctx.attacker) - ctx.attacker.damage <= Number(m[1])],
        [/^このポケモンと相手のバトルポケモンについているエネルギーの数が同じ$/, ctx => Boolean(ctx.defender) && ctx.game.energyTotal(ctx.attacker) === ctx.game.energyTotal(ctx.defender)],
        [new RegExp(`^自分の場に${TYPE_PATTERN}エネルギーが(\\d+)個以上ある$`), (ctx, m) => ctx.game.inPlay(ctx.player)
            .reduce((sum, pk) => sum + energyCount(ctx.game, pk, TYPE_WORDS[m[1]]), 0) >= Number(m[2])],
        [/^この番、このポケモンが「(.+)」から進化していた$/, (ctx, m) => ctx.game.evolvedThisTurnFrom(ctx.attacker, m[1])],
        [new RegExp(`^相手のバトルポケモンの抵抗力が${TYPE_PATTERN}タイプ$`), (ctx, m) => Boolean(ctx.defender) && ctx.game.topCard(ctx.defender).resistance === TYPE_WORDS[m[1]]]
    ];
    for (const [re, fn] of table) {
        const m = phrase.match(re);
        if (m) return ctx => fn(ctx, m);
    }
    return null;
}

// ===== 文の形 =====
// make(match, info) が手順を返す。返さなければ（null）その文は読み替えられない

const RULES = [];
const rule = (re, make) => RULES.push({ re, make });

// --- コイン ---
rule(/^コインを1回投げオモテなら、(.+)$/, m => {
    const inner = compileSentence(m[1]);
    if (!inner) return null;
    return {
        phase: inner.phase,
        run: ctx => { if (ctx.game.flipCoin()) inner.run(ctx); },
        expected: inner.expected && ((ctx, damage) => (damage + inner.expected(ctx, damage)) / 2)
    };
});
rule(/^コインを1回投げウラなら、このワザは失敗$/, () => before(
    ctx => { if (!ctx.game.flipCoin()) { ctx.failed = true; ctx.game.log('ワザは失敗した'); } },
    (ctx, damage) => damage / 2
));
rule(/^コインを(\d+)回投げ、オモテの数×(\d+)ダメージ(追加)?$/, m => {
    const times = Number(m[1]);
    const each = Number(m[2]);
    const add = Boolean(m[3]);
    return before(
        ctx => { const heads = flipCoins(ctx.game, times); ctx.damage = (add ? ctx.damage : 0) + heads * each; },
        (ctx, damage) => (add ? damage : 0) + times * each / 2
    );
});
rule(/^ウラが出るまでコインを投げ、オモテの数×(\d+)ダメージ(追加)?$/, m => {
    const each = Number(m[1]);
    const add = Boolean(m[2]);
    return before(
        ctx => { const heads = flipUntilTails(ctx.game); ctx.damage = (add ? ctx.damage : 0) + heads * each; },
        (ctx, damage) => (add ? damage : 0) + each
    );
});
rule(/^このポケモンについているエネルギーの数ぶんコインを投げ、オモテの数×(\d+)ダメージ(追加)?$/, m => {
    const each = Number(m[1]);
    const add = Boolean(m[2]);
    return before(
        ctx => { const heads = flipCoins(ctx.game, ctx.game.energyTotal(ctx.attacker)); ctx.damage = (add ? ctx.damage : 0) + heads * each; },
        (ctx, damage) => (add ? damage : 0) + ctx.game.energyTotal(ctx.attacker) * each / 2
    );
});
rule(/^コインを(\d+)回投げ、オモテの数ぶん、相手のバトルポケモンについているエネルギーを選び、トラッシュする$/, m => after(ctx => {
    const heads = flipCoins(ctx.game, Number(m[1]));
    if (canAffect(ctx, ctx.defender)) discardEnergies(ctx, ctx.defender, heads);
}));

rule(/^コインを1回投げウラなら、(.+)$/, m => {
    const inner = compileSentence(m[1]);
    if (!inner || inner.expected) return null;
    return { phase: inner.phase, run: ctx => { if (!ctx.game.flipCoin()) inner.run(ctx); } };
});

// --- ワザの使い方 ---
rule(/^このワザは、先攻プレイヤーの最初の番でも使える$/, () => ({ phase: 'flag', flag: 'firstTurnOk' }));

// --- ダメージの増減 ---
rule(/^(\d+)ダメージ追加$/, m => {
    const amount = Number(m[1]);
    return before(ctx => { ctx.damage += amount; }, (ctx, damage) => damage + amount);
});
rule(/^(.+?)の(数|枚数)×(\d+)ダメージ(追加)?$/, m => {
    const count = counter(`${m[1]}の${m[2]}`);
    if (!count) return null;
    const each = Number(m[3]);
    const add = Boolean(m[4]);
    const value = (ctx, damage) => (add ? damage : 0) + count(ctx) * each;
    return before(ctx => { ctx.damage = value(ctx, ctx.damage); }, value);
});
rule(/^(.+?)の(数|枚数)×(\d+)ダメージぶん、このワザのダメージは小さくなる$/, m => {
    const count = counter(`${m[1]}の${m[2]}`);
    if (!count) return null;
    const each = Number(m[3]);
    const value = (ctx, damage) => Math.max(0, damage - count(ctx) * each);
    return before(ctx => { ctx.damage = value(ctx, ctx.damage); }, value);
});
rule(/^(.+)なら、(\d+)ダメージ追加$/, m => {
    const test = condition(m[1]);
    if (!test) return null;
    const amount = Number(m[2]);
    const value = (ctx, damage) => damage + (test(ctx) ? amount : 0);
    return before(ctx => { ctx.damage = value(ctx, ctx.damage); }, value);
});
rule(/^(.+)なら、このワザは失敗$/, m => {
    const test = condition(m[1]);
    if (!test) return null;
    return before(ctx => { if (test(ctx)) { ctx.failed = true; ctx.game.log('ワザは失敗した'); } }, (ctx, damage) => (test(ctx) ? 0 : damage));
});
rule(/^(.+)ないなら、このワザは失敗$/, () => null);
rule(/^場にスタジアムが出ていないなら、このワザは失敗$/, () => before(
    ctx => { if (!ctx.game.stadium) { ctx.failed = true; ctx.game.log('ワザは失敗した'); } },
    (ctx, damage) => (ctx.game.stadium ? damage : 0)
));
rule(/^このワザのダメージは、相手のバトルポケモンにかかっている効果を計算しない$/, () => before(ctx => { ctx.ignoreEffects = true; }));
rule(/^このワザのダメージは抵抗力を計算しない$/, () => before(ctx => { ctx.ignoreResistance = true; }));
rule(/^このワザのダメージは弱点を計算しない$/, () => before(ctx => { ctx.ignoreWeakness = true; }));
rule(/^このワザのダメージは弱点・抵抗力を計算しない$/, () => before(ctx => { ctx.ignoreWeakness = true; ctx.ignoreResistance = true; }));
rule(/^このワザのダメージは、弱点・抵抗力と、相手のバトルポケモンにかかっている効果を計算しない$/, () => before(ctx => {
    ctx.ignoreWeakness = true;
    ctx.ignoreResistance = true;
    ctx.ignoreEffects = true;
}));

// --- 自分へ ---
rule(/^このポケモンにも(\d+)ダメージ$/, m => after(ctx => ctx.game.putDamage(ctx.attacker, Number(m[1]))));
rule(/^このポケモンのHPを「(\d+)」回復する$/, m => after(ctx => ctx.game.heal(ctx.attacker, Number(m[1]))));
rule(/^自分のポケモン全員のHPを、それぞれ「(\d+)」回復する$/, m => after(ctx => ctx.game.inPlay(ctx.player).forEach(pk => ctx.game.heal(pk, Number(m[1])))));
rule(/^自分のベンチポケモン全員のHPを、それぞれ「(\d+)」回復する$/, m => after(ctx => ctx.player.bench.forEach(pk => ctx.game.heal(pk, Number(m[1])))));
rule(/^自分のポケモン(\d+)匹のHPを「(\d+)」回復する$/, m => after(ctx => {
    const { game, player } = ctx;
    const damaged = game.inPlay(player).filter(pk => pk.damage > 0);
    const n = Math.min(Number(m[1]), damaged.length);
    if (n === 0) return;
    game.promptPokemon({
        player,
        pokemon: damaged,
        min: n,
        max: n,
        title: '回復するポケモンを選ぶ',
        purpose: 'potion',
        callback: selected => selected.forEach(pk => game.heal(pk, Number(m[2])))
    });
}));
rule(/^相手のバトルポケモンに与えたダメージぶん、このポケモンのHPを回復する$/, () => after(ctx => { if (ctx.dealt > 0) ctx.game.heal(ctx.attacker, ctx.dealt); }));
rule(/^このポケモンについているエネルギーを(\d+)個選び、トラッシュする$/, m => after(ctx => discardEnergies(ctx, ctx.attacker, Number(m[1]))));
rule(new RegExp(`^このポケモンについている${TYPE_PATTERN}エネルギーを(\\d+)個(選び、)?トラッシュする$`), m => after(ctx => discardEnergies(ctx, ctx.attacker, Number(m[2]), { type: TYPE_WORDS[m[1]] })));
rule(/^このポケモンについているエネルギーを、すべてトラッシュする$/, () => after(ctx => discardEnergies(ctx, ctx.attacker, Infinity)));
rule(/^このポケモンについているエネルギーを(\d+)個選び、手札にもどす$/, m => after(ctx => discardEnergies(ctx, ctx.attacker, Number(m[1]), { to: 'hand' })));
rule(/^このポケモンについているエネルギーを(\d+)個選び、ベンチポケモンにつけ替える$/, m => after(ctx => {
    const { game, player, attacker } = ctx;
    if (player.bench.length === 0) return;
    const n = Math.min(Number(m[1]), attacker.energies.length);
    const move = chosen => game.runNext(...chosen.map(energy => () => {
        const inst = energy ?? attacker.energies[0];
        if (!inst) return;
        game.promptPokemon({
            player,
            pokemon: player.bench,
            min: 1,
            max: 1,
            title: 'エネルギーをつけ替えるベンチポケモンを選ぶ',
            purpose: 'energy-switch-target',
            callback: ([target]) => game.moveEnergy(attacker, target, inst)
        });
    }));
    if (Number(m[1]) >= 2 && needsUnitChoice(game, attacker, null)) {
        chooseEnergyUnits(game, attacker, { type: null, count: Number(m[1]), chooser: player, title: 'つけ替えるエネルギーを選ぶ', purpose: 'discard-own-energy', done: move });
        return;
    }
    // 版3から、つけ替えるエネルギーを選ぶ（版2までは、先につけたものから）
    const choose = game.followsCardText && n < attacker.energies.length && new Set(attacker.energies.map(inst => inst.id)).size > 1;
    if (!choose) {
        move(Array.from({ length: n }, () => null));
        return;
    }
    game.promptCards({
        player,
        cards: attacker.energies,
        min: n,
        max: n,
        title: `つけ替えるエネルギーを${n}個選ぶ`,
        purpose: 'discard-own-energy',
        cpuAnswer: () => Array.from({ length: n }, (_, index) => index),
        callback: move
    });
}));
rule(/^このポケモンをベンチポケモンと入れ替える$/, () => after(ctx => ctx.game.promptSwitchOwnActive(ctx.player, 'switch')));
rule(/^のぞむなら、このポケモンをベンチポケモンと入れ替える$/, () => after(ctx => ctx.game.promptSwitchOwnActive(ctx.player, 'switch', { optional: true })));
rule(/^このポケモンを(こんらん|ねむり|マヒ|どく|やけど)にする$/, m => after(ctx => ctx.game.addCondition(ctx.attacker, CONDITIONS[m[1]])));
rule(/^このポケモンと、ついているすべてのカードを、手札にもどす$/, () => after(ctx => ctx.game.returnToHand(ctx.player, ctx.attacker)));
rule(/^このポケモンから進化するカードを、自分の山札から(\d+)枚選び、このポケモンにのせて進化させる$/, () => after(ctx => {
    const { game, player, attacker } = ctx;
    if (!game.inPlay(player).includes(attacker)) return;
    const name = game.topCard(attacker).name;
    game.searchDeck({
        player,
        filter: card => card.kind === 'pokemon' && card.evolvesFrom === name,
        max: 1,
        title: '進化させるカードを選ぶ',
        purpose: 'search-evolution',
        onSelected: ([inst]) => { if (inst) game.evolveFromOutside(player, attacker, inst); }
    });
}));

// --- 次の番まで残る効果 ---
rule(/^次の自分の番、このポケモンはワザが使えない$/, () => after(ctx => ctx.game.addEffect(ctx.attacker, 'cannotAttack', ctx.game.turn + 2)));
rule(/^次の自分の番、このポケモンは「(.+)」が使えない$/, m => after(ctx => ctx.game.addEffect(ctx.attacker, 'cannotUseAttack', ctx.game.turn + 2, { attack: m[1] })));
rule(/^次の自分の番、このポケモンが使うワザの、相手のバトルポケモンへのダメージは「\+(\d+)」される$/, m => after(ctx =>
    ctx.game.addEffect(ctx.attacker, 'attackDamageModifier', ctx.game.turn + 2, { amount: Number(m[1]) })));
rule(/^次の自分の番、このポケモンの「(.+)」のダメージは「\+(\d+)」される$/, m => after(ctx =>
    ctx.game.addEffect(ctx.attacker, 'attackDamageModifier', ctx.game.turn + 2, { amount: Number(m[2]), attack: m[1] })));
rule(/^次の相手の番、このワザを受けたポケモンは、にげられない$/, () => after(ctx => {
    if (canAffect(ctx, ctx.defender)) ctx.game.addEffect(ctx.defender, 'cannotRetreat', ctx.game.turn + 1);
}));
rule(/^次の相手の番、このワザを受けたポケモンは、ワザが使えない$/, () => after(ctx => {
    if (canAffect(ctx, ctx.defender)) ctx.game.addEffect(ctx.defender, 'cannotAttack', ctx.game.turn + 1);
}));
rule(/^次の相手の番、このワザを受けたポケモンが使うワザのダメージは「-(\d+)」される$/, m => after(ctx => {
    if (canAffect(ctx, ctx.defender)) ctx.game.addEffect(ctx.defender, 'attackDamageModifier', ctx.game.turn + 1, { amount: -Number(m[1]) });
}));
rule(/^次の相手の番、このポケモンが受けるワザのダメージは「-(\d+)」される$/, m => after(ctx =>
    ctx.game.addEffect(ctx.attacker, 'damageReduction', ctx.game.turn + 1, { amount: Number(m[1]) })));
rule(/^次の相手の番、このポケモンはワザのダメージや効果を受けない$/, () => after(ctx => ctx.game.addEffect(ctx.attacker, 'preventAll', ctx.game.turn + 1)));
rule(/^次の相手の番、このポケモンはワザのダメージを受けない$/, () => after(ctx => ctx.game.addEffect(ctx.attacker, 'preventDamage', ctx.game.turn + 1)));
rule(/^次の相手の番、このポケモンはたねポケモンからワザのダメージを受けない$/, () => after(ctx =>
    ctx.game.addEffect(ctx.attacker, 'preventDamageFromBasic', ctx.game.turn + 1)));
rule(/^次の相手の番、このポケモンは「ポケモンex」からワザのダメージを受けない$/, () => after(ctx =>
    ctx.game.addEffect(ctx.attacker, 'preventDamageFromEx', ctx.game.turn + 1)));
rule(/^次の相手の番、このワザを受けたポケモンがワザを使うとき、相手はコインを1回投げる$/, () => after(ctx => {
    if (canAffect(ctx, ctx.defender)) ctx.game.addEffect(ctx.defender, 'attackCoinFlip', ctx.game.turn + 1);
}));
// 前の文（コインを1回投げる）の続き。失敗の判定は game.js の attack で行う
rule(/^ウラならそのワザは失敗$/, noop);
rule(/^次の相手の番、このワザを受けたポケモンは、手札から出すエネルギーをつけられない$/, () => after(ctx => {
    if (canAffect(ctx, ctx.defender)) ctx.game.addEffect(ctx.defender, 'cannotAttachFromHand', ctx.game.turn + 1);
}));
rule(/^次の自分の番、このワザを受けたポケモンが受けるワザのダメージは「\+(\d+)」される$/, m => after(ctx => {
    if (canAffect(ctx, ctx.defender)) ctx.game.addEffect(ctx.defender, 'damageIncrease', ctx.game.turn + 2, { amount: Number(m[1]) });
}));
rule(/^次の相手の番、このポケモンがワザのダメージを受けたとき、ワザを使ったポケモンにダメカンを(\d+)個のせる$/, m => after(ctx =>
    ctx.game.addEffect(ctx.attacker, 'counterOnDamaged', ctx.game.turn + 1, { amount: Number(m[1]) * 10 })));
rule(/^次の相手の番、相手は手札からグッズを出して使えない$/, () => after(ctx => ctx.game.addPlayerEffect(ctx.opponent, 'itemLock', ctx.game.turn + 1)));
rule(/^次の相手の番、相手は手札からサポートを出して使えない$/, () => after(ctx => ctx.game.addPlayerEffect(ctx.opponent, 'supporterLock', ctx.game.turn + 1)));

// --- 相手へ ---
rule(/^相手のバトルポケモンを(.+)にする$/, m => {
    const names = m[1].split('と');
    if (!names.every(name => CONDITIONS[name])) return null;
    return after(ctx => {
        if (!canAffect(ctx, ctx.defender)) return;
        names.forEach(name => ctx.game.addCondition(ctx.defender, CONDITIONS[name]));
    });
});
rule(/^このどくでのせるダメカンの数は(\d+)個になる$/, m => after(ctx => {
    if (ctx.defender && ctx.defender.poisoned && canAffect(ctx, ctx.defender, 'condition')) ctx.defender.poisonDamage = Number(m[1]) * 10;
}));
rule(/^相手のバトルポケモンについているエネルギーを(\d+)個選び、トラッシュする$/, m => after(ctx => {
    if (canAffect(ctx, ctx.defender)) discardEnergies(ctx, ctx.defender, Number(m[1]));
}));
rule(/^相手のバトルポケモンについている特殊エネルギーを(\d+)個選び、トラッシュする$/, m => after(ctx => {
    if (!canAffect(ctx, ctx.defender, 'energy')) return;
    const special = ctx.defender.energies.filter(inst => !ctx.game.cardOf(inst).basic);
    if (special.length === 0) return;
    ctx.game.promptCards({
        player: ctx.player,
        cards: special,
        min: Math.min(Number(m[1]), special.length),
        max: Math.min(Number(m[1]), special.length),
        title: 'トラッシュする特殊エネルギーを選ぶ',
        purpose: 'discard-opponent-energy',
        callback: selected => selected.forEach(inst => ctx.game.removeEnergy(ctx.defender, inst, 'discard'))
    });
}));
rule(/^相手の山札を上から(\d+)枚トラッシュする$/, m => after(ctx => ctx.game.millDeck(ctx.opponent, Number(m[1]))));
rule(/^相手のベンチポケモン(\d+)匹にも、(\d+)ダメージ$/, m => after(ctx => damageChosen(ctx, ctx.opponent.bench, Number(m[1]), Number(m[2]))));
rule(/^相手のベンチポケモン(\d+)匹に、(それぞれ)?(\d+)ダメージ$/, m => after(ctx => damageChosen(ctx, ctx.opponent.bench, Number(m[1]), Number(m[3]))));
rule(/^相手のベンチポケモン全員にも、それぞれ(\d+)ダメージ$/, m => after(ctx => ctx.opponent.bench.forEach(pk => ctx.game.dealAttackDamage(ctx, pk, Number(m[1])))));
rule(/^相手のポケモン(\d+)匹に、(それぞれ)?(\d+)ダメージ$/, m => after(ctx => damageChosen(ctx, ctx.game.inPlay(ctx.opponent), Number(m[1]), Number(m[3]))));
rule(/^相手のポケモン全員に、それぞれ(\d+)ダメージ$/, m => after(ctx => ctx.game.inPlay(ctx.opponent).forEach(pk => ctx.game.dealAttackDamage(ctx, pk, Number(m[1])))));
rule(/^自分のベンチポケモン全員にも、それぞれ(\d+)ダメージ$/, m => after(ctx => ctx.player.bench.forEach(pk => ctx.game.putOwnAttackDamage(pk, Number(m[1])))));
rule(/^自分のベンチポケモン(\d+)匹にも、(\d+)ダメージ$/, m => after(ctx => {
    const { game, player } = ctx;
    const n = Math.min(Number(m[1]), player.bench.length);
    if (n === 0) return;
    game.promptPokemon({
        player,
        pokemon: player.bench,
        min: n,
        max: n,
        title: `${m[2]}ダメージを受ける自分のベンチポケモンを選ぶ`,
        purpose: 'self-damage-target',
        callback: selected => selected.forEach(pk => game.putOwnAttackDamage(pk, Number(m[2])))
    });
}));
rule(/^相手のバトルポケモンに、ダメカンを(\d+)個のせる$/, m => after(ctx => { if (canAffect(ctx, ctx.defender)) ctx.game.putDamage(ctx.defender, Number(m[1]) * 10); }));
rule(/^相手のポケモン(\d+)匹に、ダメカンを(\d+)個のせる$/, m => after(ctx => putCountersChosen(ctx, ctx.game.inPlay(ctx.opponent), Number(m[1]), Number(m[2]) * 10)));
rule(/^相手のバトルポケモンをベンチポケモンと入れ替える$/, () => after(ctx => {
    const { game, opponent } = ctx;
    if (!opponent.active) return;
    const targets = switchTargets(ctx, opponent);
    if (targets.length === 0) return;
    game.promptPokemon({
        player: opponent,
        pokemon: targets,
        min: 1,
        max: 1,
        title: 'バトル場に出すポケモンを選ぶ',
        purpose: 'forced-switch',
        callback: ([target]) => { ctx.switchedIn = target; game.switchActive(opponent, target); }
    });
}));
rule(/^相手のベンチポケモンを1匹選び、バトルポケモンと入れ替える$/, () => after(ctx => {
    const { game, player, opponent } = ctx;
    const targets = switchTargets(ctx, opponent);
    if (targets.length === 0) return;
    game.promptPokemon({
        player,
        pokemon: targets,
        min: 1,
        max: 1,
        title: 'バトル場に呼び出す相手のポケモンを選ぶ',
        purpose: 'boss-target',
        callback: ([target]) => { ctx.switchedIn = target; game.switchActive(opponent, target); }
    });
}));
rule(/^新しく出てきたポケモンに(\d+)ダメージ$/, m => after(ctx => {
    // 版3から、入れ替わらなかったときは、新しく出てきたポケモンがいない
    if (ctx.game.followsCardText && !ctx.switchedIn) return;
    if (ctx.opponent.active) ctx.game.dealAttackDamage(ctx, ctx.opponent.active, Number(m[1]));
}));
rule(/^相手の手札からオモテを見ないで(\d+)枚選び、トラッシュする$/, m => after(ctx => ctx.game.discardRandomFromHand(ctx.opponent, Number(m[1]))));
rule(/^相手は相手自身の手札を(\d+)枚選び、トラッシュする$/, m => after(ctx => {
    const { game, opponent } = ctx;
    const n = Math.min(Number(m[1]), opponent.hand.length);
    if (n === 0) return;
    game.promptCards({
        player: opponent,
        cards: opponent.hand,
        min: n,
        max: n,
        title: `トラッシュする手札を${n}枚選ぶ`,
        purpose: 'discard-hand',
        callback: selected => {
            selected.forEach(inst => game.moveCard(opponent.hand, opponent.discard, inst));
            game.log(`${opponent.name}は${selected.map(inst => game.cardName(inst)).join('と')}をトラッシュした`);
        }
    });
}));
rule(/^相手の手札を見る$/, () => after(ctx => ctx.game.revealHand(ctx.opponent, ctx.player)));
rule(/^相手の手札を見て、その中からカードを(\d+)枚選び、トラッシュする$/, m => after(ctx => {
    const { game, player, opponent } = ctx;
    const n = Math.min(Number(m[1]), opponent.hand.length);
    if (n === 0) return;
    game.promptCards({
        player,
        cards: opponent.hand,
        min: n,
        max: n,
        title: `相手の手札からトラッシュするカードを${n}枚選ぶ`,
        purpose: 'discard-opponent-hand',
        callback: selected => {
            selected.forEach(inst => game.moveCard(opponent.hand, opponent.discard, inst));
            game.log(`${opponent.name}の手札の${selected.map(inst => game.cardName(inst)).join('と')}がトラッシュされた`);
        }
    });
}));
rule(/^ダメージを与える前に、相手のバトルポケモンについている「ポケモンのどうぐ」をトラッシュする$/, () => before(ctx => {
    if (ctx.defender?.tool && canAffect(ctx, ctx.defender)) ctx.game.discardTools(ctx.defender);
}));
rule(/^相手のバトルポケモンの残りHPが「(\d+)」になるように、ダメカンをのせる$/, m => after(ctx => {
    const { game, defender } = ctx;
    if (!canAffect(ctx, defender)) return;
    const extra = game.maxHp(defender) - defender.damage - Number(m[1]);
    if (extra > 0) game.putDamage(defender, extra);
}));
rule(/^ダメカン(\d+)個を、相手のベンチポケモンに好きなようにのせる$/, m => after(ctx => {
    const { game, player, opponent } = ctx;
    const steps = Array.from({ length: Number(m[1]) }, () => () => {
        const targets = opponent.bench.filter(pk => canAffect(ctx, pk, 'counters'));
        if (targets.length === 0) return;
        game.promptPokemon({
            player,
            pokemon: targets,
            min: 1,
            max: 1,
            title: 'ダメカンを1個のせるポケモンを選ぶ',
            purpose: 'snipe-target',
            callback: ([target]) => game.putDamage(target, 10)
        });
    });
    game.runNext(...steps);
}));
rule(/^おたがいのベンチポケモン全員にも、それぞれ(\d+)ダメージ$/, m => after(ctx => {
    ctx.opponent.bench.forEach(pk => ctx.game.dealAttackDamage(ctx, pk, Number(m[1])));
    ctx.player.bench.forEach(pk => ctx.game.putOwnAttackDamage(pk, Number(m[1])));
}));
rule(/^相手のポケモン(\d+)匹に、このポケモンについているエネルギーの数×(\d+)ダメージ$/, m => after(ctx =>
    damageChosen(ctx, ctx.game.inPlay(ctx.opponent), Number(m[1]), ctx.game.energyTotal(ctx.attacker) * Number(m[2])))
);
rule(/^このワザのダメージで、相手のポケモンがきぜつしたなら、(.+)$/, m => {
    const inner = compileSentence(m[1]);
    if (!inner || inner.phase !== 'after') return null;
    return after(ctx => {
        const knocked = ctx.game.inPlay(ctx.opponent).some(pk => pk.damage >= ctx.game.maxHp(pk));
        if (knocked) inner.run(ctx);
    });
});
rule(/^のぞむなら、場に出ているスタジアムをトラッシュする$/, () => after(ctx => {
    if (!ctx.game.stadium) return;
    ctx.game.promptConfirm({ player: ctx.player, title: '場に出ているスタジアムをトラッシュしますか？', purpose: 'discard-stadium', callback: yes => { if (yes) ctx.game.discardStadium(); } });
}));

// --- 山札・手札 ---
rule(/^(自分の)?山札を(\d+)枚引く$/, m => after(ctx => ctx.game.draw(ctx.player, Number(m[2]))));
rule(/^のぞむなら、自分の手札が(\d+)枚になるように、山札を引く$/, m => after(ctx => {
    const count = Number(m[1]) - ctx.player.hand.length;
    if (count > 0) ctx.game.draw(ctx.player, count);
}));
rule(/^自分の手札をすべて山札にもどして切る$/, () => after(ctx => ctx.game.shuffleHandIntoDeck(ctx.player)));
rule(/^自分の手札をすべてトラッシュし、山札を(\d+)枚引く$/, m => after(ctx => {
    ctx.game.discardHand(ctx.player);
    ctx.game.draw(ctx.player, Number(m[1]));
}));
rule(/^自分の山札を上から(\d+)枚トラッシュする$/, m => after(ctx => ctx.game.millDeck(ctx.player, Number(m[1]))));
rule(/^そして山札を切る$/, noop);
rule(/^自分の山札から(.+?)を(\d+)枚(まで)?選び、ベンチに出す$/, m => {
    const filter = searchFilter(m[1]);
    if (!filter) return null;
    // 「〜（『ポケモンex』をふくむ）」は、版4から、同じ名前の ex も出せる
    const withEx = m[1].match(/^「(.+?)[(（]『ポケモンex』をふくむ[)）]」$/);
    return after(ctx => {
        const named = withEx && ctx.game.followsCardDetails ? card => [withEx[1], `${withEx[1]}ex`].includes(card.name) : filter;
        ctx.game.benchFromDeck(ctx.player, card => ctx.game.canBePutOnBench(card) && named(card), Number(m[2]), 'bench-basic');
    });
});
rule(/^(のぞむなら、)?自分の山札から(.+?)を(\d+)枚(まで)?選び、(相手に見せて、)?手札に加える$/, m => {
    const filter = searchFilter(m[2]);
    if (!filter) return null;
    const max = Number(m[3]);
    return after(ctx => ctx.game.searchDeck({
        player: ctx.player,
        filter,
        max,
        title: `手札に加える${m[2]}を選ぶ`,
        purpose: m[2].includes('エネルギー') ? 'search-energy' : (m[2].includes('ポケモン') ? 'search-pokemon' : 'search-card'),
        onSelected: found => ctx.game.addToHand(ctx.player, found, { reveal: Boolean(m[5]) })
    }));
});
rule(/^自分の山札から(.+?)を(\d+)枚(まで)?選び、(このポケモン|自分のポケモン|ベンチポケモン|自分の「ポケモンV」)に(好きなように)?つける$/, m => {
    const filter = searchFilter(m[1]);
    if (!filter) return null;
    const max = Number(m[2]);
    const where = m[4];
    return after(ctx => {
        const { game, player, attacker } = ctx;
        game.searchDeck({
            player,
            filter: card => card.kind === 'energy' && filter(card),
            max,
            title: 'つけるエネルギーを選ぶ',
            purpose: 'search-energy',
            energyTargets: game.inPlay(player).filter(pk => (where === 'このポケモン' ? pk === attacker
                : where === '自分の「ポケモンV」' ? isV(game.topCard(pk)) : where !== 'ベンチポケモン' || pk !== player.active)),
            onSelected: found => {
                if (where === 'このポケモン') {
                    found.forEach(inst => game.attachFromOutside(attacker, inst));
                    return;
                }
                if (where === '自分の「ポケモンV」') game.attachAnyWay(player, found, pk => isV(game.topCard(pk)), 'attach-energy-target');
                else game.attachAnyWay(player, found, pk => where !== 'ベンチポケモン' || pk !== player.active, 'attach-energy-target');
            }
        });
    });
});
rule(/^自分のトラッシュから(.+?)を(\d+)枚(まで)?選び、(このポケモン|自分のポケモン|ベンチポケモン)に(好きなように)?つける$/, m => {
    const filter = searchFilter(m[1]);
    if (!filter) return null;
    const max = Number(m[2]);
    const where = m[4];
    return after(ctx => {
        const { game, player, attacker } = ctx;
        const candidates = player.discard.filter(inst => { const card = game.cardOf(inst); return card.kind === 'energy' && filter(card); });
        const n = Math.min(max, candidates.length);
        if (n === 0) return;
        game.promptCards({
            player,
            cards: candidates,
            min: m[3] ? (game.followsCardPickup ? 1 : 0) : n,
            max: n,
            title: 'トラッシュからつけるエネルギーを選ぶ',
            purpose: 'energy-retrieval',
            callback: selected => {
                selected.forEach(inst => game.removeCard(player.discard, inst));
                if (where === 'このポケモン') selected.forEach(inst => game.attachFromOutside(attacker, inst));
                else game.attachAnyWay(player, selected, pk => where !== 'ベンチポケモン' || pk !== player.active, 'attach-energy-target');
            }
        });
    });
});
rule(/^場に出ているスタジアムをトラッシュする$/, () => after(ctx => ctx.game.discardStadium()));
rule(/^そのスタジアムをトラッシュする$/, () => after(ctx => ctx.game.discardStadium()));

// --- 使える番の制限 ---
rule(/^このワザは、先行プレイヤーの最初の番でも使える$/, () => ({ phase: 'flag', flag: 'firstTurnOk' }));
rule(/^このワザは、後攻プレイヤーの最初の番には使えない$/, () => ({ phase: 'flag', flag: 'canUse', value: game => game.turn !== 2 }));
rule(/^このワザは、後攻プレイヤーの最初の番にだけ使える$/, () => ({ phase: 'flag', flag: 'canUse', value: game => game.turn === 2 }));

// --- 失敗の条件（〜でないなら・〜いないなら）---
rule(/^(.+)でないなら、このワザは失敗$/, m => {
    const test = condition(m[1]);
    if (!test) return null;
    return before(ctx => { if (!test(ctx)) { ctx.failed = true; ctx.game.log('ワザは失敗した'); } }, (ctx, damage) => (test(ctx) ? damage : 0));
});
rule(/^(.+)がいないなら、このワザは失敗$/, m => {
    const test = condition(`${m[1]}がいる`);
    if (!test) return null;
    return before(ctx => { if (!test(ctx)) { ctx.failed = true; ctx.game.log('ワザは失敗した'); } }, (ctx, damage) => (test(ctx) ? damage : 0));
});

// --- ダメージ ---
rule(/^このポケモンに(\d+)ダメージ$/, m => after(ctx => ctx.game.putDamage(ctx.attacker, Number(m[1]))));
rule(/^相手のベンチポケモン全員に、それぞれ(\d+)ダメージ$/, m => after(ctx => ctx.opponent.bench.forEach(pk => ctx.game.dealAttackDamage(ctx, pk, Number(m[1])))));
rule(/^相手のベンチポケモン(\d+)匹にも、それぞれ(\d+)ダメージ$/, m => after(ctx => damageChosen(ctx, ctx.opponent.bench, Number(m[1]), Number(m[2]))));
rule(/^相手の「ポケモンex(・V)?」全員に、それぞれ(\d+)ダメージ$/, m => after(ctx =>
    ctx.game.inPlay(ctx.opponent).filter(pk => (m[1] ? isExV : isEx)(ctx.game.topCard(pk))).forEach(pk => ctx.game.dealAttackDamage(ctx, pk, Number(m[2])))));
rule(/^相手の「(ポケモンV|ポケモンVMAX|ポケモンVSTAR)」全員に、それぞれ(\d+)ダメージ$/, m => after(ctx =>
    ctx.game.inPlay(ctx.opponent).filter(pk => V_FILTERS[m[1]](ctx.game.topCard(pk))).forEach(pk => ctx.game.dealAttackDamage(ctx, pk, Number(m[2])))));
rule(/^相手のベンチの「(ポケモンV|ポケモンVMAX|ポケモンVSTAR)」(\d+)匹にも、(\d+)ダメージ$/, m => after(ctx =>
    damageChosen(ctx, ctx.opponent.bench.filter(pk => V_FILTERS[m[1]](ctx.game.topCard(pk))), Number(m[2]), Number(m[3]))));
rule(/^相手のバトルポケモンにダメカンがのっているなら、このワザのダメージは「(\d+)」になる$/, m => {
    const value = (ctx, damage) => (ctx.defender?.damage > 0 ? Number(m[1]) : damage);
    return before(ctx => { ctx.damage = value(ctx, ctx.damage); }, value);
});
rule(/^ダメカン(\d+)個を、相手のポケモンに好きなようにのせる$/, m => after(ctx => {
    const { game, player, opponent } = ctx;
    const steps = Array.from({ length: Number(m[1]) }, () => () => {
        const targets = game.inPlay(opponent).filter(pk => canAffect(ctx, pk, 'counters'));
        if (targets.length === 0) return;
        game.promptPokemon({ player, pokemon: targets, min: 1, max: 1, title: 'ダメカンを1個のせるポケモンを選ぶ', purpose: 'snipe-target', callback: ([target]) => game.putDamage(target, 10) });
    });
    game.runNext(...steps);
}));
rule(/^相手のバトルポケモンをきぜつさせる$/, () => after(ctx => {
    const { game, defender } = ctx;
    if (!canAffect(ctx, defender)) return;
    const rest = game.maxHp(defender) - defender.damage;
    if (rest > 0) game.putDamage(defender, rest);
}));
rule(/^このポケモンについているエネルギーを(\d+)個トラッシュし、(.+)$/, m => {
    const inner = compileSentence(m[2]);
    if (!inner || inner.phase !== 'after') return null;
    return after(ctx => {
        discardEnergies(ctx, ctx.attacker, Number(m[1]));
        ctx.game.runNext(() => inner.run(ctx));
    });
});
rule(/^このポケモンについているエネルギーをすべてトラッシュし、(.+)$/, m => {
    const inner = compileSentence(m[1]);
    if (!inner || inner.phase !== 'after') return null;
    return after(ctx => {
        discardEnergies(ctx, ctx.attacker, Infinity);
        ctx.game.runNext(() => inner.run(ctx));
    });
});
rule(/^のぞむなら、(\d+)ダメージ追加し、このポケモンにも(\d+)ダメージ$/, m => {
    const bonus = Number(m[1]);
    const recoil = Number(m[2]);
    return before(ctx => {
        const { game, player, attacker } = ctx;
        game.promptConfirm({
            player,
            title: `${bonus}ダメージ追加しますか？（このポケモンにも${recoil}ダメージ）`,
            purpose: 'optional-bonus',
            cpuAnswer: g => g.maxHp(attacker) - attacker.damage > recoil,
            callback: yes => {
                if (!yes) return;
                ctx.damage += bonus;
                game.putDamage(attacker, recoil);
            }
        });
    }, (ctx, damage) => damage + bonus);
});

// --- 残る効果 ---
rule(/^次の相手の番、このポケモンの弱点は、すべてなくなる$/, () => after(ctx => ctx.game.addEffect(ctx.attacker, 'noWeakness', ctx.game.turn + 1)));
rule(/^次の相手の番、このポケモンは「(\d+)」以下のワザのダメージを受けない$/, m => after(ctx =>
    ctx.game.addEffect(ctx.attacker, 'preventDamageUpTo', ctx.game.turn + 1, { amount: Number(m[1]) })));
rule(/^次の自分の番、このポケモンはにげられない$/, () => after(ctx => ctx.game.addEffect(ctx.attacker, 'cannotRetreat', ctx.game.turn + 2)));
rule(/^相手のバトルポケモンが持つワザを1つ選び、次の相手の番、このワザを受けたポケモンは、そのワザが使えない$/, () => after(ctx => {
    const { game, player, defender } = ctx;
    if (!canAffect(ctx, defender)) return;
    const attacks = game.topCard(defender).attacks;
    if (attacks.length === 0) return;
    game.promptChoose({
        player,
        options: attacks.map(attack => attack.name),
        title: '次の番に使えなくするワザを選ぶ',
        purpose: 'disable-attack',
        cpuAnswer: () => [attacks.reduce((best, attack, index) => (attack.damage > attacks[best].damage ? index : best), 0)],
        callback: ([index]) => game.addEffect(defender, 'cannotUseAttack', game.turn + 1, { attack: attacks[index].name })
    });
}));

// --- 山札・手札・トラッシュ ---
rule(/^ウラが出るまでコインを投げ、オモテの数ぶん、相手の山札を上からトラッシュする$/, () => after(ctx => ctx.game.millDeck(ctx.opponent, flipUntilTails(ctx.game))));
rule(/^コインを(\d+)回投げ、オモテの数ぶん、相手の山札を上からトラッシュする$/, m => after(ctx => ctx.game.millDeck(ctx.opponent, flipCoins(ctx.game, Number(m[1])))));
rule(/^相手は相手自身の手札を(\d+)枚選び、山札にもどして切る$/, m => after(ctx => {
    const { game, opponent } = ctx;
    const n = Math.min(Number(m[1]), opponent.hand.length);
    if (n === 0) return;
    game.promptCards({
        player: opponent,
        cards: opponent.hand,
        min: n,
        max: n,
        title: `山札にもどす手札を${n}枚選ぶ`,
        purpose: 'discard-hand',
        callback: selected => {
            selected.forEach(inst => game.moveCard(opponent.hand, opponent.deck, inst));
            game.shuffleDeck(opponent);
            game.log(`${opponent.name}は手札を${n}枚山札にもどして切った`);
        }
    });
}));
rule(/^自分の手札を(\d+)枚トラッシュする$/, m => after(ctx => {
    const { game, player } = ctx;
    const n = Math.min(Number(m[1]), player.hand.length);
    if (n === 0) return;
    game.promptCards({
        player,
        cards: player.hand,
        min: n,
        max: n,
        title: `トラッシュする手札を${n}枚選ぶ`,
        purpose: 'ultra-ball-discard',
        callback: selected => {
            selected.forEach(inst => game.moveCard(player.hand, player.discard, inst));
            game.log(`${player.name}は${selected.map(inst => game.cardName(inst)).join('と')}をトラッシュした`);
        }
    });
}));
rule(/^自分のトラッシュから(.+?)を(\d+)枚(まで)?選び、(相手に見せて、)?手札に加える$/, m => {
    const filter = searchFilter(m[1]);
    if (!filter) return null;
    return after(ctx => {
        const { game, player } = ctx;
        // トラッシュから動かせないカード（lockedInDiscard）は選べない
        const candidates = player.discard.filter(inst => filter(game.cardOf(inst)) && !game.isDiscardLocked(inst));
        const n = Math.min(Number(m[2]), candidates.length);
        if (n === 0) return;
        game.promptCards({
            player,
            cards: candidates,
            min: m[3] ? (game.followsCardPickup ? 1 : 0) : n,
            max: n,
            title: `トラッシュから手札に加える${m[1]}を選ぶ`,
            purpose: 'search-card',
            callback: selected => {
                selected.forEach(inst => game.moveCard(player.discard, player.hand, inst));
                if (selected.length) game.log(`${player.name}は${selected.map(inst => game.cardName(inst)).join('と')}をトラッシュから手札に加えた`);
            }
        });
    });
});
rule(/^自分の山札を上から(\d+)枚見て、もとにもどす$/, m => after(ctx => {
    const cards = ctx.player.deck.slice(0, Number(m[1]));
    ctx.game.log(`${ctx.player.name}は山札を上から${cards.length}枚見た`);
    ctx.game.log(`山札の上：${cards.map(inst => ctx.game.cardName(inst)).join('・')}`, { to: ctx.player.id });
}));
// ポケモンと、ついているすべてのカードを、持ち主の山札にもどして切る
function shuffleIntoDeck(game, pokemon) {
    const owner = game.ownerOf(pokemon);
    if (!owner) return;
    if (owner.active === pokemon) owner.active = null;
    else game.removeCard(owner.bench, pokemon);
    owner.deck.push(...pokemon.cards, ...pokemon.energies, ...game.toolsOf(pokemon));
    game.shuffleDeck(owner);
    game.log(`${owner.name}の${game.topCard(pokemon).name}と、ついているカードを山札にもどして切った`);
}
rule(/^(のぞむなら、)?このポケモンと、ついているすべてのカードを、(自分の)?山札にもどして切る$/, m => after(ctx => {
    const { game, player, attacker } = ctx;
    if (!m[1]) {
        shuffleIntoDeck(game, attacker);
        return;
    }
    game.promptConfirm({ player, title: 'このポケモンを山札にもどしますか？', purpose: 'optional-return', cpuAnswer: () => cpuSmart(game, player) && cpuShouldRetire(game, player, attacker), callback: yes => { if (yes) shuffleIntoDeck(game, attacker); } });
}));
rule(/^相手のベンチポケモンを(\d+)匹選び、そのポケモンと、ついているすべてのカードを、山札にもどして切る$/, m => after(ctx => {
    const { game, player, opponent } = ctx;
    // 効果を受けないポケモンは選べない（山札にもどす関数は本体にないので、ここで確かめる）
    const targets = opponent.bench.filter(pk => canAffect(ctx, pk, 'other'));
    const n = Math.min(Number(m[1]), targets.length);
    if (n === 0) return;
    game.promptPokemon({
        player,
        pokemon: targets,
        min: n,
        max: n,
        title: '山札にもどす相手のベンチポケモンを選ぶ',
        purpose: 'boss-target',
        callback: selected => selected.forEach(pk => shuffleIntoDeck(game, pk))
    });
}));

// --- ポケモンV で多い文 ---
rule(/^自分の手札が(\d+)枚になるように、山札を引く$/, m => after(ctx => {
    const count = Number(m[1]) - ctx.player.hand.length;
    if (count > 0) ctx.game.draw(ctx.player, count);
}));
rule(/^このポケモンの特殊状態をすべて回復する$/, () => after(ctx => ctx.game.clearSpecialConditions(ctx.attacker)));
rule(/^おたがいのバトルポケモンを、それぞれねむりにする$/, () => after(ctx => {
    ctx.game.addCondition(ctx.attacker, 'asleep');
    if (canAffect(ctx, ctx.defender, 'condition')) ctx.game.addCondition(ctx.defender, 'asleep');
}));
rule(/^次の相手の番、このワザを受けた(たねポケモン|進化ポケモン)は、ワザが使えない$/, m => after(ctx => {
    if (!canAffect(ctx, ctx.defender)) return;
    if ((ctx.game.topCard(ctx.defender).stage === 0) === (m[1] === 'たねポケモン')) ctx.game.addEffect(ctx.defender, 'cannotAttack', ctx.game.turn + 1);
}));
rule(/^コインを(\d+)回投げ、すべてオモテなら、(.+)$/, m => {
    const inner = compileSentence(m[2]);
    if (!inner) return null;
    const times = Number(m[1]);
    return {
        phase: inner.phase,
        run: ctx => { if (flipCoins(ctx.game, times) === times) inner.run(ctx); },
        expected: inner.expected && ((ctx, damage) => damage + (inner.expected(ctx, damage) - damage) / 2 ** times)
    };
});
// 好きなだけトラッシュして、その枚数×Nダメージ（ダメージの前に選ぶ）
function discardForDamage(ctx, entries, each, add) {
    const { game, player } = ctx;
    const base = add ? ctx.damage : 0;
    if (entries.length === 0) {
        ctx.damage = base;
        return;
    }
    game.promptCards({
        player,
        cards: entries.map(entry => entry.inst),
        min: 0,
        max: entries.length,
        title: 'トラッシュするエネルギーを選ぶ（多いほどダメージが大きい）',
        purpose: 'discard-own-energy',
        cpuAnswer: () => entries.map((entry, index) => index),
        callback: selected => {
            const count = selected.filter(inst => {
                const entry = entries.find(item => item.inst === inst);
                return entry && game.removeEnergy(entry.pokemon, inst, 'discard');
            }).length;
            ctx.damage = base + count * each;
        }
    });
}
const energyEntries = (game, pokemons, type = null) => pokemons.flatMap(pokemon => (type ? game.energiesOfType(pokemon, type) : pokemon.energies)
    .map(inst => ({ pokemon, inst })));
rule(new RegExp(`^このポケモンについている${TYPE_PATTERN}エネルギーを好きなだけトラッシュし、その枚数×(\\d+)ダメージ(追加)?$`), m => {
    const type = TYPE_WORDS[m[1]];
    return before(ctx => discardForDamage(ctx, energyEntries(ctx.game, [ctx.attacker], type), Number(m[2]), Boolean(m[3])));
});
rule(/^自分の場のポケモンについているエネルギーを好きなだけトラッシュし、その枚数×(\d+)ダメージ(追加)?$/, m =>
    before(ctx => discardForDamage(ctx, energyEntries(ctx.game, ctx.game.inPlay(ctx.player)), Number(m[1]), Boolean(m[2]))));
// 相手の手札を見て、トレーナーズ（種類）を1枚選び、トラッシュする
rule(/^相手の手札を見て、その中からトレーナーズを(\d+)枚選び、トラッシュする$/, m => after(ctx => {
    const { game, player, opponent } = ctx;
    ctx.game.revealHand(opponent, player);
    const cards = opponent.hand.filter(inst => game.cardOf(inst).kind === 'trainer');
    const n = Math.min(Number(m[1]), cards.length);
    if (n === 0) return;
    game.promptCards({
        player,
        cards,
        min: n,
        max: n,
        title: `相手の手札からトラッシュするトレーナーズを${n}枚選ぶ`,
        purpose: 'discard-opponent-hand',
        callback: selected => {
            selected.forEach(inst => game.moveCard(opponent.hand, opponent.discard, inst));
            game.log(`${opponent.name}の手札の${selected.map(inst => game.cardName(inst)).join('と')}がトラッシュされた`);
        }
    });
}));
rule(/^相手の手札を見て、その中にあるトレーナーズの枚数×(\d+)ダメージ$/, m => {
    const each = Number(m[1]);
    const value = ctx => ctx.opponent.hand.filter(inst => ctx.game.cardOf(inst).kind === 'trainer').length * each;
    return before(ctx => {
        ctx.game.revealHand(ctx.opponent, ctx.player);
        ctx.damage = value(ctx);
    }, (ctx, damage) => value(ctx) || damage * 0);
});
// 条件つきの効果（効果の文が読み替えられるときだけ。条件の文は condition の形）
rule(/^(.+?)なら、(.+)$/, m => {
    const test = condition(m[1]);
    if (!test) return null;
    const inner = compileSentence(m[2]);
    if (!inner || inner.phase !== 'after') return null;
    return after(ctx => { if (test(ctx)) inner.run(ctx); });
});

// --- ポケモンV で多い文（その2） ---
rule(/^次の相手の番、このワザを受けた「ポケモンV・GX」は、ワザが使えない$/, () => after(ctx => {
    if (canAffect(ctx, ctx.defender) && isV(ctx.game.topCard(ctx.defender))) ctx.game.addEffect(ctx.defender, 'cannotAttack', ctx.game.turn + 1);
}));
rule(/^おたがいのポケモン全員のHPを、それぞれ「(\d+)」回復する$/, m => after(ctx => {
    ctx.game.inPlay(ctx.player).forEach(pk => ctx.game.heal(pk, Number(m[1])));
    ctx.game.inPlay(ctx.opponent).forEach(pk => ctx.game.heal(pk, Number(m[1])));
}));
rule(/^相手のポケモン(\d+)匹に、それぞれダメカンを(\d+)個のせる$/, m => after(ctx => putCountersChosen(ctx, ctx.game.inPlay(ctx.opponent), Number(m[1]), Number(m[2]) * 10)));
// 自分のポケモンにダメージ・ダメカン（自分の効果なので、効果を受けないポケモンも対象）
function selfDamageChosen(ctx, list, count, amount) {
    const { game, player } = ctx;
    const n = Math.min(count, list.length);
    if (n === 0) return;
    const put = selected => selected.forEach(pk => game.putDamage(pk, amount));
    if (n === list.length) {
        put(list);
        return;
    }
    game.promptPokemon({ player, pokemon: list, min: n, max: n, title: `${amount}ダメージを受ける自分のポケモンを${n}匹選ぶ`, purpose: 'self-damage-target', callback: put });
}
rule(/^自分のポケモン(\d+)匹にも、(\d+)ダメージ$/, m => after(ctx => selfDamageChosen(ctx, ctx.game.inPlay(ctx.player), Number(m[1]), Number(m[2]))));
rule(/^自分のポケモン(\d+)匹に、ダメカンを(\d+)個のせる$/, m => after(ctx => selfDamageChosen(ctx, ctx.game.inPlay(ctx.player), Number(m[1]), Number(m[2]) * 10)));
rule(/^のぞむなら、このポケモンと、ついているすべてのカードを、手札にもどす$/, () => after(ctx => ctx.game.promptConfirm({
    player: ctx.player,
    title: 'このポケモンと、ついているすべてのカードを手札にもどしますか？',
    purpose: 'attack-optional',
    callback: yes => { if (yes) ctx.game.returnToHand(ctx.player, ctx.attacker); }
})));

// ===== 読み替え =====

// 2つの文で1つの効果になるものは、区切る前に1つの文にまとめる
const JOINS = [
    [/のぞむなら、(\d+)ダメージ追加。その場合、このポケモンにも(\d+)ダメージ/g, 'のぞむなら、$1ダメージ追加し、このポケモンにも$2ダメージ'],
    [/相手のバトルポケモンが持つワザを1つ選ぶ。次の相手の番、このワザを受けたポケモンは、選ばれたワザが使えない/g,
        '相手のバトルポケモンが持つワザを1つ選び、次の相手の番、このワザを受けたポケモンは、そのワザが使えない']
];

// 文を区切る（[ ] の中の「。」では区切らない）
function splitSentences(text) {
    const sentences = [];
    let depth = 0;
    let current = '';
    for (const ch of text) {
        if (ch === '[' || ch === '(') depth++;
        if (ch === ']' || ch === ')') depth--;
        if (ch === '。' && depth === 0) {
            if (current) sentences.push(current);
            current = '';
            continue;
        }
        current += ch;
    }
    if (current) sentences.push(current);
    return sentences.map(sentence => sentence.replace(/^その後、/, '').replace(/^その場合、/, ''));
}

// extraRules：RULES で読み替えられないときに、後ろで試す規則（attack-extra.js）
export function compileSentence(sentence, extraRules = []) {
    for (const { re, make } of extraRules.length ? [...RULES, ...extraRules] : RULES) {
        const m = sentence.match(re);
        if (!m) continue;
        const step = make(m);
        if (step) return step;
    }
    return null;
}

function prepare(text) {
    let normalized = normalizeText(text).replace(/\{([GRWLPFDMCN])\}/g, '[$1]').replace(/\[(草|炎|水|雷|超|闘|悪|鋼|ドラゴン|無色)\]/g, '$1');
    REMINDERS.forEach(re => { normalized = normalized.replace(re, ''); });
    JOINS.forEach(([re, joined]) => { normalized = normalized.replace(re, joined); });
    return normalized;
}

// ワザの効果の文 → { before, after, expected, firstTurnOk, canUse }。読み替えられなければ null
export function compileAttackText(text, extraRules = []) {
    const sentences = splitSentences(prepare(text));
    const steps = [];
    for (const sentence of sentences) {
        const step = compileSentence(sentence, extraRules);
        if (!step) return null;
        steps.push(step);
    }
    const phase = name => steps.filter(step => step.phase === name);
    const runAll = list => list.length === 0 ? undefined : ctx => ctx.game.runNext(...list.map(step => () => { if (!ctx.failed) step.run(ctx); }));
    const estimators = steps.filter(step => step.expected);
    const flags = Object.fromEntries(phase('flag').map(step => [step.flag, step.value ?? true]));
    return {
        ...flags,
        before: runAll(phase('before')),
        after: runAll(phase('after')),
        expected: estimators.length === 0 ? undefined : ctx => estimators.reduce((damage, step) => step.expected(ctx, damage), ctx.damage)
    };
}

// 整えてから区切った文（attack-extra.js が、文全体で読み替えるのに使う）
export const sentencesOf = text => splitSentences(prepare(text));

// attack-effects.js の規則だけでは読み替えられない文（数えるときに使う）
export function unsupportedSentences(text) {
    return sentencesOf(text).filter(sentence => !compileSentence(sentence));
}
