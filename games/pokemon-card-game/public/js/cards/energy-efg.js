/**
 * エクストラ（マーク E〜G）の特殊エネルギーの効果（カードの名前で引く）。書き方は cards/HOOKS.md
 *
 * provides：出すエネルギー（1個ずつの配列。'any' はどのタイプにもなる。'fighting|darkness' は、どちらかのタイプ）
 * hooks：source.pokemon が、このエネルギーのついているポケモン（source.inst がこのエネルギー）
 * onAttach：手札からつけたとき
 *
 * 文の「エネルギー1個ぶん」の記号が抜けているもの（リゲインエネルギー・メディカルエネルギー）は、Limitless TCG のページで [C] と確かめた
 * 「いちげき」「れんげき」「フュージョン」のポケモンは、card.strike の印で見分ける（card-data.js・cards/strike-tags.js）
 */

import { isPokemonV, isActive, drawUntil } from './trainers/efg-common.js';

// 「<strike>」のポケモンにしかつけられない特殊エネルギー（ほかのポケモンについたら、本体がトラッシュする。canAttachTo は game.misplacedEnergy が見る）
const onlyFor = strike => ({
    canAttachTo: (game, pokemon) => game.topCard(pokemon).strike === strike
});

export const ENERGY_EFFECTS = {
    'ギフトエネルギー': {
        // このカードをつけているポケモンが、相手のポケモンからワザのダメージを受けてきぜつしたとき、自分の手札が7枚になるように、山札を引く
        provides: () => ['colorless'],
        hooks: {
            onKnockout: (game, source, pokemon, player, { byAttack }) => {
                if (pokemon === source.pokemon && byAttack) game.runNext(() => drawUntil(game, player, 7));
            }
        }
    },
    'Vガードエネルギー': {
        // 相手の「ポケモンV」から受けるワザのダメージは「-30」される。「Vガードエネルギー」が何枚ついていても、重ならない
        provides: () => ['colorless'],
        hooks: {
            damageTaken: (game, source, ctx, target) => {
                if (target !== source.pokemon || !ctx.attacker || !isPokemonV(game.topCard(ctx.attacker))) return 0;
                const first = target.energies.find(inst => game.cardName(inst) === 'Vガードエネルギー');
                return first === source.inst ? -30 : 0;
            }
        }
    },
    'ラッキーエネルギー': {
        // このカードをつけているポケモンが、バトル場で相手のポケモンからワザのダメージを受けたとき、自分の山札を1枚引く
        provides: () => ['colorless'],
        hooks: {
            onDamaged: (game, source, ctx, target) => {
                if (target === source.pokemon && isActive(game, target)) game.draw(source.player, 1);
            }
        }
    },
    'ダブルターボエネルギー': {
        // [C] エネルギー2個ぶん。このカードをつけているポケモンが使うワザの、相手のポケモンへのダメージは「-20」される
        provides: () => ['colorless', 'colorless'],
        hooks: {
            damageDealt: (game, source, ctx) => (ctx.attacker === source.pokemon ? -20 : 0)
        }
    },
    'ジェットエネルギー': {
        // このカードを手札からベンチポケモンにつけたとき、このカードをつけたポケモンを、バトルポケモンと入れ替える
        provides: () => ['colorless'],
        onAttach: (game, player, pokemon) => {
            if (player.bench.includes(pokemon)) game.switchActive(player, pokemon);
        }
    },
    'ルミナスエネルギー': {
        // すべてのタイプのエネルギー1個ぶん。このカードをつけているポケモンに、このカード以外の特殊エネルギーがついているなら、[C] エネルギー1個ぶん
        provides: (game, pokemon, inst) => (pokemon.energies.some(other => other !== inst && !game.cardOf(other).basic) ? ['colorless'] : ['any'])
    },
    'セラピーエネルギー': {
        // このカードをつけているポケモンはねむり・マヒ・こんらんにならず、受けているものはすべて回復する
        provides: () => ['colorless'],
        hooks: {
            conditionImmune: (game, source, pokemon, condition) => pokemon === source.pokemon && ['asleep', 'paralyzed', 'confused'].includes(condition),
            conditionCured: (game, source, pokemon, condition) => pokemon === source.pokemon && ['asleep', 'paralyzed', 'confused'].includes(condition)
        }
    },
    'リバーサルエネルギー': {
        // [C] エネルギー1個ぶん。自分のサイドの残り枚数が、相手のサイドの残り枚数より多いなら、進化ポケモン（「ルールを持つポケモン」をのぞく）についているかぎり、すべてのタイプのエネルギー3個ぶん
        provides: (game, pokemon) => {
            const owner = game.ownerOf(pokemon);
            const card = game.topCard(pokemon);
            if (owner && owner.prizes.length > game.opponentOf(owner).prizes.length && card.stage > 0 && !card.rule) return ['any', 'any', 'any'];
            return ['colorless'];
        }
    },
    'リゲインエネルギー': {
        // [C] エネルギー1個ぶん。このカードをつけている「ポケモンV」を、手札から出したポケモンに進化させるたび、そのポケモンのHPを「100」回復する
        provides: () => ['colorless'],
        hooks: {
            onEvolved: (game, source, player, pokemon, { fromHand }) => {
                if (pokemon === source.pokemon && fromHand && isPokemonV(game.topCard(pokemon))) game.heal(pokemon, 100);
            }
        }
    },
    'メディカルエネルギー': {
        // [C] エネルギー1個ぶん。このカードを手札からポケモンにつけたとき、そのポケモンのHPを「30」回復する
        provides: () => ['colorless'],
        onAttach: (game, player, pokemon) => game.heal(pokemon, 30)
    },

    // ===== 「いちげき」「れんげき」「フュージョン」のポケモンにしかつけられない =====
    'いちげきエネルギー': {
        // [F][D] の2つのタイプのエネルギー1個ぶん。つけているポケモンが使うワザの、相手のバトルポケモンへのダメージは「+20」される
        ...onlyFor('single'),
        provides: () => ['fighting|darkness'],
        hooks: {
            damageDealt: (game, source, ctx, target) => (ctx.attacker === source.pokemon && isActive(game, target) ? 20 : 0)
        }
    },
    'れんげきエネルギー': {
        // [W][F] の2つのタイプのエネルギー2個ぶん
        ...onlyFor('rapid'),
        // 版5までは、水1個と闘1個
        provides: game => (game && !game.followsCardRecheck ? ['water', 'fighting'] : ['water|fighting', 'water|fighting'])
    },
    'インパクトエネルギー': {
        // すべてのタイプのエネルギー1個ぶん。つけているポケモンはどくにならず、受けているどくは、すべて回復する
        ...onlyFor('single'),
        provides: () => ['any'],
        hooks: {
            conditionImmune: (game, source, pokemon, condition) => pokemon === source.pokemon && condition === 'poisoned',
            conditionCured: (game, source, pokemon, condition) => pokemon === source.pokemon && condition === 'poisoned'
        }
    },
    'スパイラルエネルギー': {
        // すべてのタイプのエネルギー1個ぶん。つけているポケモンはマヒにならず、受けているマヒは、すべて回復する
        ...onlyFor('rapid'),
        provides: () => ['any'],
        hooks: {
            conditionImmune: (game, source, pokemon, condition) => pokemon === source.pokemon && condition === 'paralyzed',
            conditionCured: (game, source, pokemon, condition) => pokemon === source.pokemon && condition === 'paralyzed'
        }
    },
    'フュージョンエネルギー': {
        // すべてのタイプのエネルギー1個ぶん。つけているポケモンは、相手のポケモンから特性の効果を受けない
        ...onlyFor('fusion'),
        provides: () => ['any'],
        hooks: {
            preventEffectsFrom: (game, source, effect, target) => target === source.pokemon && effect.kind === 'ability' && effect.player !== source.player
        }
    }
};
