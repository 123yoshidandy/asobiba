/**
 * ほかの引き方で見つからない特性の効果（特性の文の全体で引く。空白はのぞく）。書き方は cards/HOOKS.md
 */

import { cpuSmart, cpuBestDamage } from '../attack-effects.js';
const range = n => Array.from({ length: n }, (_, index) => index);
const isPokemon = card => card.kind === 'pokemon';
const isBasic = card => isPokemon(card) && card.stage === 0;
const isSupporter = card => card.kind === 'trainer' && card.trainerType === 'supporter';
const V_RULES = ['v', 'vmax', 'vstar', 'vunion'];
const room = (game, player) => player.bench.length < game.benchLimit(player);
const namesOf = (game, insts) => insts.map(inst => game.cardName(inst)).join('・');

// カードを選ぶ（候補がなければ done([])）
function pickCards(game, player, cards, { min = 0, max = 1, title, purpose = 'search-card' }, done) {
    const n = Math.min(max, cards.length);
    if (n === 0) {
        done([]);
        return;
    }
    game.promptCards({ player, cards, min: Math.min(min, n), max: n, title, purpose, cpuAnswer: () => range(n), cpuDefault: true, callback: done });
}

function pickPokemon(game, player, pokemon, { title, purpose }, done) {
    if (pokemon.length === 0) return;
    if (pokemon.length === 1) {
        done(pokemon[0]);
        return;
    }
    game.promptPokemon({ player, pokemon, min: 1, max: 1, title, purpose, callback: ([target]) => done(target) });
}

// list のカードをベンチに出す
function bench(game, player, list, inst) {
    game.removeCard(list, inst);
    const pokemon = game.createPokemon(inst);
    player.bench.push(pokemon);
    game.log(`${player.name}は${game.cardName(inst)}をベンチに出した`);
    game.announceBenched(player, pokemon);
    return pokemon;
}

// このポケモンと、ついているすべてのカードをトラッシュして、同じ場所に inst のポケモンを出す
function replace(game, player, pokemon, list, inst) {
    const index = player.bench.indexOf(pokemon);
    game.removeFromPlay(player, pokemon);
    game.removeCard(list, inst);
    const next = game.createPokemon(inst);
    next.enteredTurn = game.turn;
    if (index < 0) player.active = next;
    else player.bench.splice(index, 0, next);
    game.log(`${player.name}は${game.cardName(inst)}を出した`);
}

// 手札から出して進化させたとき、必ず1回使う
const mustOnEvolve = use => ({
    type: 'passive',
    hooks: {
        onEvolved: (game, source, player, pokemon, { fromHand }) => {
            if (fromHand && pokemon === source.pokemon) use(game, player, pokemon);
        }
    }
});

// きぜつしたポケモンについていた type のエネルギーを、このポケモンにつけ替える（きぜつで、いったんトラッシュに置かれる）
function takeOver(game, source, pokemon, type, max) {
    const player = source.player;
    const energies = game.energiesOfType(pokemon, type);
    if (energies.length === 0 || source.pokemon === pokemon || source.pokemon.damage >= game.maxHp(source.pokemon)) return;
    // きぜつのときに働くものが2つあっても、順に聞く
    game.runNext(() => {
        if (!game.inPlay(player).includes(source.pokemon) || !energies.some(inst => player.discard.includes(inst))) return;
        askTakeOver(game, source, energies, max);
    });
}

function askTakeOver(game, source, energies, max) {
    const player = source.player;
    game.promptConfirm({
        player, title: `${game.topCard(source.pokemon).name}の特性で、エネルギーをつけ替えますか？`, purpose: 'ability-take-over',
        cpuAnswer: () => true,
        callback: yes => {
            if (!yes) return;
            const found = energies.filter(inst => player.discard.includes(inst));
            pickCards(game, player, found, { max, title: 'つけ替えるエネルギーを選ぶ', purpose: 'attach-energy-card' }, selected => {
                if (!game.inPlay(player).includes(source.pokemon)) return;
                selected.forEach(inst => game.moveCard(player.discard, source.pokemon.energies, inst));
                if (selected.length) game.log(`${game.topCard(source.pokemon).name}に${namesOf(game, selected)}をつけ替えた`);
            });
        }
    });
}

