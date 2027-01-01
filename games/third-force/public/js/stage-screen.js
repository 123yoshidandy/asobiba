/**
 * 勝ち抜きの画面：相手の一覧 → 挑む前の説明 → 3戦 → まとめ（星と、負けた理由）
 * 対戦の再生は main.js の startBattle を使う。ここは、何戦目かと結果の表示を受け持つ
 */

import { STAGES, BASE_COUNT, STAR_TEXT, stageById, judge, loadProgress, recordStage, isOpen, totalStars, upperOpen, allCleared, countFailures } from './stages.js';
import { BOOST_NAMES } from './boost.js';
import { CHALLENGES, conditionText, violations, loadChallenges, recordChallenge, challengeTally } from './challenges.js';
import { loadMarks, markTally } from './command-marks.js';
import { report } from './report.js';
import { loadMinLines, recordMinLines } from './min-lines.js';
import { ENGINE_VERSION } from './battle.js';
import { ARMS } from './arms.js';
import { KEYS, store } from './storage.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const stars = (n) => `<span class="stars" aria-label="星${n}">${'★'.repeat(n)}<i>${'★'.repeat(3 - n)}</i></span>`;
const outcome = (game) => (game.win ? '勝利' : game.winner === null ? '引き分け' : '敗北');

/**
 * deps: { play(run の中身), showScene(name), myTactic(), options(), pick(value), editTactic(tactic, stageId, line, しばりから), hintTactic(tactic, stageId, しばりから), commandFoe(stageId), openRecord(記録の戦術, stageId), sound(name), openFlow(対戦), openWork(3戦) }
 */
