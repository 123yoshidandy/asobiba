/**
 * エクストラ（マーク E〜G）のサポートの効果（カードの名前で引く）。書き方は cards/HOOKS.md
 *
 * canPlay は手札から出す前に呼ぶ（このカード自身はまだ手札にある）。play のときは、このカードはもう手札にない
 * cpuWants も手札から出す前に呼ぶので、手札の枚数は handSize（このカードをのぞいた枚数）で見る
 *
 * まだ書いていないサポート
 *   マスタード いちげきのかた・マスタード れんげきのかた・ズミ・カミツレのきらめき・ポッドとデントとコーン：
 *     「いちげき」「れんげき」「フュージョン」のポケモンを見分ける印が、カードのデータにない
 */

import { shuffle } from '../../random.js';
import {
    isPokemon, isBasicPokemon, isEvolutionPokemon, isEnergyCard, isBasicEnergy, isSpecialEnergy, isTrainerCard,
    hasRule, isPokemonEx, isPokemonV,
    handSize, canDraw, names, allIndices, topIndices, cpuAll, discardScore, cpuDiscardFromHand,
    deckHas, handHas, cardsIn, hasIn, damagedPokemon, drawUntil, knockedOutLastTurn, isSecondPlayersFirstTurn,
    canAffectByTrainer, affectableOpponents, gustTargets, gustOpponent, opponentSwitchesItself, cpuWantsGust,
    movableFromDiscard, searchToHand, searchGroupsToHand, discardToHand, discardGroupsToHand, discardGroupsToDeck,
    lookTopToHand, discardFromHand, pickPokemon, attachFromOutsideTo
} from './efg-common.js';
import { needsUnitChoice, chooseEnergyUpTo, cpuSmart, cpuEnergyMove, cpuUsableFromDiscard } from '../attack-effects.js';

const SUPPORTER = 'supporter';

// ===== 型 =====

// 山札を amount 枚引く（extra：引く枚数に足す）
function draws(amount, { extra = () => 0, cpuHand = 4 } = {}) {
    return {
        canPlay: canDraw,
        play: (game, player) => game.draw(player, amount + extra(game, player)),
        cpuWants: (game, player) => handSize(player) <= cpuHand && player.deck.length > amount + 4
    };
}

// 手札をすべて山札にもどして切り、count 枚引く
function refresh(count, { canPlay = () => true, cpuWants, after } = {}) {
    return {
        canPlay: (game, player) => canPlay(game, player),
        play: (game, player) => {
            game.shuffleHandIntoDeck(player);
            game.draw(player, count(game, player));
            after?.(game, player);
        },
        cpuWants: cpuWants ?? ((game, player) => handSize(player) <= 3 && player.deck.length > 8)
    };
}

// 手札が count 枚になるように山札を引く
function drawUntilCount(count) {
    return {
        canPlay: canDraw,
        play: (game, player) => drawUntil(game, player, count(game, player)),
        cpuWants: (game, player) => handSize(player) <= count(game, player) - 3 && player.deck.length > 8
    };
}

// 山札から条件に合うカードを max 枚まで手札に加える
function searchSupporter({ filter, max, title, canPlay }) {
    return {
        canPlay: (game, player) => canDraw(game, player) && (canPlay ? canPlay(game, player) : true),
        play: (game, player) => searchToHand(game, player, filter, max, title),
        cpuWants: (game, player) => deckHas(game, player, filter)
    };
}

// 山札を上から count 枚見て、条件に合うカードを手札に加える
function lookSupporter({ count, filter = () => true, max, title, canPlay, discardFirst }) {
    return {
        canPlay: (game, player) => canDraw(game, player) && (canPlay ? canPlay(game, player) : true),
        play: (game, player) => {
            const look = () => lookTopToHand(game, player, { count, filter, max, title });
            if (discardFirst) discardFirst(game, player, look);
            else look();
        },
        cpuWants: (game, player) => player.deck.slice(0, count).some(inst => filter(game.cardOf(inst)))
            && (!canPlay || canPlay(game, player)) && (!discardFirst || handSize(player) >= 2)
    };
}

// 相手のベンチポケモンを呼び出す
function bossOrders(name) {
    return {
        canPlay: (game, player) => gustTargets(game, player, SUPPORTER).length > 0,
        play: (game, player) => gustOpponent(game, player, SUPPORTER),
        cpuWants: (game, player) => cpuWantsGust(game, player, SUPPORTER)
    };
}

// 博士の研究：手札をすべてトラッシュし、山札を7枚引く
const professorsResearch = {
    canPlay: canDraw,
    play: (game, player) => {
        game.discardHand(player);
        game.draw(player, 7);
    },
    cpuWants: (game, player) => handSize(player) <= 3 && player.deck.length > 10
};

// 自分の場のポケモンについている基本エネルギーがトラッシュにあるか（つけ先がある）
const hasBasicEnergyInDiscard = (game, player, type) => movableFromDiscard(game, player, card => isBasicEnergy(card, type)).length > 0;

// トラッシュの基本エネルギーを1枚選び、つけるポケモンを選んでつける（filter：つけられるポケモン）
function attachBasicFromDiscard(game, player, { type, filter = () => true, title, then = () => {} }) {
    const energies = movableFromDiscard(game, player, card => (type ? isBasicEnergy(card, type) : isBasicEnergy(card)));
    const targets = game.inPlay(player).filter(pokemon => filter(pokemon));
    if (energies.length === 0 || targets.length === 0) {
        then(null);
        return;
    }
    game.promptCards({
        player,
        cards: energies,
        min: 1,
        max: 1,
        title,
        purpose: 'discard-energy-pick', energyTargets: targets,
        callback: ([inst]) => {
            game.removeCard(player.discard, inst);
            attachFromOutsideTo(game, player, inst, targets, `${game.cardName(inst)}をつけるポケモンを選ぶ`, then);
        }
    });
}

// 場のポケモンを手札にもどした後、きぜつ・バトル場の補充を確かめる
const afterRemoval = game => game.runNext(() => game.checkKnockouts());

// 手札をオモテにして見せ合う・相手の手札を見る
const lookOpponentHand = (game, player) => {
    const opponent = game.opponentOf(player);
    game.revealHand(opponent, player);
    return opponent;
};

