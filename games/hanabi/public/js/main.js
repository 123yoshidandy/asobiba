/**
 * 画面（タイトル・プレイ中・結果）と入力
 * 画面はビューだけを見て描く。操作はコントローラーの send() に送る
 */

import { say, follow, followLog, resetAnnounce } from './announce.js';
import LocalGameController from './game-controller.js';
import { BASE_COLORS, COLOR_NAMES, MAX_CLUES, MAX_MISTAKES, MIN_PLAYERS, MAX_PLAYERS, RAINBOW, VARIANTS, VARIANT_NAMES, bitsToColors, bitsToRanks, clueText, touches } from './game.js';
import * as storage from './storage.js';
import { suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { renderHelpPictures } from './help-pictures.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { notifyBrokenSave } from './safe-storage.js';

const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const FLY_MS = 450;

const $ = selector => document.querySelector(selector);

// 動きの速さを、CSS（--motion-scale・data-motion）に伝える
const paintMotion = () => {
    document.documentElement.style.setProperty('--motion-scale', Motion.speedScale());
    document.documentElement.dataset.motion = Motion.speedScale() > 0 ? 'normal' : 'off';
};
paintMotion();
Motion.onSpeedChange(paintMotion);

const app = {
    scene: 'title',
    controller: null,
    view: null,
    selection: null, // { seat, order }
    armed: null,     // 1回押して、まだ決めていない操作（'play' か 'discard'）
    hint: null,      // { at: 手数, command }
    cancelResult: null, // 結果を出す待ちの取り消し（再戦などで古い対戦の結果が出ないようにする）
    settings: { count: 3, variant: 'standard', ...storage.load('settings', {}) }
};
if (!VARIANTS.includes(app.settings.variant)) app.settings.variant = 'standard'; // 古い・壊れた保存は標準に戻す

const VARIANT_NOTES = {
    standard: '5色の花火を打ち上げる、基本のルール（最高25点）',
    rainbow: '虹色の花火が1色増える。色のヒントは虹色の札も指す（最高30点）'
};

const escapeHtml = text => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const reduced = () => !Motion.enabled();
const CLUE_MS = 1200;   // ヒントで光る札（CSS の touched の1回分）

// ===== 部品 =====

function faceHtml(color, rank, extra = '', attrs = '') {
    return `<span class="card face c${color}${extra}"${attrs}>
        <svg class="sym"><use href="#s${color}"/></svg>
        <svg class="burst"><use href="#burst"/></svg>
        <span class="rank">${rank}</span>
    </span>`;
}

// その人が分かっていることの印（ほかの人の札の下）
function knownMark(card) {
    const colors = bitsToColors(card.colors);
    const ranks = bitsToRanks(card.ranks);
    const color = colors.length === 1 ? `<svg class="mark-sym c${colors[0]}"><use href="#s${colors[0]}"/></svg>` : '';
    const rank = ranks.length === 1 ? `<b>${ranks[0]}</b>` : '';
    return `<span class="known">${color}${rank}</span>`;
}

// 自分の札（裏）。ヒントで分かったことを表に出し、下にまだあり得る色と数字を並べる
function myCardHtml(card, extra, colorCount, mark = '') {
    const colors = bitsToColors(card.colors);
    const ranks = bitsToRanks(card.ranks);
    const colorClass = colors.length === 1 ? ` c${colors[0]} known-color` : '';
    const sym = colors.length === 1 ? `<svg class="sym"><use href="#s${colors[0]}"/></svg>` : '';
    const rank = ranks.length === 1 ? ranks[0] : '?';
    const possColors = colors.length < colorCount
        ? colors.map(c => `<svg class="mark-sym c${c}"><use href="#s${c}"/></svg>`).join('') : '';
    const possRanks = ranks.length < 5 ? ranks.join('') : '';
    return `<span class="slot" data-seat="me" data-order="${card.order}">
        <span class="card back${colorClass}${card.clued ? ' clued' : ''}${extra}" data-order="${card.order}">${sym}<span class="rank">${rank}</span></span>${mark}
        <span class="poss"><span class="poss-colors">${possColors}</span><span class="poss-ranks">${possRanks}</span></span>
    </span>`;
}

// ===== 画面の切り替え =====

function showScene(scene) {
    app.scene = scene;
    $('#screen-title').hidden = scene !== 'title';
    $('#game-screen').hidden = scene !== 'game';
    if (scene === 'title') renderTitle();
}

function renderTitle() {
    for (const b of document.querySelectorAll('#count-select button')) b.classList.toggle('on', Number(b.dataset.value) === app.settings.count);
    for (const b of document.querySelectorAll('#variant-select button')) b.classList.toggle('on', b.dataset.value === app.settings.variant);
    $('#variant-note').textContent = VARIANT_NOTES[app.settings.variant];
    $('#resume-button').hidden = !LocalGameController.peekSaved();
    $('#start-button').className = $('#resume-button').hidden ? 'btn btn-primary' : 'btn btn-secondary'; // 途中の対局があるときは「続きから」が主
    $('#online-button').hidden = !online.available;
}

function newSetup() {
    const players = [{ name: currentUser() || 'あなた', isCPU: false }];
    for (let i = 1; i < app.settings.count; i++) players.push({ name: CPU_NAMES[i - 1], isCPU: true });
    return { players, variant: app.settings.variant };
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
    app.view = null;
    resetAnnounce();
    app.selection = null;
    app.armed = null;
    app.hint = null;
    if ($('#result-dialog').open) $('#result-dialog').close();
    app.controller = controller;
    showScene('game');
    update();
}

// ===== オンライン対戦（入口とロビーは netplay-lobby.js の画面） =====

const online = new NetplayLobby({
    title: '花火',
    game: 'hanabi',
    serverUrl: getServerUrl(),
    cpuStepDelayMs: 1100,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    settings: [{ key: 'variant', label: 'ルール', options: VARIANTS.map(value => ({ value, label: VARIANT_NAMES[value] })) }],
    onStart: (controller) => beginGame(controller),
    onUpdate: () => update(),
    onError: (message) => {
        music.play('error');
        say(message);
        update();
    },
    onExit: () => {
        app.controller = null;
        app.cancelResult?.();
        app.cancelResult = null;
        for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
        showScene('title');
    }
});
app.online = online;

function goHome() {
    app.cancelResult?.();
    app.cancelResult = null;
    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）。終わったあとは、そのまま出る
    if (app.controller?.isOnline) return app.view?.phase === 'end' ? online.leave() : online.confirmLeave();
    app.controller?.stop();
    app.controller = null;
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
    showScene('title');
}

// ===== 描画 =====

function update() {
    if (!app.controller) return;
    const previous = app.view;
    const view = app.controller.getView();
    const moved = previous && view.commandCount === previous.commandCount + 1 ? view.lastMove : null;
    if (previous && view.commandCount !== previous.commandCount) {
        app.selection = null;
        app.armed = null;
    }
    // 描画の前に、出した・捨てた札の位置を測る
    const from = moved && moved.type !== 'clue' && !reduced()
        ? document.querySelector(`.card[data-order="${moved.order}"]`)?.getBoundingClientRect() : null;
    app.view = view;
    playSound(view, previous, moved);
    render(view);
    followLog(view.logs);
    follow('turn', myTurn(view) ? 'あなたの番です' : '', view.commandCount);
    follow('end', view.phase === 'end' ? statusText(view) : '');
    if (moved?.type === 'clue') Motion.hold(CLUE_MS);
    if (moved && from) flyCard(moved, from);
    if (view.phase === 'end' && previous && previous.phase !== 'end') {
        recordLocalResult(view);
        // 取り消しを覚えておく。再戦・ホーム移動などで古い対戦の結果が出ないようにする
        const controller = app.controller;
        app.cancelResult?.();
        app.cancelResult = Motion.afterIdle(() => {
            app.cancelResult = null;
            if (app.controller !== controller || app.view?.phase !== 'end') return;
            showResult();
        }, Motion.ms(1300));
    }
}

// ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
// 協力ゲームなので、花火が爆発したら負け、それ以外は勝ち（画面の音・表示と同じ）。id はシードから作る
function recordLocalResult(view) {
    const controller = app.controller;
    if (!controller || controller.isOnline) return;
    recordResult({ game: GAME, id: `${GAME}-${controller.setup.seed}`, outcome: view.endReason === 'mistakes' ? 'loss' : 'win' });
}

const myTurn = view => view.phase !== 'end' && view.current === view.viewer;

// 1つの更新に1つの音。自分の手は結果の音、CPU の手は notify、自分の番になったら turn
function playSound(view, previous, moved) {
    if (!previous) return;
    if (view.phase === 'end') {
        if (previous.phase !== 'end') music.play(view.endReason === 'mistakes' ? 'lose' : 'win');
        return;
    }
    if (!moved) return;
    if (moved.seat !== view.viewer) return music.play(myTurn(view) ? 'turn' : 'notify');
    if (moved.type === 'play') return music.play(moved.success ? 'gain' : 'pay');
    music.play(moved.type === 'discard' ? 'draw' : 'place');
}

// ヒント：おすすめの手の札を選んだ状態にし、札と操作のボタンに .recommended を付ける
function showHint() {
    const view = app.view;
    if (!view || !app.controller || app.controller.isOnline || !myTurn(view)) return;
    const command = suggest(app.controller.game, view.viewer);
    if (!command) return;
    music.play('select');
    if (command.type === 'clue') {
        const card = view.players[command.target].hand.find(c => touches(c, command.kind, command.value));
        app.selection = { seat: command.target, order: card.order };
    } else {
        app.selection = { seat: view.viewer, order: command.order };
    }
    app.hint = { at: view.commandCount, command };
    app.armed = null;
    render(view);
}

function markHint(view) {
    $('#hint').hidden = Boolean(app.controller?.isOnline); // ヒントはローカル対戦だけ
    $('#hint').disabled = !myTurn(view);
    if (app.hint && (app.hint.at !== view.commandCount || !myTurn(view))) app.hint = null;
    const hint = app.hint?.command;
    const sel = app.selection;
    if (!hint || !sel) return;
    const order = hint.type === 'clue' ? sel.order : hint.order;
    document.querySelector(`.slot[data-order="${order}"] .card`)?.classList.add('recommended');
    if (sel.order === order) $(`#actions [data-action="${hint.type === 'clue' ? `clue-${hint.kind}` : hint.type}"]${hint.type === 'clue' && hint.kind === 'color' ? `[data-value="${hint.value}"]` : ''}`)?.classList.add('recommended');
}

function render(view) {
    fitLayout(view);
    renderTokens(view);
    renderFireworks(view);
    renderOthers(view);
    renderMe(view);
    renderActions(view);
    $('#status').textContent = statusText(view);
    $('#result-button').hidden = view.phase !== 'end';
}

function renderTokens(view) {
    const mistakes = Array.from({ length: MAX_MISTAKES }, (_, i) =>
        `<span class="fuse${i < view.mistakes ? ' on' : ''}"></span>`).join('');
    // 山札が尽きたら、枚数（いつも0）の代わりに、残りの手数を出す（両方だと帯からはみ出す）
    const deck = view.turnsLeft !== null && view.phase !== 'end'
        ? `<span class="token last">残り${view.turnsLeft}手</span>`
        : `<span class="token" title="山札"><span class="deck-icon"></span>${view.deckCount}</span>`;
    $('#tokens').innerHTML = `
        <span class="token" title="ヒント"><span class="clue-dot"></span>${view.clues}</span>
        <span class="token" title="ミス">${mistakes}</span>
        ${deck}${view.variant === 'rainbow' ? '<span class="token variant">虹色</span>' : ''}`;
}

function renderFireworks(view) {
    const piles = view.fireworks.map((top, color) => top
        ? `<span class="pile" data-color="${color}">${faceHtml(color, top)}</span>`
        : `<span class="pile" data-color="${color}"><span class="card empty c${color}"><svg class="sym"><use href="#s${color}"/></svg></span></span>`).join('');
    $('#fireworks').innerHTML = `${piles}<button type="button" class="discard-button" data-action="discards" aria-label="捨て札">
        <span class="discard-count">${view.discards.length}</span><span class="discard-label">捨て札</span></button>`;
}

// 自分の前の手の番号（view.turn は、1手ごとに1ずつ増え、席は順に回る）
function myLastTurn(view) {
    const n = view.players.length;
    return view.turn - (((view.current - view.viewer + n) % n) || n);
}

// 自分の前の手より後に、自分が受けたヒントで指された札（order → そのヒントで初めて指されたか）
function cluedSinceMyTurn(view) {
    const marks = new Map();
    if (view.phase === 'end') return marks;
    const since = myLastTurn(view);
    for (const entry of view.clueLog ?? []) {
        if (entry.target !== view.viewer || entry.turn <= since) continue;
        for (const order of entry.touched) marks.set(order, marks.get(order) || entry.newly.includes(order));
    }
    return marks;
}

// 状態の行に出る直前の手より前の、自分の前の手より後の手（記録は1手で1行）
function earlierMoves(view) {
    if (view.phase === 'end') return [];
    const count = Math.min(view.turn - myLastTurn(view) - 1, view.turn);
    return count > 1 ? view.logs.slice(-count, -1) : [];
}

function touchedNow(view) {
    return view.lastMove?.type === 'clue' ? view.lastMove.touched : [];
}

function renderOthers(view) {
    const touched = touchedNow(view);
    const sel = app.selection;
    const order = [];
    for (let i = 1; i < view.players.length; i++) order.push(view.players[(view.viewer + i) % view.players.length]);
    $('#others').innerHTML = order.map(player => {
        const turn = view.phase !== 'end' && view.current === player.seat;
        const cards = player.hand.map(card => {
            let extra = '';
            if (card.clued) extra += ' clued';
            if (touched.includes(card.order)) extra += ' touched';
            // 色のボタンで指される札には「色」、数字のボタンで指される札には「数」を付ける
            let rel = '';
            if (sel && sel.seat === player.seat) {
                const picked = view.players[sel.seat].hand.find(c => c.order === sel.order);
                if (card.order === sel.order) extra += ' selected';
                const byColor = picked && (picked.color === RAINBOW ? card.color === RAINBOW : touches(card, 'color', picked.color));
                const byRank = picked && touches(card, 'rank', picked.rank);
                if ((byColor || byRank) && card.order !== sel.order) extra += ' related';
                if (byColor || byRank) rel = `<span class="rel">${byColor ? '<i class="rel-c">色</i>' : ''}${byRank ? '<i class="rel-r">数</i>' : ''}</span>`;
            }
            return `<span class="slot" data-seat="${player.seat}" data-order="${card.order}">
                ${faceHtml(card.color, card.rank, extra, ` data-order="${card.order}"`)}${rel}${knownMark(card)}</span>`;
        }).join('');
        return `<div class="other${turn ? ' turn' : ''}" data-seat="${player.seat}">
            <span class="other-name">${escapeHtml(player.name)}</span><div class="hand">${cards}</div></div>`;
    }).join('');
}

function renderMe(view) {
    const me = view.players[view.viewer];
    const touched = touchedNow(view);
    const sel = app.selection;
    const drawn = view.lastMove && view.lastMove.type !== 'clue' ? view.lastMove.drawn : null;
    const clued = cluedSinceMyTurn(view);
    const cards = me.hand.map(card => {
        // 終局後は、中身を表で見せる（古い版のサーバーは中身を送らないので、裏のまま）
        if (view.phase === 'end' && card.color !== null) {
            return `<span class="slot" data-seat="me" data-order="${card.order}">${faceHtml(card.color, card.rank, card.clued ? ' clued' : '', ` data-order="${card.order}"`)}</span>`;
        }
        let extra = '';
        if (touched.includes(card.order)) extra += ' touched';
        if (sel && sel.seat === view.viewer && sel.order === card.order) extra += ' selected';
        if (card.order === drawn) extra += ' dealt';
        const mark = clued.has(card.order) ? `<span class="clue-mark">${clued.get(card.order) ? '新' : '指'}</span>` : '';
        return myCardHtml(card, extra, view.colorCount, mark);
    }).join('');
    $('#me').innerHTML = `<div class="me-head"><span class="pname">${escapeHtml(me.name)}</span><span class="score">${view.score}<small>点</small></span></div>
        <div class="hand mine">${cards}</div>`;
    $('#me').classList.toggle('turn', myTurn(view));
}

function renderActions(view) {
    const sel = app.selection;
    let html = '';
    if (myTurn(view) && sel) {
        if (sel.seat === view.viewer) {
            // 出す・捨てるは取り消せないので、1回目は選ぶだけ。同じボタンをもう一度押すと決まる
            const button = (action, style, label, disabled = '') => {
                const armed = app.armed === action;
                return `<button type="button" class="btn ${style} own-btn${armed ? ' armed' : ''}" data-action="${action}" aria-pressed="${armed}"${disabled}>${armed ? `もう一度で${label}` : label}</button>`;
            };
            html = button('play', 'btn-primary', '出す')
                + button('discard', 'btn-secondary', '捨てる', view.clues >= MAX_CLUES ? ' disabled' : '')
                + (view.clues >= MAX_CLUES ? `<p class="action-note">ヒントが${MAX_CLUES}つの<br>ときは捨てられない</p>` : '');
        } else {
            const target = view.players[sel.seat];
            const card = target.hand.find(c => c.order === sel.order);
            const rankCount = target.hand.filter(c => c.rank === card.rank).length;
            // 色のヒントは虹色の札も指す。虹色の札を選んだときは、5色から選べる
            const colors = card.color === RAINBOW ? Array.from({ length: BASE_COLORS }, (_, c) => c) : [card.color];
            html = view.clues <= 0
                ? '<p class="action-note">ヒントがありません（札を捨てると1つ戻る）</p>'
                : colors.map(c => `<button type="button" class="btn clue-btn c${c}" data-action="clue-color" data-value="${c}">
                    <svg class="sym"><use href="#s${c}"/></svg>${COLOR_NAMES[c]}<small>${target.hand.filter(h => touches(h, 'color', c)).length}枚</small></button>`).join('') + `
                <button type="button" class="btn clue-btn rank-btn" data-action="clue-rank">
                    <b>${card.rank}</b><small>${rankCount}枚</small></button>`;
        }
    }
    // 何も選んでいないときは、状態の行より前の手を出す
    if (!html) {
        const moves = earlierMoves(view);
        if (moves.length) html = `<ul class="recent">${moves.map(line => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`;
    }
    $('#actions').innerHTML = html;
    // 押せない理由（ヒントがない・捨てられない）
    follow('note', $('#actions .action-note')?.textContent ?? '');
    markHint(view);
}

function statusText(view) {
    const m = view.lastMove;
    if (view.phase === 'end') return view.endReason === 'mistakes' ? `爆発：${lastMiss(view) || '全員の負け'}` : `終了：${view.score}点`;
    if (!m) return myTurn(view) ? 'あなたの番' : '';
    const name = seat => view.players[seat].name;
    if (m.type === 'clue') return `${name(m.seat)} → ${name(m.target)}：「${clueText(m.kind, m.value)}」${m.touched.length}枚`;
    const card = `${COLOR_NAMES[m.color]}${m.rank}`;
    if (m.type === 'discard') return `${name(m.seat)}：${card}を捨てた`;
    return m.success ? `${name(m.seat)}：${card}を出した` : `${name(m.seat)}：${card}を出してミス`;
}

// 3回目のミスになった手（爆発で終わったとき）
function lastMiss(view) {
    const m = view.lastMove;
    return m?.type === 'play' && !m.success ? `${view.players[m.seat].name}が${COLOR_NAMES[m.color]}${m.rank}を出してミス` : '';
}

// 出した札は花火へ、捨てた札とミスの札は捨て札へ飛ばす
function flyCard(move, from) {
    const target = move.type === 'play' && move.success
        ? document.querySelector(`.pile[data-color="${move.color}"]`) : document.querySelector('.discard-button');
    if (!target) return;
    const to = target.getBoundingClientRect();
    const wrap = document.createElement('div');
    wrap.innerHTML = faceHtml(move.color, move.rank, ' flying');
    const el = wrap.firstElementChild;
    Object.assign(el.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, fontSize: `${from.width}px` });
    document.body.appendChild(el);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const scale = Math.min(1, to.width / from.width);
    const animation = el.animate([
        { transform: 'translate(0, 0) scale(1)' },
        { transform: `translate(${dx / 2}px, ${dy / 2 - 40}px) scale(${(1 + scale) / 2 + 0.1})`, offset: 0.5 },
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: move.success ? 1 : 0.3 }
    ], { duration: Motion.ms(FLY_MS), easing: 'cubic-bezier(.4,.1,.3,1)' });
    Motion.track(animation, Motion.ms(FLY_MS));
    const done = () => el.remove();
    animation.onfinish = done;
    animation.oncancel = done;
    setTimeout(done, FLY_MS + 400);
}

