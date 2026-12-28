/**
 * 連破の画面：戦術を選んで「挑む」→ 1人ずつの結果が順に出る → 何人続けて破ったか・止まった理由
 * 各戦の○✕を押すとその戦いを見られる。見て戻っても、同じ結果のまま
 */

import { STAGES } from './stages.js';
import { streakStage, beatenOf, streakOver, loadStreak, recordStreak, runStreak } from './streak.js';
import { report } from './report.js';
import { contentOf } from './card.js';
import * as Motion from './motion/motion.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const REVEAL_MS = 500; // 1人ずつ出す間
const mark = (g) => (g.win ? '○' : g.winner === null ? '△' : '✕');
const outcome = (g) => (g.win ? '勝利' : g.winner === null ? '引き分け' : '敗北');

/** deps: { tactic()（選んでいる戦術）, options(), pick(value), watch(対戦), edit(戦術, stageId), openRecord(戦術), sound(name) } */
export function createStreakScreen({ tactic, options, pick, watch, edit, openRecord, sound }) {
    let result = null; // { sig, tactic, fights, shown, before, reasons }
    let job = null;
    let timer = null;
    let instant = false;

    const signature = () => `${tactic().name}\n${contentOf(tactic())}`;
    const finished = () => Boolean(result) && streakOver(result.fights) && result.shown === result.fights.length;

    // 記録は計算が済んだ時点で残すので、全員分を出し終えるまでは、始める前の記録を見せる（結末が先に分からないように）
    const shownBest = () => (result && !finished() ? result.best : loadStreak());

    // 画面を離れたら、計算の途中のものは捨てる。計算が済んでいれば、結果は全部出した形で残す
    function leave() {
        job?.stop();
        job = null;
        clearTimeout(timer);
        timer = null;
        if (!result) return;
        if (!streakOver(result.fights)) result = null;
        else result.shown = result.fights.length;
    }

    function rowMarkup(fight, index, done) {
        const stage = STAGES[index];
        const games = fight.games.map((g, k) => (done
            ? `<button type="button" class="streak-game ${g.win ? 'won' : 'lost'}" data-fight="${index}" data-game="${k}" aria-label="${stage.no}人目の第${k + 1}戦 ${outcome(g)}。見る"><b>${mark(g)}</b><small>見る</small></button>`
            : `<span class="streak-game ${g.win ? 'won' : 'lost'}"><b>${mark(g)}</b></span>`)).join('');
        return `<li class="streak-row${fight.cleared ? '' : ' stop'}"><span class="info"><b>${stage.no}. ${esc(stage.title)}</b><span>${esc(stage.who)}・${fight.cleared ? '突破' : 'ここまで'}</span></span><span class="streak-games">${games}</span></li>`;
    }

    function summaryMarkup() {
        const n = beatenOf(result.fights);
        const stop = STAGES[n];
        const all = n === STAGES.length;
        const { before } = result;
        // 理由は、最初に出すときに1回だけ流し直して数える
        if (!all) result.reasons ??= report(streakStage(stop), result.tactic).lines;
        const diff = n > before ? (before ? `最高記録を更新（${before}人 → ${n}人）` : '最高記録です')
            : n === before ? (n ? `最高記録と同じ（${before}人）` : '') : `最高記録の${before}人まで、あと${before - n}人`;
        const why = all ? '' : `<p class="note">${n + 1}人目「${esc(stop.title)}」（${esc(stop.who)}）で止まりました</p>
            <ul class="stage-report">${result.reasons.map((t) => `<li>${esc(t)}</li>`).join('') || '<li>あと一歩。行の順番や数を変えてみよう</li>'}</ul>`;
        return `<p class="streak-count">${all ? `${n}人全員を連破！` : `${n}人を連破`}</p>${diff ? `<p class="note streak-diff">${diff}</p>` : ''}${why}
            <div class="buttons streak-buttons"><button type="button" class="primary" data-streak="edit">戦術を直す</button><button type="button" class="secondary" data-streak="again">もう一度</button></div>`;
    }

    function render() {
        const done = finished();
        const best = shownBest();
        $('streak-best').textContent = best ? `最高記録：${best.n}人（${best.tactic.name}）` : '最高記録：まだありません';
        $('streak-record').hidden = !best;
        $('streak-start').hidden = Boolean(result);
        $('streak-skip').hidden = !result || done || instant;
        $('streak-status').hidden = !result || done;
        if (result && !done) $('streak-status').textContent = `${Math.min(result.shown + 1, STAGES.length)}人目と戦っています…`;
        $('streak-summary').hidden = !done;
        $('streak-summary').innerHTML = done ? summaryMarkup() : '';
        $('streak-list').innerHTML = result ? result.fights.slice(0, result.shown).map((f, i) => rowMarkup(f, i, done)).join('') : '';
    }

    // 全部出し終えた所
    function conclude() {
        render();
        $('streak-body').scrollTop = 0;
        sound(beatenOf(result.fights) > result.before ? 'win' : 'notify');
    }

    // 計算できた分を、間を置いて1人ずつ出す
    function reveal() {
        if (timer !== null || !result || result.shown >= result.fights.length) return;
        const next = () => {
            timer = null;
            result.shown = instant ? result.fights.length : result.shown + 1;
            if (finished()) { conclude(); return; }
            render();
            $('streak-list').lastElementChild?.scrollIntoView({ block: 'nearest' });
            if (!instant) sound('place');
            reveal();
        };
        if (instant || Motion.prefersReducedMotion()) next();
        else timer = setTimeout(next, REVEAL_MS);
    }

    function start() {
        leave();
        const mine = structuredClone(tactic());
        const best = loadStreak();
        const current = result = { sig: signature(), tactic: mine, fights: [], shown: 0, best, before: best?.n ?? 0, reasons: null };
        instant = false;
        sound('select');
        job = runStreak(mine, (fight) => {
            current.fights.push(fight);
            if (streakOver(current.fights)) {
                job?.stop();
                job = null;
                recordStreak(beatenOf(current.fights), current.tactic);
            }
            reveal();
        }, (message) => {
            leave();
            render();
            $('streak-status').textContent = message;
            $('streak-status').hidden = false;
            sound('error');
        });
        render();
        $('streak-body').scrollTop = 0;
    }

    function show() {
        $('streak-tactic').innerHTML = options();
        if (result && result.sig !== signature()) result = null; // 戦術を直したら、前の結果は消す
        render();
    }

    $('streak-tactic').addEventListener('change', (e) => { pick(e.target.value); leave(); result = null; render(); sound('select'); });
    $('streak-start').addEventListener('click', start);
    $('streak-skip').addEventListener('click', () => {
        instant = true;
        clearTimeout(timer);
        timer = null;
        render();
        reveal();
    });
    $('streak-record').addEventListener('click', () => {
        const best = shownBest();
        if (best) openRecord(best.tactic);
    });
    $('streak-summary').addEventListener('click', (event) => {
        const action = event.target.closest('[data-streak]')?.dataset.streak;
        if (action === 'again') start();
        else if (action === 'edit') edit(result.tactic, STAGES[beatenOf(result.fights)]?.id ?? null);
    });
    $('streak-list').addEventListener('click', (event) => {
        const button = event.target.closest('[data-fight]');
        if (!button) return;
        const stage = STAGES[Number(button.dataset.fight)];
        const game = result.fights[Number(button.dataset.fight)].games[Number(button.dataset.game)];
        watch({ tactics: [result.tactic, stage.tactic], seed: game.seed, names: [result.tactic.name, stage.who] });
    });

    return { show, leave, start };
}
