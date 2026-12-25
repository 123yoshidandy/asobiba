/**
 * プレイヤーごとに見える状態（ビュー）
 * サーバーとブラウザのどちらでも使う。JSONにできる値だけで作る
 * 他人の手札と発展カードは枚数だけ、発展カードの山は枚数だけを伝える（勝利点カードも本人にしか見えない）
 */

import { countCards, RESOURCE_NAMES } from './game.js';
import { geometryOf, islandOfVertex } from './board.js';
import { suggest, buildGoal } from './cpu-player.js';

const VIEW_LOGS = 60; // ビューに入れる最近のログの数
const VIEW_EVENTS = 20; // ビューに入れる最近のイベントの数（演出に使う）

// viewerId から見てよい形のイベント（ログの secret と同じ考え方で、中身を伏せる）
// 奪ったカードは奪った人と奪われた人だけ、捨てたカードは本人だけ（ほかの人には枚数だけ）、買った発展カードは本人だけが見える
export function publicEvent(event, viewerId) {
    const copy = JSON.parse(JSON.stringify(event));
    if (event.type === 'steal' && viewerId !== event.from && viewerId !== event.to) copy.resource = null;
    if (event.type === 'discard') {
        copy.count = countCards(event.cards);
        if (viewerId !== event.player) copy.cards = null;
    }
    if (event.type === 'buyDev' && viewerId !== event.player) copy.card = null;
    return copy;
}

function setupView(game, viewerId) {
    const seat = game.mode === 'realtime' ? viewerId : game.currentPlayerIndex;
    const has = seat !== null && seat !== undefined;
    return {
        step: has ? game.setupStepOf(seat) : null,
        lastSettlement: has ? game.setupLastOf(seat) : null,
        placing: game.actors()
    };
}

// viewerId のプレイヤーから見たゲームの状態（観戦や全員CPUのときは viewerId = null）
export function createGameView(game, viewerId) {
    const isViewer = (id) => id === viewerId;
    const view = {
        viewerId,
        mode: game.mode,
        phase: game.phase,
        currentPlayerId: game.currentPlayerIndex,
        turnNumber: game.turnNumber,
        board: game.board,
        robber: game.robber,
        buildings: game.buildings.map(b => (b ? { ...b } : null)),
        roads: [...game.roads],
        bank: { ...game.bank },
        devDeckCount: game.devDeck.length,
        // 初期配置：見ている人が次に置くもの（リアルタイムモードでは席ごと。通常は手番の人）と、まだ置いている人
        setup: game.phase === 'setup' ? setupView(game, viewerId) : null,
        rolled: game.rolled,
        dice: game.dice ? [...game.dice] : null,
        devPlayed: game.devPlayed,
        pending: game.pending ? JSON.parse(JSON.stringify(game.pending)) : null,
        // リアルタイムモード：全員の出た目と、完了したか
        rolls: game.rolls.map(r => (r ? [...r] : null)),
        done: [...game.done],
        trade: game.trade ? JSON.parse(JSON.stringify(game.trade)) : null,
        longestRoad: game.longestRoad,
        largestArmy: game.largestArmy,
        winPoints: game.winPoints,
        ...(game.sea ? { ships: [...game.ships] } : {}),
        players: game.players.map(player => {
            const mine = isViewer(player.id) || game.phase === 'end';
            return {
                id: player.id,
                name: player.name,
                isCPU: player.isCPU,
                proxy: player.proxy,
                cardCount: countCards(player.hand),
                hand: mine ? { ...player.hand } : null,
                devCardCount: player.devCards.length,
                devCards: mine ? player.devCards.map(c => ({ ...c })) : null,
                knights: player.knights,
                pieces: { ...player.pieces },
                roadLength: game.roadLengths[player.id],
                points: game.points(player.id, { hidden: mine }),
                publicPoints: game.points(player.id, { hidden: false })
            };
        }),
        // 最後のイベントの番号（演出は、前のビューより新しいイベントだけを見せる）
        eventId: game.eventSerial,
        events: game.events.slice(-VIEW_EVENTS).map(event => publicEvent(event, viewerId)),
        logs: game.logs.slice(-VIEW_LOGS).map(entry => (entry.secret?.seats.includes(viewerId) ? entry.secret.text : entry.text)),
        result: game.result ? { ...game.result, points: [...game.result.points] } : null
    };
    if (game.isRealtimePlay()) {
        // 先に片付ける処理は、見ている人のもの。サイコロは見ている人の目
        const mine = viewerId !== null && viewerId !== undefined;
        view.pending = mine ? JSON.parse(JSON.stringify(game.pendingOf(viewerId))) : null;
        view.dice = mine && game.rolls[viewerId] ? [...game.rolls[viewerId]] : null;
    }
    if (viewerId !== null && viewerId !== undefined && game.phase !== 'end') {
        // 自分が今できること（画面のボタンと候補の表示に使う）
        view.options = {
            roadSpots: game.roadSpots(viewerId),
            ...(game.sea ? { shipSpots: game.shipSpots(viewerId) } : {}),
            settlementSpots: game.settlementSpots(viewerId),
            citySpots: game.citySpots(viewerId),
            playableDevCards: game.playableDevCards(viewerId),
            canCancelDev: game.canCancelDev(viewerId),
            tradeRatios: Object.fromEntries(Object.keys(game.bank).map(r => [r, game.tradeRatio(viewerId, r)])),
            // アシスト：おすすめの手と次の目標（操作する番でなければ null）
            suggestion: suggest(game, viewerId),
            // 作戦：次に建てたいもの（自分の番でなくても出す）
            goal: buildGoal(game, viewerId)
        };
    }
    return view;
}

