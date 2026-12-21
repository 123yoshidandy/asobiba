/**
 * ポケモンV・VMAX・VSTAR・かがやくポケモンのワザのうち、決まった形に読み替えられないものの効果。「カード名/ワザ名」で引く
 * { before(ctx), after(ctx), expected(ctx) }。ctx は attack-effects.js と同じ。書き方は cards/HOOKS.md
 *
 * 書かなかったワザと理由：
 *   ロストゾーンを使う（プテラVSTAR/ロストダイブ・ギラティナVSTAR/ロストインパクト・スターレクイエム）：ロストゾーンの仕組みがない
 *   自分の番をもう1回始める（オリジンディアルガVSTAR/スタークロノス）：番を重ねる仕組みがない
 *   ほかのポケモンのワザを使う（レジドラゴVSTAR/りゅうむそう・ミュウVMAX/クロスフュージョン）：ワザを借りる仕組みがない
 *   このポケモンが特性を持つ効果をえる（プテラVSTAR/エンシェントスター・アンノーンVSTAR/スターサイファー）：ワザで特性を足す仕組みがない
 *   「れんげき」のポケモン（バシャーモVMAX/ダイブレイズ）：データに「れんげき」の印がない
 *   勝ちにする（アンノーンV/ビクトリーシンボル）：画面の終わりの文が新しい理由に対応していない（Nのシンボラーと同じ）
 *   前の相手の番のにげるを見る（スカタンクV/おいうちボム）：にげた記録がない
 *   特性を持つポケモンからのダメージを受けない効果（アローラ ロコンVSTAR/スノーミラージュ）
 */

const canAffect = (ctx, pokemon, kind = null) => Boolean(pokemon) && ctx.game.canAffectByAttack(ctx, pokemon) && (!kind || ctx.game.canAffect(pokemon, kind));
const remainingHp = (game, pokemon) => game.maxHp(pokemon) - pokemon.damage;
const indicesUpTo = n => Array.from({ length: n }, (_, index) => index);

// 山札の上から count 枚のカードをトラッシュして、トラッシュしたカードを返す
function milled(game, player, count) {
    const cards = player.deck.slice(0, Math.min(count, player.deck.length));
    game.millDeck(player, cards.length);
    return cards;
}

// 「のぞむなら」：使うか聞いて、使うなら done()。CPU は使う
function ifWanted(ctx, title, done) {
    ctx.game.promptConfirm({ player: ctx.player, title, purpose: 'attack-optional', cpuAnswer: () => true, callback: yes => { if (yes) done(); } });
}

// エネルギーを（ポケモンと組にして）選んでトラッシュする。選んだ枚数を done に渡す
function discardChosen(ctx, entries, max, title, done) {
    const { game, player } = ctx;
    const n = Math.min(max, entries.length);
    if (n === 0) {
        done(0);
        return;
    }
    game.promptCards({
        player,
        cards: entries.map(entry => entry.inst),
        min: 0,
        max: n,
        title,
        purpose: 'discard-own-energy',
        cpuAnswer: () => indicesUpTo(n),
        callback: selected => done(selected.filter(inst => {
            const entry = entries.find(item => item.inst === inst);
            return entry && game.removeEnergy(entry.pokemon, inst, 'discard');
        }).length)
    });
}

// 自分の場のポケモンについているエネルギーを、好きなだけ選んで、自分のポケモンに好きなようにつけ替える
function rearrangeEnergies(ctx) {
    const { game, player } = ctx;
    const entries = game.inPlay(player).flatMap(pokemon => pokemon.energies.map(inst => ({ pokemon, inst })));
    if (entries.length === 0) return;
    game.promptCards({
        player,
        cards: entries.map(entry => entry.inst),
        min: 0,
        max: entries.length,
        title: 'つけ替えるエネルギーを選ぶ（好きなだけ）',
        purpose: 'energy-switch-source',
        callback: selected => {
            const steps = selected.map(inst => () => {
                const entry = entries.find(item => item.inst === inst);
                const targets = game.inPlay(player).filter(pokemon => pokemon !== entry.pokemon);
                if (!entry || targets.length === 0 || !entry.pokemon.energies.includes(inst)) return;
                game.promptPokemon({
                    player,
                    pokemon: targets,
                    min: 1,
                    max: 1,
                    title: `${game.cardName(inst)}をつけ替えるポケモンを選ぶ`,
                    purpose: 'energy-switch-target',
                    callback: ([target]) => game.moveEnergy(entry.pokemon, target, inst)
                });
            });
            game.runNext(...steps);
        }
    });
}

