/**
 * リーグ戦の画面の操作。画面の切り替えや対戦の開始は、UI の共通の仕組みを使う
 */

import { createSeed } from './random.js';
import { END_REASONS } from './game.js';
import { judgeText } from './describe.js';
import { currentUser } from './netplay/user-stats.js';
import { music } from './music.js';
import * as League from './league.js';
import { LOCKED_TEXT, leagueRowHtml, leagueIntroHtml, leagueReadyHtml, leagueOverHtml, leagueEndLines, bestLine } from './league-view.js';

const GUARD_MS = 450; // ui.js と同じ。替わった直後のボタンは、押し直しを受けない
const $ = (id) => document.getElementById(id);
// 判定の文には相手の名前が入る
const escapeText = (text) => text.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export default class LeagueScreen {
    constructor(ui) {
        this.ui = ui;
        this.run = null;
        this.seen = null;   // このタブが最後に読み書きした、保存の中身
        $('gym-list').addEventListener('click', event => {
            const row = event.target.closest('[data-league]');
            if (!row || row.disabled) return;
            music.play('select');
            this.show();
        });
        $('league-back').addEventListener('click', () => {
            music.play('cancel');
            ui.showGyms();
        });
        $('league-body').addEventListener('click', event => {
            const b = event.target.closest('[data-pos]');
            if (!b || ui.guarded(event) || this.stale()) return;
            ui.tapBoard(Number(b.dataset.pos), $('league-body'), (x, y) => {
                const next = League.reorderLeague(this.run, x, y);
                if (!next) return;
                this.keep(next);
            }, () => this.render(true));
        });
        $('league-buttons').addEventListener('click', event => {
            const b = event.target.closest('[data-do]');
            if (!b || b.disabled || ui.guarded(event) || this.stale()) return;
            music.play('select');
            this.act(b.dataset.do);
        });
    }

    keep(run) {
        this.run = run;
        League.saveLeague(run);
        this.seen = JSON.stringify(League.loadLeague());
    }

    // ほかのタブで挑戦が進んでいたら、古い画面の操作で上書きせずに読み直す
    stale() {
        if (JSON.stringify(League.loadLeague()) === this.seen) return false;
        this.ui.moving = null;
        this.show();
        this.ui.toast('ほかのタブで進んだので、読み直しました');
        return true;
    }

    // ジムめぐりの一覧に足した形。開いていれば上、まだなら下に置く
    listHtml(gyms) {
        const open = League.isLeagueOpen();
        const row = leagueRowHtml(open, League.loadLeague(), League.loadLeagueBest());
        return open ? row + gyms : gyms + row;
    }

    show() {
        const ui = this.ui;
        ui.leaveGame();
        this.run = League.isLeagueOpen() ? League.loadLeague() : null;
        this.seen = JSON.stringify(League.loadLeague());
        // 対戦の途中なら、そのまま続きの盤に戻る
        if (this.run?.phase === 'battle') return this.startBattle({ ...this.run.battle });
        ui.moving = null;
        ui.showScreen('league');
        this.render();
    }

    render(keepScroll = false) {
        const run = this.run;
        const best = League.loadLeagueBest();
        const button = (id, label, cls = 'primary') => `<button type="button" class="btn ${cls}" data-do="${id}">${label}</button>`;
        let html;
        let buttons;
        if (!League.isLeagueOpen()) {
            html = `<p>${LOCKED_TEXT}</p>`;
            buttons = '';
        } else if (!run) {
            html = leagueIntroHtml(this.ui.team, best);
            buttons = button('edit', '編成を直す', 'secondary') + button('new', '挑戦する');
        } else if (run.phase === 'ready') {
            html = leagueReadyHtml(run, this.ui.moving);
            buttons = button('quit', 'やめる', 'secondary') + button('battle', '対戦する');
        } else {
            html = leagueOverHtml(run, best);
            buttons = button('edit', '編成を直す', 'secondary') + button('new', 'もう一度挑む');
        }
        const body = $('league-body');
        const top = body.scrollTop;
        body.innerHTML = html;
        body.scrollTop = keepScroll ? top : 0;
        $('league-buttons').innerHTML = buttons;
        if (!keepScroll) this.ui.guardUntil = performance.now() + GUARD_MS;
    }

    act(action) {
        const ui = this.ui;
        if (ui.moving !== null) { // ボタンを押したら、並べ替えの選びは外す
            ui.moving = null;
            this.render(true);
        }
        if (action === 'battle') return this.startBattle(League.leagueSetup(this.run, currentUser() || 'あなた'));
        if (action === 'edit') return this.edit();
        if (action === 'new') return this.start();
        ui.openSheet({
            kind: 'confirm',
            title: '挑戦をやめる',
            html: `<p class="sheet-text">${this.run.wins}人突破で、この挑戦を終えます。</p>`,
            items: [
                { label: 'やめる', primary: true, run: () => {
                    ui.closeSheet();
                    if (this.stale()) return;
                    this.keep({ ...this.run, phase: 'over', quit: true });
                    this.render();
                } },
                { label: '続ける', run: () => ui.closeSheet() }
            ]
        });
    }

    // 今の編成で、新しい挑戦を始める
    start() {
        const run = League.newLeague(createSeed(), this.ui.team, League.loadLeagueBest().wins);
        if (!run) return;
        this.keep(run);
        this.render();
    }

    // 終わった挑戦は片づけて、編成の画面へ（戻ると、直した編成で挑む画面になる）
    edit() {
        League.saveLeague(null);
        this.ui.leaveGame();
        this.ui.teamReturn = 'league';
        this.ui.showTeam();
    }

    // setup は、新しい対戦か、保存した記録。記録は挑戦の状態に残し、決着もそこで1回だけ進める
    startBattle(setup) {
        if (!setup) return;
        this.ui.startWith({
            ...setup,
            discard: () => League.saveLeague(null),
            store: (game) => {
                const next = League.settleLeague(League.loadLeague(), game.persist(), game.result);
                if (!next) return;
                League.saveLeague(next);
                if (game.result && next.phase !== 'over') League.recordLeagueWin(next);
            }
        });
    }

    // 対戦の結果の窓。rows：両軍の残り。turningBox：負けたときの「分かれ目」の置き場所
    openResult(title, rows, turningBox) {
        const ui = this.ui;
        const run = League.loadLeague();
        const v = ui.view;
        const review = ui.reviewItem();
        const lost = v.result.winner === 1 - (v.you ?? 0) && review.length > 0;
        const ended = run?.phase === 'over' || run?.phase === 'clear';
        const lines = ended ? [...leagueEndLines(run), bestLine(League.loadLeagueBest())] : run ? [`${run.wins}人突破`] : [];
        const next = run?.phase === 'ready';
        ui.openSheet({
            kind: 'result',
            title: run?.phase === 'clear' ? 'リーグ制覇！' : title,
            html: `<p class="sheet-text">${END_REASONS[v.result.reason]}（${v.round}ターン）</p>${judgeText(v) ? `<p class="sheet-text">${escapeText(judgeText(v))}</p>` : ''}${lines.map(line => `<p class="sheet-text">${line}</p>`).join('')}${lost ? turningBox : ''}${rows}`,
            items: [
                ...(run?.phase === 'over' ? [
                    { label: 'もう一度挑む', primary: true, run: () => { this.show(); if (this.run?.phase === 'over') this.start(); } },
                    { label: '編成を直す', run: () => this.edit() }
                ] : [{ label: next ? '次の相手へ' : 'リーグ戦へ', primary: true, run: () => this.show() }]),
                { label: 'ホーム', id: 'result-home', run: () => ui.showTitle() },
                ...review,
                { label: '盤面を見る', run: () => ui.closeSheet() }
            ]
        });
        if (lost) ui.findTurning();
    }
}