// ===== 大きさ =====

function fitLayout(view) {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const landscape = width > height && width >= 600;
    document.body.classList.toggle('landscape', landscape);
    const others = view.players.length - 1;
    const piles = view.colorCount;
    const hs = view.handSize;
    const TOP = 44;
    const STATUS = 24;
    const ACTIONS = 52;
    const NAME = 50;
    let cw, mw, fw;
    if (!landscape) {
        const w = Math.min(width, 560) - 16;
        cw = Math.min(others <= 2 ? 64 : 54, (w - NAME - (hs - 1) * 4) / hs);
        mw = Math.min(74, (w - 24 - (hs - 1) * 6) / hs); // 自分の手札の枠の余白と枠線（24）を引く
        fw = Math.min(44, (w - 70 - (piles - 1) * 6) / piles);
        // 1行 = 札 + 分かっていることの印（12）+ すき間・余白・枠線（16）。自分 = 札 + 見出し（22）+ 候補（24）+ 余白・枠線（14）
        const need = () => TOP + (fw * 1.4 + 10) + others * (cw * 1.4 + 28) + STATUS + (mw * 1.4 + 66) + ACTIONS + 32;
        let guard = 0;
        while (need() > height && guard++ < 80) {
            cw *= 0.97;
            mw *= 0.975;
            fw *= 0.98;
        }
    } else {
        const leftW = Math.min(width * 0.52, 640) - 16;
        const rightW = Math.min(width - leftW - 48, 620);
        fw = Math.min(60, (leftW - 70 - (piles - 1) * 6) / piles, (height - TOP) * 0.12);
        cw = Math.min(84, (leftW - NAME - (hs - 1) * 4) / hs, ((height - TOP - (fw * 1.4 + 10) - 20) / others - 28) / 1.4);
        mw = Math.min(104, (rightW - 24 - (hs - 1) * 6) / hs, (height - TOP - STATUS - ACTIONS - 66 - 30) / 1.4);
    }
    const root = document.documentElement.style;
    root.setProperty('--cw', `${Math.floor(cw)}px`);
    root.setProperty('--mw', `${Math.floor(mw)}px`);
    root.setProperty('--fw', `${Math.floor(fw)}px`);
}