export const TRAINER_EFFECTS = {
    // ===== 山札を引く =====
    'シンオウの仲間たち': draws(3),
    'ヒスイの仲間たち': draws(3),
    'ガラルの仲間たち': draws(3),
    'ススキ': draws(2, { extra: (game, player) => (player.active && game.topCard(player.active).name.includes('ヒスイ') ? 2 : 0) }),
    'ハヤト': draws(2, { extra: (game, player) => (game.stadium && game.stadium.owner === player.id ? 2 : 0) }),
    'センリ': draws(2, { extra: (game, player) => {
        const active = game.opponentOf(player).active;
        return active && isPokemonEx(game.topCard(active)) ? 2 : 0;
    } }),
    'ドクター': draws(2, { extra: (game, player) => {
        const active = game.opponentOf(player).active;
        return active && game.topCard(active).rule === 'vmax' ? 2 : 0;
    } }),
    'スクールガール': draws(2, { extra: (game, player) => ([6, 4, 2].includes(game.opponentOf(player).prizes.length) ? 2 : 0) }),
    'ダンサー': draws(2, { extra: (game, player) => (isSecondPlayersFirstTurn(game, player) ? 3 : 0) }),
    'ミクリ': {
        // 自分の山札を3枚引く。相手は、のぞむなら、山札を1枚引く。その場合、自分は、さらに山札を1枚引く
        canPlay: canDraw,
        play: (game, player) => {
            const opponent = game.opponentOf(player);
            game.draw(player, 3);
            if (opponent.deck.length === 0) return;
            game.promptConfirm({
                player: opponent,
                title: 'ミクリ：山札を1枚引きますか？（引くと、相手はさらに1枚引く）',
                purpose: 'choose-effect',
                cpuAnswer: () => false,
                callback: yes => {
                    if (!yes) return;
                    game.draw(opponent, 1);
                    game.draw(player, 1);
                }
            });
        },
        cpuWants: (game, player) => handSize(player) <= 4 && player.deck.length > 7
    },
    'ジンダイ': {
        // このカードは、自分の手札がこのカード1枚だけのときにしか使えない。おたがいのベンチポケモンの数ぶん、自分の山札を引く
        canPlay: (game, player) => player.hand.length === 1 && canDraw(game, player),
        cannotPlayReason: '手札がこのカード1枚だけではないので使えません',
        play: (game, player) => game.draw(player, player.bench.length + game.opponentOf(player).bench.length),
        cpuWants: (game, player) => player.bench.length + game.opponentOf(player).bench.length >= 4
    },
    'さぎょういん': {
        // 自分の山札を3枚引く。場に出ているスタジアムをトラッシュする
        canPlay: canDraw,
        play: (game, player) => {
            game.draw(player, 3);
            game.discardStadium();
        },
        cpuWants: (game, player) => handSize(player) <= 4 && player.deck.length > 6 && (!game.stadium || game.stadium.owner !== player.id)
    },
    'ペリーラ': {
        // 自分の手札が、相手の手札の枚数より1枚多くなるように、山札を引く
        canPlay: canDraw,
        play: (game, player) => drawUntil(game, player, game.opponentOf(player).hand.length + 1),
        cpuWants: (game, player) => game.opponentOf(player).hand.length + 1 - handSize(player) >= 3 && player.deck.length > 8
    },
    'コルニの気合い': drawUntilCount(() => 6),
    'シロナの覇気': drawUntilCount((game, player) => (knockedOutLastTurn(game, player) ? 8 : 5)),
    'グルーシャ': drawUntilCount((game, player) => (game.inPlay(player).some(pokemon => pokemon.energies.length > 0) ? 5 : 7)),
    'シバ': refresh((game, player) => (knockedOutLastTurn(game, player) ? 7 : 4)),
    'モノマネむすめ': refresh((game, player) => game.opponentOf(player).hand.length, {
        cpuWants: (game, player) => game.opponentOf(player).hand.length >= handSize(player) + 3 && player.deck.length > 10
    }),
    'パラソルおねえさん': refresh((game, player) => (isSecondPlayersFirstTurn(game, player) ? 8 : 4)),
    'ツツジ': {
        // このカードは、相手のサイドの残り枚数が3枚以下のときにしか使えない。おたがいのプレイヤーは、それぞれ手札をすべて山札にもどして切る。その後、自分は6枚、相手は2枚、山札を引く
        canPlay: (game, player) => game.opponentOf(player).prizes.length <= 3,
        cannotPlayReason: '相手のサイドの残り枚数が3枚以下ではないので使えません',
        play: (game, player) => {
            const opponent = game.opponentOf(player);
            [player, opponent].forEach(p => game.shuffleHandIntoDeck(p));
            game.draw(player, 6);
            game.draw(opponent, 2);
        },
        cpuWants: (game, player) => handSize(player) <= 2
    },
    'シュウメイ': refresh(() => 7, {
        // このカードは、相手のバトルポケモンがどくのときにしか使えない
        canPlay: (game, player) => Boolean(game.opponentOf(player).active) && game.hasCondition(game.opponentOf(player).active, 'poisoned')
    }),
    'カエデ': {
        // 番が終わるので、ワザを使えず、つけるエネルギーもなく、手札が少ないときだけ
        cpuWants: (game, player) => !canAttackNow(game, player) && handSize(player) <= 2
            && (game.turnState.energyAttached || !player.hand.some(inst => game.cardOf(inst).kind === 'energy')),
        // このカードを使ったら、自分の番は終わる。自分の手札をすべて山札にもどして切る。その後、山札を8枚引く
        canPlay: () => true,
        play: (game, player) => {
            game.shuffleHandIntoDeck(player);
            game.draw(player, 8);
            game.endTurnByEffect(player);
        }
    },
    '博士の研究（ナナカマド博士）': professorsResearch,
    '博士の研究（オーリム博士）': professorsResearch,
    '博士の研究（フトゥー博士）': professorsResearch,
    'コルサ': {
        // 自分の手札を数えたあと、すべて山札にもどして切る。その後、もどした枚数より1枚多くなるように、山札を引く
        canPlay: () => true,
        play: (game, player) => {
            const count = player.hand.length;
            game.shuffleHandIntoDeck(player);
            game.draw(player, count + 1);
        },
        cpuWants: (game, player) => handSize(player) <= 2 && player.deck.length > 8
    },
    'デンボク': {
        // 自分の手札を1枚選び、残りの手札をすべてトラッシュする。その後、山札を4枚引く（自分の手札がこのカード1枚だけなら使えない）
        canPlay: (game, player) => handSize(player) >= 1,
        cannotPlayReason: '手札がこのカード1枚だけなので使えません',
        play: (game, player) => game.promptCards({
            player,
            cards: player.hand,
            min: 1,
            max: 1,
            title: '手札に残すカードを1枚選ぶ',
            purpose: 'keep-hand',
            cpuAnswer: (g, prompt) => topIndices(prompt.cards, inst => -discardScore(g, player, inst), 1),
            callback: ([keep]) => {
                const others = player.hand.filter(inst => inst !== keep);
                others.forEach(inst => game.moveCard(player.hand, player.discard, inst));
                game.log(`${player.name}は手札を${others.length}枚トラッシュした`);
                game.draw(player, 4);
            }
        }),
        cpuWants: (game, player) => handSize(player) <= 3 && player.deck.length > 8
    },
    'キハダ': {
        // 自分の手札を1枚選び、山札の下にもどす。その後、自分の手札が5枚になるように、山札を引く（手札がこのカード1枚だけなら使えない）
        canPlay: (game, player) => handSize(player) >= 1,
        cannotPlayReason: '手札がこのカード1枚だけなので使えません',
        play: (game, player) => game.promptCards({
            player,
            cards: player.hand,
            min: 1,
            max: 1,
            title: '山札の下にもどす手札を1枚選ぶ',
            purpose: 'supporter-discard-hand',
            cpuAnswer: cpuDiscardFromHand,
            callback: ([inst]) => {
                game.moveCard(player.hand, player.deck, inst);
                game.log(`${player.name}は手札を1枚、山札の下にもどした`);
                drawUntil(game, player, 5);
            }
        }),
        cpuWants: (game, player) => handSize(player) >= 1 && handSize(player) <= 3 && player.deck.length > 8
    },
    'カトレア': {
        // 自分の手札を好きなだけ選び、好きな順番に入れ替えて、山札の下にもどす。その後、もどした枚数ぶん、自分の山札を引く
        canPlay: () => true,
        play: (game, player) => {
            if (player.hand.length === 0) return;
            game.promptCards({
                player,
                cards: player.hand,
                min: 0,
                max: player.hand.length,
                title: '山札の下にもどす手札を、下にもどす順に選ぶ（もどさないなら選ばない）',
                purpose: 'supporter-discard-any',
                cpuAnswer: (g, prompt) => topIndices(prompt.cards, inst => discardScore(g, player, inst), Math.min(3, prompt.cards.length)),
                callback: selected => {
                    selected.forEach(inst => game.moveCard(player.hand, player.deck, inst));
                    if (selected.length) game.log(`${player.name}は手札を${selected.length}枚、山札の下にもどした`);
                    game.draw(player, selected.length);
                }
            });
        },
        cpuWants: (game, player) => handSize(player) >= 3 && handHas(game, player, card => card.kind === 'energy' || card.trainerType === 'stadium')
    },
    'アセロラの予感': {
        // 相手の手札を見て、その中にあるトレーナーズの枚数ぶん、自分の山札を引く
        canPlay: canDraw,
        play: (game, player) => {
            const opponent = lookOpponentHand(game, player);
            const count = cardsIn(game, opponent.hand, isTrainerCard).length;
            game.log(`${opponent.name}の手札のトレーナーズは${count}枚`);
            if (count > 0) game.draw(player, count);
        },
        cpuWants: (game, player) => game.opponentOf(player).hand.length >= 5 && player.deck.length > 8
    },
    'ネルケ': {
        // 相手の手札を見て、その中にあるサポートの枚数×2枚ぶん、自分の山札を引く
        canPlay: canDraw,
        play: (game, player) => {
            const opponent = lookOpponentHand(game, player);
            const count = cardsIn(game, opponent.hand, card => card.trainerType === 'supporter').length;
            game.log(`${opponent.name}の手札のサポートは${count}枚`);
            if (count > 0) game.draw(player, count * 2);
        },
        cpuWants: (game, player) => game.opponentOf(player).hand.length >= 5 && player.deck.length > 8
    },
    'タイサイ': {
        // おたがいのプレイヤーは、それぞれ、自分の手札をオモテにして、おたがいに見せ合う。自分の山札を3枚引く
        canPlay: canDraw,
        play: (game, player) => {
            const opponent = game.opponentOf(player);
            game.revealHand(opponent, player);
            game.revealHand(player, opponent);
            game.draw(player, 3);
        },
        cpuWants: (game, player) => handSize(player) <= 4 && player.deck.length > 7
    },
    'ナナミの手助け': {
        // 自分の山札を2枚引く。ウラになっている自分のサイドのオモテをすべて見てから、もとにもどす
        canPlay: canDraw,
        play: (game, player) => {
            game.draw(player, 2);
            const faceDown = player.prizes.filter(inst => !inst.faceUp);
            game.log(`${player.name}はウラのサイドをすべて見た`);
            game.log(`サイド：${faceDown.map(inst => game.cardName(inst)).join('・') || 'なし'}`, { to: player.id });
        },
        cpuWants: (game, player) => handSize(player) <= 4 && player.deck.length > 6
    },
    'オルティガ': {
        // 相手の手札を見て、その中から好きなカードを1枚選び、相手の山札の下にもどす。その後、相手はのぞむなら、山札を1枚引く
        canPlay: (game, player) => game.opponentOf(player).hand.length > 0,
        play: (game, player) => {
            const opponent = lookOpponentHand(game, player);
            if (opponent.hand.length === 0) return;
            game.promptCards({
                player,
                cards: opponent.hand,
                min: 1,
                max: 1,
                title: '相手の山札の下にもどすカードを選ぶ',
                purpose: 'discard-opponent-hand',
                cpuAnswer: (g, prompt) => topIndices(prompt.cards, inst => g.cardOf(inst).kind === 'pokemon' ? g.cardOf(inst).hp : (g.cardOf(inst).trainerType === 'supporter' ? 150 : 50), 1),
                callback: ([inst]) => {
                    game.moveCard(opponent.hand, opponent.deck, inst);
                    game.log(`${game.cardName(inst)}を相手の山札の下にもどした`);
                    if (opponent.deck.length === 0) return;
                    game.promptConfirm({
                        player: opponent,
                        title: 'オルティガ：山札を1枚引きますか？',
                        purpose: 'choose-effect',
                        cpuAnswer: () => true,
                        callback: yes => { if (yes) game.draw(opponent, 1); }
                    });
                }
            });
        },
        cpuWants: (game, player) => game.opponentOf(player).hand.length >= 4
    },

    // ===== 山札を探す・見る =====
    'ヒナツ': searchSupporter({ filter: card => isEvolutionPokemon(card) && !hasRule(card), max: 3, title: '手札に加える進化ポケモンを3枚まで選ぶ（「ルールを持つポケモン」をのぞく）' }),
    'ジニア': searchSupporter({ filter: isEvolutionPokemon, max: 2, title: '手札に加える進化ポケモンを2枚まで選ぶ' }),
    'ワタル': searchSupporter({ filter: isPokemon, max: 3, title: '手札に加えるポケモンを3枚まで選ぶ' }),
    'クラベル': searchSupporter({ filter: card => isBasicPokemon(card) && card.hp <= 120, max: 3, title: '手札に加えるHP120以下のたねポケモンを3枚まで選ぶ' }),
    '冒険家の発見': searchSupporter({ filter: isPokemonV, max: 3, title: '手札に加える「ポケモンV」を3枚まで選ぶ' }),
    'おじょうさま': searchSupporter({ filter: card => isBasicEnergy(card), max: 4, title: '手札に加える基本エネルギーを4枚まで選ぶ' }),
    'パルデアの学生': {
        // 自分の山札からポケモン（「ルールを持つポケモン」をのぞく）を1枚選び、手札に加える。手札に加えられる枚数は、トラッシュにある「パルデアの学生」（このカードをのぞく）の枚数ぶん多くなる
        canPlay: (game, player) => canDraw(game, player),
        play: (game, player) => {
            const extra = player.discard.filter(inst => game.cardName(inst) === 'パルデアの学生').length;
            searchToHand(game, player, card => isPokemon(card) && !hasRule(card), 1 + extra, `手札に加えるポケモンを${1 + extra}枚まで選ぶ（「ルールを持つポケモン」をのぞく）`);
        },
        cpuWants: (game, player) => deckHas(game, player, card => isPokemon(card) && !hasRule(card))
    },
    'カイ': {
        canPlay: canDraw,
        play: (game, player) => searchGroupsToHand(game, player, [
            { filter: card => isPokemon(card) && card.type === 'water', max: 1, title: '手札に加える[水]ポケモンを選ぶ' },
            { filter: card => card.trainerType === 'item', max: 1, title: '手札に加えるグッズを選ぶ' }
        ]),
        cpuWants: (game, player) => deckHas(game, player, card => isPokemon(card) && card.type === 'water')
    },
    'ペパー': {
        canPlay: canDraw,
        play: (game, player) => searchGroupsToHand(game, player, [
            { filter: card => card.trainerType === 'item', max: 1, title: '手札に加えるグッズを選ぶ' },
            { filter: card => card.trainerType === 'tool', max: 1, title: '手札に加える「ポケモンのどうぐ」を選ぶ' }
        ]),
        cpuWants: (game, player) => deckHas(game, player, card => card.trainerType === 'item') && deckHas(game, player, card => card.trainerType === 'tool')
    },
    'ピオニー': {
        // 自分の手札をすべてトラッシュし、自分の山札からトレーナーズを2枚まで選び、相手に見せて、手札に加える
        canPlay: canDraw,
        play: (game, player) => {
            game.discardHand(player);
            searchToHand(game, player, isTrainerCard, 2, '手札に加えるトレーナーズを2枚まで選ぶ');
        },
        cpuWants: (game, player) => handSize(player) <= 1 && deckHas(game, player, isTrainerCard)
    },
    'セキ': {
        // このカードは、自分の手札から [M] エネルギーを2枚トラッシュしなければ使えない。自分の山札から好きなカードを2枚まで選び、手札に加える
        canPlay: (game, player) => cardsIn(game, player.hand, card => isEnergyCard(card) && card.energyType === 'metal').length >= 2 && canDraw(game, player),
        cannotPlayReason: '手札に[鋼]エネルギーが2枚ないので使えません',
        play: (game, player) => discardFromHand(game, player, 2,
            () => searchToHand(game, player, () => true, 2, '手札に加えるカードを2枚まで選ぶ'),
            { filter: card => isEnergyCard(card) && card.energyType === 'metal', title: 'トラッシュする[鋼]エネルギーを2枚選ぶ' }),
        cpuWants: () => true
    },
    'マクワ': lookSupporter({ count: 7, filter: isEnergyCard, max: 7, title: '手札に加えるエネルギーを好きなだけ選ぶ' }),
    'スズナ': lookSupporter({ count: 7, filter: card => isPokemon(card) || isEnergyCard(card), max: 7, title: '手札に加えるポケモンとエネルギーを好きなだけ選ぶ' }),
    'マサキの転送': lookSupporter({ count: 8, filter: isPokemon, max: 8, title: '手札に加えるポケモンを好きなだけ選ぶ' }),
    'キャンプファイヤー': {
        // このカードは、自分の手札からエネルギーを1枚トラッシュしなければ使えない。自分の山札を上から7枚見て、その中からカードを2枚まで選び、手札に加える
        canPlay: (game, player) => cardsIn(game, player.hand, isEnergyCard).length > 0 && canDraw(game, player),
        cannotPlayReason: '手札にエネルギーがないので使えません',
        play: (game, player) => discardFromHand(game, player, 1,
            () => lookTopToHand(game, player, { count: 7, max: 2, title: '手札に加えるカードを2枚まで選ぶ' }),
            { filter: isEnergyCard, title: 'トラッシュするエネルギーを1枚選ぶ' }),
        cpuWants: (game, player) => cardsIn(game, player.hand, card => isBasicEnergy(card)).length >= 2
    },
    'チリ': {
        // 自分の山札を上から4枚見て、その中からカードを2枚選び、手札に加える。残りのカードはすべてウラにして切り、山札の下にもどす
        canPlay: canDraw,
        play: (game, player) => {
            const top = player.deck.slice(0, 4);
            game.log(`${player.name}は山札を上から${top.length}枚見た`);
            game.log(`見たカード：${top.map(inst => game.cardName(inst)).join('・')}`, { to: player.id });
            const count = Math.min(2, top.length);
            game.promptCards({
                player,
                cards: top,
                min: count,
                max: count,
                title: '手札に加えるカードを2枚選ぶ',
                purpose: 'search-card',
                cpuAnswer: (g, prompt) => allIndices(prompt.max),
                callback: selected => {
                    selected.forEach(inst => game.removeCard(player.deck, inst));
                    game.addToHand(player, selected, { reveal: false });
                    const rest = top.filter(inst => !selected.includes(inst));
                    rest.forEach(inst => game.removeCard(player.deck, inst));
                    shuffle(rest, () => game.random());
                    player.deck.push(...rest);
                    if (rest.length) game.log(`${player.name}は残りの${rest.length}枚を切って、山札の下にもどした`);
                }
            });
        },
        cpuWants: (game, player) => handSize(player) <= 4 && player.deck.length > 6
    },
    'アオキ': {
        // コインを1回投げる。オモテならポケモンを2枚まで、ウラならたねポケモンを1枚、自分の山札から選び、相手に見せて、手札に加える
        canPlay: canDraw,
        play: (game, player) => {
            if (game.flipCoin()) searchToHand(game, player, isPokemon, 2, '手札に加えるポケモンを2枚まで選ぶ', 'search-pokemon');
            else searchToHand(game, player, isBasicPokemon, 1, '手札に加えるたねポケモンを選ぶ', 'search-pokemon');
        },
        cpuWants: (game, player) => deckHas(game, player, isPokemon)
    },
    'バーネット博士': {
        // 自分の山札から好きなカードを2枚まで選び、トラッシュする。そして山札を切る
        canPlay: canDraw,
        play: (game, player) => game.searchDeck({
            player,
            filter: () => true,
            max: 2,
            title: 'トラッシュするカードを2枚まで選ぶ',
            purpose: 'trash-from-deck',
            // CPU は、トラッシュにあってこそ使えるカードだけを落とす
            ...(cpuSmart(game, player) ? { cpuAnswer: (g, prompt) => prompt.cards.map((inst, index) => index)
                .filter(index => cpuUsableFromDiscard(g.cardOf(prompt.cards[index]))).slice(0, prompt.max) } : {}),
            onSelected: found => {
                found.forEach(inst => player.discard.push(inst));
                if (found.length) game.log(`${player.name}は山札から${names(game, found)}をトラッシュした`);
            }
        }),
        cpuWants: (game, player) => cpuSmart(game, player) && player.deck.some(inst => cpuUsableFromDiscard(game.cardOf(inst)))
    },
    'レホール': {
        // 自分の山札を上から5枚見て、その中からカードを好きなだけ選び、トラッシュする。残りのカードは好きな順番に入れ替えて、山札の上にもどす
        canPlay: canDraw,
        play: (game, player) => {
            const top = player.deck.slice(0, 5);
            game.log(`${player.name}は山札を上から${top.length}枚見た`);
            game.log(`見たカード：${top.map(inst => game.cardName(inst)).join('・')}`, { to: player.id });
            const reorder = rest => {
                if (rest.length <= 1) return;
                game.promptCards({
                    player,
                    cards: rest,
                    min: rest.length,
                    max: rest.length,
                    title: '山札の上にもどす順に、上から選ぶ',
                    purpose: 'reorder-deck',
                    cpuAnswer: (g, prompt) => allIndices(prompt.max),
                    callback: ordered => {
                        ordered.forEach(inst => game.removeCard(player.deck, inst));
                        player.deck.unshift(...ordered);
                    }
                });
            };
            game.promptCards({
                player,
                cards: top,
                min: 0,
                max: top.length,
                title: 'トラッシュするカードを好きなだけ選ぶ（トラッシュしないなら選ばない）',
                purpose: 'trash-from-deck',
                // CPU は、見えた札のうち、トラッシュにあってこそ使えるカードだけを落とす
                cpuAnswer: () => (cpuSmart(game, player) ? top.map((inst, index) => index).filter(index => cpuUsableFromDiscard(game.cardOf(top[index]))) : []),
                callback: selected => {
                    selected.forEach(inst => game.moveCard(player.deck, player.discard, inst));
                    if (selected.length) game.log(`${player.name}は山札から${names(game, selected)}をトラッシュした`);
                    reorder(top.filter(inst => !selected.includes(inst)));
                }
            });
        },
        cpuWants: (game, player) => cpuSmart(game, player) && player.deck.some(inst => cpuUsableFromDiscard(game.cardOf(inst)))
    },
    '野盗三姉妹': {
        // 相手の山札を上から5枚見て、その中からグッズを好きなだけ選び、トラッシュする。残りのカードは山札にもどして切る
        canPlay: (game, player) => game.opponentOf(player).deck.length > 0,
        play: (game, player) => {
            const opponent = game.opponentOf(player);
            const top = opponent.deck.slice(0, 5);
            game.log(`${player.name}は相手の山札を上から${top.length}枚見た`);
            game.log(`見たカード：${top.map(inst => game.cardName(inst)).join('・')}`, { to: player.id });
            const items = cardsIn(game, top, card => card.trainerType === 'item');
            const finish = selected => {
                selected.forEach(inst => game.moveCard(opponent.deck, opponent.discard, inst));
                if (selected.length) game.log(`相手の山札から${names(game, selected)}をトラッシュした`);
                game.shuffleDeck(opponent);
            };
            if (items.length === 0) {
                finish([]);
                return;
            }
            game.promptCards({
                player,
                cards: items,
                min: 0,
                max: items.length,
                title: 'トラッシュするグッズを好きなだけ選ぶ',
                purpose: 'discard-opponent-hand',
                cpuAnswer: cpuAll,
                callback: finish
            });
        },
        cpuWants: (game, player) => game.opponentOf(player).deck.length > 5
    },

    // ===== トラッシュからもどす =====
    'クララ': {
        canPlay: (game, player) => movableFromDiscard(game, player, card => isPokemon(card) || isBasicEnergy(card)).length > 0,
        play: (game, player) => discardGroupsToHand(game, player, [
            { filter: isPokemon, max: 2, title: '手札に加えるポケモンを2枚まで選ぶ' },
            { filter: card => isBasicEnergy(card), max: 2, title: '手札に加える基本エネルギーを2枚まで選ぶ' }
        ]),
        cpuWants: (game, player) => movableFromDiscard(game, player, card => isPokemon(card) || isBasicEnergy(card)).length >= 2
    },
    'リップ': {
        // 自分のトラッシュからポケモンと「基本エネルギー」を合計4枚まで選び、相手に見せて、手札に加える
        canPlay: (game, player) => movableFromDiscard(game, player, card => isPokemon(card) || isBasicEnergy(card)).length > 0,
        play: (game, player) => {
            const candidates = movableFromDiscard(game, player, card => isPokemon(card) || isBasicEnergy(card));
            game.promptCards({
                player,
                cards: candidates,
                min: game.followsCardReading && candidates.length ? 1 : 0,
                max: Math.min(4, candidates.length),
                title: '手札に加えるポケモンと基本エネルギーを、合計4枚まで選ぶ',
                purpose: 'discard-to-hand',
                cpuAnswer: cpuAll,
                callback: selected => {
                    const moved = selected.filter(inst => game.moveCard(player.discard, player.hand, inst));
                    if (moved.length) game.log(`${player.name}は${names(game, moved)}を手札に加えた`);
                }
            });
        },
        cpuWants: (game, player) => movableFromDiscard(game, player, card => isPokemon(card) || isBasicEnergy(card)).length >= 3
    },
    'ミモザ': {
        // 自分のトラッシュからポケモンを5枚まで選び、相手に見せて、山札にもどして切る。その後、山札を3枚引く
        canPlay: (game, player) => canDraw(game, player) || movableFromDiscard(game, player, isPokemon).length > 0,
        play: (game, player) => {
            discardGroupsToDeck(game, player, [{ filter: isPokemon, max: 5, title: '山札にもどすポケモンを5枚まで選ぶ' }]);
            game.runNext(() => game.draw(player, 3));
        },
        cpuWants: (game, player) => movableFromDiscard(game, player, isPokemon).length >= 3 && handSize(player) <= 4
    },
    'ハマナのバックアップ': {
        // 自分のトラッシュから「ポケモン」と「ポケモンのどうぐ」と「スタジアム」と「エネルギー」を、それぞれ1枚まで選び、相手に見せて、山札にもどして切る
        canPlay: (game, player) => movableFromDiscard(game, player, () => true).some(inst => {
            const card = game.cardOf(inst);
            return isPokemon(card) || isEnergyCard(card) || card.trainerType === 'tool' || card.trainerType === 'stadium';
        }),
        play: (game, player) => discardGroupsToDeck(game, player, [
            { filter: isPokemon, max: 1, title: '山札にもどすポケモンを1枚選ぶ' },
            { filter: card => card.trainerType === 'tool', max: 1, title: '山札にもどす「ポケモンのどうぐ」を1枚選ぶ' },
            { filter: card => card.trainerType === 'stadium', max: 1, title: '山札にもどすスタジアムを1枚選ぶ' },
            { filter: isEnergyCard, max: 1, title: '山札にもどすエネルギーを1枚選ぶ' }
        ]),
        cpuWants: () => false
    },
    'ヒョウタ': {
        // 自分の山札を2枚引く。自分のトラッシュから基本エネルギーを1枚選び、相手に見せて、手札に加える
        canPlay: (game, player) => canDraw(game, player),
        play: (game, player) => {
            game.draw(player, 2);
            discardToHand(game, player, card => isBasicEnergy(card), 1, '手札に加える基本エネルギーを選ぶ', game.followsCardReview ? 1 : 0);
        },
        cpuWants: (game, player) => handSize(player) <= 4 && player.deck.length > 6
    },
    'シマボシ': {
        // コインを2回投げ、オモテの数ぶんまで、自分のトラッシュから好きなカードを選び、相手に見せて、好きな順番に入れ替えて、山札の上にもどす
        canPlay: (game, player) => movableFromDiscard(game, player, () => true).length > 0,
        play: (game, player) => {
            const first = game.flipCoin();
            const second = game.flipCoin();
            const heads = Number(first) + Number(second);
            const candidates = movableFromDiscard(game, player, () => true);
            if (heads === 0 || candidates.length === 0) return;
            game.promptCards({
                player,
                cards: candidates,
                min: game.followsCardReading ? 1 : 0,
                max: Math.min(heads, candidates.length),
                title: `山札の上にもどすカードを${heads}枚まで、上から順に選ぶ`,
                purpose: 'discard-to-deck',
                cpuAnswer: cpuAll,
                callback: selected => {
                    selected.forEach(inst => game.moveCard(player.discard, player.deck, inst));
                    // moveCard は山札の下に置くので、選んだ順に山札の上へ移す
                    selected.forEach(inst => game.removeCard(player.deck, inst));
                    player.deck.unshift(...selected);
                    if (selected.length) game.log(`${player.name}はトラッシュの${names(game, selected)}を山札の上にもどした`);
                }
            });
        },
        cpuWants: () => false
    },

    // ===== エネルギーをつける・動かす =====
    'メロコ': {
        // このカードは、前の相手の番に、自分のポケモンがきぜつしていなければ使えない。自分のトラッシュから「基本エネルギー」を1枚選び、自分のポケモンにつける。その後、自分の手札が6枚になるように、山札を引く
        canPlay: (game, player) => knockedOutLastTurn(game, player),
        cannotPlayReason: '前の相手の番に、自分のポケモンがきぜつしていないので使えません',
        play: (game, player) => attachBasicFromDiscard(game, player, {
            title: 'ポケモンにつける基本エネルギーを選ぶ',
            then: () => drawUntil(game, player, 6)
        }),
        cpuWants: () => true
    },
    'キバナ': {
        // このカードは、前の相手の番に、自分のポケモンがきぜつしていなければ使えない。自分のトラッシュから基本エネルギーを1枚選び、自分のポケモンにつける。その後、自分の山札から好きなカードを1枚選び、手札に加える
        canPlay: (game, player) => knockedOutLastTurn(game, player),
        cannotPlayReason: '前の相手の番に、自分のポケモンがきぜつしていないので使えません',
        play: (game, player) => attachBasicFromDiscard(game, player, {
            title: 'ポケモンにつける基本エネルギーを選ぶ',
            then: () => searchToHand(game, player, () => true, 1, '手札に加えるカードを選ぶ')
        }),
        cpuWants: () => true
    },
    'メロン': {
        // 自分のトラッシュから [W] エネルギーを1枚選び、自分の「ポケモンV」につける。その後、自分の山札を3枚引く
        canPlay: (game, player) => canDraw(game, player) || (hasIn(game, player.discard, card => isEnergyCard(card) && card.energyType === 'water') && vPokemon(game, player).length > 0),
        play: (game, player) => {
            const energies = cardsIn(game, player.discard, card => isEnergyCard(card) && card.energyType === 'water').filter(inst => !game.isDiscardLocked(inst));
            const targets = vPokemon(game, player);
            const draw = () => game.draw(player, 3);
            if (energies.length === 0 || targets.length === 0) {
                draw();
                return;
            }
            game.promptCards({
                player,
                cards: energies,
                min: game.followsCardReading ? 1 : 0,
                max: 1,
                title: '「ポケモンV」につける[水]エネルギーを選ぶ',
                purpose: 'discard-energy-pick',
                cpuAnswer: () => [0],
                callback: ([inst]) => {
                    if (!inst) {
                        draw();
                        return;
                    }
                    game.removeCard(player.discard, inst);
                    attachFromOutsideTo(game, player, inst, targets, `${game.cardName(inst)}をつける「ポケモンV」を選ぶ`, draw);
                }
            });
        },
        cpuWants: (game, player) => handSize(player) <= 4 && player.deck.length > 6
    },
    'ナタネの活気': {
        // 自分の山札を2枚引く。その後、自分の手札から [G] エネルギーを2枚まで選び、ベンチポケモン1匹につける
        canPlay: canDraw,
        play: (game, player) => {
            game.draw(player, 2);
            const energies = cardsIn(game, player.hand, card => isEnergyCard(card) && card.energyType === 'grass');
            if (energies.length === 0 || player.bench.length === 0) return;
            game.promptCards({
                player,
                cards: energies,
                min: 0,
                max: Math.min(2, energies.length),
                title: 'ベンチポケモンにつける[草]エネルギーを2枚まで選ぶ',
                purpose: 'attach-energy-hand',
                cpuAnswer: cpuAll,
                callback: selected => {
                    if (selected.length === 0) return;
                    pickPokemon(game, player, player.bench, {
                        title: '[草]エネルギーをつけるベンチポケモンを選ぶ',
                        purpose: 'attach-energy-target',
                        then: target => selected.forEach(inst => {
                            game.removeCard(player.hand, inst);
                            game.attachFromOutside(target, inst);
                            game.afterAttachFromHand(player, target, inst);
                        })
                    });
                }
            });
        },
        cpuWants: (game, player) => handSize(player) <= 4 && player.deck.length > 6
    },
    'オーリム博士の気迫': {
        // 自分の「古代」のポケモンを2匹まで選び、トラッシュから基本エネルギーを1枚ずつつける。その後、自分の山札を3枚引く
        canPlay: (game, player) => canDraw(game, player) || (hasBasicEnergyInDiscard(game, player) && ancientPokemon(game, player).length > 0),
        play: (game, player) => {
            const targets = ancientPokemon(game, player);
            const draw = () => game.runNext(() => game.draw(player, 3));
            if (targets.length === 0 || !hasBasicEnergyInDiscard(game, player)) {
                draw();
                return;
            }
            game.promptPokemon({
                player,
                pokemon: targets,
                min: 0,
                max: Math.min(2, targets.length),
                title: '基本エネルギーをつける「古代」のポケモンを2匹まで選ぶ',
                purpose: 'attach-energy-target',
                cpuAnswer: (g, prompt) => allIndices(prompt.max),
                callback: selected => {
                    const steps = selected.map(pokemon => () => {
                        const energies = movableFromDiscard(game, player, card => isBasicEnergy(card));
                        if (energies.length === 0) return;
                        game.promptCards({
                            player,
                            cards: energies,
                            min: 1,
                            max: 1,
                            title: `${game.topCard(pokemon).name}につける基本エネルギーを選ぶ`,
                            purpose: 'discard-energy-pick', energyTargets: [pokemon],
                            callback: ([inst]) => {
                                game.removeCard(player.discard, inst);
                                game.attachFromOutside(pokemon, inst);
                            }
                        });
                    });
                    game.runNext(...steps, draw);
                }
            });
        },
        cpuWants: (game, player) => ancientPokemon(game, player).length > 0 && hasBasicEnergyInDiscard(game, player)
    },
    'オモダカ': {
        // このカードを使った番の終わりまで、自分のポケモン全員は、ワザが使えない（新しく場に出したポケモンもふくむ）。自分の山札から基本エネルギーを2枚まで選び、自分のポケモン1匹につける
        canPlay: (game, player) => canDraw(game, player) && game.inPlay(player).length > 0,
        play: (game, player) => {
            game.addPlayerEffect(player, 'omodaka', game.turn, {
                hooks: {
                    blockAttack: (g, source, who) => (who === source.player ? 'オモダカの効果で、この番はワザを使えません' : null)
                }
            });
            game.searchDeck({
                player,
                filter: card => isBasicEnergy(card),
                max: 2,
                title: 'ポケモン1匹につける基本エネルギーを2枚まで選ぶ',
                purpose: 'search-card',
                onSelected: found => {
                    if (found.length === 0) return;
                    pickPokemon(game, player, game.inPlay(player), {
                        title: '基本エネルギーをつけるポケモンを選ぶ',
                        purpose: 'attach-energy-target',
                        extra: { energy: found[0] },
                        then: target => found.forEach(inst => game.attachFromOutside(target, inst))
                    });
                }
            });
        },
        cpuWants: (game, player) => !canAttackNow(game, player) && deckHas(game, player, card => isBasicEnergy(card))
    },
    'マスター': {
        // このカードを使ったら、自分の番は終わる。自分のベンチポケモンを3匹まで選び、山札から、それぞれちがうタイプの基本エネルギーを1枚ずつつける。そして山札を切る
        canPlay: (game, player) => player.bench.length > 0 && deckHas(game, player, card => isBasicEnergy(card)),
        play: (game, player) => {
            game.promptPokemon({
                player,
                pokemon: player.bench,
                min: 1,
                max: Math.min(3, player.bench.length),
                title: '基本エネルギーをつけるベンチポケモンを3匹まで選ぶ',
                purpose: 'attach-energy-target',
                cpuAnswer: (g, prompt) => allIndices(prompt.max),
                callback: selected => {
                    const used = [];
                    const steps = selected.map(pokemon => () => {
                        const types = new Set(cardsIn(game, player.deck, card => isBasicEnergy(card) && !used.includes(card.energyType)).map(card => card.energyType));
                        if (types.size === 0) return;
                        game.searchDeck({
                            player,
                            filter: card => isBasicEnergy(card) && !used.includes(card.energyType),
                            max: 1,
                            title: `${game.topCard(pokemon).name}につける基本エネルギーを選ぶ（それぞれちがうタイプ）`,
                            purpose: 'search-energy',
                            energyTargets: [pokemon],
                            onSelected: ([inst]) => {
                                if (!inst) return;
                                used.push(game.cardOf(inst).energyType);
                                game.attachFromOutside(pokemon, inst);
                            }
                        });
                    });
                    game.runNext(...steps);
                }
            });
            // ついかオーダーがあれば、番は終わらない
            if (!game.hookAny('keepsTurnAfter', player, 'マスター')) game.endTurnByEffect(player);
        },
        cpuWants: () => false
    },
    'ポピー': {
        // 自分の場のポケモン1匹についているエネルギーを2個まで選び、自分の別のポケモン1匹につけ替える
        canPlay: (game, player) => game.inPlay(player).length >= 2 && game.inPlay(player).some(pokemon => pokemon.energies.length > 0),
        play: (game, player) => {
            const sources = game.inPlay(player).filter(pokemon => pokemon.energies.length > 0);
            // CPU は、バトルポケモンのワザがよくなる元と札を選んで、バトルポケモンに移す
            const plan = cpuSmart(game, player) ? cpuEnergyMove(game, player.active, sources.filter(pokemon => pokemon !== player.active).map(pokemon => [pokemon])) : null;
            game.promptPokemon({
                player,
                pokemon: sources,
                ...(plan ? { cpuAnswer: () => [sources.indexOf(plan.source)] } : {}),
                min: 1,
                max: 1,
                title: 'エネルギーをはがすポケモンを選ぶ',
                purpose: 'energy-switch-source',
                callback: ([source]) => {
                    const move = selected => {
                        if (!selected.length) return;
                        game.promptPokemon({
                            ...(plan ? { cpuAnswer: (g, prompt) => [Math.max(0, prompt.pokemon.indexOf(player.active))] } : {}),
                            player,
                            pokemon: game.inPlay(player).filter(pokemon => pokemon !== source),
                            min: 1,
                            max: 1,
                            title: 'エネルギーをつけるポケモンを選ぶ',
                            purpose: 'energy-switch-target',
                            callback: ([target]) => selected.forEach(inst => game.moveEnergy(source, target, inst))
                        });
                    };
                    if (needsUnitChoice(game, source, null)) {
                        chooseEnergyUpTo(game, source, { count: 2, chooser: player, title: 'つけ替えるエネルギーを選ぶ', purpose: 'energy-switch-energy', done: move, ...(plan ? { cpu: cards => cards.findIndex(inst => plan.insts.includes(inst)) } : {}) });
                        return;
                    }
                    game.promptCards({
                        player,
                        cards: source.energies,
                        min: 1,
                        max: Math.min(2, source.energies.length),
                        title: 'つけ替えるエネルギーを2個まで選ぶ',
                        purpose: 'energy-switch-energy',
                        cpuAnswer: plan && plan.source === source ? () => plan.insts.map(inst => source.energies.indexOf(inst)).sort((a, b) => a - b) : cpuAll,
                        callback: move
                    });
                }
            });
        },
        cpuWants: (game, player) => cpuSmart(game, player)
            && Boolean(cpuEnergyMove(game, player.active, player.bench.map(pokemon => [pokemon])))
    },

    // ===== 回復・ダメカン =====
    'サワロ': {
        // 自分のポケモンを2匹まで選び、HPをそれぞれ「50」回復する
        canPlay: (game, player) => damagedPokemon(game, player).length > 0,
        play: (game, player) => {
            const targets = damagedPokemon(game, player);
            game.promptPokemon({
                player,
                pokemon: targets,
                min: 1,
                max: Math.min(2, targets.length),
                title: 'HPを50回復するポケモンを2匹まで選ぶ',
                purpose: 'potion',
                cpuAnswer: (g, prompt) => topIndices(prompt.pokemon, pokemon => pokemon.damage, prompt.max),
                callback: selected => selected.forEach(pokemon => game.heal(pokemon, 50))
            });
        },
        cpuWants: (game, player) => damagedPokemon(game, player).reduce((sum, pokemon) => sum + Math.min(50, pokemon.damage), 0) >= 60
    },
    'モミ': {
        // 自分の進化ポケモン全員のHPを、すべて回復する。その後、回復したポケモンについているエネルギーを、すべてトラッシュする
        canPlay: (game, player) => evolvedDamaged(game, player).length > 0,
        play: (game, player) => {
            const targets = evolvedDamaged(game, player);
            targets.forEach(pokemon => {
                game.heal(pokemon, pokemon.damage);
                game.discardEnergyFrom(pokemon, Infinity);
            });
        },
        cpuWants: (game, player) => evolvedDamaged(game, player).some(pokemon => pokemon.damage >= 150)
    },
    'キクコ': {
        // 自分のバトルポケモンにのっているダメカンを3個まで選び、相手のバトルポケモンにのせ替える
        canPlay: (game, player) => Boolean(player.active) && player.active.damage > 0 && canMoveCountersToActive(game, player),
        play: (game, player) => {
            const opponent = game.opponentOf(player);
            const most = Math.min(3, player.active.damage / 10);
            game.promptChoose({
                player,
                options: Array.from({ length: most }, (_, index) => `ダメカン${index + 1}個`),
                title: 'のせ替えるダメカンの数を選ぶ',
                purpose: 'choose-effect',
                cpuAnswer: () => [most - 1],
                callback: ([index]) => {
                    if (!player.active || !opponent.active) return;
                    game.moveCounters(player.active, opponent.active, (index + 1) * 10);
                    game.runNext(() => game.checkKnockouts());
                }
            });
        },
        cpuWants: (game, player) => canMoveCountersToActive(game, player) && Boolean(player.active) && player.active.damage >= 30
    },
    'ウォロ': {
        // 自分のベンチの「ポケモンV」を1匹選び、そのポケモンと、ついているすべてのカードを、トラッシュする
        canPlay: (game, player) => player.bench.some(pokemon => isPokemonV(game.topCard(pokemon))),
        play: (game, player) => game.promptPokemon({
            player,
            pokemon: player.bench.filter(pokemon => isPokemonV(game.topCard(pokemon))),
            min: 1,
            max: 1,
            title: 'トラッシュするベンチの「ポケモンV」を選ぶ',
            purpose: 'self-damage-target',
            cpuAnswer: (g, prompt) => topIndices(prompt.pokemon, pokemon => pokemon.damage, 1),
            callback: ([target]) => {
                game.removeFromPlay(player, target);
                game.log(`${player.name}は${game.topCard(target).name}と、ついているすべてのカードをトラッシュした`);
            }
        }),
        cpuWants: () => false
    },

    // ===== 場のポケモンを手札にもどす =====
    'チェレンの気くばり': {
        // ダメカンがのっている自分の [C] ポケモンを1匹選び、そのポケモンと、ついているすべてのカードを、手札にもどす
        canPlay: (game, player) => colorlessDamaged(game, player).length > 0,
        play: (game, player) => game.promptPokemon({
            player,
            pokemon: colorlessDamaged(game, player),
            min: 1,
            max: 1,
            title: '手札にもどす[無]ポケモンを選ぶ',
            purpose: 'self-damage-target',
            cpuAnswer: (g, prompt) => topIndices(prompt.pokemon, pokemon => pokemon.damage, 1),
            callback: ([target]) => {
                game.returnToHand(player, target);
                afterRemoval(game);
            }
        }),
        cpuWants: (game, player) => colorlessDamaged(game, player).some(pokemon => pokemon.damage >= 100)
    },
    'ボタン': {
        // 自分の場のたねポケモンを1匹選び、そのポケモンと、ついているすべてのカードを、手札にもどす
        canPlay: (game, player) => returnableBasics(game, player).length > 0,
        play: (game, player) => game.promptPokemon({
            player,
            pokemon: returnableBasics(game, player),
            min: 1,
            max: 1,
            title: '手札にもどすたねポケモンを選ぶ',
            purpose: 'self-damage-target',
            cpuAnswer: (g, prompt) => topIndices(prompt.pokemon, pokemon => pokemon.damage, 1),
            callback: ([target]) => {
                game.returnToHand(player, target);
                afterRemoval(game);
            }
        }),
        cpuWants: (game, player) => returnableBasics(game, player).some(pokemon => pokemon.damage >= 100)
    },
    'フトゥー博士のシナリオ': {
        // 自分の場のポケモンを1匹選び、手札にもどす（ポケモン以外のカードは、すべてトラッシュする）
        canPlay: (game, player) => game.inPlay(player).some(pokemon => !game.hookAny('blockReturnToHand', pokemon)),
        play: (game, player) => game.promptPokemon({
            player,
            pokemon: game.inPlay(player).filter(pokemon => !game.hookAny('blockReturnToHand', pokemon)),
            min: 1,
            max: 1,
            title: '手札にもどすポケモンを選ぶ（ついているポケモン以外のカードはトラッシュ）',
            purpose: 'self-damage-target',
            cpuAnswer: (g, prompt) => topIndices(prompt.pokemon, pokemon => pokemon.damage, 1),
            callback: ([target]) => {
                if (player.active === target) player.active = null;
                else game.removeCard(player.bench, target);
                game.resetForms(target.cards);
                player.hand.push(...target.cards);
                player.discard.push(...target.energies, ...game.toolsOf(target));
                game.log(`${player.name}は${game.topCard(target).name}を手札にもどし、ついていたほかのカードをトラッシュした`);
                afterRemoval(game);
            }
        }),
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => pokemon.damage >= 150 && pokemon.energies.length <= 1)
    },
    'ネジキ': {
        // 自分のトラッシュからたねポケモンを1枚選び、自分の場のたねポケモン1匹と入れ替える（ついているカード・ダメカン・特殊状態・効果などは、すべて引きつぐ）。入れ替えたポケモンはトラッシュする
        canPlay: (game, player) => hasIn(game, player.discard, isBasicPokemon) && swappableBasics(game, player).length > 0,
        play: (game, player) => {
            const fromDiscard = cardsIn(game, player.discard, isBasicPokemon);
            game.promptCards({
                player,
                cards: fromDiscard,
                min: 1,
                max: 1,
                title: '場に出すトラッシュのたねポケモンを選ぶ',
                purpose: 'search-pokemon',
                // CPU は、HP のいちばん高いたねポケモンを選ぶ
                cpuAnswer: (g, prompt) => topIndices(prompt.cards, inst => g.cardOf(inst).hp, 1),
                callback: ([chosen]) => {
                    const targets = swappableBasics(game, player);
                    game.promptPokemon({
                        player,
                        pokemon: targets,
                        min: 1,
                        max: 1,
                        title: '入れ替える場のたねポケモンを選ぶ',
                        purpose: 'switch',
                        // CPU は、いちばん傷んだポケモンと入れ替える
                        cpuAnswer: (g, prompt) => topIndices(prompt.pokemon, pokemon => pokemon.damage / Math.max(1, g.maxHp(pokemon)), 1),
                        callback: ([target]) => {
                            const old = target.cards[0];
                            game.removeCard(player.discard, chosen);
                            target.cards = [chosen];
                            game.resetForms([old]);
                            player.discard.push(old);
                            game.log(`${player.name}は${game.cardName(old)}を${game.cardName(chosen)}と入れ替え、${game.cardName(old)}をトラッシュした`);
                            game.runNext(() => game.checkKnockouts());
                        }
                    });
                }
            });
        },
        cpuWants: (game, player) => {
            const best = Math.max(0, ...player.discard.map(inst => game.cardOf(inst)).filter(isBasicPokemon).map(card => card.hp));
            return swappableBasics(game, player).some(pokemon => pokemon.damage * 2 >= game.maxHp(pokemon) && best - pokemon.damage >= game.maxHp(pokemon) - pokemon.damage + 30);
        }
    },

    // ===== ベンチに出す =====
    'ユウリ': {
        canPlay: (game, player) => player.bench.length < game.benchLimit(player) && canDraw(game, player),
        play: (game, player) => game.benchFromDeck(player, card => isBasicPokemon(card) && !hasRule(card), 3, 'bench-basic'),
        cpuWants: (game, player) => player.bench.length < 3 && deckHas(game, player, card => isBasicPokemon(card) && !hasRule(card))
    },
    'ふりそで': {
        // 自分の山札からたねポケモンを1枚選び、ベンチに出す。そして山札を切る。のぞむなら、出したポケモンとバトルポケモンを入れ替える
        canPlay: (game, player) => player.bench.length < game.benchLimit(player) && canDraw(game, player),
        play: (game, player) => game.searchDeck({
            player,
            filter: isBasicPokemon,
            max: 1,
            title: 'ベンチに出すたねポケモンを選ぶ',
            purpose: 'bench-basic',
            onSelected: ([inst]) => {
                if (!inst) return;
                const pokemon = game.createPokemon(inst);
                player.bench.push(pokemon);
                game.log(`${player.name}は${game.cardName(inst)}をベンチに出した`);
                game.hookAll('onPokemonBenched', player, pokemon);
                if (!player.active) return;
                game.promptConfirm({
                    player,
                    title: `出した${game.cardName(inst)}とバトルポケモンを入れ替えますか？`,
                    purpose: 'choose-effect',
                    cpuAnswer: () => false,
                    callback: yes => { if (yes && player.bench.includes(pokemon)) game.switchActive(player, pokemon); }
                });
            }
        }),
        cpuWants: (game, player) => player.bench.length < 3 && deckHas(game, player, isBasicPokemon)
    },

    // ===== 相手の場・手札 =====
    'ボスの指令（アカギ）': bossOrders(),
    'ボスの指令（ゲーチス）': bossOrders(),
    'ライム': {
        // 自分の山札を3枚引く。相手のバトルポケモンをベンチポケモンと入れ替える。［バトル場に出すポケモンは相手が選ぶ。］
        canPlay: canDraw,
        play: (game, player) => {
            game.draw(player, 3);
            opponentSwitchesItself(game, player, SUPPORTER);
        },
        cpuWants: (game, player) => handSize(player) <= 4 && player.deck.length > 6
    },
    'シキミ': {
        // コインを1回投げオモテなら、相手のベンチポケモンを1匹選び、バトルポケモンと入れ替える。ウラなら、自分のバトルポケモンをベンチポケモンと入れ替える
        canPlay: (game, player) => gustTargets(game, player, SUPPORTER).length > 0 || player.bench.length > 0,
        play: (game, player) => {
            if (game.flipCoin()) gustOpponent(game, player, SUPPORTER);
            else game.promptSwitchOwnActive(player, 'switch');
        },
        cpuWants: (game, player) => cpuWantsGust(game, player, SUPPORTER)
    },
    'セレナ': {
        // 2つの効果から1つを選んで使う。◆自分の手札を3枚まで選び、トラッシュする（必ず1枚は選ぶ）。その後、自分の手札が5枚になるように、山札を引く
        // ◆相手のベンチの「ポケモンV」を1匹選び、バトルポケモンと入れ替える
        canPlay: (game, player) => handSize(player) >= 1 || vGustTargets(game, player).length > 0,
        play: (game, player) => {
            const options = [];
            if (player.hand.length >= 1) options.push({ label: '手札を3枚までトラッシュして、手札が5枚になるように引く', run: () => serenaDiscard(game, player) });
            if (vGustTargets(game, player).length > 0) options.push({ label: '相手のベンチの「ポケモンV」とバトルポケモンを入れ替える', run: () => serenaGust(game, player) });
            if (options.length === 1) {
                options[0].run();
                return;
            }
            game.promptChoose({
                player,
                options: options.map(option => option.label),
                title: 'セレナ：使う効果を選ぶ',
                purpose: 'choose-effect',
                cpuAnswer: () => [vGustTargets(game, player).length > 0 && cpuWantsGust(game, player, SUPPORTER) ? 1 : 0],
                callback: ([index]) => options[index].run()
            });
        },
        cpuWants: (game, player) => handSize(player) <= 2 || vGustTargets(game, player).length > 0
    },
    'エリカの招待': {
        // 相手の手札を見て、その中からたねポケモンを1枚選び、相手のベンチに出す。その後、そのポケモンをバトルポケモンと入れ替える
        canPlay: (game, player) => {
            const opponent = game.opponentOf(player);
            return opponent.hand.length > 0 && opponent.bench.length < game.benchLimit(opponent)
                && (!opponent.active || canAffectByTrainer(game, player, opponent.active, 'switch', SUPPORTER));
        },
        play: (game, player) => {
            const opponent = lookOpponentHand(game, player);
            const basics = cardsIn(game, opponent.hand, isBasicPokemon);
            if (basics.length === 0) {
                game.log('相手の手札にたねポケモンはなかった');
                return;
            }
            game.promptCards({
                player,
                cards: basics,
                min: 1,
                max: 1,
                title: '相手のベンチに出すたねポケモンを選ぶ',
                purpose: 'bench-basic',
                cpuAnswer: (g, prompt) => topIndices(prompt.cards, inst => -g.cardOf(inst).hp, 1),
                callback: ([inst]) => {
                    game.removeCard(opponent.hand, inst);
                    const pokemon = game.createPokemon(inst);
                    opponent.bench.push(pokemon);
                    game.log(`${opponent.name}のベンチに${game.cardName(inst)}が出た`);
                    game.hookAll('onPokemonBenched', opponent, pokemon);
                    game.switchActive(opponent, pokemon);
                }
            });
        },
        cpuWants: (game, player) => game.opponentOf(player).hand.length >= 3 && canAttackNow(game, player)
    },
    'スター団のしたっぱ': {
        // 相手のバトルポケモンについているエネルギーを1個選び、相手の山札の上にもどす
        canPlay: (game, player) => {
            const active = game.opponentOf(player).active;
            return Boolean(active) && active.energies.length > 0 && canAffectByTrainer(game, player, active, 'energy', SUPPORTER);
        },
        play: (game, player) => {
            const opponent = game.opponentOf(player);
            const active = opponent.active;
            game.promptCards({
                player,
                cards: active.energies,
                min: 1,
                max: 1,
                title: '相手の山札の上にもどすエネルギーを選ぶ',
                purpose: 'discard-opponent-energy',
                callback: ([inst]) => {
                    if (!game.removeEnergy(active, inst, 'deck')) return;
                    opponent.deck.pop();
                    opponent.deck.unshift(inst);
                    game.log(`${game.cardName(inst)}を相手の山札の上にもどした`);
                }
            });
        },
        cpuWants: (game, player) => {
            const active = game.opponentOf(player).active;
            return Boolean(active) && active.energies.length > 0;
        }
    },
    'サカキのカリスマ': {
        // 相手のバトルポケモンについているエネルギーを1個選び、相手の手札にもどす。その後、自分の手札からエネルギーを1枚選び、バトルポケモンにつける
        canPlay: (game, player) => {
            const active = game.opponentOf(player).active;
            return Boolean(active) && active.energies.length > 0 && canAffectByTrainer(game, player, active, 'energy', SUPPORTER);
        },
        play: (game, player) => {
            const opponent = game.opponentOf(player);
            const active = opponent.active;
            const attach = () => {
                const energies = cardsIn(game, player.hand, isEnergyCard);
                if (energies.length === 0 || !player.active) return;
                game.promptCards({
                    player,
                    cards: energies,
                    min: 1,
                    max: 1,
                    title: 'バトルポケモンにつけるエネルギーを選ぶ',
                    purpose: 'attach-energy-hand',
                    callback: ([inst]) => {
                        if (!player.active) return;
                        game.removeCard(player.hand, inst);
                        game.attachFromOutside(player.active, inst);
                        game.afterAttachFromHand(player, player.active, inst);
                    }
                });
            };
            game.promptCards({
                player,
                cards: active.energies,
                min: 1,
                max: 1,
                title: '相手の手札にもどすエネルギーを選ぶ',
                purpose: 'discard-opponent-energy',
                callback: ([inst]) => {
                    game.removeEnergy(active, inst, 'hand');
                    attach();
                }
            });
        },
        cpuWants: (game, player) => {
            const active = game.opponentOf(player).active;
            return Boolean(active) && active.energies.length > 0 && handHas(game, player, isEnergyCard);
        }
    },
    'ピーニャ': {
        // 相手のポケモン全員についている特殊エネルギーをそれぞれ1個ずつ選び、トラッシュする
        canPlay: (game, player) => specialHolders(game, player).length > 0,
        play: (game, player) => {
            const steps = specialHolders(game, player).map(pokemon => () => {
                const specials = cardsIn(game, pokemon.energies, isSpecialEnergy);
                if (specials.length === 0 || !game.ownerOf(pokemon)) return;
                if (specials.length === 1) {
                    game.removeEnergy(pokemon, specials[0], 'discard');
                    return;
                }
                game.promptCards({
                    player,
                    cards: specials,
                    min: 1,
                    max: 1,
                    title: `${game.topCard(pokemon).name}からトラッシュする特殊エネルギーを選ぶ`,
                    purpose: 'discard-opponent-energy',
                    callback: ([inst]) => game.removeEnergy(pokemon, inst, 'discard')
                });
            });
            game.runNext(...steps);
        },
        cpuWants: (game, player) => specialHolders(game, player).length > 0
    },
    'アスナ': {
        // 相手の場のポケモンについている「特殊エネルギー」と場に出ている「スタジアム」を1枚ずつ選び、トラッシュする
        canPlay: (game, player) => specialHolders(game, player).length > 0 || Boolean(game.stadium),
        play: (game, player) => {
            const entries = specialHolders(game, player).flatMap(pokemon => cardsIn(game, pokemon.energies, isSpecialEnergy).map(inst => ({ pokemon, inst })));
            const discardStadium = () => game.discardStadium();
            if (entries.length === 0) {
                discardStadium();
                return;
            }
            game.promptCards({
                player,
                cards: entries.map(entry => entry.inst),
                min: 1,
                max: 1,
                title: 'トラッシュする相手の特殊エネルギーを選ぶ',
                purpose: 'discard-opponent-energy',
                callback: ([inst]) => {
                    const entry = entries.find(item => item.inst === inst);
                    if (entry) game.removeEnergy(entry.pokemon, inst, 'discard');
                    discardStadium();
                }
            });
        },
        cpuWants: (game, player) => specialHolders(game, player).length > 0 || Boolean(game.stadium && game.stadium.owner !== player.id)
    },
    'カゲツ': {
        // 相手の手札を見て、その中から「ポケモンのどうぐ」「スタジアム」「特殊エネルギー」を2枚まで選び、トラッシュする
        canPlay: (game, player) => game.opponentOf(player).hand.length > 0,
        play: (game, player) => {
            const opponent = lookOpponentHand(game, player);
            const targets = cardsIn(game, opponent.hand, card => card.trainerType === 'tool' || card.trainerType === 'stadium' || isSpecialEnergy(card));
            if (targets.length === 0) {
                game.log('相手の手札に、トラッシュできるカードはなかった');
                return;
            }
            game.promptCards({
                player,
                cards: targets,
                min: 0,
                max: Math.min(2, targets.length),
                title: 'トラッシュする相手のカードを2枚まで選ぶ',
                purpose: 'discard-opponent-hand',
                cpuAnswer: cpuAll,
                callback: selected => {
                    selected.forEach(inst => game.moveCard(opponent.hand, opponent.discard, inst));
                    if (selected.length) game.log(`相手の手札から${names(game, selected)}をトラッシュした`);
                }
            });
        },
        cpuWants: (game, player) => game.opponentOf(player).hand.length >= 4
    },

    // ===== この番・次の番の効果 =====
    'シャクヤ': {
        // 手札に重なっているカードがあれば、サイドの中身と入れ替える
        cpuWants: (game, player) => new Set(player.hand.map(inst => inst.id)).size < player.hand.length,
        // 自分のサイドを3枚まで選び、手札に加える。その後、手札から、加えた枚数ぶんのカードを選び、ウラにしてサイドとして置く
        canPlay: (game, player) => player.prizes.some(inst => !inst.faceUp),
        play: (game, player) => {
            const faceDown = player.prizes.filter(inst => !inst.faceUp);
            game.promptChoose({
                player,
                options: faceDown.map(inst => `サイド${player.prizes.indexOf(inst) + 1}枚目`),
                min: 1,
                max: Math.min(3, faceDown.length),
                title: '手札に加えるサイドを3枚まで選ぶ（ウラのまま選ぶ）',
                purpose: 'choose-effect',
                cpuAnswer: () => [0],
                callback: indices => {
                    const chosen = indices.map(index => faceDown[index]);
                    chosen.forEach(inst => game.removeCard(player.prizes, inst));
                    game.addToHand(player, chosen);
                    game.promptCards({
                        player,
                        cards: player.hand,
                        min: chosen.length,
                        max: chosen.length,
                        title: `ウラにしてサイドとして置く手札を${chosen.length}枚選ぶ`,
                        purpose: 'supporter-discard-hand',
                        cpuAnswer: cpuDiscardFromHand,
                        callback: put => {
                            put.forEach(inst => {
                                game.removeCard(player.hand, inst);
                                delete inst.faceUp;
                                player.prizes.push(inst);
                            });
                            shuffle(player.prizes, () => game.random());
                            game.log(`${player.name}はサイドを${chosen.length}枚入れ替えた`);
                        }
                    });
                }
            });
        }
    },
    'フヨウ': {
        // この番、自分の「ポケモンVMAX」が使うワザのダメージは、相手のバトルポケモンにかかっている効果を計算しない
        play: (game, player) => game.addPlayerEffect(player, 'fuyou', game.turn, {
            hooks: {
                beforeAttack: (g, source, ctx) => {
                    if (ctx.player === source.player && g.topCard(ctx.attacker).rule === 'vmax') ctx.ignoreEffects = true;
                }
            }
        }),
        cpuWants: (game, player) => Boolean(player.active) && game.topCard(player.active).rule === 'vmax' && canAttackNow(game, player)
    }
};

