/**
 * 画面（タイトル・プレイ中・結果）と入力
 * 画面はビューだけを見て描く。操作はコントローラーの send() に送る
 */

import { say, follow, followLog, resetAnnounce } from './announce.js';
import LocalGameController from './game-controller.js';
import { portraitSizes } from './layout.js';
import { canPlaceInLine, placeBlockReason, isLastRound, previewTake, wallColor, FLOOR_PENALTIES, FIRST, BONUS, COLOR_NAMES, MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import { measureBefore, playMove } from './motion.js';
import * as storage from './storage.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import * as Motion from './motion/motion.js';
import { renderHelpPictures } from './help-pictures.js';
import { notifyBrokenSave } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const HUMAN_NAME = () => currentUser() || 'あなた';
const TOAST_MS = 3200;
const POINTS_MS = 3000; // 壁のマスの上の得点を出しておく間
const POINTS_STEP_MS = 150; // 上の段から順に出す間隔
const RESULT_DELAY_MS = 1400;
const LAST_ROUND_RESULT_DELAY_MS = 3000; // 最後のラウンドは、得点を読んでから結果を出す

const $ = selector => document.querySelector(selector);

function loadSettings() {
    const saved = storage.load('settings', {});
    return { ...saved, count: saved.count ?? 2, level: normalizeLevel(saved.level) };
}

const app = {
    scene: 'title',
    controller: null,
    view: null,
    selection: null, // { source, color }
    preview: null, // 置いた形を薄く見せている段（0〜4 か 'floor'）。もう一度押すか「置く」で決まる
    settings: loadSettings(),
    marks: {}, // 席ごとの、直前の手で置いた場所（次にその人が打つまで印を付ける）
    points: null, // 壁のマスの上に得点を出しているラウンドと、出し始めた時刻
    pointsTimer: null,
    freshRound: null, // 壁に置いたばかりのタイルを光らせるラウンド
    toastTimer: null,
    cancelResult: null // 結果を出す待ちの取り消し（再戦などで古い対戦の結果が出ないようにする）
};

// 文字のエスケープ（名前は将来オンラインで外から来る）
const escapeHtml = text => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const tileSvg = (color, className = '') => `<svg class="tile ${className}" aria-hidden="true"><use href="#tile-${color === FIRST ? 'first' : color}"/></svg>`;

// ===== 画面の切り替え =====

function showScene(scene) {
    app.scene = scene;
    $('#screen-title').hidden = scene !== 'title';
    $('#game-screen').hidden = scene !== 'game';
    if (scene === 'title') renderTitle();
}

function renderTitle() {
    for (const button of document.querySelectorAll('#count-select button')) {
        button.classList.toggle('on', Number(button.dataset.value) === app.settings.count);
    }
    for (const button of document.querySelectorAll('#level-select button')) {
        button.classList.toggle('on', button.dataset.value === app.settings.level);
    }
    $('#resume-button').hidden = !LocalGameController.peekSaved();
    $('#start-button').className = $('#resume-button').hidden ? 'btn btn-primary' : 'btn btn-secondary'; // 途中の対局があるときは「続きから」が主
    $('#online-button').hidden = !online.available;
}

function startGame(setup) {
    beginGame(new LocalGameController(setup, {
        onUpdate: () => update(),
        onError: () => {
            music.play('error');
            update();
        }
    }));
}

// ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
function beginGame(controller) {
    app.cancelResult?.();
    app.cancelResult = null;
    if (app.controller !== controller) app.controller?.stop();
    app.selection = null;
    resetAnnounce();
    app.preview = null;
    app.hint = null;
    app.view = null;
    app.freshRound = null;
    app.marks = {};
    clearPoints();
    hideToast();
    $('#result-dialog').open && $('#result-dialog').close();
    app.controller = controller;
    showScene('game');
    update();
}

// ===== オンライン対戦（入口とロビーは netplay-lobby.js の画面） =====

const online = new NetplayLobby({
    title: 'アズール',
    game: 'azul',
    serverUrl: getServerUrl(),
    cpuStepDelayMs: 650,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    settings: [{ key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }],
    onStart: (controller) => beginGame(controller),
    onUpdate: () => update(),
    onError: (message) => {
        music.play('error');
        showNote('オンライン対戦', message);
        update();
    },
    onExit: () => {
        app.controller = null;
        app.cancelResult?.();
        app.cancelResult = null;
        hideToast();
        for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
        showScene('title');
    }
});
app.online = online;

function newSetup() {
    const players = [{ name: HUMAN_NAME(), isCPU: false }];
    for (let i = 1; i < app.settings.count; i++) players.push({ name: CPU_NAMES[i - 1], isCPU: true });
    return { players, level: app.settings.level };
}

function goHome() {
    app.cancelResult?.();
    app.cancelResult = null;
    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    if (app.controller?.isOnline) return online.confirmLeave();
    app.controller?.stop();
    app.controller = null;
    hideToast();
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
    showScene('title');
}

// ===== 描画 =====

function update() {
    if (!app.controller) return;
    const previous = app.view;
    const view = app.controller.getView();
    const moved = previous && view.lastMove && view.commandCount === previous.commandCount + 1;
    const before = moved ? measureBefore(view.lastMove) : null;

    // 手が進んだ・自分の番でなくなったら、選びかけと薄く見せた形を消す
    if (view.phase !== 'offer' || view.current !== view.viewer) {
        app.selection = null;
        app.preview = null;
    }
    if (previous && view.commandCount !== previous.commandCount) {
        app.selection = null;
        app.preview = null;
        app.hint = null;
    }
    if (view.lastReport && (!previous || previous.lastReport?.round !== view.lastReport.round) && previous) {
        app.freshRound = view.lastReport.round;
        showPoints(view.lastReport.round);
        showRoundToast(view);
    } else if (moved) {
        app.freshRound = null;
    }
    if (previous) markMove(previous, view, moved);
    app.view = view;
    render(view);
    followLog(view.logs);
    follow('turn', view.phase === 'offer' && view.current === view.viewer ? 'あなたの番です' : '', view.commandCount);
    if ($('#board-dialog').open) renderBoardDialog(app.boardSeat);
    if (moved) playMove(view.lastMove, before, view.viewer);
    if (previous) playSounds(previous, view, moved);
    if (view.phase === 'end' && previous && previous.phase !== 'end') {
        recordLocalResult(view);
        // 取り消しを覚えておく。再戦・ホーム移動などで古い対戦の結果が出ないようにする
        const controller = app.controller;
        const lastRound = view.lastReport && previous.lastReport?.round !== view.lastReport.round;
        app.cancelResult?.();
        app.cancelResult = Motion.afterIdle(() => {
            app.cancelResult = null;
            if (app.controller !== controller || app.view?.phase !== 'end') return;
            showResult();
        }, lastRound ? LAST_ROUND_RESULT_DELAY_MS : RESULT_DELAY_MS);
    }
}

// 直前の手で置いた場所を、その前のビューとの差で覚える。段は右から何枚目か、床は左から何枚目かの範囲
function markMove(previous, view, moved) {
    if (!moved) {
        // まとめて何手も進んだときは、どこに置いたか分からないので消す
        if (view.commandCount !== previous.commandCount) app.marks = {};
        return;
    }
    const { seat, line } = view.lastMove;
    const before = previous.players[seat];
    const after = view.players[seat];
    app.marks[seat] = view.round !== previous.round ? null : {
        round: view.round,
        line,
        lineFrom: line === 'floor' ? 0 : before.lines[line].count,
        lineTo: line === 'floor' ? 0 : after.lines[line].count,
        floorFrom: before.floor.length,
        floorTo: after.floor.length
    };
}

// 相手の盤面に付ける印（自分の盤面には付けない）
function markOf(view, seat) {
    const mark = seat === view.viewer ? null : app.marks[seat];
    const valid = mark && mark.round === view.round;
    return {
        line: (row, k) => Boolean(valid && mark.line === row && k >= mark.lineFrom && k < mark.lineTo),
        floor: i => Boolean(valid && i >= mark.floorFrom && i < mark.floorTo)
    };
}

// ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
// id はシードから作る（同じ対戦を2回数えない）
function recordLocalResult(view) {
    const controller = app.controller;
    if (!controller || controller.isOnline || !view.result) return;
    recordResult({
        game: GAME,
        id: `${GAME}-${controller.setup.seed}`,
        outcome: outcomeFromWinners(view.result.winners, view.viewer, view.players.length)
    });
}

// 効果音：1回の更新に1つだけ鳴らす。終局は勝ち・負け、ラウンドの得点は得た音か知らせ、
// 自分の手は置いた音、ほかの人の手のあとは自分の番か知らせ
function playSounds(previous, view, moved) {
    if (view.phase === 'end' && previous.phase !== 'end') {
        music.play(view.result?.winners.includes(view.viewer) ? 'win' : 'lose');
    } else if (view.lastReport && previous.lastReport?.round !== view.lastReport.round) {
        const mine = view.lastReport.players.find(entry => entry.seat === view.viewer);
        music.play(mine?.gained ? 'gain' : 'notify');
    } else if (moved) {
        if (view.lastMove.seat === view.viewer) music.play('place');
        else music.play(view.phase === 'offer' && view.current === view.viewer ? 'turn' : 'notify');
    }
}

function render(view) {
    fitLayout(view);
    const myTurn = view.phase === 'offer' && view.current === view.viewer;
    $('#round-label').innerHTML = view.phase === 'end' ? '終了'
        : `ラウンド ${view.round}${isLastRound(view.players) ? '<span class="last-round">このラウンドで終わります</span>' : ''}`;
    $('#result-button').hidden = view.phase !== 'end';
    $('#hint').hidden = Boolean(app.controller?.isOnline); // ヒントはローカル対戦だけ
    $('#play').classList.toggle('my-turn', myTurn);
    $('#play').classList.toggle('picking', myTurn && !!app.selection);
    renderOpponents(view);
    renderTable(view, myTurn);
    renderMyBoard(view, myTurn);
}

function renderOpponents(view) {
    const others = view.players.filter(player => player.seat !== view.viewer);
    $('#opponents').innerHTML = others.map(player => {
        const turn = view.phase === 'offer' && view.current === player.seat;
        const mark = markOf(view, player.seat);
        const lines = player.lines.map((line, row) => {
            const cells = [];
            for (let i = 0; i < row + 1; i++) {
                const filled = i >= row + 1 - line.count;
                cells.push(`<i class="m${filled ? ` filled c${line.color}` : ''}${mark.line(row, row - i) ? ' last' : ''}"></i>`);
            }
            return `<div class="mini-line" data-line="${row}">${cells.join('')}</div>`;
        }).join('');
        const wall = player.wall.map((row, r) => row.map((filled, c) => {
            const fresh = filled && isFresh(view, player.seat, r, c);
            return `<i class="m ${filled ? `c${wallColor(r, c)}` : `g${wallColor(r, c)}`}${fresh ? ' fresh' : ''}"></i>`;
        }).join('')).join('');
        const floor = FLOOR_PENALTIES.map((_, i) => {
            const item = player.floor[i];
            const color = item === undefined ? '' : item === FIRST ? ' filled first' : ` filled c${item}`;
            return `<i class="m${color}${mark.floor(i) ? ' last' : ''}"></i>`;
        }).join('');
        return `
            <button type="button" class="opp${turn ? ' turn' : ''}" data-seat="${player.seat}" aria-label="${escapeHtml(player.name)}の盤面">
                <span class="opp-head"><span class="pname">${escapeHtml(player.name)}</span><span class="pscore">${player.score}</span></span>
                <span class="opp-body"><span class="mini-lines">${lines}</span><span class="mini-wall">${wall}</span></span>
                <span class="mini-floor">${floor}</span>
            </button>`;
    }).join('');
}

function renderTable(view, myTurn) {
    const sel = app.selection;
    $('#factories').innerHTML = view.factories.map((tiles, index) => {
        const picked = sel && sel.source === index;
        const cells = [0, 1, 2, 3].map(i => {
            const color = tiles[i];
            if (color === undefined) return '<span class="fslot"></span>';
            const state = picked ? (color === sel.color ? ' picked' : ' dim') : '';
            return `<span class="ftile${state}" data-src="${index}" data-color="${color}">${tileSvg(color)}</span>`;
        }).join('');
        return `<div class="factory${tiles.length === 0 ? ' empty' : ''}${myTurn && tiles.length ? ' live' : ''}" data-src="${index}">${cells}</div>`;
    }).join('');

    const groups = [0, 1, 2, 3, 4].map(color => {
        const count = view.center.filter(t => t === color).length;
        if (!count) return '';
        const state = sel && sel.source === 'center' ? (sel.color === color ? ' picked' : ' dim') : '';
        return `<span class="center-group${state}" data-src="center" data-color="${color}">${tileSvg(color)}<span class="count">${count}</span></span>`;
    }).join('');
    const first = view.firstInCenter ? `<span class="center-first${sel && sel.source === 'center' ? ' picked' : ''}">${tileSvg(FIRST)}</span>` : '';
    $('#center').innerHTML = `<span class="center-label">中央</span>${first}${groups}`;
    $('#center').classList.toggle('live', myTurn && view.center.length > 0);
}

function boardHtml(view, player, { interactive = false, myTurn = false } = {}) {
    const sel = interactive && myTurn ? app.selection : null;
    const at = sel ? app.preview : null;
    const plan = at === null ? null : previewTake(view, player.seat, sel, at);
    const mark = markOf(view, player.seat);
    const lines = player.lines.map((line, row) => {
        const slots = [];
        for (let i = 0; i < 5; i++) {
            if (i < 4 - row) {
                slots.push('<span class="slot void"></span>');
                continue;
            }
            const filled = i >= 5 - line.count;
            const planned = at === row && !filled && i >= 5 - line.count - plan.placed;
            if (planned) slots.push(`<span class="slot planned">${tileSvg(sel.color)}</span>`);
            else slots.push(filled ? `<span class="slot filled${mark.line(row, 4 - i) ? ' last' : ''}">${tileSvg(line.color)}</span>` : '<span class="slot"></span>');
        }
        const ok = sel && canPlaceInLine(player, row, sel.color);
        const best = sel && app.hint && app.hint.line === row ? ' recommended' : '';
        return `<div class="line${ok ? ' droppable' : ''}${at === row ? ' previewing' : ''}${best}" data-line="${row}">${slots.join('')}</div>`;
    }).join('');
    const wall = player.wall.map((row, r) => row.map((filled, c) => {
        const color = wallColor(r, c);
        if (!filled) return `<span class="cell">${tileSvg(color, 'ghost')}</span>`;
        return `<span class="cell${isFresh(view, player.seat, r, c) ? ' fresh' : ''}">${tileSvg(color)}${pointsHtml(view, player.seat, r, c)}</span>`;
    }).join('')).join('');
    const floor = FLOOR_PENALTIES.map((penalty, i) => {
        const item = player.floor[i];
        const planned = plan?.floorItems[i - player.floor.length];
        const state = item !== undefined ? ` filled${mark.floor(i) ? ' last' : ''}` : planned !== undefined ? ' planned' : '';
        const tile = item ?? planned;
        const inner = tile === undefined ? '' : tileSvg(tile);
        return `<span class="fcell"><span class="slot${state}">${inner}</span><span class="pen">${penalty}</span></span>`;
    }).join('');
    const turn = view.phase === 'offer' && view.current === player.seat;
    return `
        <div class="board${turn ? ' turn' : ''}">
            <div class="board-head"><span class="pname">${escapeHtml(player.name)}</span><span class="pscore">${player.score}</span></div>
            <div class="board-main">
                <div class="lines">${lines}</div>
                <div class="wall">${wall}</div>
            </div>
            <div class="floor-row">
                <div class="floor${sel ? ' droppable' : ''}${at === 'floor' ? ' previewing' : ''}${sel && app.hint?.line === 'floor' ? ' recommended' : ''}" data-line="floor">${floor}</div>
                ${interactive ? decideHtml(sel, plan) : ''}
            </div>
        </div>`;
}

// 床の右の空きに「置く」を出す。場所は常に取っておき、盤面の大きさを変えない
function decideHtml(sel, plan) {
    if (!sel) return '<div class="decide"></div>';
    let note = '段を<br>選ぶ';
    if (plan) note = plan.added ? `床へ${plan.added}枚<br><b>${plan.penalty ? `−${-plan.penalty}` : '±0'}</b>` : '床へ<br>0枚';
    return `<div class="decide"><span class="decide-note">${note}</span><button type="button" class="place-btn" data-act="place"${plan ? '' : ' disabled'}>置く</button></div>`;
}

function renderMyBoard(view, myTurn) {
    const me = view.players[view.viewer];
    $('#my-board').innerHTML = boardHtml(view, me, { interactive: true, myTurn });
}

function isFresh(view, seat, row, col) {
    if (app.freshRound === null || !view.lastReport || view.lastReport.round !== app.freshRound) return false;
    const entry = view.lastReport.players.find(p => p.seat === seat);
    return !!entry?.placements.some(p => p.row === row && p.col === col);
}

// ===== 壁のマスの上の得点 =====

function showPoints(round) {
    clearPoints();
    app.points = { round, at: performance.now() };
    app.pointsTimer = setTimeout(() => {
        clearPoints();
        for (const el of document.querySelectorAll('.pts')) el.remove();
    }, POINTS_MS);
}

function clearPoints() {
    clearTimeout(app.pointsTimer);
    app.points = null;
}

function pointsHtml(view, seat, row, col) {
    if (!app.points || view.lastReport?.round !== app.points.round) return '';
    const placements = view.lastReport.players.find(p => p.seat === seat)?.placements ?? [];
    const index = placements.findIndex(p => p.row === row && p.col === col);
    if (index < 0) return '';
    // 途中で描き直しても、出る順が最初からにならないように、たった時間を引く
    const delay = Math.round(index * POINTS_STEP_MS - (performance.now() - app.points.at));
    return `<span class="pts" style="animation-delay: calc(${delay}ms * var(--motion-scale, 1))">+${placements[index].points}</span>`;
}

// ===== 大きさ =====

// 一番小さい画面（375×548）でも、スクロールなしで全部が収まるように、タイルの大きさを決める
function fitLayout(view) {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const landscape = width > height && width >= 600;
    const factoryCount = view.factories.length;
    const opponents = view.players.length - 1;
    const root = document.documentElement.style;
    document.body.classList.toggle('landscape', landscape);
    const TOP = 44;
    if (!landscape) {
        const { t, f, cols } = portraitSizes(width, height, factoryCount, opponents);
        root.setProperty('--t', `${t}px`);
        root.setProperty('--f', `${f}px`);
        root.setProperty('--cols', String(cols));
        root.setProperty('--m', `${opponents >= 3 ? 9 : 10}px`);
    } else {
        const m = height < 420 ? 9 : height < 640 ? 11 : 14;
        // 左の列（相手と工房）と右の列（自分の盤面）で幅を分ける。相手の盤面の幅は先に確保する
        const avail = Math.min(width, 1240) - 24 - 16;
        const oppW = opponents * (10.5 * m + 24) + (opponents - 1) * 6;
        const boardW = size => 10.35 * size + 40;
        let t = Math.min(50, (height - TOP - 70) / 7.4, (avail * 0.5 - 40) / 10.35);
        if (avail - boardW(t) < oppW) t = (avail - oppW - 40) / 10.35;
        const left = avail - boardW(t);
        const oppH = opponents ? m * 7.5 + 36 : 0;
        const perRow = Math.min(5, factoryCount);
        const rows = Math.ceil(factoryCount / perRow);
        const f = Math.min(42, (Math.min(left, 700) - (perRow - 1) * 6) / perRow / 2.6,
            (height - TOP - oppH - 50 - (rows - 1) * 6) / (rows * 2.6 + 1));
        root.setProperty('--t', `${Math.floor(t)}px`);
        root.setProperty('--f', `${Math.floor(f)}px`);
        root.setProperty('--cols', String(perRow));
        root.setProperty('--m', `${m}px`);
    }
}

// ===== 入力 =====

function onPlayClick(event) {
    const view = app.view;
    if (!view || !app.controller) return;
    const opp = event.target.closest('.opp');
    if (opp) {
        openBoard(Number(opp.dataset.seat));
        return;
    }
    const myTurn = view.phase === 'offer' && view.current === view.viewer;
    if (!myTurn) return;
    const pick = event.target.closest('[data-src]');
    if (pick && (pick.classList.contains('ftile') || pick.classList.contains('center-group'))) {
        const source = pick.dataset.src === 'center' ? 'center' : Number(pick.dataset.src);
        const color = Number(pick.dataset.color);
        const same = app.selection && app.selection.source === source && app.selection.color === color;
        app.selection = same ? null : { source, color };
        app.preview = null;
        music.play(same ? 'cancel' : 'select');
        app.hint = null;
        render(view);
        return;
    }
    if (event.target.closest('#my-board [data-act="place"]')) {
        place();
        return;
    }
    const target = event.target.closest('#my-board [data-line]');
    if (target && !app.selection) {
        showNote('タイルを選びます', '先に工房か中央のタイルを選びます');
        return;
    }
    if (target) {
        const line = target.dataset.line === 'floor' ? 'floor' : Number(target.dataset.line);
        const me = view.players[view.viewer];
        if (line !== 'floor' && !canPlaceInLine(me, line, app.selection.color)) {
            music.play('error');
            showNote('置けません', placeBlockReason(me, line, app.selection.color));
            return;
        }
        // 1回目は置いた形を薄く見せ、同じ所をもう一度押したら決める
        if (app.preview === line) {
            place();
            return;
        }
        app.preview = line;
        music.play('select');
        render(view);
    }
}

function place() {
    if (!app.selection || app.preview === null) return;
    app.controller.send({ type: 'take', source: app.selection.source, color: app.selection.color, line: app.preview });
}

// ヒント：CPU（ふつう）が自分の番に選ぶ手。取るタイルを選んだ状態にし、置く段を光らせる（すべて公開の情報で決まる）
function showHint() {
    const view = app.view;
    if (!view || app.scene !== 'game') return;
    const move = app.controller?.hint();
    if (!move) return showNote('おすすめ', '自分の番になったら、おすすめを出せます');
    app.selection = { source: move.source, color: move.color };
    app.preview = null;
    app.hint = move;
    render(view);
    const from = move.source === 'center' ? '中央' : `工房${move.source + 1}`;
    showNote('おすすめ', `${from}の${COLOR_NAMES[move.color]}を、${move.line === 'floor' ? '床' : `${move.line + 1}段目`}へ`);
}

// 床にあったタイルの中身（古い版のサーバーは、枚数だけ）
function floorText(entry) {
    if (!entry.floor) return `${entry.floorCount}枚`;
    const counts = new Map();
    for (const item of entry.floor) {
        const name = item === FIRST ? '先手' : COLOR_NAMES[item];
        counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts].map(([name, n]) => (name === '先手' ? name : `${name}${n}`)).join('・');
}

// ラウンドの最後の手と、各人の床の失点の中身
function roundDetail(view) {
    const report = view.lastReport;
    const lines = [];
    const move = view.lastMove;
    if (move && move.round === report.round) {
        const from = move.source === 'center' ? '中央' : `工房${move.source + 1}`;
        const to = move.line === 'floor' ? '床' : `${move.line + 1}段目`;
        lines.push(`最後の手：${view.players[move.seat].name}が${from}の${COLOR_NAMES[move.color]}${move.count}枚を${to}へ`);
    }
    for (const entry of report.players) {
        if (entry.floorCount) lines.push(`${view.players[entry.seat].name}の床：${floorText(entry)}（${entry.penalty ? `−${-entry.penalty}` : '±0'}）`);
    }
    return lines.map(line => `<p class="round-detail">${escapeHtml(line)}</p>`).join('');
}

function showLog() {
    // 得点の知らせはすぐ消えるので、前のラウンドの中身は、ここで見直せる
    const view = app.view;
    $('#log-round').innerHTML = view?.lastReport ? `<h3>ラウンド ${view.lastReport.round} の終わり</h3>${roundDetail(view)}` : '';
    const logs = app.view?.logs ?? [];
    $('#log-list').innerHTML = logs.length ? logs.map(text => `<li>${escapeHtml(text)}</li>`).join('') : '<li>まだ記録はありません</li>';
    openDialog($('#log'));
    $('#log-list').scrollTop = $('#log-list').scrollHeight;
}

const BOARD_DIALOG_MAX = 560; // style.css の #board-dialog の max-width と合わせる

function openBoard(seat) {
    app.boardSeat = seat;
    renderBoardDialog(seat);
    openDialog($('#board-dialog'));
}

// 拡大した盤面の中身（開いている間に手が進んだら、描き直す）
function renderBoardDialog(seat) {
    const player = app.view.players[seat];
    const body = $('#board-dialog-body');
    body.innerHTML = boardHtml(app.view, player);
    // 相手の盤面は、ダイアログの幅（#board-dialog の max-width と同じ）に収まる大きさにする。
    // 盤面の幅は、駒の大きさ t の約 10.35 倍 + 余白（シートの内側 36 + 盤面の枠 20 + すき間 24）
    const dialogWidth = Math.min(BOARD_DIALOG_MAX, window.innerWidth - 24);
    const tile = Math.min(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--t')) || 40,
        Math.floor((dialogWidth - 84) / 10.5));
    body.style.setProperty('--t', `${tile}px`);
}

function openDialog(dialog) {
    app.controller?.pause();
    dialog.showModal();
}

function onDialogClose() {
    if (!document.querySelector('dialog[open]')) app.controller?.resume();
}

// ===== ラウンドの得点と結果 =====

function showRoundToast(view) {
    const report = view.lastReport;
    const rows = report.players.map(entry => {
        const player = view.players[entry.seat];
        const gain = entry.gained ? `<span class="plus">+${entry.gained}</span>` : '<span class="zero">±0</span>';
        const loss = entry.penalty ? `<span class="minus">${entry.penalty}</span>` : '';
        return `<li><span class="pname">${escapeHtml(player.name)}</span>${gain}${loss}<span class="total">${entry.score}</span></li>`;
    }).join('');
    const toast = $('#round-toast');
    toast.innerHTML = `<div class="toast-title">ラウンド ${report.round} の得点</div><ul>${rows}</ul>${roundDetail(view)}`;
    toast.hidden = false;
    clearTimeout(app.toastTimer);
    app.toastTimer = setTimeout(hideToast, TOAST_MS);
}

function showNote(title, text) {
    say(`${title}。${text}`);
    const toast = $('#round-toast');
    toast.innerHTML = `<div class="toast-title">${escapeHtml(title)}</div><p class="toast-note">${escapeHtml(text)}</p>`;
    toast.hidden = false;
    clearTimeout(app.toastTimer);
    app.toastTimer = setTimeout(hideToast, TOAST_MS);
}

function hideToast() {
    clearTimeout(app.toastTimer);
    $('#round-toast').hidden = true;
}

function showResult() {
    const view = app.view;
    if (!view?.result || app.scene !== 'game') return;
    // 待たずに出したときは、あとからもう一度出ないようにする
    app.cancelResult?.();
    app.cancelResult = null;
    hideToast();
    const { standings, winners } = view.result;
    const names = winners.map(seat => view.players[seat].name);
    let title;
    if (winners.length > 1) {
        title = `${names.join('と')}が同点で勝ち`;
    } else if (winners[0] === view.viewer) {
        title = 'あなたの勝ち';
    } else {
        title = `${names[0]}の勝ち`;
    }
    $('#result-title').textContent = title;
    // 同じ点の人がいれば、順位の決め方を添える
    const tied = new Set(standings.map(entry => entry.score)).size < standings.length;
    $('#result-body').innerHTML = `${tied ? '<p class="tie-note">同点は横の列が多い方が上</p>' : ''}<ol class="standings">${standings.map(entry => {
        const player = view.players[entry.seat];
        const bonus = [
            entry.rows ? `横の列 +${entry.rows * BONUS.row}` : '',
            entry.columns ? `縦の列 +${entry.columns * BONUS.column}` : '',
            entry.colors ? `色 +${entry.colors * BONUS.color}` : ''
        ].filter(Boolean).join('・');
        return `<li class="${entry.seat === view.viewer ? 'me' : ''}">
            <span class="rank">${entry.rank}</span>
            <span class="who"><span class="pname">${escapeHtml(player.name)}</span><span class="detail">${entry.floor === undefined ? `壁と床の合計 ${entry.base}` : `壁 ${entry.base - entry.floor}・床 ${entry.floor ? `−${-entry.floor}` : '±0'}`}${bonus ? `・${bonus}` : ''}</span></span>
            <span class="total">${entry.score}</span>
        </li>`;
    }).join('')}</ol>`;
    openDialog($('#result-dialog'));
}

// ===== タイトルの絵・遊び方の図 =====

function miniWallHtml(placed, highlight) {
    let html = '';
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
            const on = placed.some(([pr, pc]) => pr === r && pc === c);
            const hl = highlight && highlight[0] === r && highlight[1] === c;
            html += `<span class="cell${hl ? ' fresh-static' : ''}">${tileSvg(wallColor(r, c), on ? '' : 'ghost')}</span>`;
        }
    }
    return html;
}

