/**
 * エクストラ（マーク E〜G）のスタジアムの効果（カードの名前で引く）。書き方は cards/HOOKS.md
 *
 * スタジアムの hooks の source.pokemon は null。おたがいに働くものは、持ち主を確かめずに値を返す
 * canUse / use：自分の番に1回使える効果（おたがいのプレイヤーが、それぞれ自分の番に使える）
 *
 * まだ書いていないスタジアム
 *   ロストシティ：ロストゾーンがない
 *   あくの塔・みずの塔：「いちげき」「れんげき」のポケモンを見分ける印が、カードのデータにない
 *   災いの荒野・災いの雪山：文の「たねポケモン（ポケモンをのぞく）」はタイプの記号が抜けていて、どのタイプか確かめられない（危ない廃墟と同じ）
 *
 * 割り切り
 *   嵐の山脈は game.canBePutOnBench で選ぶ（版3まではたねポケモンだけ。版4からは進化ポケモンも出せる）。ボウルタウンは文のとおりたねポケモンだけ
 */

import {
    isBasicPokemon, isPokemon, isBasicEnergy, hasRule, isActive,
    canDraw, deckHas, cardsIn, hasIn, damagedPokemon, healAll, searchToHand, pickPokemon
} from './efg-common.js';

// 場で条件に合うポケモンの数（自分 − 相手）。CPU が出したいかの目安
function countDiff(game, player, test) {
    const count = p => game.inPlay(p).filter(pokemon => test(game.topCard(pokemon), pokemon)).length;
    return count(player) - count(game.opponentOf(player));
}

// ポケモンに、条件に合うタイプのエネルギーがついているか（どのタイプにもなる特殊エネルギーも数える）
function hasEnergyOfType(game, pokemon, types) {
    return game.energyUnits(pokemon).some(unit => unit === 'any' || unit.split('|').some(type => types.includes(type)));
}

// ダメカンをのせた後、きぜつを確かめる
function putCounters(game, pokemon, counters) {
    game.putDamage(pokemon, counters * 10);
    game.runNext(() => game.checkKnockouts());
}

// 自分の番ごとに1回、手札の基本エネルギーを1枚トラッシュするスタジアムのための手札のエネルギー
const handEnergies = (game, player, type) => cardsIn(game, player.hand, card => isBasicEnergy(card, type));

