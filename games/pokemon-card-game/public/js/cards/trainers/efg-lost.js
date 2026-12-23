/**
 * ロストゾーンを使うカードと、トラッシュから使う・どうぐで特性やワザを得る・対戦準備でだけ出せる、エクストラのトレーナーズ。書き方は cards/HOOKS.md
 *
 * どうぐの特性・巻物のワザ・カビゴンドールの文は、公式のカード検索（pokemon-card.com）のカードのページで確かめた
 *   grantsAbility：どうぐをつけているポケモンが使える特性（VSTARパワー）。canHold(card) に合うポケモンだけ
 *   setupAsPokemon：対戦準備でだけ、たねポケモンとしてウラで出せる（カビゴンドール）
 */

import {
    isPokemonV, isBasicEnergy, canDraw, cpuAll, deckHas, names, searchToHand, discardFromHand, topIndices, discardScore,
    movableFromDiscard, canAffectByTrainer
} from './efg-common.js';
import { fossil } from './fossils.js';

const lostCount = player => player.lostZone.length;

// ===== ロストゾーン =====

// ロストスイーパーで置けるもの（場のどうぐと、スタジアム）
function sweepTargets(game, player) {
    const tools = game.players.flatMap(owner => game.inPlay(owner)
        .filter(pokemon => canAffectByTrainer(game, player, pokemon, 'tool', 'item'))
        .flatMap(pokemon => game.toolsOf(pokemon).map(inst => ({ owner, pokemon, inst }))));
    return game.stadium ? [...tools, { owner: game.players[game.stadium.owner], pokemon: null, inst: game.stadium.inst }] : tools;
}

function sweep(game, player, { owner, pokemon, inst }) {
    if (pokemon) game.setTools(pokemon, game.toolsOf(pokemon).filter(tool => tool !== inst));
    else game.stadium = null;
    owner.lostZone.push(inst);
    game.log(`${game.cardName(inst)}をロストゾーンに置いた`);
    game.runNext(() => game.checkKnockouts());
}

// ===== 巻物のワザ（いちげきのポケモンだけ） =====

const SCROLL_PIERCE = {
    name: 'だんがんとっぱ',
    cost: ['fire', 'colorless', 'colorless'],
    damage: 120,
    damageText: '120',
    text: 'このワザのダメージは、弱点・抵抗力と、相手のバトルポケモンにかかっている効果を計算しない。',
    supported: true,
    before: ctx => {
        ctx.ignoreWeakness = true;
        ctx.ignoreResistance = true;
        ctx.ignoreEffects = true;
    }
};

const SCROLL_FANG = {
    name: 'ごうりきざん',
    cost: ['fighting', 'metal', 'metal', 'colorless', 'colorless'],
    damage: 300,
    damageText: '300',
    text: 'このポケモンについているエネルギーを、すべてトラッシュする。',
    supported: true,
    after: ctx => ctx.game.discardEnergyFrom(ctx.attacker, ctx.attacker.energies.length)
};

function singleScroll(attack) {
    const holds = (game, pokemon) => game.topCard(pokemon).strike === 'single';
    return {
        hooks: { extraAttacks: (game, source, pokemon) => (pokemon === source.pokemon && holds(game, pokemon) ? [attack] : []) },
        cpuTarget: (game, player, pokemon) => holds(game, pokemon),
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => holds(game, pokemon) && !pokemon.tool)
    };
}

// ===== どうぐの特性（VSTARパワー。ポケモンVだけが使える） =====

function seal(ability, cpuWants) {
    return {
        grantsAbility: { type: 'activated', vstarPower: true, canHold: isPokemonV, ...ability },
        cpuTarget: (game, player, pokemon) => isPokemonV(game.topCard(pokemon)),
        cpuWants: (game, player) => !player.vstarUsed && game.inPlay(player).some(pokemon => isPokemonV(game.topCard(pokemon)) && !pokemon.tool),
        ...cpuWants
    };
}

