/**
 * エクストラ（マーク E〜G）のグッズの効果（カードの名前で引く）。書き方は cards/HOOKS.md
 *
 * まだ書いていないグッズ（ゲームの本体に仕組みが要るもの・カードのデータにない印を使うもの）
 *   ミラージュゲート・ロストスイーパー：ロストゾーンがない
 *   活力の壺・おむかえちょうちん・パワータブレット：「いちげき」「フュージョン」のポケモンを見分ける印が、カードのデータにない
 *   カビゴンドール：対戦準備でウラにして場に出す仕組みがない
 */

import { shuffle } from '../../random.js';
import {
    isPokemon, isBasicPokemon, isEvolutionPokemon, isEnergyCard, isBasicEnergy, isSpecialEnergy, handSize, canDraw, names, allIndices, topIndices, cpuAll, cpuDiscardFromHand, deckHas, cardsIn, hasIn, damagedPokemon, healAll, knockedOutLastTurn, isBehindInPrizes, isSecondPlayersFirstTurn, canAffectByTrainer, affectableOpponents, gustTargets, gustOpponent, cpuWantsGust, canAttackNow, movableFromDiscard, searchToHand, discardToHand, discardGroupsToDeck, lookTopToHand, discardFromHand, attachFromOutsideTo, remainingHp
} from './efg-common.js';
import { fossil } from './fossils.js';

const ITEM = 'item';

// 手札にある、同じ名前のカードの枚数
const copiesInHand = (game, player, name) => player.hand.filter(inst => game.cardName(inst) === name).length;

// 同時に使う分（このカードのほかの同じ名前のカード）をトラッシュする
function discardPartners(game, player, inst, count) {
    const partners = player.hand.filter(card => card !== inst && game.cardName(card) === game.cardName(inst)).slice(0, count);
    partners.forEach(card => game.moveCard(player.hand, player.discard, card));
    if (partners.length) game.log(`${player.name}は${partners.length}枚の${game.cardName(inst)}もいっしょに使った`);
}

// 山札を探して手札に加える（CPU の答えは、既存の search-card の判断にまかせる）
const search = (filter, max, title) => (game, player) => searchToHand(game, player, filter, max, title);
const hasInDeck = filter => (game, player) => deckHas(game, player, filter);

// 山札の上から count 枚を見て、条件に合うカードを max 枚まで手札に加えるグッズ
function lookTop({ count, filter, max, title }) {
    return {
        canPlay: canDraw,
        play: (game, player) => lookTopToHand(game, player, { count, filter, max, title }),
        cpuWants: (game, player) => deckHas(game, player, () => true) && player.deck.slice(0, count).some(inst => filter(game.cardOf(inst)))
    };
}

// 山札から1枚選ぶグッズ
function searchItem({ filter, max = 1, title, canPlay }) {
    return {
        canPlay: (game, player) => canDraw(game, player) && (canPlay ? canPlay(game, player) : true),
        play: search(filter, max, title),
        cpuWants: hasInDeck(filter)
    };
}

// 全員のHPを回復するグッズ
function healAllItem({ own, opponent }) {
    return {
        canPlay: (game, player) => damagedPokemon(game, player).length > 0 || (opponent && damagedPokemon(game, game.opponentOf(player)).length > 0),
        play: (game, player) => {
            if (own) healAll(game, player, own);
            if (opponent) healAll(game, game.opponentOf(player), opponent);
        },
        cpuWants: (game, player) => {
            const mine = damagedPokemon(game, player).reduce((sum, pokemon) => sum + Math.min(own, pokemon.damage), 0);
            const theirs = opponent ? damagedPokemon(game, game.opponentOf(player)).reduce((sum, pokemon) => sum + Math.min(opponent, pokemon.damage), 0) : 0;
            return mine >= 30 && mine > theirs;
        }
    };
}

// 基本エネルギーをトラッシュから、条件に合う自分のポケモンにつける
function attachFromDiscard(game, player, targetFilter, title) {
    const energies = cardsIn(game, player.discard, card => isBasicEnergy(card));
    if (energies.length === 0) return;
    game.promptCards({
        player,
        cards: energies,
        min: 1,
        max: 1,
        title,
        purpose: 'discard-energy-pick', energyTargets: game.inPlay(player).filter(targetFilter),
        callback: ([inst]) => {
            game.removeCard(player.discard, inst);
            game.attachAnyWay(player, [inst], targetFilter, 'attach-energy-target');
        }
    });
}

const isBenchOf = (player, pokemon) => player.bench.includes(pokemon);