export function createStageScreen({ play, showScene, myTactic, options, pick, editTactic, hintTactic, commandFoe, openRecord, sound, openFlow, openWork }) {
    let progress = loadProgress();
    let selected = null; // 説明を開いているステージの id

    // 星の合計の分母は、上級編が開くまでは12人ぶん
    const total = () => `★${totalStars(progress)}/${(upperOpen(progress) ? STAGES.length : BASE_COUNT) * 3}`;
    const label = () => `勝ち抜き　${total()}`;

    function renderList() {
        progress = loadProgress();
        $('stage-total').textContent = total();
        const upper = upperOpen(progress);
        const done = loadChallenges();
        const marked = loadMarks();
        const fewest = loadMinLines();
        const mark = (id) => {
            const bind = done.includes(id) ? '<small class="bind-mark done">◎ しばり達成</small>' : progress[id] ? '<small class="bind-mark">○ しばりに挑める</small>' : '';
            const command = marked.includes(id) ? '<small class="bind-mark done">◎ 指揮勝ち</small>' : '';
            return bind || command ? `<span class="marks">${bind}${command}</span>` : '';
        };
        const head = (text) => `<li class="stage-head list-head">${text}</li>`;
        // 上級編は、開くまで条件だけを出す（名前も中身も出さない）
        const cards = (upper ? STAGES : STAGES.slice(0, BASE_COUNT)).map((s, i) => {
            const open = isOpen(progress, i);
            return `<li><button type="button" class="stage-card${progress[s.id] ? ' cleared' : ''}" data-stage="${s.id}"${open ? '' : ' disabled'}>
                <span class="no">${s.no}</span>
                <span class="info"><b>${open ? esc(s.title) : '？？？'}</b><span>${open ? esc(s.who) : '前の相手を突破すると挑める'}</span>${mark(s.id)}</span>
                <span class="card-end">${stars(progress[s.id] ?? 0)}${fewest[s.id] ? `<small class="min-lines">最少${fewest[s.id].n}行</small>` : ''}</span>
            </button></li>`;
        });
        const tally = challengeTally(done, progress, upper);
        const bound = tally ? `<small class="bind-count">◎ しばり ${tally.done}/${tally.total}</small>` : '';
        const wins = markTally(marked, progress, upper);
        const commanded = wins ? `<small class="bind-count">◎ 指揮 ${wins.done}/${wins.total}</small>` : '';
        $('stage-list').innerHTML = `${head(`${BASE_COUNT}人抜き${bound}${commanded}`)}${cards.slice(0, BASE_COUNT).join('')}${head('上級編')}${upper
            ? cards.slice(BASE_COUNT).join('') : `<li class="stage-locked">上の${BASE_COUNT}人を全員突破すると開きます</li>`}`;
        // 次に挑む相手が見える位置で開く
        const next = STAGES.find((s, i) => !progress[s.id] && isOpen(progress, i));
        if (next) $('stage-list').querySelector(`[data-stage="${next.id}"]`)?.scrollIntoView({ block: 'center' });
    }

    function openIntro(id) {
        const stage = stageById(id);
        if (!stage || !isOpen(progress, stage.no - 1)) return;
        selected = id;
        $('stage-title').textContent = `${stage.no}. ${stage.title}`;
        $('stage-quote').textContent = `${stage.who}「${stage.quote}」`;
        $('stage-hint').textContent = stage.hint;
        const boost = Object.entries(stage.tactic.boost ?? {}).map(([type, levels]) => `${ARMS[type].name} ${Object.entries(levels).map(([k, n]) => `${BOOST_NAMES[k]}+${n}`).join('・')}`).join('、');
        $('stage-boost').textContent = boost ? `相手の強化：${boost}` : '';
        $('stage-boost').hidden = !boost;
        $('stage-goals').innerHTML = STAR_TEXT.map((text, i) => `<li class="${(progress[id] ?? 0) > i ? 'done' : ''}">★ ${esc(text)}</li>`).join('');
        const best = loadMinLines()[id];
        $('stage-min').hidden = !best;
        $('stage-min-text').textContent = best ? `全勝の最少の行数：${best.n}行` : '';
        $('stage-tactic').innerHTML = options();
        renderBind();
        const dialog = $('stage-dialog');
        if (!dialog.open) dialog.showModal();
    }

    // しばり挑戦の欄：突破した相手にだけ出す。選んだ戦術が条件に合わなければ、合わない所を出して挑めなくする
    function renderBind() {
        const condition = CHALLENGES[selected];
        const open = Boolean(condition && progress[selected]);
        $('stage-bind').hidden = !open;
        if (!open) return;
        const bad = violations(condition, myTactic());
        $('bind-text').textContent = `${loadChallenges().includes(selected) ? '◎ 達成　' : ''}しばり挑戦：${conditionText(condition)}（兵器の強化は使えます・星は変わりません）`;
        $('bind-issues').innerHTML = bad.slice(0, 4).map((v) => `<li><span>× ${esc(v.text)}</span><button type="button" class="tertiary small" data-fix="${v.line}">直す</button></li>`).join('')
            + (bad.length > 4 ? `<li><span>ほかに${bad.length - 4}件</span></li>` : '');
        $('bind-go').disabled = $('bind-instant').disabled = bad.length > 0;
    }

    // foe は、この挑戦を始めたときの相手の戦術。あとで相手を直しても、続きは同じ相手で流す
    const runOf = (stage, tactic, series, index, replay = false) => ({ id: stage.id, index, tactic, series, replay, foe: stage.tactic });
    const stageOf = (state) => ({ ...stageById(state.id), tactic: state.foe });

    function playGame(state, startTick = 0) {
        const stage = stageOf(state);
        play({ tactics: [state.tactic, stage.tactic], seed: stage.seeds[state.index], engine: state.series.engine, names: [state.tactic.name, stage.who], stage: state, startTick });
    }

    // index 戦目の流れ。リプレイが終わったら back() で元の結果に戻る
    function showFlow(state, index, back) {
        const stage = stageOf(state);
        openFlow({
            record: { seed: stage.seeds[index], tactics: [state.tactic, stage.tactic], engine: state.series.engine }, names: [state.tactic.name, stage.who],
            play: (startTick) => { close(); playGame({ ...state, index, replay: true, back }, startTick); }
        });
    }

    // 挑む。instant なら、盤を流さずに3戦の結果を出す
    function challenge(id, tactic, instant = false, bind = false) {
        const stage = stageById(id);
        if (bind && (!progress[id] || violations(CHALLENGES[id], tactic).length > 0)) return;
        const series = judge(stage, tactic);
        const state = { ...runOf(stage, tactic, series, 0), bind };
        $('stage-dialog').close();
        if (instant) {
            sound(series.cleared ? 'win' : 'lose');
            showSeries(state);
        } else playGame(state);
    }

    // 「続きから」。保存の中身が今のステージと合わなければ false
    function resume({ id, index, bind = false }, record, tick) {
        const current = stageById(id);
        if (!current || !Number.isInteger(index) || current.seeds[index] !== record.seed) return false;
        const [tactic, foe] = record.tactics;
        const stage = { ...current, tactic: foe };
        if (bind && (!progress[id] || violations(CHALLENGES[id], tactic).length > 0)) return false;
        play({
            tactics: [tactic, stage.tactic], seed: record.seed, engine: record.engine, names: [tactic.name, stage.who],
            // 前の版で始めた挑戦は、残りの戦いも判定も、その版のまま通す
            stage: { ...runOf(stage, tactic, judge(stage, tactic, record.engine), index), bind: bind === true }, startTick: tick
        });
        return true;
    }

    // 3戦の合間にアプリを閉じても続けられるように、次の戦いを始める前の形で残す（形は対戦中の保存と同じ。勝敗は同じシードから数え直せる）
    function keepNext(state) {
        const index = state.index + 1;
        if (state.replay || index >= state.series.games.length) return;
        const stage = stageOf(state);
        store.saveResume(KEYS.save, {
            kind: 'battle', record: { engine: state.series.engine, seed: stage.seeds[index], tactics: [state.tactic, stage.tactic] }, tick: 0,
            names: [state.tactic.name, stage.who], level: null, stage: { id: state.id, index, ...(state.bind ? { bind: true } : {}) }
        });
    }

    // この挑戦をやめたとき・まとめを出したときは消す（ほかの対戦の保存は残す）
    function forget(state) {
        const save = store.load(KEYS.save);
        if (save?.stage?.id === state.id && JSON.stringify(save.record?.tactics?.[0]) === JSON.stringify(state.tactic)) store.remove(KEYS.save);
    }

    // 1戦が終わったとき（結果を開き直すときも）
    function showResult(state) {
        if (state.back) { state.back(); return; }
        const last = state.replay || state.index >= state.series.games.length - 1;
        if (last) { showSeries(state); return; }
        const stage = stageById(state.id);
        const game = state.series.games[state.index];
        $('stage-result-title').textContent = `${state.bind ? 'しばり　' : ''}第${state.index + 1}戦 ${outcome(game)}`;
        $('stage-result-title').classList.toggle('win', game.win);
        const wins = state.series.games.slice(0, state.index + 1).filter((g) => g.win).length;
        $('stage-result-body').innerHTML = `<p class="result-life">${esc(stage.who)}に ここまで${wins}勝・残り体力 ${Math.max(0, game.life[0])} 対 ${Math.max(0, game.life[1])}</p>`;
        $('stage-result-buttons').innerHTML = `<button type="button" class="primary" data-go="next-game">次の戦いへ</button>
            <button type="button" class="secondary" data-go="summary">まとめて結果</button>
            <button type="button" class="secondary" data-go="flow">試合の流れ</button>
            <button type="button" class="secondary" data-go="edit">戦術を直す</button>`;
        openResult(state);
    }

    let shown = null; // 結果のダイアログが指している対戦
    const failures = {}; // 相手ごとの、続けて突破できなかった回数（保存しない）
    let openedAt = 0; // 結果を開いた時刻。「結果だけ」の二度押しで、結果のボタンまで押さない

    function openResult(state) {
        shown = state;
        const dialog = $('stage-result-dialog');
        if (!dialog.open) {
            dialog.showModal();
            openedAt = performance.now();
        }
        dialog.scrollTop = 0;
    }

    // 3戦の結果を記録する。同じ3戦は1回だけ（結果を開き直しても増えない）
    function commit(state) {
        const { series, tactic } = state;
        if (series.committed) return;
        series.committed = true;
        const stage = stageOf(state);
        const before = progress;
        series.first = !before[stage.id];
        // しばり挑戦は、星と勝ち抜きの保存を変えない
        if (!state.bind) progress = recordStage(progress, stage.id, series.stars);
        else if (series.cleared) recordChallenge(stage.id);
        // 節目の文は、この3戦で初めて届いたときに出す（結果を開き直しても残るように、series に覚える）
        series.notice = state.bind ? '' : !allCleared(before) && allCleared(progress) ? `${STAGES.length}人を全員突破！これで勝ち抜きは制覇です。次は、しばり挑戦・★3・最少の行数に挑めます`
            : !upperOpen(before) && upperOpen(progress) ? `${BASE_COUNT}人を全員突破！上級編が開きました` : '';
        // 最少の行数は、本番の3戦に全勝したときだけ（今の版の対戦）
        if (!state.bind && series.sweep && series.engine === ENGINE_VERSION) series.min = recordMinLines(stage.id, tactic);
        // 突破できなかった回数は、しばり挑戦は数えない
        if (!state.bind) series.fails = countFailures(failures, stage.id, series.cleared);
    }

    // 戦いが決着したとき（結果の窓を出す前）。最後の戦いなら、画面を離れても残るように、ここで記録する
    function settle(state) {
        if (!state.replay && !state.back && state.index >= state.series.games.length - 1) commit(state);
    }

    function showSeries(state) {
        forget(state);
        commit(state);
        const stage = stageOf(state);
        const { series, tactic } = state;
        const { first } = series;
        const best = state.bind ? null : loadMinLines()[stage.id];
        const fewest = series.min ? `<p class="stage-notice">最少の行数を${series.min.before ? `更新：${series.min.before}行 → ` : '記録：'}${series.min.n}行</p>`
            : best ? `<p class="note">この相手に全勝した最少の行数：${best.n}行</p>` : '';
        renderList(); // 窓の後ろの一覧も、今の星に合わせる
        const tip = series.fails >= 2 ? '<p class="note">ヒントは1回で1か所。何度でも使えます</p>' : '';
        $('stage-result-title').textContent = state.bind ? (series.cleared ? 'しばり達成！' : 'しばり失敗') : series.cleared ? '突破！' : '突破ならず';
        $('stage-result-title').classList.toggle('win', series.cleared);
        const rows = series.games.map((g, i) => `<li><span class="${g.win ? 'won' : 'lost'}">第${i + 1}戦 ${outcome(g)}</span>
            <small>${Math.max(0, g.life[0])} 対 ${Math.max(0, g.life[1])}</small>
            <button type="button" class="tertiary small" data-flow="${i}" aria-label="第${i + 1}戦の流れ">流れ</button>
            <button type="button" class="tertiary small" data-watch="${i}" aria-label="第${i + 1}戦を見る">見る</button></li>`).join('');
        const { lines, mix } = report(stage, tactic, series.engine);
        const why = series.sweep ? '' : `<h3 class="list-head">${series.cleared ? '落とした戦いの理由' : '負けた理由'}</h3>
            <ul class="stage-report">${lines.map((t) => `<li>${esc(t)}</li>`).join('') || '<li>あと一歩。行の順番や数を変えてみよう</li>'}</ul>`;
        const goals = !state.bind && series.sweep && series.stars < 3 ? `<p class="note">次の星：${esc(STAR_TEXT[2])}（今は${tactic.rules.length}行）</p>` : '';
        $('stage-result-body').innerHTML = `<p class="result-life">${esc(stage.who)}に ${series.wins}勝　${state.bind ? `しばり：${esc(conditionText(CHALLENGES[stage.id]))}` : stars(series.stars)}</p>
            ${series.notice ? `<p class="stage-notice">${esc(series.notice)}</p>` : ''}${fewest}<ul class="stage-games">${rows}</ul>${goals}${why}${tip}
            <h3 class="list-head">相手が出した兵器</h3>
            <p class="stage-mix">${mix.map((m) => `<span>${esc(ARMS[m.type].name)} ${m.percent}%</span>`).join('') || '<span>なし</span>'}</p>`;
        const next = STAGES[stage.no];
        const forward = !state.bind && series.cleared && next && isOpen(progress, stage.no) ? `<button type="button" class="${first || series.stars === 3 ? 'primary' : 'secondary'}" data-go="next-stage">次の相手へ</button>` : '';
        $('stage-result-buttons').innerHTML = `${forward}
            <button type="button" class="${series.cleared ? 'secondary' : 'primary'}" data-go="edit">戦術を直す</button>
            ${series.cleared ? '' : '<button type="button" class="secondary" data-go="hint">ヒントを探す</button>'}
            <button type="button" class="secondary" data-go="retry">もう一度挑む</button>
            <button type="button" class="secondary" data-go="work">行ごとの働き</button>`;
        openResult(state);
    }

    function close() {
        $('stage-result-dialog').close();
    }

    $('stage-list').addEventListener('click', (event) => {
        const card = event.target.closest('[data-stage]');
        if (!card || card.disabled) return;
        sound('select');
        openIntro(card.dataset.stage);
    });
    $('stage-tactic').addEventListener('change', (event) => { pick(event.target.value); renderBind(); sound('select'); });
    $('bind-go').addEventListener('click', () => challenge(selected, myTactic(), false, true));
    $('bind-instant').addEventListener('click', () => challenge(selected, myTactic(), true, true));
    $('bind-issues').addEventListener('click', (event) => {
        const line = event.target.closest('[data-fix]')?.dataset.fix;
        if (line === undefined) return;
        $('stage-dialog').close();
        editTactic(myTactic(), selected, Number(line), true);
    });
    $('stage-go').addEventListener('click', () => challenge(selected, myTactic()));
    $('stage-instant').addEventListener('click', () => challenge(selected, myTactic(), true));
    $('stage-edit').addEventListener('click', () => { $('stage-dialog').close(); editTactic(myTactic(), selected); });
    $('stage-min-open').addEventListener('click', () => {
        const best = loadMinLines()[selected];
        if (!best) return;
        $('stage-dialog').close();
        sound('select');
        openRecord(best.tactic, selected);
    });
    $('stage-command').addEventListener('click', () => { $('stage-dialog').close(); sound('select'); commandFoe(selected); });
    $('stage-close').addEventListener('click', () => { $('stage-dialog').close(); sound('cancel'); });

    $('stage-result-dialog').addEventListener('click', (event) => {
        if (event.detail > 0 && performance.now() - openedAt < 450) event.stopPropagation();
    }, true);
    $('stage-result-buttons').addEventListener('click', (event) => {
        const go = event.target.closest('[data-go]')?.dataset.go;
        if (!go || !shown) return;
        const state = shown;
        if (go === 'work') { // 3戦の合計。結果は開いたまま
            const stage = stageOf(state);
            openWork({
                records: stage.seeds.map((seed) => ({ seed, tactics: [state.tactic, stage.tactic], engine: state.series.engine })), tactic: state.tactic,
                edit: (line) => { close(); editTactic(state.tactic, state.id, line, state.bind); }
            });
            return;
        }
        if (go === 'flow') { showFlow(state, state.index, () => showResult(state)); return; } // 結果は開いたまま
        close();
        if (go === 'edit' || go === 'hint') forget(state);
        if (go === 'next-game') playGame({ ...state, index: state.index + 1 });
        else if (go === 'summary') showSeries(state);
        else if (go === 'edit') editTactic(state.tactic, state.id, undefined, state.bind);
        else if (go === 'hint') hintTactic(state.tactic, state.id, state.bind);
        else if (go === 'retry') { showScene('stages'); openIntro(state.id); }
        else if (go === 'next-stage') { showScene('stages'); openIntro(STAGES[stageById(state.id).no].id); }
    });
    $('stage-result-body').addEventListener('click', (event) => {
        const flow = event.target.closest('[data-flow]');
        if (flow && shown) {
            const state = shown;
            showFlow(state, Number(flow.dataset.flow), () => showSeries(state));
            return;
        }
        const button = event.target.closest('[data-watch]');
        if (!button || !shown) return;
        const state = shown;
        close();
        playGame({ ...state, index: Number(button.dataset.watch), replay: true });
    });
    $('stage-result-list').addEventListener('click', () => { if (shown) forget(shown); close(); showScene('stages'); });

    return { label, renderList, openIntro, showResult, resume, keepNext, settle, close };
}