// ===== 小さな関数（上のカードから使う）=====

const canAttackNow = (game, player) => Boolean(player.active)
    && game.attacksOf(player.active).some((_, index) => game.checkAttack(player, index) === null);

// 自分の場の「ポケモンV」
const vPokemon = (game, player) => game.inPlay(player).filter(pokemon => isPokemonV(game.topCard(pokemon)));
// 自分の場の「古代」のポケモン
const ancientPokemon = (game, player) => game.inPlay(player).filter(pokemon => game.topCard(pokemon).ancient);
// ダメカンがのっている進化ポケモン
const evolvedDamaged = (game, player) => game.inPlay(player).filter(pokemon => game.topCard(pokemon).stage > 0 && pokemon.damage > 0);
const colorlessDamaged = (game, player) => damagedPokemon(game, player).filter(pokemon => game.topCard(pokemon).type === 'colorless');
// 手札にもどせるたねポケモン（まだ進化していない）
const returnableBasics = (game, player) => game.inPlay(player).filter(pokemon => pokemon.cards.length === 1 && isBasicPokemon(game.topCard(pokemon)) && !game.hookAny('blockReturnToHand', pokemon));
// トラッシュのたねポケモンと入れ替えられる場のたねポケモン
const swappableBasics = (game, player) => game.inPlay(player).filter(pokemon => pokemon.cards.length === 1 && isBasicPokemon(game.topCard(pokemon)));
// 特殊エネルギーがついている相手のポケモン（この効果を受けるもの）
const specialHolders = (game, player) => affectableOpponents(game, player, 'energy', SUPPORTER)
    .filter(pokemon => pokemon.energies.some(inst => isSpecialEnergy(game.cardOf(inst))));