// ===== 入力 =====

const CONFIRM_GUARD_MS = 450; // 確かめに替わった直後の、指やマウスの押し直しは受け付けない（キーボードと読み上げは通す）

function onPlayClick(event) {
    const view = app.view;
    if (!view || !app.controller) return;
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'discards') return openDiscards();
    if (!myTurn(view)) return;
    const sel = app.selection;
    if ((action === 'play' || action === 'discard') && sel) {
        if (app.armed === action) {
            if (event.detail > 0 && performance.now() < app.guardUntil) return;
            return app.controller.send({ type: action, order: sel.order });
        }
        music.play('select');
        app.armed = action;
        app.guardUntil = performance.now() + CONFIRM_GUARD_MS;
        return render(view);
    }
    if ((action === 'clue-color' || action === 'clue-rank') && sel) {
        const card = view.players[sel.seat].hand.find(c => c.order === sel.order);
        const kind = action === 'clue-color' ? 'color' : 'rank';
        const picked = Number(event.target.closest('[data-action]').dataset.value);
        return app.controller.send({ type: 'clue', target: sel.seat, kind, value: kind === 'color' ? (Number.isInteger(picked) ? picked : card.color) : card.rank });
    }
    const slot = event.target.closest('.slot');
    if (slot) {
        const seat = slot.dataset.seat === 'me' ? view.viewer : Number(slot.dataset.seat);
        const order = Number(slot.dataset.order);
        const same = sel && sel.seat === seat && sel.order === order;
        music.play(same ? 'cancel' : 'select');
        app.selection = same ? null : { seat, order };
        app.armed = null;
        render(view);
    }
}