function renderStaticArt() {
    const titlePlaced = [[0, 1], [0, 2], [1, 1], [1, 2], [1, 3], [2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [3, 1], [3, 2], [3, 3], [4, 2]];
    $('#title-art').innerHTML = `<div class="wall art-wall">${miniWallHtml(titlePlaced)}</div>`;
    const helpPlaced = [[1, 2], [2, 0], [2, 1], [2, 2], [3, 2], [4, 2]];
    $('#help-wall').innerHTML = `<div class="wall">${miniWallHtml(helpPlaced, [2, 2])}</div>`;
    renderHelpPictures($('#help-dialog'));
}

// ===== 初期化 =====

function init() {
    renderStaticArt();
        // 動きの速さ：CSS の動きの長さに倍率を掛け、「なし」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);

    $('#count-select').addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        app.settings.count = Number(button.dataset.value);
        storage.save('settings', app.settings);
        renderTitle();
    });
    mountLevelNote($('#level-select'));
    $('#level-select').addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        app.settings.level = button.dataset.value;
        storage.save('settings', app.settings);
        renderTitle();
    });
    $('#start-button').addEventListener('click', () => startGame(newSetup()));
    $('#online-button').addEventListener('click', () => online.open());
    $('#resume-button').addEventListener('click', () => {
        const saved = LocalGameController.loadSaved();
        if (saved) startGame(saved);
        else {
            notifyBrokenSave();
            renderTitle();
        }
    });
    $('#play').addEventListener('click', onPlayClick);
    // 得点表を押すと閉じる。結果を待っているときは、すぐに結果へ進む
    $('#round-toast').addEventListener('click', () => {
        hideToast();
        if (app.cancelResult) showResult();
    });

    document.addEventListener('click', event => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (!action) return;
        if (action === 'home') goHome();
        if (action === 'help') openDialog($('#help-dialog'));
        if (action === 'close-help') $('#help-dialog').close();
        if (action === 'hint') showHint();
        if (action === 'log') showLog();
        if (action === 'close-log') $('#log').close();
        if (action === 'result') showResult();
        if (action === 'close-result') $('#result-dialog').close();
        if (action === 'rematch' && app.controller?.isOnline) {
            app.cancelResult?.();
            app.cancelResult = null;
            $('#result-dialog').close();
            online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
            return;
        }
        if (action === 'rematch') {
            const setup = app.controller?.setup;
            app.cancelResult?.();
            app.cancelResult = null;
            $('#result-dialog').close();
            startGame(setup ? { players: setup.players, level: setup.level } : newSetup());
        }
    });

    for (const dialog of document.querySelectorAll('dialog')) {
        dialog.addEventListener('close', onDialogClose);
        // 外側のタップで閉じる
        dialog.addEventListener('click', event => {
            if (event.target === dialog) dialog.close();
        });
    }

    // 長押しのメニューと、2本指の拡大を止める
    document.addEventListener('contextmenu', event => {
        if (!event.target.closest('input, textarea')) event.preventDefault();
    });
    preventZoom();

    window.addEventListener('resize', () => {
        if (app.view && app.scene === 'game') render(app.view);
    });

    showScene('title');
    // 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
    online.boot();

    registerServiceWorker();

    // 確認用（画面の確認スクリプトから状態を作る）
    window.__azul = app;
    window.__app = app;
}

init();
