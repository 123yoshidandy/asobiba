/**
 * 手ほどきの画面：課の一覧 → エディタで直す（上に案内）→ 対戦を見る → できた・まだ
 * エディタと対戦の再生は main.js のものを使う。直している戦術は、課ごとにこの画面が持つ（保存した戦術は変えない）
 */

import { LESSONS, LESSON_SEED, lessonById, loadDone, markDone, nextLesson } from './lessons.js';
import { observe, summarize } from './report.js';
import { normalizeTactic } from './rules.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 合格できなかったときの1文目。引き分けは、どちらの陣地も削り合った場合もある
export const verdictText = (tally) => (tally.winner !== null ? '負け。'
    : tally.ownRaids === 0 ? '引き分け。敵の陣地を削れていません。' : '引き分け。陣地の体力が同じでした。');

/**
 * deps: { edit(tactic, lessonId), play(options), finish(tactic), leave(), sound(name) }
 *   finish は、作った戦術を保存して勝ち抜きへ進む。保存できなければ理由の文を返す
 */
export function createLessonScreen({ edit, play, finish, leave, sound }) {
    const drafts = new Map(); // 課ごとの直しかけ（このページを開いている間だけ）
    let shown = null;         // 結果のダイアログが指している { id, tactic }

    function open() {
        const done = loadDone();
        const next = nextLesson(done); // 次に進む課に印を付ける
        $('lesson-list').innerHTML = LESSONS.map((l, i) => `<li><button type="button" class="stage-card${done.includes(l.id) ? ' cleared' : ''}${l === next ? ' next' : ''}" data-lesson="${l.id}">
            <span class="no">${i + 1}</span><span class="info"><b>${esc(l.title)}</b></span><span class="stars">${done.includes(l.id) ? '✓' : l === next ? '次' : ''}</span></button></li>`).join('');
        const dialog = $('lesson-dialog');
        if (!dialog.open) dialog.showModal();
        $('lesson-list').querySelector?.('.next')?.scrollIntoView({ block: 'nearest' });
    }

    function start(id) {
        const lesson = lessonById(id);
        const no = LESSONS.indexOf(lesson) + 1;
        $('lesson-title').textContent = `手ほどき ${no}. ${lesson.title}`;
        $('lesson-task').textContent = lesson.task;
        $('lesson-how').textContent = `直す所：${lesson.guide}`;
        edit(drafts.get(id) ?? lesson.start, id);
    }

    // 戦いが決着したとき（結果の窓を出す前）。合格は、画面を離れても残るように、ここで記録する
    function settle(id, winner) {
        if (winner === 0) markDone(id);
    }

    // エディタで直した戦術で、決まったシードの対戦を流す
    function challenge(id, tactic) {
        const lesson = lessonById(id);
        drafts.set(id, tactic);
        play({ tactics: [tactic, lesson.foe], seed: LESSON_SEED, names: ['あなた', lesson.foe.name], lesson: id });
    }

    function showResult(id, tactic) {
        const lesson = lessonById(id);
        const tally = observe({ seed: LESSON_SEED, tactics: [tactic, lesson.foe] });
        const won = tally.winner === 0;
        if (won) markDone(id);
        shown = { id, tactic };
        const last = LESSONS.indexOf(lesson) === LESSONS.length - 1;
        const { lines } = summarize([tally], tactic);
        const reasons = won ? [lesson.why] : [
            verdictText(tally),
            // 陣地に届かなかったことがあれば、それを先に伝える
            lines.find((t) => t.includes('陣地を削れない') || t.includes('敵陣に着けなかった')) ?? lines[0] ?? '案内の「直す所」をもう一度確かめよう。'
        ];
        $('lesson-result-title').textContent = won ? 'できた！' : 'まだ';
        $('lesson-result-title').classList.toggle('win', won);
        $('lesson-result-body').innerHTML = reasons.map((t) => `<p class="lesson-reason">${esc(t)}</p>`).join('');
        const button = (go, label, cls) => `<button type="button" class="${cls}" data-go="${go}">${label}</button>`;
        $('lesson-result-buttons').innerHTML = !won ? button('fix', '直す', 'primary') + button('again', 'もう一度見る', 'secondary')
            : (last ? button('finish', '戦術を保存して、勝ち抜きの1人目へ', 'primary') : button('next', '次の課へ', 'primary')) + button('fix', '直してみる', 'secondary');
        const dialog = $('lesson-result-dialog');
        if (!dialog.open) dialog.showModal();
    }

    $('lesson-list').addEventListener('click', (event) => {
        const card = event.target.closest('[data-lesson]');
        if (!card) return;
        $('lesson-dialog').close();
        sound('select');
        start(card.dataset.lesson);
    });
    $('lesson-close').addEventListener('click', () => { $('lesson-dialog').close(); sound('cancel'); });
    $('lesson-result-buttons').addEventListener('click', (event) => {
        const go = event.target.closest('[data-go]')?.dataset.go;
        if (!go || !shown) return;
        const { id, tactic } = shown;
        $('lesson-result-dialog').close();
        if (go === 'fix') start(id);
        else if (go === 'again') challenge(id, tactic);
        else if (go === 'next') start(LESSONS[LESSONS.findIndex((l) => l.id === id) + 1].id);
        else finish(tactic);
    });
    $('lesson-result-list').addEventListener('click', () => { $('lesson-result-dialog').close(); leave(); open(); });

    return {
        open, start, challenge, settle, showResult,
        keep: (id, tactic) => drafts.set(id, tactic),
        // 始めの戦術から直してあるか（直していなければ、「最初に戻す」は確かめない）
        edited(id, tactic) {
            try {
                return JSON.stringify(normalizeTactic(tactic)) !== JSON.stringify(normalizeTactic(lessonById(id).start));
            } catch {
                return true;
            }
        },
        reset(id) { drafts.delete(id); start(id); }
    };
}