function openDialog(dialog) {
    app.controller?.pause();
    dialog.showModal();
}

function onDialogClose() {
    if (!document.querySelector('dialog[open]')) app.controller?.resume();
}

function openDiscards() {
    const view = app.view;
    const rows = Array.from({ length: view.colorCount }, (_, color) => color).map(color => {
        const cards = view.discards.filter(c => c.color === color).sort((a, b) => a.rank - b.rank)
            .map(c => faceHtml(c.color, c.rank)).join('');
        return `<div class="discard-row"><svg class="mark-sym c${color}"><use href="#s${color}"/></svg><div class="discard-cards">${cards || '<span class="none">なし</span>'}</div></div>`;
    }).join('');
    $('#discard-body').innerHTML = rows;
    openDialog($('#discard-dialog'));
}

function openLog() {
    const view = app.view;
    if (!view) return;
    $('#log-body').innerHTML = [...view.logs].reverse().map(line => `<li>${escapeHtml(line)}</li>`).join('');
    openDialog($('#log-dialog'));
}

// ===== 結果 =====

// 25点満点に直して評価する（虹色の30点満点も同じ割合）
function verdict(score, maxScore = 25) {
    if (score === maxScore) return '完璧な花火';
    score = Math.round(score * 25 / maxScore);
    if (score >= 21) return '見事な花火';
    if (score >= 16) return '上々の花火';
    if (score >= 11) return 'まずまずの花火';
    if (score >= 6) return 'ささやかな花火';
    return 'しけった花火';
}

