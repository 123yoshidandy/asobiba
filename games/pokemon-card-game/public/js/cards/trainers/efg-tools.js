/**
 * エクストラ（マーク E〜G）のポケモンのどうぐの効果（カードの名前で引く）。書き方は cards/HOOKS.md
 *
 * どうぐの hooks の source.pokemon が、どうぐをつけているポケモン。自分に関係あるときだけ値を返す
 * ワザマシン：カードに書かれたワザは extraAttacks（ワザは Limitless TCG のカードのページで確かめた）。自分の番の終わりにトラッシュする
 *
 * まだ書いていないどうぐ
 *   いちげきの巻物 ×3・れんげきの巻物 ×3：「いちげき」「れんげき」のポケモンを見分ける印が、カードのデータにない
 *   大地の封印石・森の封印石・なべメット：カードのデータの文が欠けていて（どうぐの決まりの説明だけ）、効果が確かめられない
 *   空の封印石：どうぐが特性（VSTARパワー）を与える仕組みがない
 */

import { isPokemonV, hasRule, isActive, isBehindInPrizes, remainingHp, isBasicEnergy } from './efg-common.js';

const ownedBy = prefix => card => card.name.startsWith(prefix);

// このどうぐをつけたポケモンが、バトル場で相手のワザのダメージを受けたか（onDamaged の中で使う）
const hitInActive = (game, source, target) => target === source.pokemon && isActive(game, target);

// ワザを使ったポケモンに、ダメカンをのせる（ワザを使ったポケモンが場にいれば）
function damageAttacker(game, attacker, counters) {
    if (attacker && game.ownerOf(attacker)) game.putDamage(attacker, counters * 10);
}

// 相手のバトル場のポケモンへのダメージを増やすどうぐ
function boostToActive(test, amount) {
    return {
        damageDealt: (game, source, ctx, target) => (ctx.attacker === source.pokemon && isActive(game, target) && test(game, source, target) ? amount : 0)
    };
}

// 相手のバトル場の [type] ポケモンへのダメージを +30 するグローブ
function glove(type) {
    return {
        hooks: boostToActive((game, source, target) => game.typesOf(target).includes(type), 30),
        cpuWants: (game, player) => {
            const active = game.opponentOf(player).active;
            return Boolean(active) && game.typesOf(active).includes(type);
        }
    };
}

// ワザのダメージを受けるのを減らすどうぐ（test(game, source, ctx, target)：減らすか）
function reduceDamage(test, amount) {
    return {
        damageTaken: (game, source, ctx, target) => (target === source.pokemon && test(game, source, ctx, target) ? -amount : 0)
    };
}

// きぜつしたときに働く（相手のワザのダメージで）どうぐの、ワザを使ったポケモン
const attackerOfKnockout = game => game.currentAttack?.attacker ?? null;

// ワザを使うためのエネルギー（ワザマシン）。自分の番の終わりにトラッシュする
const discardAtTurnEnd = {
    onTurnEnd: (game, source, player) => {
        if (player === source.player && (source.pokemon.tool === source.inst || source.pokemon.tool2 === source.inst)) game.discardTool(source.pokemon, source.inst);
    }
};

// 大地の封印石のVSTARパワー：相手の「ポケモンV」全員に、それぞれ残りHPが「100」になるように、ダメカンをのせる
const STAR_GRAVITY = {
    name: 'スターグラビティー',
    cost: ['colorless', 'colorless', 'colorless'],
    damage: 0,
    damageText: '',
    text: '相手の「ポケモンV」全員に、それぞれ残りHPが「100」になるように、ダメカンをのせる。［対戦中、自分はVSTARパワーを1回しか使えない。］',
    vstarPower: true,
    supported: true,
    after: ctx => {
        const { game, opponent } = ctx;
        game.inPlay(opponent).filter(pokemon => isPokemonV(game.topCard(pokemon))).forEach(pokemon => {
            const excess = remainingHp(game, pokemon) - 100;
            if (excess > 0) game.putDamage(pokemon, excess);
        });
    }
};

