/**
 * エクストラ（E〜G）のトレーナーズの、共通の道具（efg-items.js・efg-tools.js・efg-supporters.js・efg-stadiums.js が使う）
 *
 * CPU の答え：選択に cpuAnswer を書かないと、CPU は最小の答え（0枚選ぶ・選ばない）を返すので、
 * 「好きなだけ選ぶ」ものには、ここの cpuAll（選べるだけ選ぶ）などを渡す
 */

export const isPokemon = card => card.kind === 'pokemon';
export const isBasicPokemon = card => card.kind === 'pokemon' && card.stage === 0;
export const isEvolutionPokemon = card => card.kind === 'pokemon' && card.stage > 0;
export const isEnergyCard = card => card.kind === 'energy';
export const isBasicEnergy = (card, type) => card.kind === 'energy' && card.basic && (!type || card.energyType === type);
export const isSpecialEnergy = card => card.kind === 'energy' && !card.basic;
export const isTrainerCard = card => card.kind === 'trainer';
export const hasRule = card => Boolean(card.rule);
export const isPokemonEx = card => card.rule === 'ex' || card.rule === 'mega';
// 「ポケモンV」：V・VMAX・VSTAR（card-data.js の V_RULES と同じ。card-data.js を import すると循環するので、ここに持つ）
export const V_RULES = ['v', 'vmax', 'vstar', 'vunion'];
export const isPokemonV = card => V_RULES.includes(card.rule);

export const handSize = player => player.hand.length - 1; // canPlay・cpuWants のとき、このカードをのぞいた手札の枚数
export const canDraw = (game, player) => player.deck.length > 0;
export const remainingHp = (game, pokemon) => game.maxHp(pokemon) - pokemon.damage;
export const cardsIn = (game, list, filter) => list.filter(inst => filter(game.cardOf(inst)));
export const hasIn = (game, list, filter) => list.some(inst => filter(game.cardOf(inst)));
export const deckHas = (game, player, filter) => hasIn(game, player.deck, filter);
export const handHas = (game, player, filter) => hasIn(game, player.hand, filter);
export const names = (game, insts) => insts.map(inst => game.cardName(inst)).join('と');
export const allIndices = count => Array.from({ length: count }, (_, index) => index);
export const isBehindInPrizes = (game, player) => player.prizes.length > game.opponentOf(player).prizes.length;
export const isSecondPlayersFirstTurn = (game, player) => player.id !== game.firstPlayer && player.turnsTaken === 1;
// 前の相手の番に、自分のポケモンがきぜつしていたか（理由は問わない）
export const knockedOutLastTurn = (game, player) => player.knockedOutOnOpponentTurn === game.turn - 1;

export function isActive(game, pokemon) {
    const owner = game.ownerOf(pokemon);
    return Boolean(owner) && owner.active === pokemon;
}

// 場で条件に合うポケモン（持ち主の全員）
export const ownPokemon = (game, player, filter) => game.inPlay(player).filter(pokemon => filter(game.topCard(pokemon), pokemon));

// 点の高い順に count 個のインデックス（答えは小さい順）
export function topIndices(items, score, count) {
    return items
        .map((item, index) => ({ index, score: score(item) }))
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .slice(0, count)
        .map(entry => entry.index)
        .sort((a, b) => a - b);
}

export const cpuAll = (game, prompt) => allIndices(prompt.max);
export const cpuNone = () => [];

// 手札を手放してよい順（CPU がトラッシュ・山札にもどす手札を選ぶとき。大きいほど手放してよい）
export function discardScore(game, player, inst) {
    const card = game.cardOf(inst);
    const same = player.hand.filter(other => other.id === inst.id).length;
    if (isBasicEnergy(card)) return 70 + same * 5;
    if (card.kind === 'pokemon') return 40 - card.stage * 10 - (card.rule ? 20 : 0);
    if (card.trainerType === 'stadium') return 90;
    return 60 + same * 5;
}
export const cpuDiscardFromHand = (game, prompt) => topIndices(prompt.cards, inst => discardScore(game, prompt.player, inst), prompt.min);

// 自分が手札から出したトレーナーズの効果を、そのポケモンに与えられるか（相手のグッズ・サポートの効果を受けないポケモンを外す）
//   canPlay・cpuWants は効果の出どころが決まる前に呼ばれるので、そのときは手札から出したものとして確かめる
export function canAffectByTrainer(game, player, pokemon, effectKind, trainerType) {
    if (game.effectSource) return game.canAffect(pokemon, effectKind);
    return game.withSource({ player, kind: 'trainer', trainerType, fromHand: true }, () => game.canAffect(pokemon, effectKind));
}

// 効果を与えられる相手のポケモン（effectKind：'energy' 'tool' 'counters' など）
export const affectableOpponents = (game, player, effectKind, trainerType) => game.inPlay(game.opponentOf(player))
    .filter(pokemon => canAffectByTrainer(game, player, pokemon, effectKind, trainerType));

