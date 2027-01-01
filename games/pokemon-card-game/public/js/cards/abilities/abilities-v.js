/**
 * ポケモンV・VMAX・VSTAR・かがやくポケモンの特性。書き方は cards/HOOKS.md
 * VSTARパワーの特性（文に「対戦中、自分はVSTARパワーを1回しか使えない」とあるもの）は、card-data.js が vstarPower の印を付ける。
 * 使うと player.vstarUsed が立ち（ワザのVSTARパワーと合わせて1回）、本体の checkAbility が2回目を止める。ここでは効果だけを書く
 *
 * fromDiscard は、このカードがトラッシュにあるときに使う特性（ふっかつのほのお）
 */

import { cpuSmart, cpuShouldRetire } from '../attack-effects.js';
const isActive = (game, pokemon) => game.ownerOf(pokemon)?.active === pokemon;
const isV = card => ['v', 'vmax', 'vstar', 'vunion'].includes(card.rule);

// 1匹に決まれば自動で、2匹以上なら選ばせる
function pickPokemon(game, player, list, title, purpose, callback) {
    if (list.length === 0) return;
    if (list.length === 1) {
        callback(list[0]);
        return;
    }
    game.promptPokemon({ player, pokemon: list, min: 1, max: 1, title, purpose, callback: ([target]) => callback(target) });
}

// 相手のベンチポケモンを1匹選び、バトルポケモンと入れ替える
function gustOpponent(game, player) {
    const opponent = game.opponentOf(player);
    const targets = opponent.bench.filter(pokemon => game.canAffect(pokemon, 'switch'));
    if (targets.length === 0 || (opponent.active && !game.canAffect(opponent.active, 'switch'))) return;
    pickPokemon(game, player, targets, '入れ替える相手のベンチポケモンを選ぶ', 'boss-target', target => game.switchActive(opponent, target));
}

// 山札から探して手札に加える
function searchToHand(game, player, filter, max, title, reveal) {
    game.searchDeck({
        player,
        filter,
        max,
        title,
        purpose: 'search-card',
        onSelected: found => game.addToHand(player, found, { reveal })
    });
}

const handEnergies = (game, player, type = null) => player.hand.filter(inst => {
    const card = game.cardOf(inst);
    return card.kind === 'energy' && (!type || (card.basic && card.energyType === type));
});

// 「ダメカンを2個まで」：のせ替える量（10か20）を選んで done に渡す（版3までは、選ばずに多いほう）
function chooseCounters(game, player, from, done) {
    const most = Math.min(20, from.damage);
    if (!game.followsCardDetails || most <= 10) {
        done(most);
        return;
    }
    game.promptChoose({
        player,
        options: ['1個', '2個'],
        title: 'のせ替えるダメカンの数を選ぶ',
        purpose: 'counter-count',
        cpuAnswer: () => [1],
        callback: ([index]) => done((index + 1) * 10)
    });
}

// 自分のほかのポケモンについているエネルギー（ポケモンと組）
const energiesOfOthers = (game, player, self, filter = () => true) => game.inPlay(player)
    .filter(pokemon => pokemon !== self)
    .flatMap(pokemon => pokemon.energies.filter(inst => filter(game.cardOf(inst))).map(inst => ({ pokemon, inst })));

// 山札からエネルギー（filter に合うもの）を1枚選び、自分のポケモンにつけて、自分の番を終える（「使えて、使ったなら、自分の番は終わる」）
function attachFromDeckAndEnd(type) {
    return {
        type: 'activated',
        use: (game, player) => {
            game.searchDeck({
                player,
                filter: card => card.kind === 'energy' && card.basic && card.energyType === type,
                max: 1,
                title: 'ポケモンにつけるエネルギーを山札から選ぶ',
                purpose: 'search-energy',
                onSelected: found => game.attachAnyWay(player, found, () => true, 'attach-energy-target')
            });
            game.runNext(() => game.endTurnByEffect(player));
        },
        cpuWants: (game, player) => game.turn > 2 || player.turnsTaken > 1
    };
}

