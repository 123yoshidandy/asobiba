/**
 * 「いちげき」「れんげき」「フュージョン」のポケモン・カードを使うトレーナーズの効果（カードの名前で引く）。書き方は cards/HOOKS.md
 *
 * 印は card.strike（'single'・'rapid'・'fusion'）。TCGdex のデータにないので、cards/strike-tags.js（Limitless TCG の検索）から補っている
 * 巻物のワザは、Limitless TCG のカードのページで確かめた
 * いちげきの巻物 貫通の巻・牙竜の巻は efg-lost.js に書く
 */

import {
    isBasicPokemon, isPokemon, canDraw, allIndices, topIndices, deckHas, cardsIn, hasIn, damagedPokemon, isActive, discardToHand, discardGroupsToDeck, searchToHand, movableFromDiscard
} from './efg-common.js';

const strikeOf = (game, pokemon) => game.topCard(pokemon).strike;
const hasStrike = (game, player, strike) => game.inPlay(player).some(pokemon => strikeOf(game, pokemon) === strike);

// ===== 巻物のワザ =====

const SCROLL_FURY = {
    name: 'どはつてん',
    cost: ['fighting'],
    damage: 10,
    damageText: '10+',
    text: 'このポケモンにのっているダメカンの数ｘ10ダメージ追加。',
    supported: true,
    before: ctx => { ctx.damage += ctx.attacker.damage; },
    expected: ctx => ctx.damage + ctx.attacker.damage
};

const SCROLL_SKY = {
    name: 'いづなおとし',
    cost: ['lightning', 'colorless'],
    damage: 10,
    damageText: '10+',
    text: '相手のバトルポケモンについているエネルギーの数×50ダメージ追加。',
    supported: true,
    before: ctx => { ctx.damage += ctx.game.energyTotal(ctx.defender) * 50; },
    expected: ctx => ctx.damage + ctx.game.energyTotal(ctx.game.opponentOf(ctx.player).active) * 50
};

const SCROLL_VORTEX = {
    name: 'うずむそう',
    cost: ['fighting', 'colorless', 'colorless'],
    damage: 0,
    damageText: '',
    text: '相手のポケモン全員に、それぞれ30ダメージ。［ベンチは弱点・抵抗力を計算しない。］',
    supported: true,
    after: ctx => {
        const { game, opponent } = ctx;
        game.inPlay(opponent).forEach(pokemon => game.dealAttackDamage(ctx, pokemon, 30));
    },
    expected: () => 30
};

// 「<strike>」のポケモンに、ワザを使えるようにする巻物
function scroll(strike, attack) {
    return {
        hooks: {
            extraAttacks: (game, source, pokemon) => (pokemon === source.pokemon && strikeOf(game, pokemon) === strike ? [attack] : [])
        },
        cpuTarget: (game, player, pokemon) => strikeOf(game, pokemon) === strike,
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => strikeOf(game, pokemon) === strike && !pokemon.tool)
    };
}

// マスタードで出せるカード（V-UNION は4枚で1匹なので出せない）
const canBench = (game, card) => (game.followsCardText ? card.kind === 'pokemon' && card.rule !== 'vunion' : isBasicPokemon(card));