// カビゴンドール（場では、HP120の無色タイプのたねポケモン。特殊状態にならず、にげられず、きぜつしてもサイドをとられない）
const DOLL = fossil().asPokemon;

export const TRAINER_EFFECTS = {
    // ===== グッズ =====
    'ミラージュゲート': {
        canPlay: (game, player) => lostCount(player) >= 7 && player.deck.length > 0,
        cannotPlayReason: '自分のロストゾーンのカードが7枚未満なので使えません',
        play: (game, player) => {
            const chosen = [];
            const search = () => game.searchDeck({
                player,
                filter: card => isBasicEnergy(card) && chosen.every(inst => game.cardOf(inst).energyType !== card.energyType),
                max: 1,
                title: `つける基本エネルギーを選ぶ（${chosen.length + 1}枚目。ちがうタイプ）`,
                purpose: 'search-card',
                onSelected: found => {
                    chosen.push(...found);
                    if (found.length && chosen.length < 2) search();
                    else if (chosen.length) game.attachAnyWay(player, chosen, () => true, 'attach-energy-target');
                }
            });
            search();
        },
        cpuWants: (game, player) => deckHas(game, player, card => isBasicEnergy(card))
    },
    'ロストスイーパー': {
        canPlay: (game, player) => player.hand.length >= 2 && sweepTargets(game, player).length > 0,
        play: (game, player) => {
            game.promptCards({
                player,
                cards: player.hand,
                min: 1,
                max: 1,
                title: 'ロストゾーンに置く手札を選ぶ',
                purpose: 'supporter-discard-hand',
                cpuAnswer: (g, prompt) => topIndices(prompt.cards, inst => discardScore(g, prompt.player, inst), 1),
                callback: ([cost]) => {
                    game.moveToLostZone(player, player.hand, [cost]);
                    const targets = sweepTargets(game, player);
                    if (targets.length === 0) return;
                    game.promptChoose({
                        player,
                        options: targets.map(({ owner, pokemon, inst }) => `${owner === player ? '自分' : '相手'}の${pokemon ? `${game.topCard(pokemon).name}の` : ''}${game.cardName(inst)}`),
                        title: 'ロストゾーンに置くどうぐかスタジアムを選ぶ',
                        purpose: 'discard-tool',
                        cpuAnswer: () => [Math.max(0, targets.findIndex(target => target.owner !== player))],
                        callback: ([index]) => sweep(game, player, targets[index])
                    });
                }
            });
        },
        cpuWants: (game, player) => sweepTargets(game, player).some(target => target.owner !== player)
    },

    // ===== サポート =====
    'アクロマの実験': {
        canPlay: canDraw,
        play: (game, player) => {
            const top = player.deck.slice(0, 5);
            game.log(`${player.name}は山札を上から${top.length}枚見た`);
            game.log(`見たカード：${names(game, top)}`, { to: player.id });
            const count = Math.min(3, top.length);
            game.promptCards({
                player,
                cards: top,
                min: count,
                max: count,
                title: `手札に加えるカードを${count}枚選ぶ（残りはロストゾーンへ）`,
                purpose: 'search-card',
                cpuAnswer: cpuAll,
                callback: selected => {
                    selected.forEach(inst => game.removeCard(player.deck, inst));
                    game.addToHand(player, selected);
                    game.moveToLostZone(player, player.deck, top.filter(inst => !selected.includes(inst)));
                }
            });
        },
        cpuWants: (game, player) => player.deck.length > 10
    },
    'メリッサ': {
        canPlay: (game, player) => lostCount(player) >= 10,
        cannotPlayReason: '自分のロストゾーンのカードが10枚未満なので使えません',
        play: (game, player) => {
            game.addPlayerEffect(player, 'melissa', game.turn + 1, {
                hooks: {
                    damageTaken: (g, source, ctx, target) => (g.ownerOf(target) === source.player && isPokemonV(g.topCard(ctx.attacker)) ? -120 : 0)
                }
            });
            game.log(`次の相手の番、${player.name}のポケモンが「ポケモンV」から受けるワザのダメージは「-120」される`);
        },
        cpuWants: (game, player) => {
            const active = game.opponentOf(player).active;
            return Boolean(active) && isPokemonV(game.topCard(active));
        }
    },
    'ザクロ': {
        play: (game, player) => {
            game.addPlayerEffect(player, 'zakuro', game.turn, {
                hooks: {
                    damageDealt: (g, source, ctx, target) => (ctx.player === source.player && g.typesOf(ctx.attacker).includes('fighting')
                        && g.opponentOf(source.player).active === target ? 30 : 0)
                }
            });
        },
        cpuWants: (game, player) => Boolean(player.active) && game.typesOf(player.active).includes('fighting'),
        // 自分の番に、手札（「ザクロ」をのぞく）を2枚トラッシュするなら、トラッシュから手札に加える（サポートの使用には数えない）
        fromDiscard: {
            label: () => 'ザクロを手札に加える（手札2枚をトラッシュ）',
            canUse: (game, player, inst) => !game.isDiscardLocked(inst) && player.hand.filter(card => game.cardName(card) !== 'ザクロ').length >= 2,
            use: (game, player, inst) => discardFromHand(game, player, 2, () => {
                if (game.moveCard(player.discard, player.hand, inst)) game.log(`${player.name}は${game.cardName(inst)}を手札に加えた`);
            }, { filter: card => card.name !== 'ザクロ' }),
            cpuWants: (game, player) => !game.turnState.supporterPlayed && player.hand.length >= 6
                && !player.hand.some(card => game.cardOf(card).trainerType === 'supporter') && movableFromDiscard(game, player, card => card.name === 'ザクロ').length > 0
        }
    },

    // ===== スタジアム =====
    'ロストシティ': {
        hooks: { lostOnKnockout: () => true }
    },

    // ===== ポケモンのどうぐ =====
    '森の封印石': seal({
        name: 'スターアルケミー',
        canUse: (game, player) => player.deck.length > 0,
        use: (game, player) => game.searchDeck({
            player,
            filter: () => true,
            max: 1,
            title: '手札に加えるカードを選ぶ',
            purpose: 'search-card',
            onSelected: found => game.addToHand(player, found)
        })
    }),
    '空の封印石': seal({
        name: 'スターオーダー',
        use: (game, player) => {
            game.addPlayerEffect(player, 'starOrder', game.turn, {
                hooks: {
                    prizeModifier: (g, source, pokemon, owner, { byAttack }) => {
                        const attacker = g.currentAttack?.attacker;
                        if (!byAttack || owner === source.player || owner.active !== pokemon || g.currentAttack?.player !== source.player) return 0;
                        const card = attacker && g.topCard(attacker);
                        return card && card.stage === 0 && isPokemonV(card) && ['vstar', 'vmax'].includes(g.topCard(pokemon).rule) ? 1 : 0;
                    }
                }
            });
        },
        cpuWants: (game, player) => {
            const target = game.opponentOf(player).active;
            const active = player.active && game.topCard(player.active);
            return Boolean(target && active) && active.stage === 0 && isPokemonV(active) && ['vstar', 'vmax'].includes(game.topCard(target).rule);
        }
    }),
    'いちげきの巻物 貫通の巻': singleScroll(SCROLL_PIERCE),
    'いちげきの巻物 牙竜の巻': singleScroll(SCROLL_FANG),

    // ===== 対戦準備で出すグッズ =====
    'カビゴンドール': {
        setupAsPokemon: true,
        canPlay: () => false,
        cannotPlayReason: '対戦準備でしか場に出せません',
        asPokemon: { ...DOLL, hp: 120, noPrize: true, ability: { ...DOLL.ability, name: 'ドールをトラッシュ', text: '自分の番の中でなら、場に出ているこのカードをトラッシュできる。このカードは、特殊状態にならず、にげられない。このカードがきぜつしても、相手はサイドをとれない。' } }
    }
};