const lightningHeir = {
    type: 'passive',
    hooks: {
        onKnockout: (game, source, pokemon, player, { byAttack }) => {
            if (byAttack && player === source.player) takeOver(game, source, pokemon, 'lightning', 1);
        }
    }
};

// 相手がサポートを手札から使ったとき、条件に合う自分のベンチポケモンは、その効果を受けない
const supporterGuard = (active, fits) => ({
    type: 'passive',
    hooks: {
        preventEffectsFrom: (game, source, effect, target) => effect.trainerType === 'supporter' && effect.fromHand && active(game, source)
            && source.player.bench.includes(target) && fits(game.topCard(target))
    }
});

export const TEXT_ABILITIES = {
    // あばれんぼう
    '自分の番に、このカードを手札から出して進化させたとき、必ず1回使う。コインを1回投げオモテなら、相手の山札を上から5枚トラッシュする。ウラなら、自分の山札を上から5枚トラッシュする。':
        mustOnEvolve((game, player) => game.millDeck(game.flipCoin() ? game.opponentOf(player) : player, 5)),
    // あらくれもの
    '自分の番に、このカードを手札から出して進化させたとき、必ず1回使う。自分の山札を上から5枚トラッシュする。':
        mustOnEvolve((game, player) => game.millDeck(player, 5)),
    // いきなりへんげ
    'このポケモンは、自分のトラッシュにあるたねポケモン（「ルールを持つポケモン」をのぞく）が持っているワザを、すべて使える。［ワザを使うためのエネルギーは必要。］': {
        type: 'passive',
        hooks: {
            extraAttacks: (game, source, pokemon) => {
                if (pokemon !== source.pokemon) return [];
                const attacks = source.player.discard.map(inst => game.cardOf(inst))
                    .filter(card => isBasic(card) && !card.rule)
                    .flatMap(card => card.attacks.filter(attack => attack.supported && !attack.copiesAttack));
                // 名前が同じでも、中身が違えば別のワザ
                const key = attack => JSON.stringify([attack.name, attack.cost, attack.damageText, attack.damage, attack.text]);
                return [...new Map(attacks.map(attack => [key(attack), attack])).values()];
            }
        }
    },
    // いざなうしらべ
    '自分の番に1回使える。自分の山札からサポートを1枚選び、相手に見せる。残りの山札を切り、選んだカードを山札の上にもどす。': {
        type: 'activated',
        canUse: (game, player) => player.deck.length > 0,
        use: (game, player) => pickCards(game, player, player.deck.filter(inst => isSupporter(game.cardOf(inst))), { title: '山札の上に置くサポートを選ぶ' }, ([inst]) => {
            if (inst) game.removeCard(player.deck, inst);
            game.shuffleDeck(player);
            if (!inst) return;
            player.deck.unshift(inst);
            game.log(`${player.name}は${game.cardName(inst)}を山札の上に置いた`);
        })
    },
    // いちげきのほうこう
    '自分の番に1回使える。自分の山札から「いちげきエネルギー」を1枚選び、自分の「いちげき」のポケモンにつける。そして山札を切る。その後、つけたポケモンにダメカンを2個のせる。': {
        type: 'activated',
        canUse: (game, player) => player.deck.length > 0 && game.inPlay(player).some(pokemon => game.topCard(pokemon).strike === 'single'),
        cpuWants: (game, player) => game.inPlay(player).some(pokemon => game.topCard(pokemon).strike === 'single' && game.maxHp(pokemon) - pokemon.damage > 20),
        use: (game, player) => game.searchDeck({
            player, filter: card => card.name === 'いちげきエネルギー', max: 1, title: 'つける「いちげきエネルギー」を選ぶ', purpose: 'search-card',
            onSelected: ([inst]) => {
                if (!inst) return;
                const targets = game.inPlay(player).filter(pokemon => game.topCard(pokemon).strike === 'single');
                pickPokemon(game, player, targets, { title: 'つけるポケモンを選ぶ', purpose: 'attach-energy-target' }, target => {
                    target.energies.push(inst);
                    game.log(`${game.topCard(target).name}に${game.cardName(inst)}をつけた`);
                    game.putDamage(target, 20);
                    game.runNext(() => game.checkKnockouts());
                });
            }
        })
    },
    // かいていのぬし
    '自分のバトルポケモンが、相手のポケモンからワザのダメージを受けてきぜつするたび、1回使える。きぜつしたポケモンについている[水]エネルギーを好きなだけ選び、このポケモンにつけ替える。': {
        type: 'passive',
        hooks: {
            onKnockout: (game, source, pokemon, player, { byAttack }) => {
                if (byAttack && player === source.player && player.active === pokemon) takeOver(game, source, pokemon, 'water', 99);
            }
        }
    },
    // きょうめいしんか
    '自分の番に、自分の別の「イーブイ」が手札から出したポケモンに進化したなら、1回使える。このポケモンから進化するカードを、自分の山札から1枚選び、このポケモンにのせて進化させる。そして山札を切る。': {
        type: 'activated',
        canUse: (game, player, pokemon) => player.eeveeEvolvedTurn === game.turn && player.eeveeEvolved !== pokemon.id && player.deck.length > 0,
        use: (game, player, pokemon) => game.searchDeck({
            player, filter: card => isPokemon(card) && card.evolvesFrom === game.topCard(pokemon).name, max: 1,
            title: '進化させるカードを選ぶ', purpose: 'search-evolution',
            onSelected: ([inst]) => { if (inst) game.evolveFromOutside(player, pokemon, inst); }
        }),
        hooks: {
            onEvolved: (game, source, player, pokemon, { fromHand }) => {
                if (!fromHand || player !== source.player || pokemon === source.pokemon || pokemon.evolvedFrom?.name !== 'イーブイ') return;
                player.eeveeEvolvedTurn = game.turn;
                player.eeveeEvolved = pokemon.id;
            }
        }
    },
    // きんきゅうふじょう
    '自分の番に、このカードがトラッシュにあり、自分の手札が1枚もないなら、1回使える。このカードをベンチに出す。その後、自分の山札を3枚引く。': {
        type: 'discard',
        fromDiscard: {
            label: card => `${card.name}の「きんきゅうふじょう」`,
            canUse: (game, player, inst) => player.hand.length === 0 && room(game, player) && !game.isDiscardLocked(inst),
            cpuWants: () => true,
            use: (game, player, inst) => {
                bench(game, player, player.discard, inst);
                game.draw(player, 3);
            }
        }
    },
    // けむにまく
    '相手のサイドの残り枚数が2枚以下なら、はたらく。このポケモンがいるかぎり、自分のベンチの「ポケモンV」全員は、相手が手札からサポートを出して使ったとき、その効果を受けない。':
        supporterGuard((game, source) => game.opponentOf(source.player).prizes.length <= 2, card => V_RULES.includes(card.rule)),
    // プリンセスカーテン
    'このポケモンがバトル場にいるかぎり、自分のベンチのたねポケモン全員は、相手が手札からサポートを出して使ったとき、その効果を受けない。':
        supporterGuard((game, source) => source.player.active === source.pokemon, isBasic),
    // げんえいへんげ
    '自分の番に1回使える。自分のトラッシュから1進化ポケモン（「ゾロアーク」をのぞく）を1枚選ぶ。その後、このポケモンと、ついているすべてのカードを、トラッシュし、このポケモンがいた場所に、選んだポケモンを出す。': {
        type: 'activated',
        canUse: (game, player) => player.discard.some(inst => { const card = game.cardOf(inst); return isPokemon(card) && card.stage === 1 && card.name !== 'ゾロアーク' && !game.isDiscardLocked(inst); }),
        cpuWants: () => false,
        use: (game, player, pokemon) => {
            const list = player.discard.filter(inst => { const card = game.cardOf(inst); return isPokemon(card) && card.stage === 1 && card.name !== 'ゾロアーク' && !game.isDiscardLocked(inst); });
            pickCards(game, player, list, { min: 1, title: '出す1進化ポケモンを選ぶ', purpose: 'search-evolution' }, ([inst]) => { if (inst) replace(game, player, pokemon, player.discard, inst); });
        }
    },
    // へんしんスタート
    'このポケモンがバトル場にいるなら、最初の自分の番にだけ1回使える。自分の山札からたねポケモン（「メタモン」をのぞく）を1枚選ぶ。その後、このポケモンと、ついているすべてのカードをトラッシュし、このポケモンがいた場所に、選んだポケモンを出す。そして山札を切る。': {
        type: 'activated',
        canUse: (game, player, pokemon) => player.turnsTaken === 1 && player.active === pokemon && player.deck.length > 0,
        use: (game, player, pokemon) => {
            const list = player.deck.filter(inst => { const card = game.cardOf(inst); return isBasic(card) && card.name !== 'メタモン' && game.canBePutOnBench(card); });
            pickCards(game, player, list, { title: '出すたねポケモンを選ぶ' }, ([inst]) => {
                if (inst) replace(game, player, pokemon, player.deck, inst);
                game.shuffleDeck(player);
            });
        }
    },
    // しゃくねつオーラ（何匹いても、のせる数は4個）
    'このポケモンがいるかぎり、相手のバトルポケモンは、やけどでのせるダメカンの数が4個になる。': {
        type: 'passive',
        hooks: {
            burnDamage: (game, source, pokemon) => {
                // 2匹いても重ならない。特性がなくなっているものは数えない
                const first = game.inPlay(source.player).find(own => game.topCard(own).ability?.name === game.topCard(source.pokemon).ability.name
                    && !game.abilitySuppressed(own));
                return first === source.pokemon && game.opponentOf(source.player).active === pokemon ? 20 : 0;
            }
        }
    },
    // すなのギャング
    '自分の番に、このカードを手札から出して進化させたときと、このポケモンがバトル場で相手のワザのダメージを受けてきぜつしたとき、それぞれ1回使える。相手の手札からオモテを見ないで1枚選び、トラッシュする。': {
        type: 'onEvolve',
        canUse: (game, player) => game.opponentOf(player).hand.length > 0,
        use: (game, player) => game.discardRandomFromHand(game.opponentOf(player), 1),
        hooks: {
            onKnockout: (game, source, pokemon, player, { byAttack }) => {
                if (!byAttack || pokemon !== source.pokemon || player.active !== pokemon || game.opponentOf(player).hand.length === 0) return;
                game.runNext(() => {
                    if (game.opponentOf(player).hand.length === 0) return;
                    game.promptConfirm({
                        player, title: '相手の手札を1枚トラッシュしますか？', purpose: 'ability-sand-gang', cpuAnswer: () => true,
                        callback: yes => { if (yes) game.discardRandomFromHand(game.opponentOf(player), 1); }
                    });
                });
            }
        }
    },
    // たすけぶね
    '自分の番に、このカードを手札から出して進化させたとき、1回使える。おたがいのプレイヤーは、それぞれ自分のトラッシュからたねポケモンを1枚選び、自分のベンチに出す。（ベンチに出すのは相手から行う。）': {
        type: 'onEvolve',
        use: (game, player) => {
            const revive = owner => {
                if (!room(game, owner)) return;
                const list = owner.discard.filter(inst => { const card = game.cardOf(inst); return isBasic(card) && game.canBePutOnBench(card) && !game.isDiscardLocked(inst); });
                pickCards(game, owner, list, { min: 1, title: 'ベンチに出すたねポケモンを選ぶ', purpose: 'bench-basic' }, ([inst]) => { if (inst) bench(game, owner, owner.discard, inst); });
            };
            game.runNext(() => revive(game.opponentOf(player)), () => revive(player));
        }
    },
    // ならくのうらもん
    'このカードがトラッシュにあるなら、自分の番に1回使える。このカードをベンチに出す。その後、このポケモンにダメカンを3個のせる。': {
        type: 'discard',
        fromDiscard: {
            label: card => `${card.name}の「ならくのうらもん」`,
            canUse: (game, player, inst) => room(game, player) && !game.isDiscardLocked(inst) && !game.turnState.abilityNamesUsed.includes(`gate:${inst.uid}`),
            cpuWants: () => true,
            use: (game, player, inst) => {
                game.turnState.abilityNamesUsed.push(`gate:${inst.uid}`);
                const pokemon = bench(game, player, player.discard, inst);
                game.putDamage(pokemon, 30);
                game.runNext(() => game.checkKnockouts());
            }
        }
    },
    // にんぎょうくよう
    '自分の番に1回使える。自分のトラッシュからサポートを1枚選び、相手に見せて、手札に加える。その後、このポケモンをロストゾーンに置く。（ポケモン以外のカードは、すべてトラッシュする。）': {
        type: 'activated',
        canUse: (game, player) => player.discard.some(inst => isSupporter(game.cardOf(inst)) && !game.isDiscardLocked(inst)),
        cpuWants: (game, player) => player.bench.length > 1,
        use: (game, player, pokemon) => {
            const list = player.discard.filter(inst => isSupporter(game.cardOf(inst)) && !game.isDiscardLocked(inst));
            pickCards(game, player, list, { min: 1, title: '手札に加えるサポートを選ぶ' }, selected => {
                selected.forEach(inst => game.removeCard(player.discard, inst));
                if (selected.length) game.addToHand(player, selected, { reveal: true });
                game.removeFromPlay(player, pokemon, { lostPokemon: true });
                game.runNext(() => game.checkKnockouts());
            });
        }
    },
    // はなえらび
    'このポケモンがバトル場にいるなら、自分の番に1回使える。自分の山札を上から2枚見て、どちらか1枚を選び、手札に加える。残りのカードはロストゾーンに置く。': {
        type: 'activated',
        canUse: (game, player, pokemon) => player.active === pokemon && player.deck.length > 0,
        cpuWants: (game, player) => player.deck.length > 6,
        use: (game, player) => {
            const seen = player.deck.slice(0, 2);
            pickCards(game, player, seen, { min: 1, title: '手札に加えるカードを選ぶ' }, ([inst]) => {
                if (!inst) return;
                game.removeCard(player.deck, inst);
                game.addToHand(player, [inst]);
                game.moveToLostZone(player, player.deck, seen.filter(other => other !== inst));
            });
        }
    },
    // ほしよみ
    '自分の番に1回使える。相手の山札を上から2枚見て、どちらか1枚を選び、山札の上にもどす。残りのカードは、山札の下にもどす。': {
        type: 'activated',
        canUse: (game, player) => game.opponentOf(player).deck.length >= 2,
        use: (game, player) => {
            const deck = game.opponentOf(player).deck;
            const seen = deck.slice(0, 2);
            game.log(`相手の山札の上：${namesOf(game, seen)}`, { to: player.id });
            pickCards(game, player, seen, { min: 1, title: '相手の山札の上に残すカードを選ぶ', purpose: 'order-deck' }, ([inst]) => {
                const other = seen.find(card => card !== inst);
                game.removeCard(deck, other);
                deck.push(other);
            });
        }
    },
    // みなぎるせんこう
    '自分の番に、このカードが手札にあり、自分のサイドの残り枚数が、相手のサイドの残り枚数より多いなら、1回使える。このカードをベンチに出す。': {
        type: 'hand',
        canUse: (game, player) => player.prizes.length > game.opponentOf(player).prizes.length && room(game, player),
        use: (game, player, inst) => bench(game, player, player.hand, inst)
    },
    // もりのしょうき
    'このポケモンがバトル場にいるかぎり、ポケモンチェックのたび、相手のバトルポケモンにダメカンを1個のせる。': {
        type: 'passive',
        hooks: {
            onTurnEnd: (game, source) => {
                const target = game.opponentOf(source.player).active;
                if (source.player.active === source.pokemon && target) game.putDamage(target, 10);
            }
        }
    },
    // サイコビジョン
    '自分の番に1回使える。相手の山札を上から1枚見て、もとにもどす。その後、自分の山札を上から1枚見て、もとにもどす。': {
        type: 'activated',
        canUse: (game, player) => player.deck.length > 0 || game.opponentOf(player).deck.length > 0,
        use: (game, player) => [['相手', game.opponentOf(player)], ['自分', player]].forEach(([who, owner]) => {
            if (owner.deck.length) game.log(`${who}の山札の上：${game.cardName(owner.deck[0])}`, { to: player.id });
        })
    },
    // ジャミングアタッチ
    '自分の番に、このカードを手札から出して進化させたとき、1回使える。相手のトラッシュからエネルギーを3枚まで選び、相手のポケモンに好きなようにつける。': {
        type: 'onEvolve',
        canUse: (game, player) => game.opponentOf(player).discard.some(inst => game.cardOf(inst).kind === 'energy'),
        use: (game, player) => {
            const opponent = game.opponentOf(player);
            const energies = opponent.discard.filter(inst => game.cardOf(inst).kind === 'energy' && !game.isDiscardLocked(inst));
            pickCards(game, player, energies, { min: game.followsCardPickup ? 1 : 0, max: 3, title: '相手のポケモンにつけるエネルギーを選ぶ' }, selected => {
                game.runNext(...selected.map(inst => () => {
                    const targets = game.inPlay(opponent).filter(pokemon => game.canAffect(pokemon, 'energy'));
                    pickPokemon(game, player, targets, { title: `${game.cardName(inst)}をつける相手のポケモンを選ぶ`, purpose: 'move-energy-target' }, target => {
                        game.moveCard(opponent.discard, target.energies, inst);
                        game.log(`${game.topCard(target).name}に${game.cardName(inst)}をつけた`);
                    });
                }));
            });
        }
    },
    // ステラヴェール
    'このポケモンがいるかぎり、自分のベンチポケモン全員は、相手のたねポケモンが使うワザの効果で、ダメカンがのらない。': {
        type: 'passive',
        hooks: {
            preventEffectsFrom: (game, source, effect, target, effectKind) => effectKind === 'counters' && effect.kind === 'attack'
                && effect.card?.stage === 0 && source.player.bench.includes(target)
        }
    },
    // ダストフィールド
    'このポケモンがバトル場にいるかぎり、相手がベンチに出せるポケモンの数は3匹になる。相手のベンチに4匹以上いるなら、相手はベンチが3匹になるまでポケモンをトラッシュする。［ベンチの数を変更する効果は、少ない数が優先される。］': {
        type: 'passive',
        hooks: {
            benchLimit: (game, source, player) => (player !== source.player && source.player.active === source.pokemon ? 3 : undefined)
        }
    },
    // チューンアップ
    'このポケモンは、「ポケモンのどうぐ」を4枚までつけられる。（この特性がなくなったとき、自分は「ポケモンのどうぐ」を1枚になるようにトラッシュする。）': {
        type: 'passive',
        hooks: { toolLimit: (game, source, pokemon) => (pokemon === source.pokemon ? 4 : 0) }
    },
    // バトルスイッチ
    '自分の番に1回使える。自分の手札から「ギルガルド」を1枚選び、このカードと入れ替える（ついているカード・ダメカン・特殊状態・効果などは、すべて引きつぐ）。このカードは、手札にもどす。': {
        type: 'activated',
        canUse: (game, player) => player.hand.some(inst => game.cardName(inst) === 'ギルガルド'),
        // 手札の最初の「ギルガルド」に替えたほうが、今のエネルギーで強いワザを使えるとき
        cpuWants: (game, player, pokemon) => {
            const next = player.hand.find(inst => game.cardName(inst) === 'ギルガルド');
            return cpuSmart(game, player) && Boolean(next) && cpuBestDamage(game, { ...pokemon, cards: [...pokemon.cards.slice(0, -1), next] }) > cpuBestDamage(game, pokemon);
        },
        use: (game, player, pokemon) => pickCards(game, player, player.hand.filter(inst => game.cardName(inst) === 'ギルガルド'), { min: 1, title: '入れ替える「ギルガルド」を選ぶ' }, ([inst]) => {
            if (!inst) return;
            const old = pokemon.cards.pop();
            game.removeCard(player.hand, inst);
            pokemon.cards.push(inst);
            player.hand.push(old);
            game.log(`${player.name}はギルガルドを入れ替えた`);
        })
    },
    // ライアース（タイプの記号の書き方が2通り）
    '自分のポケモンが、相手のポケモンからワザのダメージを受けてきぜつするたび、1回使える。きぜつしたポケモンについている[L]エネルギーを1枚選び、このポケモンにつけ替える。': lightningHeir,
    '自分のポケモンが、相手のポケモンからワザのダメージを受けてきぜつするたび、1回使える。きぜつしたポケモンについている{L}エネルギーを1枚選び、このポケモンにつけ替える。': lightningHeir
};