// 呼び出せる相手のベンチポケモン（入れ替わる相手のバトルポケモンが効果を受けないなら、だれも呼び出せない）
export function gustTargets(game, player, trainerType) {
    const opponent = game.opponentOf(player);
    if (opponent.active && !canAffectByTrainer(game, player, opponent.active, 'switch', trainerType)) return [];
    return opponent.bench.filter(pokemon => canAffectByTrainer(game, player, pokemon, 'switch', trainerType));
}

// 相手のベンチポケモンを1匹選び、バトルポケモンと入れ替える（then：入れ替えた後）
export function gustOpponent(game, player, trainerType, then) {
    const opponent = game.opponentOf(player);
    const targets = gustTargets(game, player, trainerType);
    if (targets.length === 0) {
        then?.();
        return;
    }
    game.promptPokemon({
        player,
        pokemon: targets,
        min: 1,
        max: 1,
        title: 'バトル場に呼び出す相手のポケモンを選ぶ',
        purpose: 'boss-target',
        callback: ([target]) => {
            game.switchActive(opponent, target);
            then?.();
        }
    });
}

// 相手のバトルポケモンを、相手が選んだベンチポケモンと入れ替える（「バトル場に出すポケモンは相手が選ぶ」）
export function opponentSwitchesItself(game, player, trainerType) {
    const opponent = game.opponentOf(player);
    if (opponent.bench.length === 0 || !opponent.active) return;
    if (!canAffectByTrainer(game, player, opponent.active, 'switch', trainerType)) return;
    game.promptPokemon({
        player: opponent,
        pokemon: opponent.bench.filter(pokemon => canAffectByTrainer(game, player, pokemon, 'switch', trainerType)),
        min: 1,
        max: 1,
        title: 'バトル場に出すベンチポケモンを選ぶ',
        purpose: 'forced-switch',
        callback: ([target]) => { if (target) game.switchActive(opponent, target); }
    });
}

// 呼び出すと得なベンチポケモンがいるか（CPU の目安：バトルポケモンより残りHPが少ない）
export function cpuWantsGust(game, player, trainerType) {
    const opponent = game.opponentOf(player);
    if (!opponent.active || !player.active) return false;
    const targets = gustTargets(game, player, trainerType);
    return targets.some(pokemon => remainingHp(game, pokemon) < remainingHp(game, opponent.active));
}

export const canAttackNow = (game, player) => Boolean(player.active)
    && game.attacksOf(player.active).some((_, index) => game.checkAttack(player, index) === null);

// トラッシュから動かせるカード（動かせないカードをのぞく）
export const movableFromDiscard = (game, player, filter) => player.discard.filter(inst => !game.isDiscardLocked(inst) && filter(game.cardOf(inst)));

// 手札が count 枚になるように引く
export function drawUntil(game, player, count) {
    const need = count - player.hand.length;
    if (need > 0) game.draw(player, need);
}

// 山札から条件に合うカードを max 枚まで選び、相手に見せて手札に加える（最後に山札を切る）
export function searchToHand(game, player, filter, max, title, purpose = 'search-card') {
    game.searchDeck({
        player,
        filter,
        max,
        title,
        purpose,
        onSelected: found => game.addToHand(player, found, { reveal: true })
    });
}

/**
 * 候補を条件ごとに順に選ばせ、最後に onDone(選んだカード) を呼ぶ（それぞれ0枚から選べる。min があれば、その枚数は必ず。atLeastOne なら、全部で1枚は必ず）
 *   groups：[{ filter(card), max, title }]
 *   選んだカードは置き場に残したまま渡す（onDone で動かす）
 */
export function pickGroups(game, player, { from, groups, purpose, onDone, cpuAnswer, atLeastOne = false }) {
    const chosen = [];
    const step = index => {
        if (index >= groups.length) {
            onDone(chosen);
            return;
        }
        const group = groups[index];
        const candidates = from.filter(inst => !chosen.includes(inst) && group.filter(game.cardOf(inst)));
        const max = Math.min(group.max, candidates.length);
        if (max <= 0) {
            step(index + 1);
            return;
        }
        game.promptCards({
            player,
            cards: candidates,
            // まだ1枚も選んでいなくて、あとの条件に候補がなければ、ここで必ず選ぶ
            min: Math.max(Math.min(group.min ?? 0, max), atLeastOne && chosen.length === 0
                && !groups.slice(index + 1).some(next => from.some(inst => next.filter(game.cardOf(inst)))) ? 1 : 0),
            max,
            title: group.title,
            purpose,
            cpuAnswer: cpuAnswer ?? cpuAll,
            callback: selected => {
                chosen.push(...selected);
                step(index + 1);
            }
        });
    };
    step(0);
}

// 山札から、条件ごとに選んで手札に加え、山札を切る
export function searchGroupsToHand(game, player, groups, purpose = 'search-card') {
    pickGroups(game, player, {
        from: player.deck,
        groups,
        purpose,
        onDone: chosen => {
            chosen.forEach(inst => game.removeCard(player.deck, inst));
            if (chosen.length === 0) game.log(`${player.name}は山札を見たが、カードを選ばなかった`);
            game.addToHand(player, chosen, { reveal: true });
            game.shuffleDeck(player);
        }
    });
}