export const ABILITY_EFFECTS = {
    'ワイルドスタイル': {
        type: 'passive',
        hooks: {
            // 相手の場の「いちげき」「れんげき」「フュージョン」のポケモンの数ぶん、このポケモンがワザを使うための[C]エネルギーは少なくなる
            attackCost: (game, source, pokemon, attack, cost) => {
                if (pokemon !== source.pokemon) return undefined;
                let remove = game.inPlay(game.opponentOf(source.player)).filter(other => game.topCard(other).strike).length;
                if (remove <= 0) return undefined;
                return cost.filter(type => type !== 'colorless' || remove-- <= 0);
            }
        }
    },
    'ふっかつのほのお': {
        // このカードがトラッシュにあるなら、自分の番に1回使えて、使ったなら自分の番は終わる。ベンチに出し、トラッシュの基本エネルギーを4枚までつける
        type: 'discard',
        fromDiscard: {
            label: card => `${card.name}の「ふっかつのほのお」（番が終わる）`,
            canUse: (game, player, inst) => !game.isDiscardLocked(inst) && player.bench.length < game.benchLimit(player)
                && !game.turnState.abilityNamesUsed.includes('ふっかつのほのお'),
            use: (game, player, inst) => {
                game.turnState.abilityNamesUsed.push('ふっかつのほのお');
                game.removeCard(player.discard, inst);
                const pokemon = game.createPokemon(inst);
                player.bench.push(pokemon);
                game.log(`${player.name}は${game.cardName(inst)}の特性「ふっかつのほのお」で、ベンチに出した`);
                game.hookAll('onPokemonBenched', player, pokemon);
                const energies = player.discard.filter(item => { const card = game.cardOf(item); return card.kind === 'energy' && card.basic; });
                const max = Math.min(4, energies.length);
                if (max > 0) {
                    game.promptCards({
                        player,
                        cards: energies,
                        min: game.followsCardPickup ? 1 : 0,
                        max,
                        title: 'このポケモンにつける基本エネルギーを選ぶ（4枚まで）',
                        purpose: 'energy-retrieval',
                        cpuAnswer: () => Array.from({ length: max }, (_, index) => index),
                        callback: selected => selected.forEach(item => {
                            game.removeCard(player.discard, item);
                            game.attachFromOutside(pokemon, item);
                        })
                    });
                }
                game.endTurnByEffect(player);
            },
            // 番が終わるので、ワザを使えないときだけ使う
            cpuWants: (game, player) => !player.active || !game.attacksOf(player.active).some((_, index) => game.checkAttack(player, index) === null)
        }
    },
    'プロテクトDNA': {
        type: 'passive',
        hooks: {
            // このポケモンがいるかぎり、自分のポケモン全員が、相手の「ポケモンVSTAR」から受けるワザのダメージは「-30」
            damageTaken: (game, source, ctx, target) => (game.ownerOf(target) === source.player && game.topCard(ctx.attacker).rule === 'vstar' ? -30 : 0)
        }
    },
    'スターアビス': {
        type: 'activated',
        canUse: (game, player) => player.discard.some(inst => game.cardOf(inst).trainerType === 'item' && !game.isDiscardLocked(inst)),
        use: (game, player) => {
            const items = player.discard.filter(inst => game.cardOf(inst).trainerType === 'item' && !game.isDiscardLocked(inst));
            const max = Math.min(2, items.length);
            game.promptCards({
                player,
                cards: items,
                min: Math.min(game.followsCardPickup ? 1 : 0, max),
                max,
                title: '手札に加えるグッズを選ぶ（2枚まで）',
                purpose: 'discard-to-hand',
                cpuAnswer: () => Array.from({ length: max }, (_, index) => index),
                callback: selected => game.addToHand(player, selected.filter(inst => {
                    if (!player.discard.includes(inst)) return false;
                    game.removeCard(player.discard, inst);
                    return true;
                }), { reveal: true })
            });
        }
    },
    'フュージョンシステム': {
        type: 'activated',
        canUse: (game, player) => player.deck.length > 0 && player.hand.length < game.inPlay(player).filter(pokemon => game.topCard(pokemon).strike === 'fusion').length,
        use: (game, player) => {
            const count = game.inPlay(player).filter(pokemon => game.topCard(pokemon).strike === 'fusion').length;
            game.draw(player, count - player.hand.length);
        }
    },
    'ドンのふところ': {
        type: 'passive',
        hooks: {
            // このポケモンは、「ポケモンのどうぐ」を4枚までつけられる
            toolLimit: (game, source, pokemon) => (pokemon === source.pokemon ? 4 : 0)
        }
    },
    // ===== VSTARパワー =====
    'モイストスター': {
        // このポケモンのHPを、すべて回復する
        type: 'activated',
        canUse: (game, player, pokemon) => pokemon.damage > 0,
        use: (game, player, pokemon) => game.heal(pokemon, pokemon.damage),
        cpuWants: (game, player, pokemon) => pokemon.damage >= 100
    },
    'ファントムスター': {
        // 自分の手札をすべてトラッシュし、山札を7枚引く
        type: 'activated',
        use: (game, player) => {
            game.discardHand(player);
            game.draw(player, 7);
        },
        cpuWants: (game, player) => player.hand.length <= 4
    },
    'スターパフューム': {
        // 自分の山札から{G}ポケモンと{G}エネルギーを合計5枚まで選び、相手に見せて、手札に加える
        type: 'activated',
        use: (game, player) => searchToHand(game, player,
            card => (card.kind === 'pokemon' && card.type === 'grass') || (card.kind === 'energy' && card.basic && card.energyType === 'grass'), 5, '手札に加える草ポケモンと草エネルギーを選ぶ（合計5枚まで）', true)
    },
    'スターポータル': {
        // 自分のトラッシュから[W]エネルギーを3枚まで選び、自分の[W]ポケモンに好きなようにつける
        type: 'activated',
        canUse: (game, player) => player.discard.some(inst => { const card = game.cardOf(inst); return card.kind === 'energy' && card.basic && card.energyType === 'water'; })
            && game.inPlay(player).some(pokemon => game.typesOf(pokemon).includes('water')),
        use: (game, player) => {
            const energies = player.discard.filter(inst => { const card = game.cardOf(inst); return card.kind === 'energy' && card.basic && card.energyType === 'water'; });
            const n = Math.min(3, energies.length);
            game.promptCards({
                player,
                cards: energies,
                min: Math.min(game.followsCardPickup ? 1 : 0, n),
                max: n,
                title: 'つける水エネルギーを選ぶ（3枚まで）',
                purpose: 'energy-retrieval',
                cpuAnswer: () => Array.from({ length: n }, (_, index) => index),
                callback: selected => {
                    selected.forEach(inst => game.removeCard(player.discard, inst));
                    game.attachAnyWay(player, selected, pokemon => game.typesOf(pokemon).includes('water'), 'attach-energy-target');
                }
            });
        }
    },
    'ハザードスター': {
        // 相手のバトルポケモンをどくとマヒにする。このどくでのせるダメカンの数は3個になる
        type: 'activated',
        canUse: (game, player) => Boolean(game.opponentOf(player).active),
        use: (game, player) => {
            const defender = game.opponentOf(player).active;
            if (!defender || !game.canAffect(defender, 'condition')) return;
            game.addCondition(defender, 'poisoned');
            game.addCondition(defender, 'paralyzed');
            if (game.hasCondition(defender, 'poisoned')) defender.poisonDamage = 30;
        }
    },
    'スターロンド': {
        // このポケモンがベンチにいるなら使える。このポケモンを自分のバトルポケモンと入れ替える。その後、相手のベンチポケモンを1匹選び、バトルポケモンと入れ替える
        type: 'activated',
        canUse: (game, player, pokemon) => player.bench.includes(pokemon),
        use: (game, player, pokemon) => {
            game.switchActive(player, pokemon);
            game.runNext(() => gustOpponent(game, player));
        }
    },
    'アイビースター': {
        // 相手のベンチポケモンを1匹選び、バトルポケモンと入れ替える
        type: 'activated',
        canUse: (game, player) => game.opponentOf(player).bench.length > 0,
        use: (game, player) => gustOpponent(game, player)
    },
    'レガシースター': {
        // 自分の山札を上から7枚トラッシュする。その後、自分のトラッシュから好きなカードを2枚まで選び、相手に見せて、手札に加える
        type: 'activated',
        use: (game, player) => {
            game.millDeck(player, 7);
            game.runNext(() => {
                const cards = player.discard.filter(inst => !game.isDiscardLocked(inst));
                if (cards.length === 0) return;
                game.promptCards({
                    player,
                    cards,
                    min: game.followsCardPickup ? 1 : 0,
                    max: Math.min(2, cards.length),
                    title: '手札に加えるカードをトラッシュから選ぶ（2枚まで）',
                    purpose: 'search-card',
                    callback: selected => {
                        selected.forEach(inst => game.moveCard(player.discard, player.hand, inst));
                        if (selected.length) game.log(`${player.name}はトラッシュから${selected.map(inst => game.cardName(inst)).join('と')}を手札に加えた`);
                    }
                });
            });
        }
    },
    'アッセンブルスター': {
        // 自分のトラッシュからポケモン（「ルールを持つポケモン」をのぞく）を2枚まで選び、ベンチに出す
        type: 'activated',
        canUse: (game, player) => player.bench.length < game.benchLimit(player)
            && player.discard.some(inst => { const card = game.cardOf(inst); return card.kind === 'pokemon' && !card.rule; }),
        use: (game, player) => {
            const cards = player.discard.filter(inst => { const card = game.cardOf(inst); return card.kind === 'pokemon' && !card.rule; });
            const n = Math.min(2, cards.length, game.benchLimit(player) - player.bench.length);
            if (n <= 0) return;
            game.promptCards({
                player,
                cards,
                min: game.followsCardPickup ? 1 : 0,
                max: n,
                title: 'ベンチに出すポケモンをトラッシュから選ぶ（2枚まで）',
                purpose: 'bench-pokemon',
                cpuAnswer: () => Array.from({ length: n }, (_, index) => index),
                callback: selected => selected.forEach(inst => {
                    game.removeCard(player.discard, inst);
                    const pokemon = game.createPokemon(inst);
                    player.bench.push(pokemon);
                    game.log(`${player.name}は${game.cardName(inst)}をベンチに出した`);
                    game.hookAll('onPokemonBenched', player, pokemon);
                })
            });
        }
    },
    'スターガーディアン': {
        // 相手のサイドの残り枚数が1枚なら使える。相手のベンチポケモンを1匹選び、そのポケモンと、ついているすべてのカードを、トラッシュする
        type: 'activated',
        canUse: (game, player) => game.opponentOf(player).prizes.length === 1 && game.opponentOf(player).bench.length > 0,
        use: (game, player) => {
            const opponent = game.opponentOf(player);
            const targets = opponent.bench.filter(pokemon => game.canAffect(pokemon, 'other'));
            pickPokemon(game, player, targets, 'トラッシュする相手のベンチポケモンを選ぶ', 'boss-target', target => {
                game.log(`${game.topCard(target).name}と、ついているすべてのカードをトラッシュした`);
                game.removeFromPlay(opponent, target);
            });
        }
    },
    'スターブルーム': {
        // 自分のベンチのポケモン全員のHPを、それぞれ「120」回復する
        type: 'activated',
        canUse: (game, player) => player.bench.some(pokemon => pokemon.damage > 0),
        use: (game, player) => player.bench.forEach(pokemon => game.heal(pokemon, 120))
    },
    'スターバース': {
        // 自分の山札から好きなカードを2枚まで選び、手札に加える
        type: 'activated',
        use: (game, player) => searchToHand(game, player, () => true, 2, '手札に加えるカードを選ぶ（2枚まで）', false)
    },
    'フウウンスター': {
        // 自分の手札が8枚になるように、山札を引く
        type: 'activated',
        canUse: (game, player) => player.hand.length < 8 && player.deck.length > 0,
        use: (game, player) => game.draw(player, 8 - player.hand.length)
    },
    'ザンゲツスター': {
        // 相手のポケモン1匹に、ダメカンを4個のせる
        type: 'activated',
        use: (game, player) => {
            const targets = game.inPlay(game.opponentOf(player)).filter(pokemon => game.canAffect(pokemon, 'counters'));
            if (targets.length === 0) return;
            game.promptPokemon({
                player,
                pokemon: targets,
                min: 1,
                max: 1,
                title: 'ダメカンを4個のせる相手のポケモンを選ぶ',
                purpose: 'snipe-target',
                amount: 40,
                callback: ([target]) => game.putDamage(target, 40)
            });
        }
    },

    // ===== 自分の番に使う =====
    'マグマゲイン': {
        // 場に自分のスタジアムが出ているなら、自分の番に1回使える。このポケモンのHPを「50」回復する
        type: 'activated',
        canUse: (game, player, pokemon) => game.stadium?.owner === player.id && pokemon.damage > 0,
        use: (game, player, pokemon) => game.heal(pokemon, 50),
        cpuWants: (game, player, pokemon) => pokemon.damage >= 50
    },
    'はくぎんせかい': {
        // 自分の山札を上から1枚トラッシュし、そのカードが[W]エネルギーなら、自分のポケモンにつける
        type: 'activated',
        canUse: (game, player) => player.deck.length > 0,
        use: (game, player) => {
            const [inst] = player.deck.splice(0, 1);
            if (!inst) return;
            const card = game.cardOf(inst);
            game.log(`${player.name}は山札の上の${card.name}をトラッシュした`);
            if (card.kind === 'energy' && card.basic && card.energyType === 'water') game.attachAnyWay(player, [inst], () => true, 'attach-energy-target');
            else player.discard.push(inst);
        }
    },
    'エレガントヒール': {
        // 自分のポケモン全員のHPを、それぞれ「20」回復する
        type: 'activated',
        canUse: (game, player) => game.inPlay(player).some(pokemon => pokemon.damage > 0),
        use: (game, player) => game.inPlay(player).forEach(pokemon => game.heal(pokemon, 20))
    },
    'いやしのもり': {
        // 自分の[草]ポケモン全員のHPを、それぞれ「20」回復する
        type: 'activated',
        canUse: (game, player) => game.inPlay(player).some(pokemon => pokemon.damage > 0 && game.typesOf(pokemon).includes('grass')),
        use: (game, player) => game.inPlay(player).filter(pokemon => game.typesOf(pokemon).includes('grass')).forEach(pokemon => game.heal(pokemon, 20))
    },
    'ペインスプーン': {
        // 相手の場のポケモン1匹にのっているダメカンを2個まで選び、相手の別のポケモン1匹にのせ替える
        type: 'activated',
        canUse: (game, player) => {
            const all = game.inPlay(game.opponentOf(player));
            return all.length >= 2 && all.some(pokemon => pokemon.damage > 0 && game.canAffect(pokemon, 'moveCounters'));
        },
        use: (game, player) => {
            const all = game.inPlay(game.opponentOf(player));
            const sources = all.filter(pokemon => pokemon.damage > 0 && game.canAffect(pokemon, 'moveCounters'));
            pickPokemon(game, player, sources, 'ダメカンをのせ替える元の相手のポケモンを選ぶ', 'self-damage-target', from => {
                const targets = all.filter(pokemon => pokemon !== from && game.canAffect(pokemon, 'moveCounters'));
                pickPokemon(game, player, targets, 'ダメカンをのせ替える先の相手のポケモンを選ぶ', 'snipe-target', to => chooseCounters(game, player, from, amount => game.moveCounters(from, to, amount)));
            });
        },
        cpuWants: () => false
    },
    'まじょのりょういき': {
        // 自分の場のポケモンにのっているダメカンを2個まで選び、相手のバトルポケモンにのせ替える
        type: 'activated',
        canUse: (game, player) => {
            const active = game.opponentOf(player).active;
            return Boolean(active) && game.canAffect(active, 'moveCounters') && game.inPlay(player).some(pokemon => pokemon.damage > 0);
        },
        use: (game, player) => {
            const active = game.opponentOf(player).active;
            const sources = game.inPlay(player).filter(pokemon => pokemon.damage > 0);
            pickPokemon(game, player, sources, 'ダメカンをのせ替える自分のポケモンを選ぶ', 'self-damage-target', from => chooseCounters(game, player, from, amount => {
                game.moveCounters(from, active, amount);
                // 版4から：1個だけ選んだときは、もう1個を、自分のどのポケモンからでも選べる（選ばなくてもよい）
                if (!game.followsCardDetails || amount !== 10) return;
                const rest = game.inPlay(player).filter(pokemon => pokemon.damage > 0);
                if (rest.length === 0) return;
                game.promptPokemon({
                    player,
                    pokemon: rest,
                    min: 0,
                    max: 1,
                    title: 'もう1個のせ替えるポケモンを選ぶ（選ばなくてもよい）',
                    purpose: 'self-damage-target',
                    cpuAnswer: () => [rest.reduce((best, pokemon, index) => (pokemon.damage > rest[best].damage ? index : best), 0)],
                    callback: ([source]) => { if (source) game.moveCounters(source, active, 10); }
                });
            }));
        }
    },
    'ししふんじん': {
        // 自分の番に何回でも使える。自分の場のポケモンについているエネルギーを1個選び、このポケモンにつける
        type: 'activated',
        unlimited: true,
        canUse: (game, player, pokemon) => energiesOfOthers(game, player, pokemon).length > 0,
        use: (game, player, pokemon) => {
            const entries = energiesOfOthers(game, player, pokemon);
            game.promptCards({
                player,
                cards: entries.map(entry => entry.inst),
                min: 1,
                max: 1,
                title: 'このポケモンにつけ替えるエネルギーを選ぶ',
                purpose: 'energy-switch-source',
                callback: ([inst]) => {
                    const entry = entries.find(item => item.inst === inst);
                    if (entry) game.moveEnergy(entry.pokemon, pokemon, inst);
                }
            });
        },
        cpuWants: () => false
    },
    'エキサイトステージ': {
        // 自分の手札が3枚になるように、山札を引く。このポケモンがバトル場にいるなら、4枚になるように引く。この番、すでに別の「エキサイトステージ」を使っていたなら、使えない
        type: 'activated',
        oncePerTurnByName: true,
        canUse: (game, player, pokemon) => player.hand.length < (player.active === pokemon ? 4 : 3) && player.deck.length > 0,
        use: (game, player, pokemon) => game.draw(player, (player.active === pokemon ? 4 : 3) - player.hand.length)
    },
    'そうくうのはどう': {
        // 自分の手札をすべてトラッシュし、山札を3枚引く
        type: 'activated',
        use: (game, player) => {
            game.discardHand(player);
            game.draw(player, 3);
        },
        cpuWants: (game, player) => player.hand.length <= 3
    },
    'めいかいのとびら': {
        // 自分の手札から[超]エネルギーを1枚選び、自分のベンチの[超]ポケモンにつける。その後、自分の山札を2枚引く
        type: 'activated',
        canUse: (game, player) => handEnergies(game, player, 'psychic').length > 0 && player.bench.some(pokemon => game.typesOf(pokemon).includes('psychic')),
        use: (game, player) => {
            const energies = handEnergies(game, player, 'psychic');
            const targets = player.bench.filter(pokemon => game.typesOf(pokemon).includes('psychic'));
            const finish = (inst, target) => {
                game.removeCard(player.hand, inst);
                game.attachFromOutside(target, inst);
                if (game.afterAttachFromHand(player, target, inst)) game.draw(player, 2);
            };
            game.promptCards({
                player,
                cards: energies,
                min: 1,
                max: 1,
                title: 'ベンチの超ポケモンにつける手札のエネルギーを選ぶ',
                purpose: 'attach-energy-card',
                callback: ([inst]) => pickPokemon(game, player, targets, `${game.cardName(inst)}をつけるポケモンを選ぶ`, 'attach-energy-target', target => finish(inst, target))
            });
        }
    },
    'かくしふだ': {
        // 自分の番に、自分の手札からエネルギーを1枚トラッシュするなら、1回使える。自分の山札を2枚引く
        type: 'activated',
        canUse: (game, player) => handEnergies(game, player).length > 0,
        use: (game, player) => game.promptCards({
            player,
            cards: handEnergies(game, player),
            min: 1,
            max: 1,
            title: 'トラッシュする手札のエネルギーを選ぶ',
            purpose: 'discard-own-hand',
            callback: ([inst]) => {
                game.moveCard(player.hand, player.discard, inst);
                game.log(`${player.name}は手札の${game.cardName(inst)}をトラッシュした`);
                game.draw(player, 2);
            }
        })
    },

    'おとりよせ': {
        // このポケモンがバトル場にいるなら、自分の番に1回使える。自分の山札から「ポケモンのどうぐ」を2枚まで選び、相手に見せて、手札に加える
        type: 'activated',
        canUse: (game, player, pokemon) => player.active === pokemon,
        use: (game, player) => searchToHand(game, player, card => card.kind === 'trainer' && card.trainerType === 'tool', 2, '手札に加えるポケモンのどうぐを選ぶ（2枚まで）', true)
    },
    'しゅんそく': {
        // このポケモンがバトル場にいるなら、自分の番に1回使える。自分の山札を1枚引く
        type: 'activated',
        canUse: (game, player, pokemon) => player.active === pokemon && player.deck.length > 0,
        use: (game, player) => game.draw(player, 1)
    },
    'そくせきじゅうでん': {
        // 自分の番に1回使えて、使ったなら、自分の番は終わる。自分の山札を3枚引く
        type: 'activated',
        canUse: (game, player) => player.deck.length > 0,
        use: (game, player) => {
            game.draw(player, 3);
            game.runNext(() => game.endTurnByEffect(player));
        },
        cpuWants: (game, player) => player.hand.length <= 3
    },
    'おうじゃのかまえ': {
        // 自分の番に1回使えて、使ったなら、自分の番は終わる。自分の手札をすべてトラッシュし、山札を5枚引く
        type: 'activated',
        use: (game, player) => {
            game.discardHand(player);
            game.draw(player, 5);
            game.runNext(() => game.endTurnByEffect(player));
        },
        cpuWants: (game, player) => player.hand.length <= 3
    },
    'りょくかさいぼう': attachFromDeckAndEnd('grass'),
    'けんのほうこう': attachFromDeckAndEnd('psychic'),
    'ドリームギフト': {
        // 自分の番に1回使えて、使ったなら、自分の番は終わる。自分の山札からグッズを1枚選び、相手に見せて、手札に加える
        type: 'activated',
        use: (game, player) => {
            searchToHand(game, player, card => card.kind === 'trainer' && card.trainerType === 'item', 1, '手札に加えるグッズを選ぶ', true);
            game.runNext(() => game.endTurnByEffect(player));
        }
    },
    'きえさるつばさ': {
        // このポケモンがベンチにいるなら、自分の番に1回使える。このポケモンと、ついているすべてのカードを、自分の山札にもどして切る
        type: 'activated',
        canUse: (game, player, pokemon) => player.bench.includes(pokemon) && game.canAffect(pokemon, 'return'),
        use: (game, player, pokemon) => {
            game.removeCard(player.bench, pokemon);
            game.resetForms?.(pokemon.cards);
            player.deck.push(...pokemon.cards, ...pokemon.energies, ...game.toolsOf(pokemon));
            game.shuffleDeck(player);
            game.log(`${player.name}は${game.topCard(pokemon).name}と、ついているすべてのカードを山札にもどして切った`);
        },
        cpuWants: (game, player, pokemon) => cpuSmart(game, player) && cpuShouldRetire(game, player, pokemon)
    },
    'じゃえんのつばさ': {
        // 自分のトラッシュから[悪]エネルギーを1枚選び、このポケモンにつける。この番、すでに別の「じゃえんのつばさ」を使っていたなら、使えない
        type: 'activated',
        oncePerTurnByName: true,
        canUse: (game, player) => player.discard.some(inst => { const card = game.cardOf(inst); return card.kind === 'energy' && card.basic && card.energyType === 'darkness'; }),
        use: (game, player, pokemon) => game.promptCards({
            player,
            cards: player.discard.filter(inst => { const card = game.cardOf(inst); return card.kind === 'energy' && card.basic && card.energyType === 'darkness'; }),
            min: 1,
            max: 1,
            title: 'このポケモンにつける悪エネルギーをトラッシュから選ぶ',
            purpose: 'energy-retrieval',
            callback: ([inst]) => {
                game.removeCard(player.discard, inst);
                game.attachFromOutside(pokemon, inst);
            }
        })
    },

    // ===== 出したとき・進化したとき・バトル場に出たとき =====
    'ダミードール': {
        // 自分の番に、このカードを手札からベンチに出したとき、1回使える。次の相手の番の終わりまで、この「ミミッキュV」は、相手のポケモンからワザのダメージを受けない
        type: 'onBench',
        use: (game, player, pokemon) => game.addEffect(pokemon, 'preventDamage', game.turn + 1)
    },
    'かくしヅメ': {
        // 自分の番に、このカードを手札からベンチに出したとき、1回使える。おたがいの場のポケモンについている「ポケモンのどうぐ」を1枚選び、トラッシュする
        type: 'onBench',
        canUse: (game, player) => game.players.some(owner => game.inPlay(owner).some(pokemon => pokemon.tool)),
        use: (game, player) => {
            const entries = game.players.flatMap(owner => game.inPlay(owner).flatMap(pokemon => game.toolsOf(pokemon).map(inst => ({ pokemon, inst }))))
                .filter(entry => game.canAffect(entry.pokemon, 'tool'));
            if (entries.length === 0) return;
            game.promptCards({
                player,
                cards: entries.map(entry => entry.inst),
                min: 1,
                max: 1,
                title: 'トラッシュするポケモンのどうぐを選ぶ',
                purpose: 'discard-opponent-tool',
                callback: ([inst]) => {
                    const entry = entries.find(item => item.inst === inst);
                    if (entry) game.discardTool(entry.pokemon, inst);
                }
            });
        }
    },
    'ルミナスサイン': {
        // 自分の番に、このカードを手札からベンチに出したとき、1回使える。自分の山札からサポートを1枚選び、相手に見せて、手札に加える
        type: 'onBench',
        use: (game, player) => searchToHand(game, player, card => card.kind === 'trainer' && card.trainerType === 'supporter', 1, '手札に加えるサポートを選ぶ', true)
    },
    'クライマックスゲート': {
        // 自分の番に、このカードを手札からベンチに出したとき、1回使えて、使ったなら、自分の番は終わる。山札から「ポケモンVMAX」を2枚まで選び、ベンチに出す
        type: 'onBench',
        canUse: (game, player) => player.bench.length < game.benchLimit(player),
        use: (game, player) => {
            game.benchFromDeck(player, card => card.rule === 'vmax', 2, 'bench-pokemon');
            game.runNext(() => game.endTurnByEffect(player));
        },
        cpuWants: () => true
    },
    'ダークシグナル': {
        // 自分の番に、このカードを手札から出して進化させたとき、1回使える。相手のベンチポケモンを1匹選び、バトルポケモンと入れ替える
        type: 'onEvolve',
        canUse: (game, player) => game.opponentOf(player).bench.length > 0,
        use: (game, player) => gustOpponent(game, player)
    },
    'フロンティアロード': {
        // 自分の番に、このポケモンがベンチからバトル場に出たとき、1回使える。自分の場のポケモンについているエネルギーを好きなだけ選び、このポケモンにつけ替える
        type: 'onActive',
        canUse: (game, player, pokemon) => energiesOfOthers(game, player, pokemon).length > 0,
        use: (game, player, pokemon) => {
            const entries = energiesOfOthers(game, player, pokemon);
            game.promptCards({
                player,
                cards: entries.map(entry => entry.inst),
                min: 0,
                max: entries.length,
                title: 'このポケモンにつけ替えるエネルギーを選ぶ（好きなだけ）',
                purpose: 'energy-switch-source',
                cpuAnswer: () => entries.map((entry, index) => index),
                callback: selected => selected.forEach(inst => {
                    const entry = entries.find(item => item.inst === inst);
                    if (entry) game.moveEnergy(entry.pokemon, pokemon, inst);
                })
            });
        }
    },

    // ===== いるだけで働く =====
    'あいのしゅごしん': {
        type: 'passive',
        hooks: {
            // [P]エネルギーがついている自分のポケモン（「ラブトロスV」をのぞく）全員は、相手のポケモンから特性の効果を受けない
            preventEffectsFrom: (game, source, effect, target) => game.ownerOf(target) === source.player && effect.kind === 'ability' && effect.player !== source.player
                && game.topCard(target).name !== 'ラブトロスV'
                && (game.followsCardDetails
                    ? game.energiesOfType(target, 'psychic').length > 0
                    : target.energies.some(inst => { const card = game.cardOf(inst); return card.basic ? card.energyType === 'psychic' : false; }))
        }
    },
    'すなのぼうへき': {
        type: 'passive',
        hooks: { damageTaken: (game, source, ctx, target) => (target === source.pokemon ? -30 : 0) }
    },
    'ダブルフェイス': {
        type: 'passive',
        hooks: { extraTypes: (game, source, pokemon) => (pokemon === source.pokemon ? ['psychic', 'darkness'] : []) }
    },
    'とうそうほんのう': {
        type: 'passive',
        hooks: {
            // 相手の場の「ポケモンV」の数ぶん、このポケモンがワザを使うための[C]エネルギーは少なくなる
            attackCost: (game, source, pokemon, attack, cost) => {
                if (pokemon !== source.pokemon) return undefined;
                let remove = game.inPlay(game.opponentOf(source.player)).filter(pk => isV(game.topCard(pk))).length;
                if (remove <= 0) return undefined;
                return cost.filter(type => type !== 'colorless' || remove-- <= 0);
            }
        }
    },
    'しぜんかいふく': {
        type: 'passive',
        hooks: {
            // 自分の手札からこのポケモンにエネルギーをつけるたび、このポケモンの特殊状態をすべて回復する
            onAttachEnergy: (game, source, player, pokemon) => { if (pokemon === source.pokemon) game.clearSpecialConditions(pokemon); }
        }
    },
    'じあいのヴェール': {
        type: 'passive',
        hooks: {
            // 自分のポケモン全員が、相手の「ポケモンV」から受けるワザのダメージは「-20」される
            damageTaken: (game, source, ctx, target) => (game.ownerOf(target) === source.player && ctx.attacker && isV(game.topCard(ctx.attacker)) ? -20 : 0)
        }
    },
    'ポイズンピーク': {
        type: 'passive',
        hooks: {
            // 相手のバトルポケモンは、どくでのせるダメカンの数が2個多くなる
            poisonDamage: (game, source, pokemon) => (game.ownerOf(pokemon) !== source.player && isActive(game, pokemon) ? 20 : 0)
        }
    },
    'トランジスタ': {
        type: 'passive',
        hooks: {
            // 自分のタイプのたねポケモンが使うワザの、相手のバトルポケモンへのダメージは「+30」される
            damageDealt: (game, source, ctx, target) => {
                if (!ctx.attacker || game.ownerOf(ctx.attacker) !== source.player || game.ownerOf(target) === source.player || !isActive(game, target)) return 0;
                const attackerCard = game.topCard(ctx.attacker);
                return attackerCard.stage === 0 && game.typesOf(ctx.attacker).some(type => game.typesOf(source.pokemon).includes(type)) ? 30 : 0;
            }
        }
    },
    'ニードルライン': {
        type: 'passive',
        hooks: {
            // 自分のバトル場の「ブリガロンV」が、相手のポケモンからワザのダメージを受けたとき、ワザを使ったポケモンにダメカンを3個のせる
            onDamaged: (game, source, ctx, target) => {
                if (game.ownerOf(target) !== source.player || !isActive(game, target) || game.topCard(target).name !== 'ブリガロンV') return;
                if (ctx.attacker && game.ownerOf(ctx.attacker) !== source.player) game.putDamage(ctx.attacker, 30);
            }
        }
    },
    'エンペラーアイ': {
        type: 'passive',
        hooks: {
            // このポケモンがバトル場にいるかぎり、相手の場のたねポケモン（「ルールを持つポケモン」をのぞく）の特性は、すべてなくなる
            suppressAbility: (game, source, pokemon) => isActive(game, source.pokemon) && game.ownerOf(pokemon) !== source.player
                && game.topCard(pokemon).stage === 0 && !game.topCard(pokemon).rule
        }
    },
    'わかくさのかぜ': {
        type: 'passive',
        hooks: {
            // エネルギーがついている自分のポケモン全員は、特殊状態にならず、受けている特殊状態は、すべて回復する
            conditionImmune: (game, source, pokemon) => game.ownerOf(pokemon) === source.player && pokemon.energies.length > 0,
            conditionCured: (game, source, pokemon) => game.ownerOf(pokemon) === source.player && pokemon.energies.length > 0,
            onTurnEnd: (game, source) => game.inPlay(source.player).forEach(pokemon => {
                if (pokemon.energies.length > 0 && game.hasAnyCondition(pokemon)) game.clearSpecialConditions(pokemon);
            })
        }
    },
    'ラスターボディ': {
        type: 'passive',
        hooks: {
            // このポケモンは、相手のポケモンから特性の効果を受けない
            preventEffectsFrom: (game, source, effect, target) => target === source.pokemon && effect.kind === 'ability' && effect.player !== source.player
        }
    },
    'まてんろう': {
        type: 'passive',
        hooks: {
            // このポケモンは、特殊エネルギーがついている相手のポケモンから、ワザのダメージを受けない
            preventDamage: (game, source, ctx, target) => target === source.pokemon && Boolean(ctx.attacker)
                && ctx.attacker.energies.some(inst => !game.cardOf(inst).basic)
        }
    },
    'じゅばくのかげろう': {
        type: 'passive',
        hooks: {
            // このポケモンがバトル場にいるかぎり、相手は手札から「ポケモンのどうぐ」を出してつけられない
            blockTrainer: (game, source, player, card) => (player !== source.player && isActive(game, source.pokemon) && card.trainerType === 'tool'
                ? 'じゅばくのかげろうで、ポケモンのどうぐを出せません' : undefined)
        }
    },
    'ビッグマッチ': {
        type: 'passive',
        hooks: {
            // このポケモンがベンチにいるかぎり、自分のポケモンが使うワザの、相手のバトル場の「ポケモンVMAX」へのダメージは「+30」される
            damageDealt: (game, source, ctx, target) => (game.ownerOf(source.pokemon).bench.includes(source.pokemon) && ctx.attacker
                && game.ownerOf(ctx.attacker) === source.player && game.ownerOf(target) !== source.player && isActive(game, target)
                && game.topCard(target).rule === 'vmax' ? 30 : 0)
        }
    },
    'ビリビリブロック': {
        type: 'passive',
        hooks: {
            // おたがいのプレイヤーは、手札からエネルギーを「ポケモンV」につけるたび、そのポケモンにダメカンを2個のせる
            onAttachEnergy: (game, source, player, pokemon) => { if (isV(game.topCard(pokemon))) game.putDamage(pokemon, 20); }
        }
    },
    'エキサイトハート': {
        type: 'passive',
        hooks: {
            // 相手がすでにとったサイドの枚数ぶん、このポケモンがワザを使うための[C]エネルギーは少なくなる
            attackCost: (game, source, pokemon, attack, cost) => {
                if (pokemon !== source.pokemon) return undefined;
                let remove = game.prizesTaken(game.opponentOf(source.player));
                if (remove <= 0) return undefined;
                return cost.filter(type => type !== 'colorless' || remove-- <= 0);
            }
        }
    },
    'ガラクタあつめ': {
        type: 'passive',
        hooks: {
            // このポケモンは、「ポケモンのどうぐ」を2枚までつけられる
            allowSecondTool: (game, source, pokemon) => pokemon === source.pokemon
        }
    },

    // ===== きぜつしたとき =====
    'ねがいのかけはし': {
        type: 'passive',
        hooks: {
            // 自分のたねポケモンの「ポケモンV」が、相手のポケモンからワザのダメージを受けてきぜつするたび、きぜつしたポケモンについている基本エネルギーを1枚、自分の別のポケモンにつけ替える
            onKnockout: (game, source, pokemon, player, { byAttack }) => {
                const card = game.topCard(pokemon);
                if (player !== source.player || !byAttack || card.stage !== 0 || !isV(card) || game.current === player.id) return;
                if (game.followsCardText) {
                    // 版3から：使うかどうかと、どの基本エネルギーをつけ替えるかを選ぶ（きぜつしたポケモンのカードがトラッシュに行ったあとで）
                    const basics = pokemon.energies.filter(item => game.cardOf(item).basic);
                    if (basics.length === 0) return;
                    game.runNext(() => {
                        const candidates = basics.filter(item => player.discard.includes(item));
                        if (candidates.length === 0 || game.inPlay(player).length === 0) return;
                        game.promptCards({
                            player,
                            cards: candidates,
                            min: 0,
                            max: 1,
                            title: 'ねがいのかけはし：つけ替える基本エネルギーを選ぶ（使わないなら選ばない）',
                            purpose: 'knockout-energy',
                            cpuAnswer: () => [0],
                            callback: ([inst]) => {
                                if (!inst) return;
                                game.removeCard(player.discard, inst);
                                pickPokemon(game, player, game.inPlay(player), `${game.cardName(inst)}をつけ替えるポケモンを選ぶ`, 'energy-switch-target', target => game.attachFromOutside(target, inst));
                            }
                        });
                    });
                    return;
                }
                const inst = pokemon.energies.find(item => game.cardOf(item).basic);
                const targets = game.inPlay(player).filter(other => other !== pokemon);
                if (!inst || targets.length === 0) return;
                // きぜつしたポケモンは、この後すぐ場から離れるので、先にエネルギーを外しておく
                pokemon.energies.splice(pokemon.energies.indexOf(inst), 1);
                pickPokemon(game, player, targets, `${game.cardName(inst)}をつけ替えるポケモンを選ぶ`, 'energy-switch-target', target => game.attachFromOutside(target, inst));
            }
        }
    },
    'ねがいをたくす': {
        type: 'passive',
        hooks: {
            // このポケモンが、バトル場で相手のポケモンからワザのダメージを受けてきぜつしたとき、自分の山札から好きなカードを3枚まで選び、手札に加える
            onKnockout: (game, source, pokemon, player, { byAttack }) => {
                if (pokemon !== source.pokemon || !byAttack || player.active !== pokemon || game.current === player.id) return;
                game.runNext(() => searchToHand(game, player, () => true, 3, '手札に加えるカードを選ぶ（3枚まで）', false));
            }
        }
    }
};