// 手札のエネルギー（filter に合うもの）を max 枚まで選び、自分のポケモンに好きなようにつける（optional なら、つけなくてもよい）
function attachFromHand(ctx, filter, max, title) {
    const { game, player } = ctx;
    const energies = player.hand.filter(inst => filter(game.cardOf(inst)));
    const n = Math.min(max, energies.length);
    if (n === 0) return;
    game.promptCards({
        player,
        cards: energies,
        min: 0,
        max: n,
        title,
        purpose: 'attach-energy-card',
        cpuAnswer: () => indicesUpTo(n),
        callback: selected => {
            selected.forEach(inst => game.removeCard(player.hand, inst));
            game.attachAnyWay(player, selected, () => true, 'attach-energy-target');
        }
    });
}

// このワザのダメージで、相手のたねポケモンがきぜつしたなら、サイドを extra 枚多くとる（きぜつの確認の前に、印を付ける）
function extraPrizesIfBasicKnockedOut(extra) {
    return ctx => {
        const { game, defender } = ctx;
        if (defender && game.topCard(defender).stage === 0 && defender.damage >= game.maxHp(defender)) defender.bonusPrizes = (defender.bonusPrizes ?? 0) + extra;
    };
}

// このポケモンについている [炎]または[雷] の基本エネルギーを、どちらかのタイプだけ max 枚までトラッシュし、1枚につき amount ダメージ追加（optional なら、トラッシュしなくてもよい）
function discardOneTypeForDamage(ctx, types, max, amount) {
    const { game, attacker } = ctx;
    const pick = type => attacker.energies.filter(inst => { const card = game.cardOf(inst); return card.basic && card.energyType === type; });
    const choose = type => {
        const entries = pick(type).map(inst => ({ pokemon: attacker, inst }));
        discardChosen(ctx, entries, max, `トラッシュするエネルギーを選ぶ（1枚につき${amount}ダメージ追加）`, count => { ctx.damage += count * amount; });
    };
    const have = types.filter(type => pick(type).length > 0);
    if (have.length === 0) return;
    if (have.length === 1) {
        choose(have[0]);
        return;
    }
    ctx.game.promptChoose({
        player: ctx.player,
        options: have.map(type => ({ fire: '炎エネルギー', lightning: '雷エネルギー' }[type])),
        min: 1,
        max: 1,
        title: 'トラッシュする基本エネルギーのタイプを選ぶ',
        purpose: 'choose-energy-type',
        cpuAnswer: () => [have.reduce((best, type, index) => (pick(type).length > pick(have[best]).length ? index : best), 0)],
        callback: ([index]) => choose(have[index])
    });
}