// トラッシュのカードを、条件ごとに選んで手札に加える
export function discardGroupsToHand(game, player, groups) {
    pickGroups(game, player, {
        from: movableFromDiscard(game, player, () => true),
        groups,
        purpose: 'discard-to-hand',
        atLeastOne: game.followsCardReading,
        onDone: chosen => {
            const moved = chosen.filter(inst => game.moveCard(player.discard, player.hand, inst));
            if (moved.length) game.log(`${player.name}は${names(game, moved)}を手札に加えた`);
        }
    });
}

// トラッシュのカードを、条件ごとに選んで山札にもどして切る
export function discardGroupsToDeck(game, player, groups) {
    pickGroups(game, player, {
        from: movableFromDiscard(game, player, () => true),
        groups,
        purpose: 'discard-to-deck',
        atLeastOne: game.followsCardReading,
        onDone: chosen => {
            const moved = chosen.filter(inst => game.moveCard(player.discard, player.deck, inst));
            if (moved.length) game.log(`${player.name}はトラッシュの${names(game, moved)}を山札にもどした`);
            game.shuffleDeck(player);
        }
    });
}

// トラッシュから条件に合うカードを max 枚まで選び、手札に加える
export function discardToHand(game, player, filter, max, title, min = 0) {
    discardGroupsToHand(game, player, [{ filter, max, min, title }]);
}

/**
 * 山札の上から count 枚を見て、条件に合うカードを max 枚まで手札に加える。残りは rest（'shuffle'：山札にもどして切る / 'discard'：トラッシュ）
 *   選んだカードは、相手に見せる（reveal）
 */
export function lookTopToHand(game, player, { count, filter = () => true, max, title, rest = 'shuffle', reveal = true, min = 0 }) {
    const top = player.deck.slice(0, count);
    const candidates = top.filter(inst => filter(game.cardOf(inst)));
    const finish = selected => {
        selected.forEach(inst => game.removeCard(player.deck, inst));
        game.addToHand(player, selected, { reveal });
        if (rest === 'discard') {
            const others = top.filter(inst => !selected.includes(inst));
            others.forEach(inst => game.moveCard(player.deck, player.discard, inst));
            if (others.length) game.log(`${player.name}は残りの${names(game, others)}をトラッシュした`);
        } else {
            game.shuffleDeck(player);
        }
    };
    game.log(`${player.name}は山札を上から${top.length}枚見た`);
    game.log(`見たカード：${top.map(inst => game.cardName(inst)).join('・') || 'なし'}`, { to: player.id });
    if (candidates.length === 0) {
        finish([]);
        return;
    }
    game.promptCards({
        player,
        cards: candidates,
        min: Math.min(min, candidates.length),
        max: Math.min(max, candidates.length),
        title,
        purpose: 'search-card',
        cpuAnswer: cpuAll,
        callback: finish
    });
}

// 手札を count 枚トラッシュしてから then（「〜しなければ使えない」のトラッシュ）。filter で、トラッシュできるカードを絞る
export function discardFromHand(game, player, count, then, { filter = () => true, title } = {}) {
    const cards = player.hand.filter(inst => filter(game.cardOf(inst)));
    const n = Math.min(count, cards.length);
    if (n === 0) {
        then();
        return;
    }
    game.promptCards({
        player,
        cards,
        min: n,
        max: n,
        title: title ?? `トラッシュする手札を${n}枚選ぶ`,
        purpose: 'supporter-discard-hand',
        cpuAnswer: cpuDiscardFromHand,
        callback: discarded => {
            discarded.forEach(inst => game.moveCard(player.hand, player.discard, inst));
            game.log(`${player.name}は${names(game, discarded)}をトラッシュした`);
            then(discarded);
        }
    });
}

// 自分のポケモンのうち、HP を回復できるもの
export const damagedPokemon = (game, player) => game.inPlay(player).filter(pokemon => pokemon.damage > 0);

// 自分のポケモン全員のHPを、それぞれ amount 回復する
export function healAll(game, player, amount) {
    damagedPokemon(game, player).forEach(pokemon => game.heal(pokemon, amount));
}

// ポケモンを1匹選ぶ（候補が1匹なら選ばせない）
export function pickPokemon(game, player, pokemon, { title, purpose, cpuAnswer, then, extra = {} }) {
    if (pokemon.length === 0) return;
    if (pokemon.length === 1) {
        then(pokemon[0]);
        return;
    }
    game.promptPokemon({ ...extra, player, pokemon, min: 1, max: 1, title, purpose, cpuAnswer, callback: ([target]) => then(target) });
}

// 基本エネルギーを、条件に合う自分のポケモンにつける先の候補を選ばせる（energy：つけるカード）
export function attachFromOutsideTo(game, player, inst, targets, title, then = () => {}) {
    pickPokemon(game, player, targets, {
        title,
        purpose: 'attach-energy-target',
        extra: { energy: inst }, // CPU がつけ先を選ぶため
        then: target => {
            game.attachFromOutside(target, inst);
            then(target);
        }
    });
}