function showResult() {
    const view = app.view;
    if (!view || view.phase !== 'end' || app.scene !== 'game') return;
    const exploded = view.endReason === 'mistakes';
    $('#result-title').textContent = exploded ? '爆発：全員の負け' : `${view.score}点：${verdict(view.score, view.maxScore)}`;
    $('#result-title').classList.toggle('lost', exploded);
    const reason = {
        mistakes: `${lastMiss(view) ? `${escapeHtml(lastMiss(view))}。` : ''}ミスが3回になり、花火が爆発しました（打ち上げた${view.fireworks.reduce((sum, n) => sum + n, 0)}点は0点）`,
        perfect: `${view.maxScore}点で終了`,
        deck: '山札が尽きて終了'
    }[view.endReason];
    const piles = view.fireworks.map((top, color) => top ? faceHtml(color, top) : `<span class="card empty c${color}"><svg class="sym"><use href="#s${color}"/></svg></span>`).join('');
    const mode = view.variant === 'rainbow' ? `<p class="result-note">ルール：${VARIANT_NAMES.rainbow}</p>` : '';
    $('#result-body').innerHTML = `${mode}<p class="result-note">${reason}</p><div class="result-piles${exploded ? ' exploded' : ''}">${piles}</div>`;
    openDialog($('#result-dialog'));
}

