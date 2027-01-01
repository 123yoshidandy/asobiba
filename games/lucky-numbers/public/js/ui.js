/**
 * 画面の描画と操作
 * ゲームはコントローラー（ローカル対戦 / オンライン対戦）から getView() で受け取ったビューだけを見て描画する
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { guardStart } from './safe-storage.js';
import { normalizeLevel } from './cpu-level.js';
import { suggest } from './cpu-player.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { hydrateGameView } from './game-view.js';
import { SIZE, MIN_PLAYERS, MAX_PLAYERS, canPlace } from './game.js';
import { element, cloverTile, renderPictureGarden } from './tiles.js';
import { renderHelpPictures } from './help-pictures.js';
import { captureLayout, detectChanges, animateChanges, FLY_MS } from './tile-motion.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level-select'));

const SETUP_KEY = 'lucky-numbers.setup'; // 開始画面で選んだ人数・名前・CPU・CPU の強さ
const TOAST_MS = 2500;
const CPU_STEP_DELAY_MS = 600;  // オンラインで、CPUの手を1手ずつ見せる間
const AUTO_DRAW_DELAY_MS = 600; // 自動で山札を引くまでの間（自分の番が来たことを見せる）

const $ = (id) => document.getElementById(id);

function loadSetup() {
    try {
        return JSON.parse(localStorage.getItem(SETUP_KEY) || 'null');
    } catch {
        return null;
    }
}

function saveSetup(setup) {
    try {
        localStorage.setItem(SETUP_KEY, JSON.stringify(setup));
    } catch {
        // 保存できなくても遊べる
    }
}

const AUTO_RETRIES = 3; // オンラインで断られたあと、自動の操作を続けて予約し直す回数

export default class UI {
    constructor() {
        this.controller = null; // 遊んでいるゲームのコントローラー
        this.online = this.createOnline(); // オンライン対戦の入口とロビー（共通部品の NetplayLobby。対戦中のコントローラーは online.controller）
        this.localPlayers = null;
        this.toastTimer = null;
        this.previousGardens = new Map(); // 前に描いた庭（新しく置かれたタイルを見分ける）
        this.lastView = null;              // 前に描いたビュー（動いたタイルを見分ける）
        this.resultFolded = false;         // 結果の枠を畳んで、庭を見ている
        this.pending = null;               // 下見中の操作 { key, state }。同じ所をもう一度押すと決まる
        // 動きの速さ：CSS の動きの長さに倍率を掛け、「なし」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        this.bindEvents();
        this.renderPictures();
        $('open-online').hidden = !this.online.available; // 配備先がなければ、公開したページでは出さない
    }

    // ===== 画面の切り替え =====

    showScreen(name) {
        ['setup', 'game'].forEach(screen => {
            $(screen === 'setup' ? 'screen-title' : 'screen-game').classList.toggle('hidden', screen !== name);
        });
        // ホームと遊び方のボタンは、ロビーとゲーム中だけ出す（開始画面には「遊び方を見る」がある）
        // トップ画面（開始画面・オンラインの入口）では上部のバーを出さない（タイトルは絵の上に出す）
        const onTitle = name === 'setup';
        $('topbar').classList.toggle('hidden', onTitle);
        $('menu-button').classList.toggle('hidden', onTitle);
        $('help-button').classList.toggle('hidden', onTitle);
        if (onTitle) $('hint').classList.add('hidden');
    }

    showSetup() {
        const setup = loadSetup() ?? { count: 2, seats: [] };
        this.setPlayerCount(setup.count, setup.seats);
        this.setLevel(setup.level);
        // 途中のローカル対戦があれば「続きから」を出す
        $('resume').classList.toggle('hidden', !peekSavedGame());
        $('start-local').classList.toggle('primary', $('resume').classList.contains('hidden')); // 途中の対局があるときは「続きから」が主
        this.showScreen('setup');
    }

    // ===== 開始画面（ローカル対戦） =====

    // 人数を選ぶ（切り替えボタンの選択と、人数に合わせた絵の大きさも変える）
    setPlayerCount(count, savedSeats = this.readSeats()) {
        this.playerCount = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Number(count) || MIN_PLAYERS));
        $('player-count').querySelectorAll('button').forEach(button => {
            const selected = Number(button.dataset.count) === this.playerCount;
            button.classList.toggle('selected', selected);
            button.setAttribute('aria-checked', String(selected));
        });
        $('screen-title').dataset.players = this.playerCount;
        this.renderSeats(savedSeats);
    }

    renderSeats(savedSeats = this.readSeats()) {
        const count = this.playerCount;
        const list = $('seat-list');
        list.replaceChildren();
        for (let i = 0; i < count; i++) {
            const saved = savedSeats[i] ?? { name: i === 0 ? 'あなた' : `CPU${i}`, isCPU: i !== 0 };
            const row = element('div', { className: 'seat' });
            const name = element('input');
            name.maxLength = 12;
            name.value = saved.name;
            name.dataset.role = 'name';
            const cpuLabel = element('label', { className: 'cpu-toggle' });
            const cpu = element('input');
            cpu.type = 'checkbox';
            cpu.checked = saved.isCPU;
            cpu.dataset.role = 'cpu';
            cpuLabel.append(cpu, 'CPU');
            row.append(`${i + 1}.`, name, cpuLabel);
            list.append(row);
        }
    }

    readSeats() {
        return [...$('seat-list').querySelectorAll('.seat')].map((row, i) => ({
            name: row.querySelector('[data-role=name]').value.trim() || `プレイヤー${i + 1}`,
            isCPU: row.querySelector('[data-role=cpu]').checked
        }));
    }

    // CPU の強さを選ぶ
    setLevel(level) {
        this.level = normalizeLevel(level);
        $('level-select').querySelectorAll('button').forEach(button => {
            const selected = button.dataset.level === this.level;
            button.classList.toggle('selected', selected);
            button.setAttribute('aria-checked', String(selected));
        });
    }

    startLocal(players = null) {
        if (!players) {
            players = this.readSeats();
            saveSetup({ count: players.length, seats: players, level: this.level });
        }
        this.playLocal({ players, level: this.level });
    }

    // 保存した途中のゲームを、記録から再現して続ける
    resumeLocal() {
        const saved = loadSavedGame();
        if (!saved) {
            this.toast('続きを読み込めませんでした');
            return this.showSetup();
        }
        try {
            this.playLocal(saved);
        } catch {
            // 再現できない記録（古い版の記録など）は捨てる
            clearSavedGame();
            this.toast('続きを読み込めませんでした');
            this.showSetup();
        }
    }

    // setup: { players, level } か、保存した { players, options, commands, level }
    playLocal(setup) {
        this.controller?.stop?.();
        this.controller = null;
        this.resetBoardMemory();
        const controller = new LocalGameController(setup, {
            onUpdate: () => this.renderGame(),
            onError: (message) => this.toast(message)
        });
        this.controller = controller;
        this.hint = null; // 前の対局のヒントの印を残さない
        this.localPlayers = setup.players;
        this.level = controller.level;
        this.showScreen('game');
        this.renderGame();
    }

    // ===== オンライン対戦 =====

    // 入口とロビーは共通の画面（NetplayLobby）。ここでは、対戦が始まった・更新された・部屋を出た、の知らせを受けて盤面を描く
    createOnline() {
        const show = () => {
            if (this.controller?.isOnline && this.controller.getView()) this.renderGame();
        };
        return new NetplayLobby({
            settings: [cpuLevelSetting()],
            title: 'Lucky Numbers',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS, // CPUの手はローカル対戦と同じ間隔で順に見せる
            hydrate: hydrateGameView,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            onStart: (controller) => {
                // 新しい対戦が始まったら、前の対戦の庭と比べないようにする
                this.controller?.stop?.();
                this.controller = controller;
                this.resetBoardMemory();
                this.showScreen('game');
                this.renderGame();
            },
            onUpdate: show,
            onPending: show, // 操作を送ってから返事が届くまで「送信中…」にする
            onError: (message) => this.onOnlineError(message),
            onExit: () => {
                this.controller = null;
                this.showSetup();
            }
        });
    }

    // 断られた操作は次のビューが届かないので、返事待ちの表示をここで戻す
    onOnlineError(message) {
        this.toast(message);
        const view = this.controller?.getView();
        if (!view) return;
        this.renderGame();
        // 描き直すと自動の操作が予約されるので、送り直せないときは取り消す
        if (this.mayRetryAuto(view)) return;
        clearTimeout(this.autoDrawTimer);
        this.autoDrawTimer = null;
    }

    // つながっていない間は送り直さない（戻ると状態が届いて予約される）。進まないまま続けて断られたら、回数でやめる
    mayRetryAuto(view) {
        if (!this.controller.net?.isReady()) return false;
        const mark = JSON.stringify([view.logs?.length, view.logs?.at(-1)]);
        if (this.autoMark !== mark) {
            this.autoMark = mark;
            this.autoFails = 0;
        }
        return ++this.autoFails <= AUTO_RETRIES;
    }

    // ===== ゲーム画面 =====

    renderGame() {
        const view = this.controller?.getView();
        if (!view) return;
        // 描画の前にタイルの位置を測っておき、描画の後に動いたタイルを飛ばす
        const layout = this.lastView ? captureLayout() : null;
        const holdingNumber = view.holding?.number ?? null;
        const canAct = this.isMyTurn(view);

        // 局面が変わったら（自分の番でなくなったら）、下見はやめる
        if (this.pending && (!canAct || this.pending.state !== this.stateKey(view))) this.pending = null;

        this.renderLog(view);

        // 山札と持っているタイル
        $('pool-count').textContent = String(view.poolCount);
        const canDraw = canAct && !view.holding && view.poolCount > 0;
        $('pool-button').disabled = !canDraw;
        $('pool-button').classList.toggle('active', canDraw);
        const holding = $('holding');
        holding.replaceChildren();
        if (view.holding) {
            const held = cloverTile(holdingNumber, { className: 'big held' });
            held.id = 'held-tile';
            holding.append(
                held,
                element('div', { className: 'hint', text: view.current === view.me ? 'あなたのタイル' : `${view.current.name}のタイル` })
            );
        }
        $('discard-button').classList.toggle('hidden', !(canAct && view.holding?.from === 'pool'));
        $('discard-button').classList.toggle('preview', this.pending?.key === 'discard');

        // 場
        const table = $('table-tiles');
        table.replaceChildren();
        const canTake = canAct && !view.holding;
        view.table.forEach((number, index) => {
            table.append(cloverTile(number, {
                tag: 'button',
                className: [canTake && 'takeable', this.pending?.key === `take:${index}` && 'preview'].filter(Boolean).join(' '),
                disabled: !canTake,
                onClick: () => this.tapMove(`take:${index}`, { type: 'take', index }, `もう一度押すと、${number} を取ります`)
            }));
        });

        // 相手の庭は上に小さく、自分の庭は下に大きく（観戦中は全員を上に並べる）
        const opponents = $('opponents');
        const others = view.players.filter(p => p !== view.me);
        opponents.style.setProperty('--count', others.length);
        opponents.replaceChildren(...others.map(player => this.renderGarden(view, player, null, element('div'))));
        const mine = $('my-garden');
        mine.classList.toggle('hidden', !view.me);
        if (view.me) this.renderGarden(view, view.me, canAct ? holdingNumber : null, mine);

        this.renderResult(view);


        const changes = detectChanges(this.lastView, view);
        animateChanges(changes, layout);
        this.playSounds(changes, this.lastView, view);
        if (this.lastView && view.result && !this.lastView.result) this.recordLocalResult(view);
        this.lastView = view;
        this.scheduleAutoDraw(view);
        this.markHint(view);
    }

    // 下見した局面を見分ける（番の人・持っているタイル・場・山札）
    stateKey(view) {
        return [view.currentPlayerId, view.holding?.number ?? '', view.table.join(','), view.poolCount].join('|');
    }

    // 取り消せない操作は、1回目で下見し、同じ所をもう一度押すと送る（別の所を押すと、下見が移る）
    // detail はボタンの click の値。確かめに替わった直後の、指やマウスの押し直しは受け付けない（キーボードと読み上げは通す）
    tapMove(key, command, message, detail = 0) {
        const view = this.controller?.getView();
        if (!view || !this.isMyTurn(view)) return;
        if (this.pending?.key === key && this.pending.state === this.stateKey(view)) {
            if (detail > 0 && performance.now() < this.guardUntil) return;
            this.pending = null;
            this.controller.send(command);
            return;
        }
        this.pending = { key, state: this.stateKey(view), message };
        this.guardUntil = performance.now() + 450;
        music.play('select');
        this.renderGame();
    }

    // ===== ヒント（手元の対戦だけ。オンラインでは出さない） =====

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で複数の人が交代で遊ぶ対戦は、誰の記録か分からないので送らない
    recordLocalResult(view) {
        const game = this.localGame();
        if (!game || game.players.filter(p => !p.isCPU).length !== 1 || !view.me) return;
        recordResult({
            game: 'lucky-numbers',
            id: `lucky-numbers-${game.seed}`,
            outcome: outcomeFromWinners(view.result.winnerIds, view.me.id, view.players.length)
        });
    }

    localGame() {
        return this.controller instanceof LocalGameController ? this.controller.game : null;
    }

    // おすすめの操作を光らせる（場のタイル・自分の庭のマス・山札・捨てる）
    showHint() {
        const game = this.localGame();
        const view = this.controller?.getView();
        if (!game || !view?.isMyTurn) return;
        const command = suggest(game, game.currentPlayerIndex);
        if (!command) return;
        this.hint = { at: game.commands.length, command };
        this.markHint(view);
    }

    markHint(view) {
        const game = this.localGame();
        $('hint').classList.toggle('hidden', !game);
        $('hint').disabled = !view.isMyTurn;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        if (!this.hint || !game || this.hint.at !== game.commands.length || !view.isMyTurn) {
            this.hint = null;
            return;
        }
        const c = this.hint.command;
        const target = c.type === 'take' ? $('table-tiles').children[c.index]
            : c.type === 'place' ? document.querySelector(`#my-garden .grid > :nth-child(${c.row * SIZE + c.col + 1})`)
                : $(c.type === 'draw' ? 'pool-button' : 'discard-button');
        target?.classList.add('recommended');
    }

    // 起きたことに合わせて共通の効果音を鳴らす（置く・場に出す音は、タイルが着く頃に鳴らす）
    // 自分の手は1つの操作に1つの音。相手や CPU の手は notify にまとめ、決着や自分の番が来たときは、そちらだけを鳴らす
    playSounds(changes, previous, view) {
        if (!previous) return;
        const land = (Motion.ms(FLY_MS) / 1000) * 0.9;
        let othersMoved = false;
        changes.forEach(change => {
            if (change.playerId !== view.me?.id) othersMoved = true;
            else if (change.type === 'draw' || change.type === 'take') music.play('draw');
            else if (change.type === 'discard') music.play('pay', { delay: land });
            else if (change.type === 'place') music.play('place', { delay: land });
        });
        // 自分の番が来た（手番が自分に移ったときだけ。返事待ちから戻ったときは鳴らさない）
        const myTurn = view.phase === 'play' && view.me && view.current === view.me && previous.currentPlayerId !== view.currentPlayerId;
        if (view.result && !previous.result) {
            // 決着（観戦しているときは、勝ちの音）
            const won = !view.me || view.result.winnerIds.includes(view.me.id);
            music.play(won ? 'win' : 'lose', { delay: land + 0.2 });
        } else if (myTurn) {
            music.play('turn', { delay: land + 0.1 });
        } else if (othersMoved) {
            music.play('notify', { delay: land });
        }
    }

    // サウンドのボタン（BGM と効果音をまとめて切り替える）の表示を、設定に合わせる（上部のバーとトップ画面の両方）
    // どちらかが鳴っていれば ON。ON/OFF は aria-pressed で伝え、文言は「サウンド」のまま
    renderSoundToggles(settings = music.getSettings()) {
        const on = settings.effects || settings.bgm;
        document.querySelectorAll('.sound-toggle').forEach(button => {
            button.classList.toggle('off', !on);
            button.setAttribute('aria-pressed', String(on));
        });
    }

    // 自分の番で、できることが「山札を引く」だけ（場にクローバーがない）なら、少し間を置いて自動で引く
    scheduleAutoDraw(view) {
        if (!this.canOnlyDraw(view) || this.autoDrawTimer) return;
        this.autoDrawTimer = setTimeout(() => {
            this.autoDrawTimer = null;
            // 待つ間に状態が変わっていないか、引く直前に確かめ直す（二重に引かないように）
            const current = this.controller?.getView();
            if (current && this.canOnlyDraw(current)) this.controller.send({ type: 'draw' });
        }, AUTO_DRAW_DELAY_MS);
    }

    // 操作の返事を待つ間（オンライン）は、二重に操作しないよう自分の番として扱わない
    isMyTurn(view) {
        return view.isMyTurn && !this.controller?.awaitingResponse;
    }

    canOnlyDraw(view) {
        return this.isMyTurn(view) && !view.holding && view.table.length === 0 && view.poolCount > 0;
    }

    // 新しいゲームでは、前のゲームの盤面と比べない（ぽんと出す動き・飛ぶ動きの元にしない）
    resetBoardMemory() {
        this.previousGardens.clear();
        this.lastView = null;
        this.lastLogKey = undefined;
        this.resultFolded = false;
        this.pending = null;
        clearTimeout(this.autoDrawTimer);
        this.autoDrawTimer = null;
    }

    // container に player の庭を描く（自分の庭は決まった要素に、相手の庭は新しい要素に描く）
    renderGarden(view, player, placingNumber, container) {
        const isWinner = view.result?.winnerIds.includes(player.id);
        const classes = ['garden', 'panel'];
        if (player === view.me) classes.push('mine');
        if (player === view.current && view.phase === 'play') classes.push('current');
        if (isWinner) classes.push('winner');
        container.className = classes.join(' ');
        container.replaceChildren();

        const title = element('div', { className: 'garden-title' });
        title.append(element('span', { className: 'garden-name', text: player.proxy ? `${player.name}（代行）` : player.name }));
        title.append(element('span', { className: 'hint', text: `${player.tileCount}/${SIZE * SIZE}` }));
        container.append(title);

        // 前に描いたときから変わったマス（新しく置かれたタイル）は、ぽんと出す
        const previous = this.previousGardens.get(player.id);
        this.previousGardens.set(player.id, player.garden.map(r => [...r]));

        const grid = element('div', { className: 'grid' });
        player.garden.forEach((rowValues, row) => {
            rowValues.forEach((number, col) => {
                const placeable = placingNumber !== null && canPlace(player.garden, row, col, placingNumber);
                const classes = ['cell'];
                if (placeable) classes.push('placeable');
                if (number !== null && previous && previous[row][col] !== number) classes.push('pop');
                const key = `place:${row}:${col}`;
                const previewing = placeable && this.pending?.key === key;
                if (previewing) classes.push('preview');
                const options = {
                    tag: placeable ? 'button' : 'div',
                    className: classes.join(' '),
                    onClick: placeable ? () => this.tapMove(key, { type: 'place', row, col }, number === null
                        ? `もう一度押すと、${placingNumber} を置きます`
                        : `もう一度押すと、${number} を ${placingNumber} に入れ替えます`) : undefined
                };
                let cell;
                if (number !== null) {
                    // 相手の庭は小さいので、クローバーの絵は省いて数字を大きく見せる
                    cell = player === view.me
                        ? cloverTile(number, options)
                        : element(options.tag, { className: `${options.className} mini-tile`, text: String(number) });
                } else {
                    classes.push('empty');
                    cell = element(options.tag, { className: classes.join(' '), onClick: options.onClick });
                }
                // タイルの動きで、マスの位置を探すための目印
                Object.assign(cell.dataset, { player: player.id, row, col });
                if (previewing && number === null) cell.dataset.preview = placingNumber;
                grid.append(cell);
            });
        });
        // 外枠の大きさ（残りの高さと幅）に合わせて、グリッドを正方形に収める
        const fit = element('div', { className: 'grid-fit' });
        fit.append(grid);
        container.append(fit);
        return container;
    }

    renderResult(view) {
        const result = $('result');
        result.classList.toggle('hidden', !view.result);
        if (!view.result) this.resultFolded = false;
        result.classList.toggle('folded', this.resultFolded);
        if (!view.result) return;

        result.replaceChildren();
        // 畳むと、枠は庭の下に並び、庭の下の段まで見える
        const fold = (folded) => {
            this.resultFolded = folded;
            this.renderResult(view);
        };
        const again = () => (this.controller?.isOnline ? this.online.rematch() : this.startLocal(this.localPlayers));
        const watching = Boolean(this.controller?.lobby?.spectator);
        if (this.resultFolded) {
            const bar = element('div', { className: 'buttons' });
            if (!watching) bar.append(element('button', { className: 'primary', text: 'もう一度', onClick: again }));
            bar.append(element('button', { text: '結果', onClick: () => fold(false) }));
            result.append(bar);
            return;
        }
        const winners = view.players.filter(p => view.result.winnerIds.includes(p.id)).map(p => p.name);
        const reason = view.result.reason === 'complete' ? '庭を完成させました' : '山札がなくなりました（タイルが一番多い人の勝ち）';
        result.append(
            element('h2', { text: winners.length > 1 && winners.length === view.players.length ? '引き分け' : winners.length > 1 && view.result.winnerIds.includes(view.me?.id) ? '🏆 同点で1位！' : `🏆 ${winners.join('・')}の勝ち！` }),
            element('p', { className: 'hint', text: reason })
        );
        const buttons = element('div', { className: 'buttons' });
        if (watching) {
            // 観戦者には「もう一度」を出さない
        } else if (this.controller?.isOnline) {
            // 対戦後は、ロビーに戻って、ホストの「ゲーム開始」で同じ顔ぶれで再戦する
            buttons.append(element('button', { className: 'primary', text: 'もう一度', onClick: again }));
            if (!this.controller.isHost()) {
                result.append(element('p', { className: 'hint', text: 'ホストが「ゲーム開始」を押すと、同じメンバーで再戦します' }));
            }
        } else {
            buttons.append(
                element('button', { className: 'primary', text: 'もう一度', onClick: again }),
                element('button', { text: 'ホームへ', onClick: () => this.backToSetup() })
            );
        }
        buttons.append(element('button', { text: '庭を見る', onClick: () => fold(true) }));
        result.append(buttons);
    }

    // 2行のログ：最近の出来事。自分の番のときは、操作の案内を最新の行として流す
    renderLog(view) {
        const lines = view.logs.map(text => ({ text, guide: false }));
        const guide = this.guideText(view);
        if (guide) lines.push({ text: guide, guide: true });
        const shown = lines.slice(-2);
        const key = shown.map(line => line.text).join('\n');
        if (key === this.lastLogKey) return;

        const box = $('log-lines');
        const track = element('div', { className: 'log-track' });
        shown.forEach(line => track.append(element('div', { className: line.guide ? 'log-line guide' : 'log-line', text: line.text })));
        box.replaceChildren(track);
        // 行が変わったら、下から上へ1行分流す
        if (this.lastLogKey !== undefined && Motion.enabled()) {
            track.animate([{ transform: 'translateY(50%)', opacity: 0.4 }, { transform: 'translateY(0)', opacity: 1 }], { duration: Motion.ms(220), easing: 'ease-out' });
        }
        this.lastLogKey = key;
    }

    // 自分の番の操作の案内（ほかの人の番は案内しない）
    guideText(view) {
        if (view.result) return null;
        if (this.controller?.lobby?.spectator) return `観戦中。${view.current.name}の番`;
        if (!view.me || view.current !== view.me) return null;
        if (!this.isMyTurn(view)) return '送信中…';
        if (this.pending) return this.pending.message;
        if (!view.holding) return this.canOnlyDraw(view) ? 'あなたの番！ 山札から引きます' : 'あなたの番！ 山札を引くか、場から取ろう';
        return view.holding.from === 'pool' ? 'クローバーを庭に埋めるか、場に出そう' : 'クローバーを庭に埋めよう';
    }

    // ===== ホーム =====

    // ホーム（開始画面）に戻る。オンラインでは部屋を出る（対戦中なら、自分の番は CPU が代わりに打つ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.backToSetup();
    }

    backToSetup() {
        this.controller?.stop?.();
        this.controller = null;
        this.showSetup();
    }

    toast(message) {
        const toast = $('toast');
        toast.textContent = message;
        toast.classList.remove('hidden');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.add('hidden'), TOAST_MS);
    }

    bindEvents() {
        $('player-count').querySelectorAll('button').forEach(button => {
            button.addEventListener('click', () => this.setPlayerCount(button.dataset.count));
        });
        $('level-select').querySelectorAll('button').forEach(button => {
            button.addEventListener('click', () => this.setLevel(button.dataset.level));
        });
        guardStart($('start-local'), peekSavedGame, () => this.startLocal());
        $('resume').addEventListener('click', () => this.resumeLocal());
        $('open-online').addEventListener('click', () => this.online.open());
        $('menu-button').addEventListener('click', () => this.goHome());
        $('hint').addEventListener('click', () => this.showHint());
        $('pool-button').addEventListener('click', () => this.controller?.send({ type: 'draw' }));

        // 音は、ブラウザの制限で、最初に画面を触ったときから鳴る（music.js の setup）。サウンドのボタンで BGM と効果音をまとめて切り替える
        document.querySelectorAll('.sound-toggle').forEach(button => {
            button.addEventListener('click', () => music.toggleAll());
        });
        music.onChange(settings => this.renderSoundToggles(settings));
        this.renderSoundToggles();
        $('discard-button').addEventListener('click', (event) => this.tapMove('discard', { type: 'discard' }, 'もう一度押すと、場に出して番を終えます', event.detail));

        // 遊び方（上部の「？」と開始画面のボタン）。外側をタップしても閉じる
        const help = $('help-dialog');
        $('help-button').addEventListener('click', () => help.showModal());
        $('open-help').addEventListener('click', () => help.showModal());
        $('close-help').addEventListener('click', () => help.close());
        help.addEventListener('click', (event) => {
            if (event.target === help) help.close();
        });
    }

    // 開始画面の絵と、遊び方の図を描く（index.html の data-* に書いた盤面から）
    renderPictures() {
        document.querySelectorAll('.hero-board').forEach(board => {
            const garden = board.querySelector('.hero-garden');
            const held = board.querySelector('.hero-held');
            const [row, col] = garden.dataset.target.split(',').map(Number);
            renderPictureGarden(garden, garden.dataset.garden, [row, col]);
            // 浮かべるタイルは、光らせたマスの少し上に置く（位置は CSS が --row / --col から求める）
            held.style.setProperty('--row', row);
            held.style.setProperty('--col', col);
            held.replaceChildren(cloverTile(Number(held.dataset.number), { className: 'held' }));
        });
        document.querySelectorAll('.demo-row').forEach(el => {
            el.replaceChildren(...el.dataset.numbers.split(',').map(n => cloverTile(Number(n))));
        });
        renderHelpPictures($('help-dialog'));
    }
}
