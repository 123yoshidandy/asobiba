/**
 * プレイヤーごとに見える状態（ビュー）
 * サーバーとブラウザのどちらでも使う。ビューはJSONにできる値だけで作り、カードはIDで表す
 * 他のプレイヤーの手札や山札の中身など、見えてはいけない情報は入れない
 */

import Card from './card.js';
import { ALL_CARDS } from './card-data.js';

const cardIds = (cards) => cards.map(card => card.id);

// 選択待ちのビュー。答えるプレイヤー（支配のターン中は支配したプレイヤー）にだけ中身を見せ、他のプレイヤーには誰が選択中かだけを伝える
function createPromptView(game, prompt, viewerId) {
    if (!prompt) return null;
    
    const controller = game.getController(prompt.player);
    const base = { id: prompt.id, playerId: prompt.player.id, playerName: controller.name };
    if (controller.id !== viewerId) {
        return { ...base, waiting: true };
    }
    
    return {
        ...base,
        type: prompt.type,
        purpose: prompt.purpose,
        title: prompt.title,
        message: prompt.message,
        // select
        cards: prompt.cards ? cardIds(prompt.cards) : null,
        // choose
        options: prompt.options ?? null,
        fromHand: prompt.cards === prompt.player.hand,
        min: prompt.min,
        max: prompt.max,
        confirmLabel: prompt.confirmLabel,
        // confirm
        card: prompt.card ? prompt.card.id : null,
        yesLabel: prompt.yesLabel,
        noLabel: prompt.noLabel
    };
}

// viewerId のプレイヤーから見たゲームの状態（logsFrom 番目以降のログだけを入れる）
// リアルタイムモードでは、見ている人の番の状態（コンテキスト）で作る
// 結果の順位。勝利点の多い順、同点は手番の少ない順（どちらも同じなら同じ順位）
// result の1件は { playerId, name, points, turns }。前の版のサーバーの結果には turns がない（同点は同じ順位）
export const resultRank = (result, mine) => 1 + result.filter(other => other.points > mine.points
    || (other.points === mine.points && other.turns < mine.turns)).length;

export function createGameView(game, viewerId, options = {}) {
    if (!game.isRealtime?.() || !game.contexts) return buildGameView(game, viewerId, options);
    return game.withContext(game.viewContextFor(viewerId), () => {
        const view = buildGameView(game, viewerId, options);
        // 選択は、見ている人が答えるものを1つ出す（他のプレイヤーの番から来た選択が先）
        const found = game.promptsFor(viewerId);
        if (found) {
            view.prompt = game.withContext(found.ctx, () => createPromptView(game, found.prompt, viewerId));
            if (found.ctx.owner.id !== viewerId) view.prompt.fromPlayerName = found.ctx.owner.name;
        }
        const own = game.activeContext;
        view.realtime = {
            round: game.roundNumber,
            extraRound: Boolean(game.extraRound),
            // 自分の番を終えて、他のプレイヤーを待っているか
            waiting: own.done && view.phase !== 'end',
            // 各プレイヤーの状況：playing（番を進めている）・done（番を終えた）・idle（この番はターンを行わない）
            status: Object.fromEntries(game.contexts.map(ctx => [ctx.owner.id, !ctx.taking ? 'idle' : (ctx.done ? 'done' : 'playing')]))
        };
        return view;
    });
}

// 勝利点と呪いのカードの枚数（カードID → 枚数）、勝利点トークン、デッキの枚数
function breakdownOf(player) {
    const all = player.getAllCards();
    const victory = {};
    all.filter(card => card.types.includes('victory') || card.types.includes('curse'))
        .forEach(card => { victory[card.id] = (victory[card.id] ?? 0) + 1; });
    return { victory, vpTokens: player.vpTokens, deckSize: all.length };
}