// ===== タイトルの絵 =====

function renderStaticArt() {
    const cards = [[0, 5], [1, 4], [2, 3], [3, 2], [4, 1]];
    $('#title-art').innerHTML = `<div class="fan">${cards.map(([c, r], i) =>
        `<span class="fan-card" style="--i:${i - 2}">${faceHtml(c, r)}</span>`).join('')}</div>`;
}

// ===== 初期化 =====

function init() {
    window.__app = app; // ヘッドレス Chrome での確認用
    renderStaticArt();
    renderHelpPictures($('#help-dialog'));
    $('#count-select').addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        app.settings.count = Number(button.dataset.value);
        storage.save('settings', app.settings);
        renderTitle();
    });
    $('#variant-select').addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button || !VARIANTS.includes(button.dataset.value)) return;
        app.settings.variant = button.dataset.value;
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
    $('#hint').addEventListener('click', showHint);

    document.addEventListener('click', event => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'home') goHome();
        if (action === 'help') openDialog($('#help-dialog'));
        if (action === 'close-help') $('#help-dialog').close();
        if (action === 'log') openLog();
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
            startGame(setup ? { players: setup.players, variant: setup.variant } : newSetup());
        }
    });
    for (const dialog of document.querySelectorAll('dialog')) {
        dialog.addEventListener('close', onDialogClose);
        dialog.addEventListener('click', event => {
            if (event.target === dialog) dialog.close();
        });
    }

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
    window.__hb = app;
}

init();