export const TRAINER_EFFECTS = {
    // ===== ポケモンのどうぐ =====
    'いちげきの巻物 怒りの巻': scroll('single', SCROLL_FURY),
    'れんげきの巻物 天の巻': scroll('rapid', SCROLL_SKY),
    'れんげきの巻物 渦の巻': scroll('rapid', SCROLL_VORTEX),

    // ===== グッズ =====
    '活力の壺': {
        canPlay: (game, player) => movableFromDiscard(game, player, card => card.name === 'いちげきエネルギー').length > 0,
        play: (game, player) => discardGroupsToDeck(game, player, [{ filter: card => card.name === 'いちげきエネルギー', max: 2, title: '山札にもどす「いちげきエネルギー」を2枚まで選ぶ' }]),
        cpuWants: () => true
    },
    'おむかえちょうちん': {
        canPlay: (game, player) => movableFromDiscard(game, player, card => card.trainerType === 'supporter' && card.strike === 'single').length > 0,
        play: (game, player) => discardToHand(game, player, card => card.trainerType === 'supporter' && card.strike === 'single', 1, '手札に加える「いちげき」のサポートを選ぶ'),
        cpuWants: () => true
    },
    'パワータブレット': {
        // この番、自分の「フュージョン」のポケモンが使うワザの、相手のバトルポケモンへのダメージは「+30」される
        canPlay: (game, player) => hasStrike(game, player, 'fusion'),
        play: (game, player) => game.addPlayerEffect(player, 'powerTablet', game.turn, {
            hooks: {
                damageDealt: (g, source, ctx, target) => (ctx.player === source.player && g.topCard(ctx.attacker).strike === 'fusion'
                    && g.ownerOf(target) !== source.player && isActive(g, target) ? 30 : 0)
            }
        }),
        cpuWants: (game, player) => Boolean(player.active) && strikeOf(game, player.active) === 'fusion' && !game.turnState.attacked
    },

    // ===== サポート =====
    // 版3から、文のとおり、たねに限らず出せる（版2までの対局はたねだけ）
    'マスタード いちげきのかた': {
        // このカードは、自分の手札がこのカード1枚だけのときにしか使えない。自分の山札から「いちげき」のポケモンを1枚選び、ベンチに出す。そして山札を切る。その後、自分の山札を5枚引く
        canPlay: (game, player) => player.hand.length === 1,
        cannotPlayReason: '手札がこのカード1枚だけではないので使えません',
        play: (game, player) => {
            if (player.bench.length < game.benchLimit(player)) game.benchFromDeck(player, card => canBench(game, card) && card.strike === 'single', 1, 'bench-basic');
            game.runNext(() => game.draw(player, 5));
        },
        cpuWants: () => true
    },
    'マスタード れんげきのかた': {
        // このカードは、自分の手札がこのカード1枚だけのときにしか使えない。自分のトラッシュから「れんげき」のポケモンを1枚選び、ベンチに出す。その後、自分の山札を5枚引く
        canPlay: (game, player) => player.hand.length === 1,
        cannotPlayReason: '手札がこのカード1枚だけではないので使えません',
        play: (game, player) => {
            const candidates = movableFromDiscard(game, player, card => canBench(game, card) && card.strike === 'rapid');
            const draw = () => game.runNext(() => game.draw(player, 5));
            if (candidates.length === 0 || player.bench.length >= game.benchLimit(player)) {
                draw();
                return;
            }
            game.promptCards({
                player,
                cards: candidates,
                min: game.followsCardReading ? 1 : 0,
                max: 1,
                title: 'ベンチに出す「れんげき」のポケモンを選ぶ',
                purpose: 'bench-basic',
                cpuAnswer: (g, prompt) => topIndices(prompt.cards, inst => g.cardOf(inst).hp, 1),
                callback: ([inst]) => {
                    if (inst) {
                        game.removeCard(player.discard, inst);
                        const pokemon = game.createPokemon(inst);
                        player.bench.push(pokemon);
                        game.log(`${player.name}は${game.cardName(inst)}をトラッシュからベンチに出した`);
                        game.hookAll('onPokemonBenched', player, pokemon);
                    }
                    draw();
                }
            });
        },
        cpuWants: () => true
    },
    'ズミ': {
        // 自分の「れんげき」のポケモンを2匹まで選び、HPをそれぞれ「60」回復する
        canPlay: (game, player) => rapidDamaged(game, player).length > 0,
        play: (game, player) => {
            const targets = rapidDamaged(game, player);
            game.promptPokemon({
                player,
                pokemon: targets,
                min: 1,
                max: Math.min(2, targets.length),
                title: 'HPを60回復する「れんげき」のポケモンを2匹まで選ぶ',
                purpose: 'potion',
                cpuAnswer: (g, prompt) => topIndices(prompt.pokemon, pokemon => pokemon.damage, prompt.max),
                callback: selected => selected.forEach(pokemon => game.heal(pokemon, 60))
            });
        },
        cpuWants: (game, player) => rapidDamaged(game, player).some(pokemon => pokemon.damage >= 60)
    },
    'カミツレのきらめき': {
        // 自分の「フュージョン」のポケモンを2匹まで選び、山札から「フュージョンエネルギー」を1枚ずつつける。そして山札を切る
        canPlay: (game, player) => hasStrike(game, player, 'fusion') && deckHas(game, player, card => card.name === 'フュージョンエネルギー'),
        play: (game, player) => {
            const targets = game.inPlay(player).filter(pokemon => strikeOf(game, pokemon) === 'fusion');
            game.promptPokemon({
                player,
                pokemon: targets,
                min: 0,
                max: Math.min(2, targets.length),
                title: '「フュージョンエネルギー」をつける「フュージョン」のポケモンを2匹まで選ぶ',
                purpose: 'attach-energy-target',
                cpuAnswer: (g, prompt) => allIndices(prompt.max),
                callback: selected => {
                    const steps = selected.map(pokemon => () => game.searchDeck({
                        player,
                        filter: card => card.name === 'フュージョンエネルギー',
                        max: 1,
                        title: `${game.topCard(pokemon).name}につける「フュージョンエネルギー」を選ぶ`,
                        purpose: 'search-energy',
                        onSelected: found => found.forEach(inst => game.attachFromOutside(pokemon, inst))
                    }));
                    game.runNext(...steps);
                }
            });
        },
        cpuWants: () => true
    },
    'ポッドとデントとコーン': {
        canPlay: canDraw,
        play: (game, player) => searchToHand(game, player, card => isPokemon(card) && card.strike === 'fusion', 3, '手札に加える「フュージョン」のポケモンを3枚まで選ぶ'),
        cpuWants: (game, player) => deckHas(game, player, card => isPokemon(card) && card.strike === 'fusion')
    },

    // ===== スタジアム =====
    'あくの塔': {
        // おたがいのプレイヤーは、自分の番ごとに1回、自分の手札から「いちげき」のカードを1枚トラッシュするなら、自分の山札を2枚引いてよい
        canUse: (game, player) => canDraw(game, player) && hasIn(game, player.hand, card => card.strike === 'single'),
        use: (game, player) => game.promptCards({
            player,
            cards: cardsIn(game, player.hand, card => card.strike === 'single'),
            min: 1,
            max: 1,
            title: 'トラッシュする「いちげき」のカードを選ぶ',
            purpose: 'supporter-discard-hand',
            callback: ([inst]) => {
                game.moveCard(player.hand, player.discard, inst);
                game.log(`${player.name}は${game.cardName(inst)}をトラッシュした`);
                game.draw(player, 2);
            }
        }),
        cpuWants: (game, player) => countStrike(game, player, 'single') >= 0 && hasStrike(game, player, 'single'),
        cpuWantsUse: (game, player) => player.deck.length > 6
    },
    'みずの塔': {
        // おたがいの「れんげき」のポケモン全員のにげるためのエネルギーは、それぞれ2個ぶん少なくなる
        hooks: {
            retreatCost: (game, source, pokemon) => (strikeOf(game, pokemon) === 'rapid' ? -2 : 0)
        },
        cpuWants: (game, player) => countStrike(game, player, 'rapid') >= countStrike(game, game.opponentOf(player), 'rapid') && hasStrike(game, player, 'rapid')
    }
};

const countStrike = (game, player, strike) => game.inPlay(player).filter(pokemon => strikeOf(game, pokemon) === strike).length;
const rapidDamaged = (game, player) => damagedPokemon(game, player).filter(pokemon => strikeOf(game, pokemon) === 'rapid');