// 下書きにした場所が、ほかの人に取られて置けなくなったか（開拓地は隣の角に建てられても置けない）
export function spotTaken(view, { kind, id, piece }) {
    const others = (owner) => owner !== null && owner !== undefined && owner !== view.me?.id;
    if (kind === 'edge') return others(view.roads[id]) || others(view.ships?.[id]);
    if (kind !== 'vertex') return false;
    const around = piece === 'settlement' ? [id, ...geometryOf(view.board).vertices[id].neighbors] : [id];
    return around.some(vertex => others(view.buildings[vertex]?.owner));
}

// ほかの人がしたことを、席ごとにためる（自分が次に操作するまで、盤面の印と相手の札に出す）
// news: Map(席 → { vertices, edges: Set, robber: 盗賊が動いたか, acts: Map(した人 → ['road' | 'settlement' | 'city' | 'steal' | 'monopoly']) })
export function collectNews(news, events, seats) {
    seats.forEach(seat => {
        const entry = news.get(seat) ?? { vertices: new Set(), edges: new Set(), robber: false, acts: new Map() };
        const act = (player, what) => entry.acts.set(player, [...(entry.acts.get(player) ?? []), what]);
        events.forEach(event => {
            if (event.type === 'build' && event.player !== seat) {
                (event.piece === 'road' || event.piece === 'ship' ? entry.edges : entry.vertices).add(event.at);
                act(event.player, event.piece);
            }
            if (event.type === 'robber' && event.player !== seat) entry.robber = true;
            if (event.type === 'steal' && event.to !== seat) act(event.to, 'steal');
            if (event.type === 'monopoly' && event.player !== seat) act(event.player, 'monopoly');
        });
        news.set(seat, entry);
    });
    return news;
}

// seat の人が取られた資源を知らせる文（盗まれた資源の種類は、本人のビューのイベントにだけ入っている）
export function lossMessages(events, seat, nameOf) {
    return events.flatMap(event => {
        if (event.type === 'steal' && event.from === seat && event.resource) {
            return [`${nameOf(event.to)}に${RESOURCE_NAMES[event.resource]}を1枚奪われました`];
        }
        const taken = event.type === 'monopoly' && event.taken.find(t => t.player === seat);
        return taken ? [`${nameOf(event.player)}の独占で${RESOURCE_NAMES[event.resource]}を${taken.count}枚取られました`] : [];
    });
}

// 終局の点の内訳（それぞれの点。合計は result.points と同じになる）
export function pointBreakdown(view, seat) {
    const count = (type) => view.buildings.filter(b => b?.owner === seat && b.type === type).length;
    // 航海：建物のある小さな島ごとの点
    const islands = view.board.sea
        ? new Set(view.buildings.map((b, v) => (b?.owner === seat ? islandOfVertex(view.board, v) : 0)).filter(Boolean)).size
        : null;
    return {
        ...(islands === null ? {} : { island: islands * 2 }),
        settlement: count('settlement'),
        city: count('city') * 2,
        longestRoad: view.longestRoad === seat ? 2 : 0,
        largestArmy: view.largestArmy === seat ? 2 : 0,
        victoryPoint: (view.players[seat].devCards ?? []).filter(c => c.type === 'victoryPoint').length
    };
}

// 画面で使いやすいよう、自分・手番の人・自分の番かどうか・自分が操作すべきことを足す
export function hydrateGameView(view) {
    const me = view.players.find(player => player.id === view.viewerId) ?? null;
    const current = view.players.find(player => player.id === view.currentPlayerId);
    const playing = view.phase !== 'end';
    const discardCount = me && view.pending?.type === 'discard' ? (view.pending.remaining[me.id] ?? 0) : 0;
    const tradeWaiting = Boolean(me && view.trade && view.trade.from !== me.id && !view.trade.responses[me.id]);
    // リアルタイムモードの初期配置のあとは、いつでも自分の番（完了したあとも、次の巡を待つ間は動ける）
    const realtime = view.mode === 'realtime' && view.phase === 'play';
    // リアルタイムモードの初期配置は、置き終わるまで自分の番
    const realtimeSetup = view.mode === 'realtime' && view.phase === 'setup';
    let isMyTurn = Boolean(me) && me === current && playing;
    if (realtime) isMyTurn = Boolean(me);
    if (realtimeSetup) isMyTurn = Boolean(me && view.setup?.step);
    return {
        ...view,
        me,
        current,
        realtime,
        realtimeSetup,
        isMyTurn,
        discardCount,
        tradeWaiting
    };
}