export const TRAINER_EFFECTS = {
    // ===== 山札を探す・見る =====
    'ネストボール': {
        canPlay: (game, player) => player.bench.length < game.benchLimit(player) && canDraw(game, player),
        play: (game, player) => game.benchFromDeck(player, isBasicPokemon, 1, 'bench-basic'),
        cpuWants: (game, player) => player.bench.length < 4 && deckHas(game, player, isBasicPokemon)
    },
    'レベルボール': searchItem({ filter: card => isPokemon(card) && card.hp <= 90, title: '手札に加えるHP90以下のポケモンを選ぶ' }),
    'フェザーボール': searchItem({ filter: card => isPokemon(card) && card.retreat === 0, title: '手札に加える、にげるためのエネルギーがないポケモンを選ぶ' }),
    '霧の水晶': searchItem({
        filter: card => (isBasicPokemon(card) && card.type === 'psychic') || (isEnergyCard(card) && card.energyType === 'psychic'),
        title: '手札に加える[超]のたねポケモンか[超]エネルギーを選ぶ'
    }),
    'スーパーボール': lookTop({ count: 7, filter: isPokemon, max: 1, title: '手札に加えるポケモンを選ぶ' }),
    'エネくじ': lookTop({ count: 7, filter: isEnergyCard, max: 1, title: '手札に加えるエネルギーを選ぶ（加えないなら選ばない）' }),
    'ロトりぼう': lookTop({ count: 4, filter: card => card.trainerType === 'supporter', max: 4, title: '手札に加えるサポートを選ぶ' }),
    'ツールボックス': lookTop({ count: 7, filter: card => card.trainerType === 'tool', max: 7, title: '手札に加える「ポケモンのどうぐ」を選ぶ' }),
    'キャプチャーアロマ': {
        canPlay: canDraw,
        play: (game, player) => {
            const heads = game.flipCoin();
            searchToHand(game, player, heads ? isEvolutionPokemon : isBasicPokemon, 1,
                heads ? '手札に加える進化ポケモンを選ぶ' : '手札に加えるたねポケモンを選ぶ', 'search-pokemon');
        },
        cpuWants: hasInDeck(isPokemon)
    },
    'おとどけドローン': {
        canPlay: canDraw,
        play: (game, player) => {
            const first = game.flipCoin();
            const second = game.flipCoin();
            if (first && second) searchToHand(game, player, () => true, 1, '手札に加えるカードを選ぶ');
        },
        cpuWants: () => true
    },
    'キャンプセット': {
        // 番が終わるので、ワザを使えず手札も少ないときだけ
        cpuWants: (game, player) => !canAttackNow(game, player) && player.hand.length <= 4,
        // 使ったら自分の番は終わる
        canPlay: canDraw,
        play: (game, player) => {
            searchToHand(game, player, () => true, 1, '手札に加えるカードを選ぶ');
            game.endTurnByEffect(player);
        }
    },
    '大地の器': {
        canPlay: (game, player) => handSize(player) >= 1 && canDraw(game, player),
        play: (game, player) => discardFromHand(game, player, 1, () => searchToHand(game, player, card => isBasicEnergy(card), 2, '手札に加える基本エネルギーを選ぶ', 'search-card')),
        cpuWants: (game, player) => handSize(player) >= 2 && deckHas(game, player, card => isBasicEnergy(card))
    },
    'テクノレーダー': {
        canPlay: (game, player) => handSize(player) >= 1 && canDraw(game, player),
        play: (game, player) => discardFromHand(game, player, 1, () => searchToHand(game, player, card => isPokemon(card) && card.future, 2, '手札に加える「未来」のポケモンを選ぶ')),
        cpuWants: (game, player) => handSize(player) >= 2 && deckHas(game, player, card => isPokemon(card) && card.future)
    },
    'はげましのてがみ': {
        canPlay: (game, player) => knockedOutLastTurn(game, player) && canDraw(game, player),
        cannotPlayReason: '前の相手の番に、自分のポケモンがきぜつしていないので使えません',
        play: (game, player) => searchToHand(game, player, card => isBasicEnergy(card), 3, '手札に加える基本エネルギーを3枚まで選ぶ'),
        cpuWants: hasInDeck(card => isBasicEnergy(card))
    },
    'バトルVIPパス': {
        // 最初の自分の番にしか使えない
        canPlay: (game, player) => player.turnsTaken === 1 && player.bench.length < game.benchLimit(player) && canDraw(game, player),
        cannotPlayReason: '最初の自分の番でないので使えません',
        play: (game, player) => game.benchFromDeck(player, isBasicPokemon, 2, 'bench-basic'),
        cpuWants: hasInDeck(isBasicPokemon)
    },
    'トレッキングシューズ': {
        canPlay: canDraw,
        play: (game, player) => {
            const top = player.deck[0];
            const name = game.cardName(top);
            game.log(`${player.name}は山札の上のカードを見た`);
            game.log(`山札の上は${name}`, { to: player.id });
            game.promptChoose({
                player,
                options: [`${name}を手札に加える`, `${name}をトラッシュして、山札を1枚引く`],
                title: 'トレッキングシューズ：山札の上のカードをどうするか選ぶ',
                purpose: 'choose-effect',
                cpuAnswer: g => [needsTop(g, player, top) ? 0 : 1],
                callback: ([index]) => {
                    if (index === 0) {
                        game.removeCard(player.deck, top);
                        game.addToHand(player, [top]);
                    } else {
                        game.moveCard(player.deck, player.discard, top);
                        game.log(`${player.name}は${name}をトラッシュした`);
                        game.draw(player, 1);
                    }
                },
                card: top.id
            });
        },
        cpuWants: (game, player) => handSize(player) <= 5 && canDraw(game, player)
    },
    'サバイバルセット': {
        // 山札を下から3枚見て、好きな順番に入れ替えて、山札の上にもどす
        canPlay: canDraw,
        play: (game, player) => {
            const bottom = player.deck.slice(-3);
            game.log(`${player.name}は山札を下から${bottom.length}枚見た`);
            const putOnTop = ordered => {
                ordered.forEach(inst => game.removeCard(player.deck, inst));
                player.deck.unshift(...ordered);
                game.log(`${player.name}は山札の下から${ordered.length}枚を、山札の上にもどした`);
            };
            if (bottom.length <= 1) {
                putOnTop(bottom);
                return;
            }
            game.promptCards({
                player,
                cards: bottom,
                min: bottom.length,
                max: bottom.length,
                title: '山札の上にもどす順に、上から選ぶ',
                purpose: 'reorder-deck',
                // 手札に欲しいカードを上に
                cpuAnswer: (g, prompt) => allIndices(prompt.max)
                    .sort((a, b) => Number(needsTop(g, player, prompt.cards[b])) - Number(needsTop(g, player, prompt.cards[a]))),
                callback: putOnTop
            });
        },
        cpuWants: (game, player) => player.deck.length >= 8 && player.deck.slice(-3).some(inst => needsTop(game, player, inst))
    },
    'すりかえカップ': {
        canPlay: (game, player) => handSize(player) >= 1 && canDraw(game, player),
        play: (game, player) => game.promptCards({
            player,
            cards: player.hand,
            min: 1,
            max: 1,
            title: '山札の上のカードと入れ替える手札を1枚選ぶ',
            purpose: 'supporter-discard-hand',
            cpuAnswer: cpuDiscardFromHand,
            callback: ([chosen]) => {
                const top = player.deck.shift();
                game.removeCard(player.hand, chosen);
                player.deck.unshift(chosen);
                player.hand.push(top);
                game.log(`${player.name}は手札を1枚、山札の上のカードと入れ替えた`);
                game.log(`${game.cardName(top)}を手札に加え、${game.cardName(chosen)}を山札の上に置いた`, { to: player.id });
            }
        }),
        cpuWants: () => false
    },

    // ===== トラッシュからもどす =====
    'レスキューキャリー': {
        canPlay: (game, player) => movableFromDiscard(game, player, card => isPokemon(card) && card.hp <= 90).length > 0,
        play: (game, player) => discardToHand(game, player, card => isPokemon(card) && card.hp <= 90, 2, '手札に加えるHP90以下のポケモンを2枚まで選ぶ'),
        cpuWants: () => true
    },
    'すごいつりざお': {
        canPlay: (game, player) => movableFromDiscard(game, player, card => isPokemon(card) || isBasicEnergy(card)).length > 0,
        play: (game, player) => {
            const candidates = movableFromDiscard(game, player, card => isPokemon(card) || isBasicEnergy(card));
            game.promptCards({
                player,
                cards: candidates,
                min: game.followsCardReading ? 1 : 0,
                max: Math.min(3, candidates.length),
                title: '山札にもどすポケモンと基本エネルギーを、合計3枚まで選ぶ',
                purpose: 'discard-to-deck',
                cpuAnswer: cpuAll,
                callback: selected => {
                    const moved = selected.filter(inst => game.moveCard(player.discard, player.deck, inst));
                    if (moved.length) game.log(`${player.name}はトラッシュの${names(game, moved)}を山札にもどした`);
                    game.shuffleDeck(player);
                }
            });
        },
        cpuWants: (game, player) => movableFromDiscard(game, player, card => isPokemon(card) || isBasicEnergy(card)).length >= 3
    },
    'ともだちてちょう': {
        canPlay: (game, player) => movableFromDiscard(game, player, card => card.trainerType === 'supporter').length > 0,
        play: (game, player) => discardGroupsToDeck(game, player, [{ filter: card => card.trainerType === 'supporter', max: 2, title: '山札にもどすサポートを2枚まで選ぶ' }]),
        cpuWants: (game, player) => movableFromDiscard(game, player, card => card.trainerType === 'supporter').length >= 2
    },
    'ネモのリュック': {
        canPlay: (game, player) => movableFromDiscard(game, player, card => card.name === 'ネモ').length > 0,
        play: (game, player) => discardToHand(game, player, card => card.name === 'ネモ', 2, '手札に加える「ネモ」を2枚まで選ぶ'),
        cpuWants: () => true
    },
    'スーパーエネルギー回収': {
        // 自分の手札を2枚トラッシュしなければ使えない。このカードの効果でトラッシュしたエネルギーは選べない
        canPlay: (game, player) => handSize(player) >= 2,
        play: (game, player) => discardFromHand(game, player, 2, discarded => {
            const candidates = movableFromDiscard(game, player, card => isBasicEnergy(card)).filter(inst => !discarded.includes(inst));
            if (candidates.length === 0) return;
            game.promptCards({
                player,
                cards: candidates,
                min: game.followsCardReading ? 1 : 0,
                max: Math.min(4, candidates.length),
                title: '手札に加える基本エネルギーを4枚まで選ぶ',
                purpose: 'energy-retrieval',
                cpuAnswer: cpuAll,
                callback: selected => {
                    const moved = selected.filter(inst => game.moveCard(player.discard, player.hand, inst));
                    if (moved.length) game.log(`${player.name}は${names(game, moved)}を手札に加えた`);
                }
            });
        }),
        cpuWants: (game, player) => handSize(player) >= 4 && movableFromDiscard(game, player, card => isBasicEnergy(card)).length >= 3
    },
    'クロスシーバー': {
        // 2枚同時にしか使えない（効果は2枚で1回）
        canPlay: (game, player) => copiesInHand(game, player, 'クロスシーバー') >= 2
            && movableFromDiscard(game, player, card => isPokemon(card) || card.trainerType === 'supporter').length > 0,
        cannotPlayReason: '2枚同時にしか使えません',
        play: (game, player, inst) => {
            discardPartners(game, player, inst, 1);
            discardToHand(game, player, card => isPokemon(card) || card.trainerType === 'supporter', 1, '手札に加えるポケモンかサポートを選ぶ', game.followsCardReview ? 1 : 0);
        },
        cpuWants: () => true
    },

    // ===== 回復 =====
    'おいしいみずセット': healAllItem({ own: 20 }),
    'ピクニックバスケット': healAllItem({ own: 30, opponent: 30 }),
    'クワッドストーン': {
        // 1枚または4枚同時に使える。1枚：バトルポケモンのHPを10回復 / 4枚：自分のポケモン全員のHPをすべて回復（4枚で1回）
        canPlay: (game, player) => (Boolean(player.active) && player.active.damage > 0)
            || (copiesInHand(game, player, 'クワッドストーン') >= 4 && damagedPokemon(game, player).length > 0),
        play: (game, player, inst) => {
            const partners = player.hand.filter(card => card !== inst && game.cardName(card) === 'クワッドストーン');
            const healOne = () => { if (player.active && player.active.damage > 0) game.heal(player.active, 10); };
            const healEverything = () => {
                discardPartners(game, player, inst, 3);
                damagedPokemon(game, player).forEach(pokemon => game.heal(pokemon, pokemon.damage));
            };
            if (partners.length < 3 || damagedPokemon(game, player).length === 0) {
                healOne();
                return;
            }
            game.promptConfirm({
                player,
                title: '4枚同時に使って、自分のポケモン全員のHPをすべて回復しますか？（いいえなら、バトルポケモンのHPを10回復）',
                purpose: 'choose-effect',
                cpuAnswer: () => true,
                callback: yes => (yes ? healEverything() : healOne())
            });
        },
        cpuWants: (game, player) => (copiesInHand(game, player, 'クワッドストーン') >= 4 && damagedPokemon(game, player).length >= 2)
    },
    'ファイトオレ': {
        // 自分のサイドの残り枚数が、相手のサイドの残り枚数より多いときにしか使えない
        canPlay: (game, player) => isBehindInPrizes(game, player) && damagedPokemon(game, player).length > 0,
        cannotPlayReason: '自分のサイドの残り枚数が、相手より多くないので使えません',
        play: (game, player) => game.promptPokemon({
            player,
            pokemon: damagedPokemon(game, player),
            min: 1,
            max: 1,
            title: '回復するポケモンを選ぶ',
            purpose: 'potion',
            callback: ([target]) => game.heal(target, 60)
        }),
        cpuWants: (game, player) => damagedPokemon(game, player).some(pokemon => pokemon.damage >= 60)
    },
    'あまいミツ': {
        canPlay: (game, player) => damagedPokemon(game, player).length > 0,
        play: (game, player) => game.promptPokemon({
            player,
            pokemon: damagedPokemon(game, player),
            min: 1,
            max: 1,
            title: 'HPを回復するポケモンを選ぶ',
            purpose: 'potion',
            callback: ([target]) => {
                let heads = 0;
                while (game.flipCoin()) heads++;
                game.heal(target, heads * 40);
            }
        }),
        cpuWants: (game, player) => damagedPokemon(game, player).some(pokemon => pokemon.damage >= 40)
    },
    'いれかえカート': {
        // 自分のバトル場のたねポケモンをベンチポケモンと入れ替える。その後、ベンチに入れ替えたポケモンのHPを30回復する
        canPlay: (game, player) => Boolean(player.active) && game.topCard(player.active).stage === 0 && player.bench.length > 0,
        play: (game, player) => {
            const old = player.active;
            game.promptPokemon({
                player,
                pokemon: player.bench,
                min: 1,
                max: 1,
                title: 'バトル場に出すベンチポケモンを選ぶ',
                purpose: 'switch',
                callback: ([target]) => {
                    game.switchActive(player, target);
                    if (game.inPlay(player).includes(old) && player.active !== old) game.heal(old, 30);
                }
            });
        },
        cpuWants: (game, player) => Boolean(player.active) && game.topCard(player.active).stage === 0 && player.bench.length > 0 && player.active.damage >= 30
    },

    // ===== エネルギーをつける =====
    'ダークパッチ': {
        canPlay: (game, player) => hasIn(game, player.discard, card => isBasicEnergy(card, 'darkness'))
            && player.bench.some(pokemon => game.typesOf(pokemon).includes('darkness')),
        play: (game, player) => {
            const energies = cardsIn(game, player.discard, card => isBasicEnergy(card, 'darkness'));
            game.promptCards({
                player,
                cards: energies,
                min: 1,
                max: 1,
                title: 'ベンチの[悪]ポケモンにつける基本[悪]エネルギーを選ぶ',
                purpose: 'discard-energy-pick',
                callback: ([inst]) => {
                    game.removeCard(player.discard, inst);
                    game.attachAnyWay(player, [inst], pokemon => isBenchOf(player, pokemon) && game.typesOf(pokemon).includes('darkness'), 'attach-energy-target');
                }
            });
        },
        cpuWants: () => true
    },
    'エネルギーシール': {
        canPlay: (game, player) => player.bench.length > 0 && hasIn(game, player.discard, card => isBasicEnergy(card)),
        play: (game, player) => {
            if (game.flipCoin()) attachFromDiscard(game, player, pokemon => isBenchOf(player, pokemon), 'ベンチポケモンにつける基本エネルギーを選ぶ');
        },
        cpuWants: () => true
    },
    'エレキジェネレーター': {
        // 山札を上から5枚見て、その中から基本[L]エネルギーを2枚まで選び、ベンチの[L]ポケモンに好きなようにつける
        canPlay: (game, player) => canDraw(game, player) && player.bench.some(pokemon => game.typesOf(pokemon).includes('lightning')),
        play: (game, player) => {
            const top = player.deck.slice(0, 5);
            const candidates = cardsIn(game, top, card => isBasicEnergy(card, 'lightning'));
            game.log(`${player.name}は山札を上から${top.length}枚見た`);
            game.log(`見たカード：${top.map(inst => game.cardName(inst)).join('・') || 'なし'}`, { to: player.id });
            const attach = selected => {
                selected.forEach(inst => game.removeCard(player.deck, inst));
                game.shuffleDeck(player);
                game.attachAnyWay(player, selected, pokemon => isBenchOf(player, pokemon) && game.typesOf(pokemon).includes('lightning'), 'attach-energy-target');
            };
            if (candidates.length === 0) {
                attach([]);
                return;
            }
            game.promptCards({
                player,
                cards: candidates,
                min: 0,
                max: Math.min(2, candidates.length),
                title: 'ベンチの[雷]ポケモンにつける基本[雷]エネルギーを2枚まで選ぶ',
                purpose: 'search-energy-attach',
                cpuAnswer: cpuAll,
                callback: attach
            });
        },
        cpuWants: (game, player) => player.deck.slice(0, 5).some(inst => isBasicEnergy(game.cardOf(inst), 'lightning'))
    },
    'あとだしターボ': {
        // 後攻プレイヤーの最初の番しか使えず、使ったら自分の番は終わる
        canPlay: (game, player) => isSecondPlayersFirstTurn(game, player) && canDraw(game, player),
        cannotPlayReason: '後攻プレイヤーの最初の番でないので使えません',
        play: (game, player) => {
            game.searchDeck({
                player,
                filter: card => isBasicEnergy(card),
                max: 1,
                title: 'ポケモンにつける基本エネルギーを選ぶ',
                purpose: 'search-energy',
                onSelected: found => found.forEach(inst => attachFromOutsideTo(game, player, inst, game.inPlay(player), `${game.cardName(inst)}をつけるポケモンを選ぶ`))
            });
            game.endTurnByEffect(player);
        },
        cpuWants: hasInDeck(card => isBasicEnergy(card))
    },
    'ガッツのつるはし': {
        // 山札の上を1枚オモテにして、[F]エネルギーならベンチポケモンにつける。そうでないなら手札に加える
        // 版3から、ベンチがいなくても使える（文に条件がない。版2までの対局は使えない）
        canPlay: (game, player) => canDraw(game, player) && (game.followsCardText || player.bench.length > 0),
        cannotPlayReason: 'ベンチポケモンがいないので使えません',
        play: (game, player) => {
            const top = player.deck[0];
            const card = game.cardOf(top);
            game.log(`${player.name}は山札の上のカードをオモテにした（${card.name}）`);
            if (isEnergyCard(card) && card.energyType === 'fighting') {
                if (player.bench.length === 0) return; // つける先がないので、山札の上に残す
                game.removeCard(player.deck, top);
                attachFromOutsideTo(game, player, top, player.bench, `${card.name}をつけるベンチポケモンを選ぶ`);
            } else {
                game.removeCard(player.deck, top);
                game.addToHand(player, [top], { reveal: true });
            }
        },
        cpuWants: (game, player) => (game.followsCardText || player.bench.length > 0) && player.deck.length > 0
    },

    // ===== 入れ替える・呼び出す =====
    'カウンターキャッチャー': {
        // 自分のサイドの残り枚数が、相手のサイドの残り枚数より多いときにしか使えない
        canPlay: (game, player) => isBehindInPrizes(game, player) && gustTargets(game, player, ITEM).length > 0,
        cannotPlayReason: '自分のサイドの残り枚数が、相手より多くないので使えません',
        play: (game, player) => gustOpponent(game, player, ITEM),
        cpuWants: (game, player) => cpuWantsGust(game, player, ITEM)
    },
    'あなぬけのヒモ': {
        // おたがいのプレイヤーは、自分のバトルポケモンをベンチポケモンと入れ替える（相手からおこない、ベンチがいないプレイヤーは入れ替えない）
        canPlay: (game, player) => player.bench.length > 0 || game.opponentOf(player).bench.length > 0,
        play: (game, player) => game.runNext(
            () => switchOpponentItself(game, player),
            () => game.promptSwitchOwnActive(player, 'switch')
        ),
        cpuWants: (game, player) => Boolean(player.active) && player.bench.length > 0 && !canAttackNow(game, player)
    },
    'クロススイッチャー': {
        // 2枚同時にしか使えない。相手のベンチポケモンを1匹選び、バトルポケモンと入れ替える。その後、自分のバトルポケモンをベンチポケモンと入れ替える
        canPlay: (game, player) => copiesInHand(game, player, 'クロススイッチャー') >= 2 && gustTargets(game, player, ITEM).length > 0 && player.bench.length > 0,
        cannotPlayReason: '2枚同時にしか使えません',
        play: (game, player, inst) => {
            discardPartners(game, player, inst, 1);
            gustOpponent(game, player, ITEM, () => game.promptSwitchOwnActive(player, 'switch'));
        },
        cpuWants: (game, player) => cpuWantsGust(game, player, ITEM)
    },
    'うねりの扇': {
        // 相手の場のポケモンについている特殊エネルギーを1個選び、相手の山札の下にもどす
        canPlay: (game, player) => specialEnergiesOf(game, player).length > 0,
        play: (game, player) => {
            const entries = specialEnergiesOf(game, player);
            game.promptCards({
                player,
                cards: entries.map(entry => entry.inst),
                min: 1,
                max: 1,
                title: '相手の山札の下にもどす特殊エネルギーを選ぶ',
                purpose: 'discard-opponent-energy',
                callback: ([inst]) => {
                    const entry = entries.find(item => item.inst === inst);
                    if (entry && game.removeEnergy(entry.pokemon, inst, 'deck')) game.log(`${game.topCard(entry.pokemon).name}の${game.cardName(inst)}を相手の山札の下にもどした`);
                }
            });
        },
        cpuWants: (game, player) => specialEnergiesOf(game, player).length > 0
    },
    'スナッチアーム': {
        // 相手の手札を見て、その中からポケモンを1枚選び、相手の山札の下にもどす
        canPlay: (game, player) => game.opponentOf(player).hand.length > 0,
        play: (game, player) => {
            const opponent = game.opponentOf(player);
            game.revealHand(opponent, player);
            const pokemon = cardsIn(game, opponent.hand, isPokemon);
            if (pokemon.length === 0) {
                game.log('相手の手札にポケモンはなかった');
                return;
            }
            game.promptCards({
                player,
                cards: pokemon,
                min: 1,
                max: 1,
                title: '相手の山札の下にもどすポケモンを選ぶ',
                purpose: 'discard-opponent-hand',
                cpuAnswer: (g, prompt) => topIndices(prompt.cards, inst => g.cardOf(inst).hp, 1),
                callback: ([inst]) => {
                    game.moveCard(opponent.hand, opponent.deck, inst);
                    game.log(`${game.cardName(inst)}を相手の山札の下にもどした`);
                }
            });
        },
        cpuWants: (game, player) => game.opponentOf(player).hand.length >= 4
    },
    'やまびこホーン': {
        // 呼び出せる手（ボスの指令）があるときに、倒しやすいたねポケモンを相手のベンチに出しておく
        cpuWants: (game, player) => !game.turnState.supporterPlayed && player.hand.some(inst => game.cardName(inst) === 'ボスの指令')
            && game.opponentOf(player).discard.some(inst => {
                const card = game.cardOf(inst);
                return isBasicPokemon(card) && (card.hp <= 90 || Boolean(card.rule));
            }),
        // 相手のトラッシュからたねポケモンを1枚選び、相手のベンチに出す
        canPlay: (game, player) => {
            const opponent = game.opponentOf(player);
            return opponent.bench.length < game.benchLimit(opponent) && hasIn(game, opponent.discard, isBasicPokemon);
        },
        play: (game, player) => {
            const opponent = game.opponentOf(player);
            const candidates = cardsIn(game, opponent.discard, isBasicPokemon);
            game.promptCards({
                player,
                cards: candidates,
                min: 1,
                max: 1,
                title: '相手のベンチに出すたねポケモンを選ぶ',
                purpose: 'bench-basic',
                cpuAnswer: (g, prompt) => topIndices(prompt.cards, inst => -g.cardOf(inst).hp, 1),
                callback: ([inst]) => {
                    if (opponent.bench.length >= game.benchLimit(opponent)) return;
                    game.removeCard(opponent.discard, inst);
                    const pokemon = game.createPokemon(inst);
                    opponent.bench.push(pokemon);
                    game.log(`${opponent.name}のベンチに${game.cardName(inst)}が出た`);
                    game.hookAll('onPokemonBenched', opponent, pokemon);
                }
            });
        }
    },
    'キャンセルコロン': {
        // この番の終わりまで、相手のバトルポケモンの特性は、すべてなくなる（新しくバトル場に出したポケモンもふくむ）
        canPlay: game => Boolean(game.opponentOf(game.players[game.current]).active),
        play: (game, player) => game.addPlayerEffect(player, 'cancelCologne', game.turn, {
            hooks: {
                suppressAbility: (g, source, pokemon) => g.opponentOf(source.player).active === pokemon
            }
        }),
        cpuWants: (game, player) => {
            const active = game.opponentOf(player).active;
            return Boolean(active) && Boolean(game.topCard(active).ability);
        }
    },

    // ===== 手札・サイド =====
    'アルセウスフォン': {
        cpuWants: (game, player) => player.prizes.some(inst => !inst.faceUp),
        // 山札を上から1枚見て、もとにもどす。のぞむなら、ウラになっている自分のサイドを1枚選び、山札の上のカードと、ウラのまま入れ替える
        canPlay: (game, player) => canDraw(game, player),
        play: (game, player) => {
            const top = player.deck[0];
            const faceDown = player.prizes.filter(inst => !inst.faceUp);
            game.log(`${player.name}は山札の上のカードを見た`);
            game.log(`山札の上は${game.cardName(top)}`, { to: player.id });
            if (faceDown.length === 0) return;
            game.promptConfirm({
                player,
                title: `山札の上は「${game.cardName(top)}」。ウラのサイドと入れ替えますか？`,
                card: top.id,
                purpose: 'choose-effect',
                // 山札の上が手札にもあるカード（いらない）なら、サイドと入れ替える
                cpuAnswer: g => player.hand.some(inst => g.cardName(inst) === g.cardName(top)),
                callback: yes => {
                    if (!yes) return;
                    game.promptChoose({
                        player,
                        options: faceDown.map(inst => `サイド${player.prizes.indexOf(inst) + 1}枚目`),
                        title: '山札の上のカードと入れ替えるサイドを選ぶ（ウラのまま入れ替える）',
                        purpose: 'choose-effect',
                        cpuAnswer: () => [0],
                        callback: ([index]) => {
                            const prize = faceDown[index];
                            const at = player.prizes.indexOf(prize);
                            const current = player.deck[0];
                            if (at < 0 || !current) return;
                            player.prizes[at] = current;
                            player.deck[0] = prize;
                            game.log(`${player.name}は山札の上のカードと、ウラのサイドを1枚入れ替えた`);
                        }
                    });
                }
            });
        }
    },
    'ヒスイのヘビーボール': {
        // ウラになっている自分のサイドのオモテをすべて見て、たねポケモンを1枚選び、この「ヒスイのヘビーボール」と入れ替えて、手札に加える
        // 見たサイドや入れ替えたカードはすべてウラにして切り、サイドとして置く
        canPlay: (game, player) => player.prizes.length > 0,
        play: (game, player, inst) => {
            const faceDown = player.prizes.filter(prize => !prize.faceUp);
            game.log(`${player.name}はウラのサイドをすべて見た`);
            game.log(`サイド：${faceDown.map(prize => game.cardName(prize)).join('・') || 'なし'}`, { to: player.id });
            const candidates = cardsIn(game, faceDown, isBasicPokemon);
            const finish = chosen => {
                if (chosen) {
                    const at = player.prizes.indexOf(chosen);
                    player.prizes[at] = inst;
                    game.addToHand(player, [chosen], { reveal: true });
                }
                faceDown.forEach(prize => { delete prize.faceUp; });
                delete inst.faceUp;
                // 版7から：手札に加えなかったときも、見たサイドは切る
                if (chosen || (game.followsCardReading && faceDown.length)) shuffle(player.prizes, () => game.random());
            };
            if (candidates.length === 0) {
                game.log('サイドにたねポケモンはなかった');
                if (game.followsCardReading) finish(null);
                return;
            }
            game.promptCards({
                player,
                cards: candidates,
                min: 0,
                max: 1,
                title: '手札に加えるたねポケモンを選ぶ',
                purpose: 'search-pokemon',
                cpuAnswer: (g, prompt) => topIndices(prompt.cards, card => g.cardOf(card).hp, 1),
                callback: ([chosen]) => finish(chosen)
            });
        },
        // 入れ替えたときは、このカードがサイドに置かれる（トラッシュには行かない）
        afterPlay: (game, player, inst) => {
            if (!player.prizes.includes(inst)) player.discard.push(inst);
        },
        cpuWants: (game, player) => player.prizes.length > 0 && player.bench.length < 2
    },

    // ===== 化石（場に出る）=====
    '古びたかいの化石': fossil(),
    '古びたこうらの化石': fossil(),
    '古びたひみつのコハク': fossil(),
    'なぞの化石': fossil({ immune: false }),

    // ===== ダメカン =====
    'ダメージポンプ': {
        // バトル場がいちばん傷ついていて、ベンチに余裕のあるポケモンがいれば、ダメカンを逃がす
        cpuWants: (game, player) => {
            const active = player.active;
            return Boolean(active) && active.damage >= 20 && player.bench.every(pokemon => pokemon.damage <= active.damage)
                && player.bench.some(pokemon => remainingHp(game, pokemon) >= 60);
        },
        // 自分の場のポケモン1匹にのっているダメカンを2個まで選び、自分の別のポケモンに好きなようにのせ替える
        canPlay: (game, player) => game.inPlay(player).length >= 2 && damagedPokemon(game, player).length > 0,
        play: (game, player) => game.promptPokemon({
            player,
            pokemon: damagedPokemon(game, player),
            min: 1,
            max: 1,
            title: 'ダメカンをのせ替える元のポケモンを選ぶ',
            purpose: 'self-damage-target',
            cpuAnswer: (g, prompt) => topIndices(prompt.pokemon, pokemon => pokemon.damage, 1),
            callback: ([source]) => {
                const most = Math.min(2, source.damage / 10);
                game.promptChoose({
                    player,
                    options: Array.from({ length: most }, (_, index) => `ダメカン${index + 1}個`),
                    title: 'のせ替えるダメカンの数を選ぶ',
                    purpose: 'choose-effect',
                    cpuAnswer: () => [most - 1],
                    callback: ([index]) => {
                        const steps = Array.from({ length: index + 1 }, () => () => {
                            const targets = game.inPlay(player).filter(pokemon => pokemon !== source);
                            if (source.damage <= 0 || targets.length === 0) return;
                            game.promptPokemon({
                                player,
                                pokemon: targets,
                                min: 1,
                                max: 1,
                                title: 'ダメカン1個をのせ替えるポケモンを選ぶ',
                                purpose: 'self-damage-target',
                                cpuAnswer: (g, prompt) => topIndices(prompt.pokemon, pokemon => remainingHp(g, pokemon), 1),
                                callback: ([target]) => game.moveCounters(source, target, 10)
                            });
                        });
                        game.runNext(...steps, () => game.checkKnockouts());
                    }
                });
            }
        })
    }
};