const TM_ENERGY_TURBO = {
    name: 'エナジーターボ',
    cost: ['colorless'],
    damage: 0,
    damageText: '',
    text: '自分の山札から基本エネルギーを2枚まで選び、ベンチポケモンに好きなようにつける。そして山札を切る。',
    supported: true,
    after: ctx => {
        const { game, player } = ctx;
        if (player.bench.length === 0) return;
        game.searchDeck({
            player,
            filter: card => isBasicEnergy(card),
            max: 2,
            title: 'ベンチポケモンにつける基本エネルギーを2枚まで選ぶ',
            purpose: 'search-card',
            onSelected: found => game.attachAnyWay(player, found, pokemon => player.bench.includes(pokemon), 'attach-energy-target')
        });
    }
};

const TM_SNEAK_ATTACK = {
    name: 'やみうち',
    cost: ['colorless', 'colorless', 'colorless'],
    damage: 0,
    damageText: '',
    text: 'ダメカンがのっている相手のポケモン1匹に、100ダメージ。［ベンチは弱点・抵抗力を計算しない。］',
    supported: true,
    canUse: (game, player) => game.inPlay(game.opponentOf(player)).some(pokemon => pokemon.damage > 0),
    after: ctx => {
        const { game, player, opponent } = ctx;
        const targets = game.inPlay(opponent).filter(pokemon => pokemon.damage > 0);
        if (targets.length === 0) return;
        game.promptPokemon({
            player,
            pokemon: targets,
            min: 1,
            max: 1,
            title: 'やみうち：100ダメージを与えるポケモンを選ぶ',
            purpose: 'snipe-target',
            amount: 100,
            callback: ([target]) => game.dealAttackDamage(ctx, target, 100)
        });
    },
    expected: () => 100
};

const TM_DESPERATE = {
    name: 'かじばのいっぱつ',
    cost: ['colorless', 'colorless', 'colorless'],
    damage: 280,
    damageText: '280',
    text: 'このワザは、相手のサイドの残り枚数が1枚のときにしか使えない。',
    supported: true,
    canUse: (game, player) => game.opponentOf(player).prizes.length === 1
};

const TM_DEVOLUTION = {
    name: 'デヴォリューション',
    cost: ['colorless'],
    damage: 0,
    damageText: '',
    text: '相手の進化しているポケモン全員の上から、それぞれ「進化カード」を1枚ずつはがして退化させる。はがしたカードは、相手の手札にもどす。',
    supported: true,
    after: ctx => {
        const { game, opponent } = ctx;
        game.inPlay(opponent).filter(pokemon => pokemon.cards.length > 1).forEach(pokemon => game.devolve(pokemon, 1, 'hand'));
        game.runNext(() => game.checkKnockouts());
    }
};

const TM_EVOLUTION = {
    name: 'エヴォリューション',
    cost: ['colorless'],
    damage: 0,
    damageText: '',
    text: '自分のベンチポケモンを2匹まで選び、そのポケモンから進化するカードを、自分の山札から1枚ずつ選び、それぞれにのせて進化させる。そして山札を切る。',
    supported: true,
    after: ctx => {
        const { game, player } = ctx;
        const evolvable = player.bench.filter(pokemon => player.deck.some(inst => game.cardOf(inst).evolvesFrom === game.topCard(pokemon).name));
        if (evolvable.length === 0) return;
        game.promptPokemon({
            player,
            pokemon: evolvable,
            min: 0,
            max: Math.min(2, evolvable.length),
            title: '進化させるベンチポケモンを2匹まで選ぶ',
            purpose: 'rare-candy-target',
            cpuAnswer: (g, prompt) => Array.from({ length: prompt.max }, (_, index) => index),
            callback: selected => {
                const steps = selected.map(pokemon => () => {
                    if (!game.inPlay(player).includes(pokemon)) return;
                    const name = game.topCard(pokemon).name;
                    game.searchDeck({
                        player,
                        filter: card => card.kind === 'pokemon' && card.evolvesFrom === name,
                        max: 1,
                        title: `${name}から進化するカードを選ぶ`,
                        purpose: 'search-evolution',
                        onSelected: ([inst]) => { if (inst) game.evolveFromOutside(player, pokemon, inst); }
                    });
                });
                game.runNext(...steps);
            }
        });
    }
};