export const TRAINER_EFFECTS = {
    'エイチ湖': {
        // おたがいの [W] または [F] エネルギーがついているポケモンが、相手のポケモンから受けるワザのダメージは「-20」される
        hooks: {
            damageTaken: (game, source, ctx, target) => (hasEnergyOfType(game, target, ['water', 'fighting']) ? -20 : 0)
        },
        cpuWants: (game, player) => countDiff(game, player, (card, pokemon) => hasEnergyOfType(game, pokemon, ['water', 'fighting'])) >= 0
    },
    'レッスンスタジオ': {
        // おたがいの1進化ポケモンが使うワザの、相手のバトルポケモンへのダメージは「+10」される
        hooks: {
            damageDealt: (game, source, ctx, target) => (game.topCard(ctx.attacker).stage === 1 && isActive(game, target) ? 10 : 0)
        },
        cpuWants: (game, player) => countDiff(game, player, card => card.stage === 1) >= 0
    },
    'ポケモンリーグ本部': {
        // おたがいの場のたねポケモンがワザを使うためのエネルギーは、それぞれ {C} エネルギー1個ぶん多くなる
        hooks: {
            attackCost: (game, source, pokemon, attack, cost) => (game.topCard(pokemon).stage === 0 ? [...cost, 'colorless'] : undefined)
        },
        cpuWants: (game, player) => countDiff(game, player, card => card.stage === 0) <= 0
    },
    'ビーチコート': {
        // おたがいのたねポケモン全員のにげるためのエネルギーは、それぞれ1個ぶん少なくなる
        hooks: {
            retreatCost: (game, source, pokemon) => (game.topCard(pokemon).stage === 0 ? -1 : 0)
        },
        cpuWants: (game, player) => countDiff(game, player, card => card.stage === 0 && card.retreat > 0) >= 0
    },
    '頂への雪道': {
        // おたがいの場の「ルールを持つポケモン」の特性は、すべてなくなる
        hooks: {
            suppressAbility: (game, source, pokemon) => hasRule(game.topCard(pokemon))
        },
        cpuWants: (game, player) => countDiff(game, player, card => hasRule(card) && Boolean(card.ability)) <= 0
    },
    'シンオウ神殿': {
        // おたがいの場のポケモンについている特殊エネルギーの効果はすべてなくなり、[C] エネルギー1個ぶんとしてはたらく（game.specialEnergyNullified）
        nullifiesSpecialEnergy: true,
        hooks: {},
        cpuWants: (game, player) => {
            const count = p => game.inPlay(p).reduce((sum, pokemon) => sum + pokemon.energies.filter(inst => !game.cardOf(inst).basic).length, 0);
            return count(player) <= count(game.opponentOf(player));
        }
    },
    '崩れたスタジアム': {
        // おたがいのプレイヤーがベンチに出せるポケモンの数は、4匹になる（場に出たとき、多いベンチは、4匹になるまでトラッシュする）
        hooks: {
            benchLimit: () => 4
        },
        cpuWants: (game, player) => player.bench.length <= 4 && game.opponentOf(player).bench.length >= 4
    },
    'スケーターズパーク': {
        // おたがいのバトルポケモンがにげるとき、トラッシュするエネルギーが基本エネルギーなら、トラッシュせず、自分の手札にもどす（game.retreat が見る）
        hooks: {
            retreatEnergyToHand: () => true
        },
        cpuWants: () => true
    },
    '大口の沼': {
        // おたがいのプレイヤーは、それぞれ、手札からたねポケモンをベンチに出すたび、そのポケモンにダメカンを2個のせる
        hooks: {
            onBasicPlayedFromHand: (game, source, player, pokemon) => putCounters(game, pokemon, 2)
        }
    },
    '災いの荒野': {
        // おたがいのたねポケモン（[F]ポケモンをのぞく）全員のにげるためのエネルギーは、それぞれ1個ぶん多くなる
        hooks: {
            retreatCost: (game, source, pokemon) => (game.topCard(pokemon).stage === 0 && !game.typesOf(pokemon).includes('fighting') ? 1 : 0)
        },
        cpuWants: (game, player) => countDiff(game, player, (card, pokemon) => card.stage === 0 && !game.typesOf(pokemon).includes('fighting')) <= 0
    },
    '災いの雪山': {
        // おたがいのプレイヤーは、それぞれ、自分の手札からエネルギーをたねポケモン（[W]ポケモンをのぞく）につけるたび、そのポケモンにダメカンを2個のせる
        hooks: {
            onAttachEnergy: (game, source, player, pokemon) => {
                if (game.topCard(pokemon).stage === 0 && !game.typesOf(pokemon).includes('water')) putCounters(game, pokemon, 2);
            }
        },
        cpuWants: (game, player) => countDiff(game, player, (card, pokemon) => card.stage === 0 && !game.typesOf(pokemon).includes('water')) <= 0
    },
    'いにしえの墓地': {
        // おたがいのプレイヤーは、それぞれ、自分の手札からエネルギーをポケモン（[P]ポケモンをのぞく）につけるたび、そのポケモンにダメカンを2個のせる
        hooks: {
            onAttachEnergy: (game, source, player, pokemon) => {
                if (!game.typesOf(pokemon).includes('psychic')) putCounters(game, pokemon, 2);
            }
        },
        cpuWants: (game, player) => countDiff(game, player, (card, pokemon) => game.typesOf(pokemon).includes('psychic')) > 0
    },

    // ===== 自分の番に1回使える =====
    '未開の祭壇': {
        cpuWantsUse: (game, player) => player.deck.length > 15,
        // 山札を上から1枚見て、もとにもどしてよい。のぞむなら、そのカードをトラッシュする
        canUse: canDraw,
        use: (game, player) => {
            const top = player.deck[0];
            game.log(`${player.name}は山札の上のカードを見た`);
            game.log(`山札の上は${game.cardName(top)}`, { to: player.id });
            game.promptConfirm({
                player,
                title: `山札の上は「${game.cardName(top)}」。トラッシュしますか？`,
                card: top.id,
                purpose: 'choose-effect',
                cpuAnswer: g => player.hand.some(inst => g.cardName(inst) === g.cardName(top)),
                callback: yes => {
                    if (!yes) return;
                    game.moveCard(player.deck, player.discard, top);
                    game.log(`${player.name}は山札の上の${game.cardName(top)}をトラッシュした`);
                }
            });
        },
        cpuWants: () => true
    },
    '嵐の山脈': {
        // 自分の山札から [L] または [N] タイプのポケモンを1枚選び、ベンチに出してよい
        canUse: (game, player) => player.bench.length < game.benchLimit(player) && deckHas(game, player, card => game.canBePutOnBench(card) && ['lightning', 'dragon'].includes(card.type)),
        use: (game, player) => game.benchFromDeck(player, card => game.canBePutOnBench(card) && ['lightning', 'dragon'].includes(card.type), 1, 'bench-basic'),
        cpuWants: (game, player) => countDiff(game, player, card => ['lightning', 'dragon'].includes(card.type)) >= 0,
        cpuWantsUse: (game, player) => player.bench.length < 4
    },
    'ボウルタウン': {
        // 自分の山札からたねポケモン（「ルールを持つポケモン」をのぞく）を1枚選び、ベンチに出してよい
        canUse: (game, player) => player.bench.length < game.benchLimit(player) && deckHas(game, player, card => isBasicPokemon(card) && !hasRule(card)),
        use: (game, player) => game.benchFromDeck(player, card => isBasicPokemon(card) && !hasRule(card), 1, 'bench-basic'),
        cpuWants: () => true,
        cpuWantsUse: (game, player) => player.bench.length < 4
    },
    'テーブルシティ': {
        // コインを1回投げてよい。オモテなら、自分の山札からポケモンを1枚選び、相手に見せて、手札に加える
        canUse: canDraw,
        use: (game, player) => {
            if (game.flipCoin()) searchToHand(game, player, isPokemon, 1, '手札に加えるポケモンを選ぶ', 'search-pokemon');
        },
        cpuWants: () => true,
        cpuWantsUse: (game, player) => deckHas(game, player, isPokemon)
    },
    'タウンデパート': {
        // 自分の山札から「ポケモンのどうぐ」を1枚選び、相手に見せて、手札に加えてよい
        canUse: (game, player) => deckHas(game, player, card => card.trainerType === 'tool'),
        use: (game, player) => searchToHand(game, player, card => card.trainerType === 'tool', 1, '手札に加える「ポケモンのどうぐ」を選ぶ'),
        cpuWants: () => true,
        cpuWantsUse: () => true
    },
    'サイクリングロード': {
        // 自分の手札から基本エネルギーを1枚トラッシュするなら、自分の山札を1枚引いてよい
        canUse: (game, player) => canDraw(game, player) && handEnergies(game, player).length > 0,
        use: (game, player) => game.promptCards({
            player,
            cards: handEnergies(game, player),
            min: 1,
            max: 1,
            title: 'トラッシュする基本エネルギーを選ぶ',
            purpose: 'supporter-discard-hand',
            callback: ([inst]) => {
                game.moveCard(player.hand, player.discard, inst);
                game.log(`${player.name}は${game.cardName(inst)}をトラッシュした`);
                game.draw(player, 1);
            }
        }),
        cpuWants: () => true,
        cpuWantsUse: (game, player) => handEnergies(game, player).length >= 2 && player.deck.length > 5
    },
    'コトブキムラ': {
        // 番が終わるので、手札が少なく、山札に余裕があるときだけ
        cpuWantsUse: (game, player) => player.hand.length <= 3 && player.deck.length >= 10,
        // 自分の手札をすべて山札にもどして切ってよい。その場合、自分の山札を5枚引く。この効果を使ったなら、自分の番は終わる
        canUse: (game, player) => canDraw(game, player) || player.hand.length > 0,
        use: (game, player) => {
            game.shuffleHandIntoDeck(player);
            game.draw(player, 5);
            game.endTurnByEffect(player);
        },
        cpuWants: () => true
    },
    '月明かりの丘': {
        // 自分の手札から基本[P]エネルギーを1枚トラッシュするなら、自分のポケモン全員のHPを、それぞれ「30」回復してよい
        canUse: (game, player) => handEnergies(game, player, 'psychic').length > 0 && damagedPokemon(game, player).length > 0,
        use: (game, player) => game.promptCards({
            player,
            cards: handEnergies(game, player, 'psychic'),
            min: 1,
            max: 1,
            title: 'トラッシュする基本[超]エネルギーを選ぶ',
            purpose: 'supporter-discard-hand',
            callback: ([inst]) => {
                game.moveCard(player.hand, player.discard, inst);
                game.log(`${player.name}は${game.cardName(inst)}をトラッシュした`);
                healAll(game, player, 30);
            }
        }),
        cpuWants: (game, player) => countDiff(game, player, card => card.type === 'psychic') >= 0,
        cpuWantsUse: (game, player) => damagedPokemon(game, player).reduce((sum, pokemon) => sum + Math.min(30, pokemon.damage), 0) >= 60
    },
    '結晶の洞窟': {
        // 自分の [M] ポケモンと [N] ポケモン全員のHPを、それぞれ「30」回復してよい
        canUse: (game, player) => healable(game, player).length > 0,
        use: (game, player) => healable(game, player).forEach(pokemon => game.heal(pokemon, 30)),
        cpuWants: (game, player) => countDiff(game, player, card => ['metal', 'dragon'].includes(card.type)) >= 0,
        cpuWantsUse: () => true
    },
    'マグマの滝壺': {
        // 自分のトラッシュから [R] エネルギーを1枚選び、自分のベンチの [R] ポケモンにつけてよい。その場合、つけたポケモンにダメカンを2個のせる
        canUse: (game, player) => hasIn(game, player.discard, card => isBasicEnergy(card, 'fire')) && fireBench(game, player).length > 0,
        use: (game, player) => {
            const energies = cardsIn(game, player.discard, card => isBasicEnergy(card, 'fire'));
            game.promptCards({
                player,
                cards: energies,
                min: 1,
                max: 1,
                title: 'ベンチの[炎]ポケモンにつける基本[炎]エネルギーを選ぶ',
                purpose: 'discard-energy-pick',
                callback: ([inst]) => {
                    const targets = fireBench(game, player);
                    game.removeCard(player.discard, inst);
                    pickPokemon(game, player, targets, {
                        title: `${game.cardName(inst)}をつけるポケモンを選ぶ（ダメカンを2個のせる）`,
                        purpose: 'attach-energy-target',
                        extra: { energy: inst },
                        then: target => {
                            game.attachFromOutside(target, inst);
                            putCounters(game, target, 2);
                        }
                    });
                }
            });
        },
        cpuWants: (game, player) => countDiff(game, player, card => card.type === 'fire') >= 0,
        cpuWantsUse: (game, player) => fireBench(game, player).some(pokemon => game.maxHp(pokemon) - pokemon.damage > 60)
    }
};

// 結晶の洞窟で回復できるポケモン
function healable(game, player) {
    return damagedPokemon(game, player).filter(pokemon => ['metal', 'dragon'].includes(game.topCard(pokemon).type));
}

// 自分のベンチの [R] ポケモン
function fireBench(game, player) {
    return player.bench.filter(pokemon => game.typesOf(pokemon).includes('fire') && !game.stadiumIgnored(pokemon));
}