export const ATTACK_OVERRIDES = {
    // ===== 山札・手札・トラッシュからエネルギーをつける =====
    'キュレムV/きゅうげきれいとう': {
        // 自分の手札から[W]エネルギーを好きなだけ選び、自分のポケモンに好きなようにつける
        after: ctx => attachFromHand(ctx, card => card.kind === 'energy' && card.basic && card.energyType === 'water', Infinity, 'つける水エネルギーを選ぶ（好きなだけ）')
    },
    'セレビィV/わかばのまい': {
        // 自分の手札から[草]エネルギーを好きなだけ選び、自分のポケモンに好きなようにつける
        after: ctx => attachFromHand(ctx, card => card.kind === 'energy' && card.basic && card.energyType === 'grass', Infinity, 'つける草エネルギーを選ぶ（好きなだけ）')
    },
    'バオッキーV/はじけるちから': {
        // のぞむなら、自分の手札から基本エネルギーを2枚まで選び、自分のポケモンに好きなようにつける
        after: ctx => attachFromHand(ctx, card => card.kind === 'energy' && card.basic, 2, 'つける基本エネルギーを選ぶ（2枚まで）')
    },
    'レシラムV/きらめくつばさ': {
        // 自分の山札から基本エネルギーを2枚まで選び、自分のポケモン1匹につける
        after: ctx => {
            const { game, player } = ctx;
            game.searchDeck({
                player,
                filter: card => card.kind === 'energy' && card.basic,
                max: 2,
                title: 'ポケモン1匹につける基本エネルギーを選ぶ（2枚まで）',
                purpose: 'search-energy',
                onSelected: found => {
                    if (found.length === 0) return;
                    const targets = game.inPlay(player);
                    const attach = target => found.forEach(inst => game.attachFromOutside(target, inst));
                    if (targets.length === 1) attach(targets[0]);
                    else game.promptPokemon({ player, pokemon: targets, min: 1, max: 1, title: 'エネルギーをつけるポケモンを選ぶ', purpose: 'attach-energy-target', callback: ([target]) => attach(target) });
                }
            });
        }
    },
    'ハピナスV/ハッピーボンバー': {
        // このポケモンについているエネルギーの数×30ダメージ追加。のぞむなら、ダメージを与えたあとに、トラッシュからエネルギーを3枚まで選び、このポケモンにつける
        before: ctx => { ctx.damage += ctx.attacker.energies.length * 30; },
        expected: ctx => ctx.damage + ctx.attacker.energies.length * 30,
        after: ctx => {
            const { game, player, attacker } = ctx;
            const energies = player.discard.filter(inst => game.cardOf(inst).kind === 'energy');
            const n = Math.min(3, energies.length);
            if (n === 0) return;
            game.promptCards({
                player,
                cards: energies,
                min: 0,
                max: n,
                title: 'このポケモンにつけるエネルギーをトラッシュから選ぶ（3枚まで）',
                purpose: 'energy-retrieval',
                cpuAnswer: () => indicesUpTo(n),
                callback: selected => selected.forEach(inst => {
                    game.removeCard(player.discard, inst);
                    game.attachFromOutside(attacker, inst);
                })
            });
        }
    },
    'レックウザV/スパイラルバースト': {
        // のぞむなら、このポケモンについている[炎]または[雷]タイプのどちらかの基本エネルギーを2枚までトラッシュし、その枚数×80ダメージ追加
        before: ctx => discardOneTypeForDamage(ctx, ['fire', 'lightning'], 2, 80),
        expected: ctx => ctx.damage + 160
    },

    // ===== ダメージ・ダメカンの対象を選ぶ =====
    'スピアーV/むれでさす': {
        // 相手のポケモン1匹に、自分の場の「スピアーV」の数×50ダメージ
        after: ctx => {
            const { game, player, opponent } = ctx;
            const amount = game.inPlay(player).filter(pk => game.topCard(pk).name === 'スピアーV').length * 50;
            const targets = game.inPlay(opponent);
            if (targets.length === 0 || amount === 0) return;
            game.promptPokemon({
                player,
                pokemon: targets,
                min: 1,
                max: 1,
                title: `${amount}ダメージを与える相手のポケモンを選ぶ`,
                purpose: 'snipe-target',
                amount,
                callback: ([target]) => game.dealAttackDamage(ctx, target, amount)
            });
        }
    },
    'ガラル ギャロップV/リブラホーン': {
        // 相手のポケモン1匹に、そのポケモンの残りHPが「100」になるように、ダメカンをのせる
        after: ctx => {
            const { game, player, opponent } = ctx;
            const targets = game.inPlay(opponent).filter(pk => canAffect(ctx, pk, 'counters') && remainingHp(game, pk) > 100);
            if (targets.length === 0) return;
            game.promptPokemon({
                player,
                pokemon: targets,
                min: 1,
                max: 1,
                title: '残りHPが100になるようにダメカンをのせる相手のポケモンを選ぶ',
                purpose: 'snipe-target',
                callback: ([target]) => game.putDamage(target, remainingHp(game, target) - 100)
            });
        }
    },
    'ミミッキュV/うらやむひとみ': {
        // 相手がすでにとったサイドの枚数×3個ぶんのダメカンを、相手のバトルポケモンにのせる
        after: ctx => {
            const count = ctx.game.prizesTaken(ctx.opponent) * 3;
            if (count > 0 && canAffect(ctx, ctx.defender, 'counters')) ctx.game.putDamage(ctx.defender, count * 10);
        }
    },
    'アマージョV/クイーンオーダー': {
        // 自分のベンチポケモンを好きなだけトラッシュし、トラッシュしたベンチポケモンの数×40ダメージ追加
        before: ctx => {
            const { game, player } = ctx;
            if (player.bench.length === 0) return;
            game.promptPokemon({
                player,
                pokemon: player.bench,
                min: 0,
                max: player.bench.length,
                title: 'トラッシュする自分のベンチポケモンを選ぶ（1匹につき40ダメージ追加）',
                purpose: 'discard-own-bench',
                cpuAnswer: () => [],
                callback: selected => {
                    selected.forEach(pokemon => game.removeFromPlay(player, pokemon));
                    ctx.damage += selected.length * 40;
                }
            });
        }
    },
    'ゴルーグV/リワインドビーム': {
        // 相手の進化しているバトルポケモンから、「進化カード」を1枚はがして退化させる。はがしたカードは、相手の手札にもどす
        after: ctx => {
            const { game, defender } = ctx;
            if (defender && game.topCard(defender).stage > 0 && canAffect(ctx, defender, 'devolve')) game.devolve(defender, 1, 'hand');
        }
    },
    'ガラル サンダーV/らいめいげり': {
        // ダメージを与える前に、相手のバトルポケモンについている特殊エネルギーを1個選び、トラッシュする
        before: ctx => {
            const { game, player, defender } = ctx;
            if (!canAffect(ctx, defender, 'energy')) return;
            const specials = defender.energies.filter(inst => !game.cardOf(inst).basic);
            if (specials.length === 0) return;
            const discard = inst => game.removeEnergy(defender, inst, 'discard');
            if (specials.length === 1) {
                discard(specials[0]);
                return;
            }
            game.promptCards({ player, cards: specials, min: 1, max: 1, title: 'トラッシュする相手の特殊エネルギーを選ぶ', purpose: 'discard-opponent-energy', callback: ([inst]) => discard(inst) });
        }
    },
    'ムーランドV/おかわりファング': { after: extraPrizesIfBasicKnockedOut(1) },
    'こくばバドレックスV/シャドーミスト': {
        // 次の相手の番、相手は手札から、「特殊エネルギー」を出してつけられず「スタジアム」も出せない
        after: ctx => {
            const { game, opponent } = ctx;
            game.addPlayerEffect(opponent, 'specialEnergyStadiumLock', game.turn + 1, {
                hooks: {
                    blockTrainer: (g, source, player, card) => (player === source.player && card.kind === 'trainer' && card.trainerType === 'stadium'
                        ? '次の番は、手札からスタジアムを出せません' : undefined),
                    blockAttachEnergy: (g, source, player, pokemon, card) => (player === source.player && !card.basic
                        ? '次の番は、手札から特殊エネルギーをつけられません' : undefined)
                }
            });
            game.log(`次の番、${opponent.name}は手札から特殊エネルギーをつけられず、スタジアムも出せない`);
        }
    },

    // ===== ダメージが変わる =====
    'ヒスイ ドレディアVSTAR/キャメルスピン': {
        // のぞむなら、エネルギーを1個選んで手札にもどす。その場合、100ダメージ追加
        before: ctx => {
            const { game, attacker } = ctx;
            if (attacker.energies.length === 0) return;
            ifWanted(ctx, 'このポケモンのエネルギーを1個手札にもどして、100ダメージ追加しますか？', () => {
                const [inst] = attacker.energies;
                if (game.removeEnergy(attacker, inst, 'hand')) ctx.damage += 100;
            });
        },
        expected: ctx => ctx.damage + (ctx.attacker.energies.length > 0 ? 100 : 0)
    },
    'バオッキーVSTAR/ひのたまフィーバー': {
        // のぞむなら、山札を上から5枚までトラッシュする。その後、トラッシュした枚数×40ダメージ追加
        before: ctx => {
            const { game, player } = ctx;
            if (player.deck.length === 0) return;
            ifWanted(ctx, '自分の山札を上から5枚トラッシュして、1枚につき40ダメージ追加しますか？', () => {
                ctx.damage += milled(game, player, 5).length * 40;
            });
        },
        expected: ctx => ctx.damage + Math.min(5, ctx.player.deck.length) * 40
    },
    'はくばバドレックスVMAX/ダイランス': {
        // のぞむなら、このポケモンについているエネルギーを2枚までトラッシュする。その場合、トラッシュした枚数×120ダメージ追加
        before: ctx => {
            const { attacker } = ctx;
            const entries = attacker.energies.map(inst => ({ pokemon: attacker, inst }));
            discardChosen(ctx, entries, 2, 'トラッシュするエネルギーを選ぶ（1枚につき120ダメージ追加）', count => { ctx.damage += count * 120; });
        },
        expected: ctx => ctx.damage + Math.min(2, ctx.attacker.energies.length) * 120
    },
    'ヒスイ ジュナイパーVSTAR/サマーソルトフェザー': {
        // のぞむなら、手札からエネルギーを3枚までトラッシュし、その枚数×30ダメージ追加
        before: ctx => {
            const { game, player } = ctx;
            const energies = player.hand.filter(inst => game.cardOf(inst).kind === 'energy');
            const n = Math.min(3, energies.length);
            if (n === 0) return;
            game.promptCards({
                player,
                cards: energies,
                min: 0,
                max: n,
                title: 'トラッシュする手札のエネルギーを選ぶ（1枚につき30ダメージ追加）',
                purpose: 'discard-own-hand',
                cpuAnswer: () => indicesUpTo(n),
                callback: selected => {
                    selected.forEach(inst => game.moveCard(player.hand, player.discard, inst));
                    ctx.damage += selected.length * 30;
                }
            });
        },
        expected: ctx => ctx.damage + Math.min(3, ctx.player.hand.filter(inst => ctx.game.cardOf(inst).kind === 'energy').length) * 30
    },
    'ミュウツーVSTAR/サイコパージ': {
        // 自分の場のポケモンについている[P]エネルギーを3枚までトラッシュし、その枚数×90ダメージ
        before: ctx => {
            const { game, player } = ctx;
            const entries = game.inPlay(player).flatMap(pokemon => pokemon.energies
                .filter(inst => game.cardOf(inst).energyType === 'psychic').map(inst => ({ pokemon, inst })));
            ctx.damage = 0;
            discardChosen(ctx, entries, 3, 'トラッシュする超エネルギーを選ぶ（1枚につき90ダメージ）', count => { ctx.damage = count * 90; });
        },
        expected: ctx => Math.min(3, ctx.game.inPlay(ctx.player).reduce((sum, pk) => sum + pk.energies.filter(inst => ctx.game.cardOf(inst).energyType === 'psychic').length, 0)) * 90
    },
    'かがやくハガネール/フィニッシュブレイク': {
        // 自分の山札の残り枚数が1枚になるように上からトラッシュし、その中にあるエネルギーの枚数×30ダメージ追加
        before: ctx => {
            const { game, player } = ctx;
            const cards = milled(game, player, Math.max(0, player.deck.length - 1));
            ctx.damage += cards.filter(inst => game.cardOf(inst).kind === 'energy').length * 30;
        },
        expected: ctx => ctx.damage + Math.floor(Math.max(0, ctx.player.deck.length - 1) / 4) * 30
    },
    'レックウザVMAX/ダイバースト': {
        // このポケモンについている[炎]または[雷]タイプのどちらかの基本エネルギーを好きなだけトラッシュし、その枚数×80ダメージ追加
        before: ctx => {
            const { game, attacker } = ctx;
            const pick = type => attacker.energies.filter(inst => { const card = game.cardOf(inst); return card.basic && card.energyType === type; });
            const fire = pick('fire');
            const lightning = pick('lightning');
            const choose = type => {
                const entries = pick(type).map(inst => ({ pokemon: attacker, inst }));
                discardChosen(ctx, entries, entries.length, 'トラッシュするエネルギーを選ぶ（1枚につき80ダメージ追加）', count => { ctx.damage += count * 80; });
            };
            if (fire.length === 0 && lightning.length === 0) return;
            if (fire.length === 0 || lightning.length === 0) {
                choose(fire.length ? 'fire' : 'lightning');
                return;
            }
            ctx.game.promptChoose({
                player: ctx.player,
                options: ['炎エネルギー', '雷エネルギー'],
                min: 1,
                max: 1,
                title: 'トラッシュする基本エネルギーのタイプを選ぶ',
                purpose: 'choose-energy-type',
                cpuAnswer: () => [fire.length >= lightning.length ? 0 : 1],
                callback: ([index]) => choose(index === 0 ? 'fire' : 'lightning')
            });
        },
        expected: ctx => ctx.damage + 80 * Math.max(...['fire', 'lightning'].map(type => ctx.attacker.energies.filter(inst => ctx.game.cardOf(inst).energyType === type).length))
    },
    'ミミッキュVMAX/オカルトナンバー': {
        // ダメカン4個を、相手のポケモンに好きなようにのせる。この番、手札から「アセロラの予感」を使っていたなら、13個になる
        after: ctx => {
            const { game, player, opponent } = ctx;
            const total = game.turnState.supporterNames.includes('アセロラの予感') ? 13 : 4;
            const steps = Array.from({ length: total }, () => () => {
                const targets = game.inPlay(opponent).filter(pk => canAffect(ctx, pk, 'counters'));
                if (targets.length === 0) return;
                game.promptPokemon({ player, pokemon: targets, min: 1, max: 1, title: 'ダメカンを1個のせるポケモンを選ぶ', purpose: 'snipe-target', callback: ([target]) => game.putDamage(target, 10) });
            });
            game.runNext(...steps);
        },
        expected: () => 0
    },
    'ヨクバリスVMAX/まるもうけ': {
        // このワザのダメージで、相手のたねポケモンがきぜつしたなら、サイドを2枚多くとる
        after: ctx => {
            const { game, defender } = ctx;
            if (defender && game.topCard(defender).stage === 0 && defender.damage >= game.maxHp(defender)) defender.bonusPrizes = (defender.bonusPrizes ?? 0) + 2;
        }
    },
    'ルガルガンVMAX/ハンティングクロー': {
        // 相手の場の残りHPが「60」以下のポケモンを1匹選び、きぜつさせる
        after: ctx => {
            const { game, player, opponent } = ctx;
            const targets = game.inPlay(opponent).filter(pk => remainingHp(game, pk) <= 60 && canAffect(ctx, pk));
            if (targets.length === 0) return;
            game.promptPokemon({
                player,
                pokemon: targets,
                min: 1,
                max: 1,
                title: 'きぜつさせるポケモンを選ぶ',
                purpose: 'snipe-target',
                amount: 60,
                callback: ([target]) => game.putDamage(target, remainingHp(game, target))
            });
        }
    },
    'ヒスイ バクフーンVSTAR/カゲロウスター': {
        // 相手のバトルポケモンにのっているダメカンが4個なら、そのポケモンをきぜつさせる
        after: ctx => {
            const { game, defender } = ctx;
            if (!canAffect(ctx, defender) || defender.damage !== 40) return;
            game.putDamage(defender, remainingHp(game, defender));
        }
    },
    'ゼラオラVSTAR/いかずちスター': {
        // 相手のポケモンを4回選び（1匹を2回以上選べる）、選んだポケモン全員に、弱点・抵抗力を計算せず、選んだ回数×60ダメージ
        after: ctx => {
            const { game, player, opponent } = ctx;
            const counts = new Map();
            const step = () => {
                const targets = game.inPlay(opponent);
                if (targets.length === 0) return;
                game.promptPokemon({
                    player,
                    pokemon: targets,
                    min: 1,
                    max: 1,
                    title: '60ダメージを与えるポケモンを選ぶ（同じポケモンを何回選んでもよい）',
                    purpose: 'snipe-target',
                    amount: 60,
                    callback: ([target]) => counts.set(target, (counts.get(target) ?? 0) + 1)
                });
            };
            game.runNext(...Array.from({ length: 4 }, () => step), () => {
                ctx.ignoreWeakness = true;
                ctx.ignoreResistance = true;
                counts.forEach((count, pokemon) => game.dealAttackDamage(ctx, pokemon, count * 60));
            });
        }
    },
    'ヒスイ バクフーンV/せんりつのほのお': {
        // 相手の手札からオモテを見ないで1枚選び、そのカードのオモテを見てから、相手の山札にもどして切る
        after: ctx => {
            const { game, player, opponent } = ctx;
            if (opponent.hand.length === 0) return;
            const inst = opponent.hand[Math.floor(game.random() * opponent.hand.length)];
            game.log(`${player.name}は${opponent.name}の手札から1枚を選んだ`);
            game.log(`${game.cardName(inst)}を見た`, { to: player.id });
            game.removeCard(opponent.hand, inst);
            opponent.deck.push(inst);
            game.shuffleDeck(opponent);
            game.log(`${opponent.name}は手札1枚を山札にもどして切った`);
        }
    },

    // ===== エネルギーを動かす =====
    'レジドラゴV/てんのさけび': {
        // 自分の山札を上から3枚トラッシュし、その中にあるエネルギーをすべて、このポケモンにつける
        after: ctx => {
            const { game, player, attacker } = ctx;
            const top = player.deck.splice(0, 3);
            if (top.length === 0) return;
            game.log(`${player.name}は山札を上から${top.length}枚トラッシュした`);
            top.forEach(inst => {
                if (game.cardOf(inst).kind === 'energy') game.attachFromOutside(attacker, inst);
                else player.discard.push(inst);
            });
        }
    },
    'ジャローダVSTAR/ロイヤルミキサー': { after: rearrangeEnergies },
    'サダイジャVMAX/キョダイサイクロン': { after: rearrangeEnergies },
    'ニンフィアVMAX/プレシャスタッチ': {
        // 自分の手札からエネルギーを1枚選び、自分のベンチポケモンにつける。その後、そのポケモンのHPを「120」回復する
        after: ctx => {
            const { game, player } = ctx;
            const energies = player.hand.filter(inst => game.cardOf(inst).kind === 'energy');
            if (energies.length === 0 || player.bench.length === 0) return;
            game.promptCards({
                player,
                cards: energies,
                min: 1,
                max: 1,
                title: 'ベンチポケモンにつける手札のエネルギーを選ぶ',
                purpose: 'attach-energy-card',
                callback: ([inst]) => game.promptPokemon({
                    player,
                    pokemon: player.bench,
                    min: 1,
                    max: 1,
                    title: `${game.cardName(inst)}をつけるベンチポケモンを選ぶ`,
                    purpose: 'attach-energy-target',
                    energy: inst,
                    callback: ([target]) => {
                        game.removeCard(player.hand, inst);
                        game.attachFromOutside(target, inst);
                        game.heal(target, 120);
                    }
                })
            });
        }
    },

    // ===== 相手の道具・手札・特殊エネルギーを止める =====
    'ヒスイ ダイケンキV/つづらおとし': {
        // 相手の場のポケモンについている「ポケモンのどうぐ」を2枚まで選び、トラッシュする
        after: ctx => {
            const { game, player, opponent } = ctx;
            const entries = game.inPlay(opponent).flatMap(pokemon => [pokemon.tool, pokemon.tool2].filter(Boolean).map(inst => ({ pokemon, inst })))
                .filter(entry => canAffect(ctx, entry.pokemon, 'tool'));
            const n = Math.min(2, entries.length);
            if (n === 0) return;
            game.promptCards({
                player,
                cards: entries.map(entry => entry.inst),
                min: n,
                max: n,
                title: `トラッシュする相手のどうぐを${n}枚選ぶ`,
                purpose: 'discard-opponent-tool',
                callback: selected => selected.forEach(inst => {
                    const entry = entries.find(item => item.inst === inst);
                    if (entry) game.discardTool(entry.pokemon, inst);
                })
            });
        }
    },
    'エルフーンVSTAR/トリックウインド': {
        // 次の相手の番、相手は手札から、「ポケモンのどうぐ」「特殊エネルギー」を出してつけられない
        after: ctx => {
            const { game, opponent } = ctx;
            game.addPlayerEffect(opponent, 'toolEnergyLock', game.turn + 1, {
                hooks: {
                    blockTrainer: (g, source, player, card) => (player === source.player && card.kind === 'trainer' && card.trainerType === 'tool'
                        ? '次の番は、手札からポケモンのどうぐを出せません' : undefined),
                    blockAttachEnergy: (g, source, player, pokemon, card) => (player === source.player && !card.basic
                        ? '次の番は、手札から特殊エネルギーをつけられません' : undefined)
                }
            });
            game.log(`次の番、${opponent.name}はポケモンのどうぐと特殊エネルギーを手札から出してつけられない`);
        }
    },

    // ===== 山札から出す =====
    'オムスターV/げんしのみちびき': {
        // 自分の山札から、名前に「化石」とつくグッズから進化するポケモンを2枚まで選び、ベンチに出す
        after: ctx => ctx.game.benchFromDeck(ctx.player, card => card.kind === 'pokemon' && /化石/.test(card.evolvesFrom ?? ''), 2, 'bench-pokemon')
    }
};