// 山札の上に置きたいカードか（CPU の目安：ポケモン・エネルギー・サポートなど、手札に欲しいもの）
function needsTop(game, player, inst) {
    const card = game.cardOf(inst);
    if (card.kind === 'pokemon') return card.stage === 0 && player.bench.length < 3;
    if (card.kind === 'energy') return true;
    return card.trainerType === 'supporter' || card.trainerType === 'item';
}

// 相手の場のポケモンについている特殊エネルギー（このグッズの効果を受けるポケモンのもの）
function specialEnergiesOf(game, player) {
    return affectableOpponents(game, player, 'energy', ITEM)
        .flatMap(pokemon => pokemon.energies.filter(inst => isSpecialEnergy(game.cardOf(inst))).map(inst => ({ pokemon, inst })));
}

// あなぬけのヒモ：相手が、自分のバトルポケモンをベンチポケモンと入れ替える
function switchOpponentItself(game, player) {
    const opponent = game.opponentOf(player);
    if (opponent.bench.length === 0 || !opponent.active) return;
    if (!canAffectByTrainer(game, player, opponent.active, 'switch', ITEM)) return;
    game.promptPokemon({
        player: opponent,
        pokemon: opponent.bench.filter(pokemon => canAffectByTrainer(game, player, pokemon, 'switch', ITEM)),
        min: 1,
        max: 1,
        title: 'バトル場に出すベンチポケモンを選ぶ',
        purpose: 'forced-switch',
        callback: ([target]) => { if (target) game.switchActive(opponent, target); }
    });
}