function buildGameView(game, viewerId, { logsFrom = 0 } = {}) {
    return {
        viewerId,
        phase: game.phase,
        currentPlayerId: game.getCurrentPlayer().id,
        // 手番のプレイヤーを操作するプレイヤー（支配のターン中は支配したプレイヤー）
        controllerId: game.getController(game.getCurrentPlayer()).id,
        isExtraTurn: game.isExtraTurn,
        supply: { ...game.supply },
        // 今のコスト（橋・街道などで変わる）
        costs: Object.fromEntries(Object.keys(game.supply).map(cardId => [cardId, game.getCost(cardId)])),
        potionCosts: Object.fromEntries(Object.keys(game.supply).map(cardId => [cardId, game.getPotionCost(cardId)])),
        // 中身の混ざった山（騎士・廃墟）の一番上のカード（空なら null）
        pileTops: Object.fromEntries(Object.keys(game.pileCards).map(pileId => [pileId, game.getPileTop(pileId)])),
        // イベントなど（カードではない横長の札）と、そのコスト
        // 予言は残りの☀の数も入れる（0 なら実現している）
        landscapes: game.landscapes.map(id => ({
            id, cost: game.getLandscapeCost(id), vp: game.landscapeVp[id] ?? null,
            sun: game.prophecy?.id === id ? game.prophecy.sun : null
        })),
        // 旭日：悟りが実現していれば、財宝はアクションでもある
        enlightenment: Boolean(game.isProphecyActive?.('enlightenment')),
        // 略奪：特性を置いた山（特性のID → 山のID）
        traits: { ...(game.traits ?? {}) },
        // 帝国：コストの負債、山に置いた勝利点トークンと負債、オベリスクの山
        debtCosts: Object.fromEntries(Object.keys(game.supply).map(cardId => [cardId, game.getDebtCost(cardId)])),
        pileVp: { ...game.pileVp },
        pileDebt: { ...game.pileDebt },
        // 同盟：山に置いた恩恵トークン（発明家の一族）
        inventorTokens: { ...game.inventorTokens },
        obelisk: game.landscapeState.obelisk ?? null,
        // 夜想曲：ドルイドの祝福、森で迷うを持つプレイヤー、祝福・呪詛の山の残り
        druidBoons: [...(game.druidBoons ?? [])],
        lostInTheWoods: game.lostInTheWoods?.id ?? null,
        boonCount: game.boonDeck?.length ?? 0,
        // ルネサンス：アーティファクトの持ち主（誰も持っていなければ null）
        artifacts: Object.fromEntries(Object.entries(game.artifacts).map(([id, owner]) => [id, owner?.id ?? null])),
        hexCount: game.hexDeck?.length ?? 0,
        missionTurn: game.missionTurn,
        bane: game.bane,
        ferrymanPile: game.ferrymanPile,
        nonSupply: { ...game.nonSupply },
        trashCount: game.trash.length,
        players: game.players.map(player => {
            // 支配のターン中は、支配したプレイヤーにも手番のプレイヤーの手札が見える
            const isViewer = player.id === viewerId || game.getController(player).id === viewerId;
            const topDiscard = player.discard[player.discard.length - 1];
            return {
                id: player.id,
                name: player.name,
                isCPU: player.isCPU,
                victoryPoints: game.calculateScore(player),
                debt: player.debt,
                actions: player.actions,
                // 盛大な取引（旭日の予言）：購入フェーズには、残りのアクションも購入として使える
                buys: player.buys + (game.phase === 'buy' && game.isProphecyActive?.('flourishing_trade') ? player.actions : 0),
                coins: player.coins,
                potions: player.potions,
                coffers: player.coffers,
                vpTokens: player.vpTokens,
                favors: player.favors,
                handCount: player.hand.length,
                deckCount: player.deck.length,
                discardCount: player.discard.length,
                discardTop: topDiscard ? topDiscard.id : null,
                playArea: cardIds(player.playArea),
                // 直近の自分の番に獲得したカード（手番の人は、今の番の分）。獲得は公開の情報
                recentGains: [...(player === game.getCurrentPlayer() ? player.gainedThisTurn : player.gainedLastTurn)],
                islandMat: cardIds(player.mats.island), // 島マットは表向きなので誰でも見られる
                tavern: cardIds(player.mats.tavern),    // 酒場マットも表向き
                exile: cardIds(player.mats.exile),      // 追放マットも表向き（移動動物園）
                // トークン（冒険）
                pileTokens: { ...player.pileTokens },
                minusCardToken: player.minusCardToken,
                minusCoinToken: player.minusCoinToken,
                journeyFaceUp: player.journeyFaceUp,
                inheritance: player.inheritance,
                states: { ...player.states },
                // ルネサンス：村人、キューブを置いたプロジェクト、陰謀の企てのトークン
                villagers: player.villagers,
                projects: [...player.projects],
                sinisterPlotTokens: player.sinisterPlotTokens,
                nativeVillageCount: player.mats.nativeVillage.length,
                setAsideCount: player.setAside.length,
                // 手札と原住民の村マットの中身は本人だけ
                hand: isViewer ? cardIds(player.hand) : null,
                // 旭日：山札にある影のカード（山札からもプレイできる。名前ごとに1枚）。本人だけ
                shadows: isViewer ? [...new Set(player.deck.filter(card => card.types.includes('shadow')).map(card => card.id))] : null,
                nativeVillage: isViewer ? cardIds(player.mats.nativeVillage) : null
            };
        }),
        prompt: createPromptView(game, game.pendingPrompt, viewerId),
        logsFrom,
        logCount: game.logs.length, // ログの総数（logs の最後の通し番号。共通部品が logs をためても、通し番号がわかる）
        logs: game.logs.slice(logsFrom).map(entry => entry.message),
        // 終局では、勝利点になるカードの内訳も添える
        result: game.result ? game.result.map(entry => ({ ...entry, ...breakdownOf(game.players.find(p => p.id === entry.playerId)) })) : null
    };
}

// ブラウザで描画しやすいよう、ビューのカードIDを Card に戻す
export function hydrateGameView(view) {
    // 悟り（旭日の予言）：財宝をアクションとしても扱う
    Card.treasuresAreActions = Boolean(view.enlightenment);
    const toCard = (id) => (id ? new Card(ALL_CARDS[id.toUpperCase()]) : null);
    const toCards = (ids) => (ids ? ids.map(toCard) : null);
    
    const players = view.players.map(player => ({
        ...player,
        discardTop: toCard(player.discardTop),
        playArea: toCards(player.playArea),
        islandMat: toCards(player.islandMat),
        tavern: toCards(player.tavern ?? []),
        exile: toCards(player.exile ?? []),
        hand: toCards(player.hand),
        shadows: toCards(player.shadows) ?? [],
        nativeVillage: toCards(player.nativeVillage)
    }));
    const prompt = view.prompt && !view.prompt.waiting
        ? { ...view.prompt, cards: toCards(view.prompt.cards), card: toCard(view.prompt.card) }
        : view.prompt;
    
    const current = players.find(player => player.id === view.currentPlayerId);
    // 支配のターン中に支配しているなら、手番のプレイヤーを自分として表示する（手札を見てプレイできるように）
    const controlsCurrent = view.controllerId === view.viewerId;
    const me = controlsCurrent ? current : (players.find(player => player.id === view.viewerId) ?? null);
    return {
        ...view,
        players,
        prompt,
        me,
        current,
        // 自分が操作する手番で、まだゲームが続いているか
        // リアルタイムモードで自分の番を終えたら、他のプレイヤーを待つ間は操作しない
        isMyTurn: Boolean(me) && controlsCurrent && view.phase !== 'end' && view.phase !== 'waiting' && !view.realtime?.waiting
    };
}