// ダメカンののせ替え先（相手のバトルポケモン）にのせ替えられるか
const canMoveCountersToActive = (game, player) => {
    const active = game.opponentOf(player).active;
    return Boolean(active) && canAffectByTrainer(game, player, active, 'moveCounters', SUPPORTER);
};
// 相手のベンチの「ポケモンV」で、呼び出せるもの
const vGustTargets = (game, player) => gustTargets(game, player, SUPPORTER).filter(pokemon => isPokemonV(game.topCard(pokemon)));

// セレナ：手札を3枚までトラッシュ（必ず1枚は選ぶ）して、手札が5枚になるように引く
function serenaDiscard(game, player) {
    if (player.hand.length === 0) return;
    game.promptCards({
        player,
        cards: player.hand,
        min: 1,
        max: Math.min(3, player.hand.length),
        title: 'トラッシュする手札を3枚まで選ぶ（必ず1枚は選ぶ）',
        purpose: 'supporter-discard-any',
        cpuAnswer: (g, prompt) => topIndices(prompt.cards, inst => discardScore(g, player, inst), Math.min(3, prompt.cards.length)),
        callback: discarded => {
            discarded.forEach(inst => game.moveCard(player.hand, player.discard, inst));
            game.log(`${player.name}は${names(game, discarded)}をトラッシュした`);
            drawUntil(game, player, 5);
        }
    });
}

// セレナ：相手のベンチの「ポケモンV」を、バトルポケモンと入れ替える
function serenaGust(game, player) {
    const opponent = game.opponentOf(player);
    const targets = vGustTargets(game, player);
    if (targets.length === 0) return;
    game.promptPokemon({
        player,
        pokemon: targets,
        min: 1,
        max: 1,
        title: 'バトル場に呼び出す相手の「ポケモンV」を選ぶ',
        purpose: 'boss-target',
        callback: ([target]) => game.switchActive(opponent, target)
    });
}