// ワザマシン：自分の番の終わりにトラッシュする。つけるとよいか（cpuWants）は、そのワザを今使えるか
function technicalMachine(attack, { cpuWants }) {
    return {
        hooks: {
            extraAttacks: (game, source, pokemon) => (pokemon === source.pokemon ? [attack] : []),
            ...discardAtTurnEnd
        },
        cpuTarget: (game, player, pokemon) => pokemon === player.active,
        cpuWants: (game, player) => Boolean(player.active) && !game.turnState.attacked && cpuWants(game, player)
    };
}

export const TRAINER_EFFECTS = {
    // ===== ダメージを増やす =====
    '耐火グローブ': glove('fire'),
    'ブレイクグローブ': glove('metal'),
    '草取りグローブ': glove('grass'),
    '正義のグローブ': glove('darkness'),
    '穴掘りグローブ': glove('fighting'),
    'スポンジグローブ': glove('water'),
    'おはらいグローブ': glove('psychic'),
    'ハンターグローブ': glove('dragon'),
    'こだわりベルト': {
        hooks: boostToActive((game, source, target) => isPokemonV(game.topCard(target)), 30),
        cpuWants: (game, player) => {
            const active = game.opponentOf(player).active;
            return Boolean(active) && isPokemonV(game.topCard(active));
        }
    },
    'げんきのハチマキ': {
        hooks: boostToActive(() => true, 10),
        cpuWants: () => true
    },
    'まけんきハチマキ': {
        hooks: boostToActive((game, source) => isBehindInPrizes(game, source.player), 30),
        cpuWants: () => true
    },
    'ばつぐんグラス': {
        // このカードをつけているポケモンが使うワザのダメージで、相手のバトルポケモンの弱点を計算するとき、弱点は「×3」
        hooks: {
            weaknessMultiplier: (game, source, ctx) => (ctx.attacker === source.pokemon ? 3 : 0)
        },
        cpuWants: (game, player) => {
            const active = game.opponentOf(player).active;
            return Boolean(active) && Boolean(player.active) && game.typesOf(player.active).includes(game.weaknessOf(active));
        }
    },

    // ===== ダメージを受けるのを減らす・受けない =====
    'フルフェイスガード': {
        // 特性を持つポケモンはのぞく
        hooks: reduceDamage((game, source, ctx, target) => !game.topCard(target).ability, 20),
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => !game.topCard(pokemon).ability && !pokemon.tool)
    },
    'なべメット': {
        // このカードをつけているポケモン（「ルールを持つポケモン」をのぞく）が、相手のポケモンから受けるワザのダメージは「-30」される
        hooks: reduceDamage((game, source, ctx, target) => !hasRule(game.topCard(target)), 30),
        cpuTarget: (game, player, pokemon) => !hasRule(game.topCard(pokemon)),
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => !hasRule(game.topCard(pokemon)) && !pokemon.tool)
    },
    '大地の封印石': {
        // このカードをつけている「ポケモンV」は、このVSTARパワーのワザを使える
        hooks: {
            extraAttacks: (game, source, pokemon) => (pokemon === source.pokemon && isPokemonV(game.topCard(pokemon)) ? [STAR_GRAVITY] : [])
        },
        cpuTarget: (game, player, pokemon) => isPokemonV(game.topCard(pokemon)),
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => isPokemonV(game.topCard(pokemon)) && !pokemon.tool)
    },
    'ガチガチバンド': {
        hooks: reduceDamage((game, source, ctx, target) => game.topCard(target).stage === 1, 30),
        cpuTarget: (game, player, pokemon) => game.topCard(pokemon).stage === 1,
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => game.topCard(pokemon).stage === 1 && !pokemon.tool)
    },
    '岩のむねあて': {
        // このカードをつけている [F] ポケモンが、相手のポケモンから受けるワザのダメージは「-30」される
        hooks: reduceDamage((game, source, ctx, target) => game.typesOf(target).includes('fighting'), 30),
        cpuTarget: (game, player, pokemon) => game.typesOf(pokemon).includes('fighting'),
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => game.typesOf(pokemon).includes('fighting') && !pokemon.tool)
    },
    'まけんきチョッキ': {
        hooks: reduceDamage((game, source) => isBehindInPrizes(game, source.player), 40),
        cpuWants: () => true
    },
    'パニックマスク': {
        // 残りHPが「40」以下の相手のポケモンから、ワザのダメージを受けない
        hooks: {
            preventDamage: (game, source, ctx, target) => target === source.pokemon && ctx.attacker && remainingHp(game, ctx.attacker) <= 40
        },
        cpuWants: () => true
    },
    '葉隠れポンチョ': {
        // 「ポケモンVSTAR・VMAX」が、相手が手札からサポートを出して使ったとき、その効果を受けない
        hooks: {
            preventEffectsFrom: (game, source, effect, target) => target === source.pokemon
                && (game.topCard(target).rule === 'vstar' || game.topCard(target).rule === 'vmax')
                && effect.kind === 'trainer' && effect.trainerType === 'supporter' && effect.fromHand && effect.player !== source.player
        },
        cpuTarget: (game, player, pokemon) => game.topCard(pokemon).rule === 'vstar' || game.topCard(pokemon).rule === 'vmax',
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => ['vstar', 'vmax'].includes(game.topCard(pokemon).rule) && !pokemon.tool)
    },
    'パトロールキャップ': {
        // このカードをつけているポケモンがバトル場にいるかぎり、自分の山札は、相手のワザ・特性・グッズ・ポケモンのどうぐ・サポートによる、山札をトラッシュする効果を受けない
        hooks: {
            preventMill: (game, source, effect, player) => player === source.player && isActive(game, source.pokemon)
                && (['attack', 'ability', 'tool'].includes(effect.kind) || (effect.kind === 'trainer' && ['item', 'supporter'].includes(effect.trainerType)))
        },
        cpuWants: () => true
    },

    // ===== HP・弱点・にげる =====
    '勇気のおまもり': {
        hooks: {
            maxHp: (game, source, pokemon) => (pokemon === source.pokemon && game.topCard(pokemon).stage === 0 ? 50 : 0)
        },
        cpuTarget: (game, player, pokemon) => game.topCard(pokemon).stage === 0,
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => game.topCard(pokemon).stage === 0 && !pokemon.tool)
    },
    'ゴージャスマント': {
        // 「ルールを持つポケモン」をのぞく。最大HP +100。ワザのダメージを受けてきぜつしたとき、とられるサイドは1枚多くなる
        hooks: {
            maxHp: (game, source, pokemon) => (pokemon === source.pokemon && !hasRule(game.topCard(pokemon)) ? 100 : 0),
            prizeModifier: (game, source, pokemon, player, { byAttack }) => (pokemon === source.pokemon && byAttack && !hasRule(game.topCard(pokemon)) ? 1 : 0)
        },
        cpuTarget: (game, player, pokemon) => !hasRule(game.topCard(pokemon)),
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => !hasRule(game.topCard(pokemon)) && !pokemon.tool)
    },
    '安全ゴーグル': {
        hooks: {
            weaknessOverride: (game, source, pokemon) => (pokemon === source.pokemon && game.topCard(pokemon).stage === 0 ? 'none' : undefined)
        },
        cpuTarget: (game, player, pokemon) => game.topCard(pokemon).stage === 0 && Boolean(game.topCard(pokemon).weakness),
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => game.topCard(pokemon).stage === 0 && Boolean(game.topCard(pokemon).weakness) && !pokemon.tool)
    },
    '大きなふうせん': {
        retreatReduction: 99,
        hooks: {
            retreatCost: (game, source, pokemon) => (pokemon === source.pokemon && game.topCard(pokemon).stage === 2 ? -99 : 0)
        },
        cpuTarget: (game, player, pokemon) => game.topCard(pokemon).stage === 2,
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => game.topCard(pokemon).stage === 2 && !pokemon.tool)
    },

    // ===== 回復 =====
    'たべのこし': {
        // 自分の番の終わりに、このカードをつけているポケモンがバトル場にいるなら、そのポケモンのHPを「20」回復する
        hooks: {
            onTurnEnd: (game, source, player) => {
                if (player === source.player && player.active === source.pokemon && source.pokemon.damage > 0) game.heal(source.pokemon, 20);
            }
        },
        cpuWants: () => true
    },
    'きんきゅうゼリー': {
        // おたがいの番の終わりに、残りHPが「30」以下でダメカンがのっているなら、HPを「120」回復して、このカードをトラッシュする
        hooks: {
            onTurnEnd: (game, source) => {
                const pokemon = source.pokemon;
                if (pokemon.damage === 0 || remainingHp(game, pokemon) > 30) return;
                game.heal(pokemon, 120);
                game.discardTool(pokemon, source.inst);
            }
        },
        cpuWants: () => true
    },

    // ===== ワザを受けたとき =====
    'いかついメット': {
        // バトル場で相手のポケモンからワザのダメージを受けたとき、ワザを使ったポケモンについているエネルギーを1個選び、相手の手札にもどす
        hooks: {
            onDamaged: (game, source, ctx, target) => {
                if (!hitInActive(game, source, target)) return;
                const attacker = ctx.attacker;
                if (!attacker || !game.ownerOf(attacker) || attacker.energies.length === 0) return;
                game.runNext(() => {
                    if (!game.ownerOf(attacker) || attacker.energies.length === 0 || !game.canAffect(attacker, 'energy')) return;
                    game.promptCards({
                        player: source.player,
                        cards: attacker.energies,
                        min: 1,
                        max: 1,
                        title: '相手の手札にもどすエネルギーを選ぶ',
                        purpose: 'discard-opponent-energy',
                        callback: ([inst]) => game.removeEnergy(attacker, inst, 'hand')
                    });
                });
            }
        },
        cpuWants: () => true
    },
    'ゴツゴツメット': {
        hooks: {
            onDamaged: (game, source, ctx, target) => {
                if (hitInActive(game, source, target)) damageAttacker(game, ctx.attacker, 2);
            }
        },
        cpuWants: () => true
    },
    '災いの箱': {
        // このカードをつけている「ポケモンV」のHPがまんたんの状態で、相手のポケモンからワザのダメージを受けてきぜつしたとき、ワザを使ったポケモンにダメカンを8個のせる
        hooks: {
            onDamaged: (game, source, ctx, target, damage) => {
                if (target !== source.pokemon) return;
                // 1回のダメージでHPがまんたんから減ったときだけ、その印を残す（ほかのダメージを受けたら消す）
                target.effects = target.effects.filter(effect => effect.kind !== 'calamityBoxFullHp');
                if (target.damage === damage) game.addEffect(target, 'calamityBoxFullHp', game.turn);
            },
            onKnockout: (game, source, pokemon, player, { byAttack }) => {
                if (pokemon !== source.pokemon || !byAttack || !isPokemonV(game.topCard(pokemon))) return;
                if (!game.hasEffect(pokemon, 'calamityBoxFullHp')) return;
                damageAttacker(game, attackerOfKnockout(game), 8);
            }
        },
        cpuTarget: (game, player, pokemon) => isPokemonV(game.topCard(pokemon)),
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => isPokemonV(game.topCard(pokemon)) && !pokemon.tool)
    },
    'リベンジパンチ': {
        // 相手のポケモンからワザのダメージを受けてきぜつしたとき、ワザを使ったポケモンにダメカンを4個のせる
        hooks: {
            onKnockout: (game, source, pokemon, player, { byAttack }) => {
                if (pokemon === source.pokemon && byAttack) damageAttacker(game, attackerOfKnockout(game), 4);
            }
        },
        cpuWants: () => true
    },
    'のろいのはたき': {
        // 相手のポケモンからワザのダメージを受けてきぜつしたとき、相手の手札からオモテを見ないで1枚選び、トラッシュする
        hooks: {
            onKnockout: (game, source, pokemon, player, { byAttack }) => {
                if (pokemon !== source.pokemon || !byAttack) return;
                const opponent = game.opponentOf(source.player);
                game.runNext(() => game.discardRandomFromHand(opponent, 1));
            }
        },
        cpuWants: () => true
    },
    'なごりの大鈴': {
        // このカードをつけている「ポケモンVMAX」が、相手のポケモンからワザのダメージを受けてきぜつしたとき、山札から好きなカードを1枚選び、手札に加える
        hooks: {
            onKnockout: (game, source, pokemon, player, { byAttack }) => {
                if (pokemon !== source.pokemon || !byAttack || game.topCard(pokemon).rule !== 'vmax') return;
                game.runNext(() => game.searchDeck({
                    player,
                    filter: () => true,
                    max: 1,
                    title: '手札に加えるカードを選ぶ',
                    purpose: 'search-card',
                    onSelected: found => game.addToHand(player, found, { reveal: true })
                }));
            }
        },
        cpuTarget: (game, player, pokemon) => game.topCard(pokemon).rule === 'vmax',
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => game.topCard(pokemon).rule === 'vmax' && !pokemon.tool)
    },
    '学習装置': {
        // 自分のバトルポケモンが、相手のポケモンからワザのダメージを受けてきぜつするたび、そのポケモンについている基本エネルギーを1枚選び、
        // このカードをつけているポケモンにつけ替えてよい
        hooks: {
            onKnockout: (game, source, pokemon, player, { byAttack }) => {
                if (!byAttack || player !== source.player || player.active !== pokemon || pokemon === source.pokemon) return;
                const energies = pokemon.energies.filter(inst => isBasicEnergy(game.cardOf(inst)));
                const holder = source.pokemon;
                if (energies.length === 0) return;
                // きぜつしたポケモンがトラッシュされた後に選ぶ（ヘビーバトンと同じ）
                game.runNext(() => {
                    const candidates = energies.filter(inst => player.discard.includes(inst));
                    if (candidates.length === 0 || !game.inPlay(player).includes(holder)) return;
                    game.promptCards({
                        player,
                        cards: candidates,
                        min: 0,
                        max: 1,
                        title: `${game.topCard(holder).name}につけ替える基本エネルギーを選ぶ（つけ替えないなら選ばない）`,
                        purpose: 'learning-device',
                        cpuAnswer: () => [0],
                        callback: ([inst]) => {
                            if (!inst || !game.inPlay(player).includes(holder)) return;
                            game.removeCard(player.discard, inst);
                            game.attachFromOutside(holder, inst);
                        }
                    });
                });
            }
        },
        cpuWants: () => true
    },

    // ===== そのほか =====
    'からくりアーム': {
        hooks: {
            ignoreAttackConditions: (game, source, player, pokemon) => pokemon === source.pokemon
        },
        cpuWants: () => true
    },
    'ツールジャマー': {
        // このカードをつけているポケモンがバトル場にいるかぎり、相手のバトルポケモンについている「ポケモンのどうぐ」（「ツールジャマー」をのぞく）の効果は、すべてなくなる
        // （game.toolSuppressed が、カードの jamsOpposingTools を見る）
        jamsOpposingTools: true,
        hooks: {},
        cpuTarget: (game, player, pokemon) => pokemon === player.active,
        cpuWants: (game, player) => {
            const active = game.opponentOf(player).active;
            return Boolean(active) && Boolean(active.tool);
        }
    },

    // ===== ワザマシン =====
    'ワザマシン エナジーターボ': technicalMachine(TM_ENERGY_TURBO, {
        cpuWants: (game, player) => player.bench.length > 0 && player.deck.some(inst => isBasicEnergy(game.cardOf(inst)))
    }),
    'ワザマシン やみうち': technicalMachine(TM_SNEAK_ATTACK, {
        cpuWants: (game, player) => game.inPlay(game.opponentOf(player)).some(pokemon => pokemon.damage > 0)
    }),
    'ワザマシン かじばのいっぱつ': technicalMachine(TM_DESPERATE, {
        cpuWants: (game, player) => game.opponentOf(player).prizes.length === 1
    }),
    'ワザマシン デヴォリューション': technicalMachine(TM_DEVOLUTION, {
        cpuWants: (game, player) => game.inPlay(game.opponentOf(player)).some(pokemon => pokemon.cards.length > 1)
    }),
    'ワザマシン エヴォリューション': technicalMachine(TM_EVOLUTION, {
        cpuWants: (game, player) => player.bench.some(pokemon => player.deck.some(inst => game.cardOf(inst).evolvesFrom === game.topCard(pokemon).name))
    })
};
