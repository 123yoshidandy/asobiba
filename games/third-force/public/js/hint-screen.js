/**
 * ヒントの窓：直し方を探している間の進み具合と「やめる」、勧めの表示と「直しを入れる」
 * 「入れて、次を探す」は、窓を閉じずに直しを入れて続けて探す。確かめの戦いは毎回同じ（cpu-suggest.js の HINT_SEEDS.check）なので、
 * 最初の戦術からの勝ち数を並べて比べられる
 * 探すたびに Worker を1つ作り、やめる・窓を閉じるで止める
 */

import { advise, advisePair, adviceKey, createAdviceSlot, runSliced } from './cpu-suggest.js';
import { conditionText } from './challenges.js';
import { runInWorker } from './worker-run.js';

const createWorker = () => new Worker(new URL('./hint-worker.js', import.meta.url), { type: 'module' });
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const record = (t) => `${t.wins}勝${t.losses}敗${t.draws ? `${t.draws}分` : ''}`;

// 続けて入れた直し（入れた順）。まだなければ空
export const doneHtml = (done) => (done.length
    ? `<p class="note">入れた直し</p><ol class="hint-done">${done.map((text) => `<li>${esc(text)}</li>`).join('')}</ol>` : '');

// 勧めの中身。2か所の組は、入れる順に2つ並べる
export const changeHtml = (change) => `<ul class="hint-line">${(change.changes ?? [change]).map((c, i, all) =>
    `<li><b>${all.length > 1 ? `${i + 1}. ` : ''}${esc(c.text)}</b>${c.detail ? `<small>${esc(c.detail)}</small>` : ''}</li>`).join('')}</ul>`;

// 確かめの戦いの成績。続けて探したとき（first がある）は、最初の戦術・今・直した後を並べる
export const recordHtml = (games, first, before, after) => `<p class="import-text">確かめの${games}戦<br>${first
    ? `最初：${record(first)}<br>今：${record(before)}` : `直す前：${record(before)}`}<br>直した後：${record(after)}</p>`;

/**
 * deps: { editor, rival()（{ name, tactic }）, condition()（しばりの条件か null）, toast(text), sound(name) }
 */
export function createHintScreen({ editor, rival, condition, toast, sound }) {
    const slot = createAdviceSlot();
    let job = null;
    let shownAt = 0; // ボタンを出し替えた時刻。押すつもりのない2度目のタップを受けない
    let done = [];   // この窓で続けて入れた直し
    let first = null; // 続けて探し始める前の戦術の成績
    let pending = null; // 今の勧め { text, before }
    const tooSoon = () => performance.now() - shownAt < 450;

    function stop() {
        if (!job) return;
        job.cancelled = true;
        job.stop?.();
        job = null;
    }

    // pair なら、2か所を組にして探す
    function search(current, pair, tactic, opponent, cond, onProgress) {
        const here = () => runSliced((pair ? advisePair : advise)(tactic, opponent, cond), current, onProgress);
        return new Promise((resolve, reject) => {
            current.stop = runInWorker(createWorker, { id: 1, type: pair ? 'pair' : 'advise', tactic, opponent, condition: cond }, {
                onData: (data, end) => {
                    if (current.cancelled) return;
                    if (data.progress) { onProgress(data.progress); return; }
                    end();
                    if (data.error) reject(new Error(data.error));
                    else resolve(data.result);
                },
                // Worker が使えない環境（モジュールを読めない・始まらない）では、こちらで少しずつ進める
                onFail: () => here().then(resolve, reject)
            });
        });
    }

    // more がなければ（直した後が確かめを全勝するときは、次を探しても出ない）、「入れる」だけにする
    const showApply = (found, more = found) => {
        $('hint-apply').hidden = !found;
        $('hint-next').hidden = !more;
        $('hint-pair').hidden = true;
        $('hint-apply').className = more ? 'secondary' : 'primary';
    };

    function finish(html, found, more) {
        $('hint-body').innerHTML = html;
        showApply(found, more);
        $('hint-close').textContent = '閉じる';
        shownAt = performance.now();
    }

    function open() {
        done = [];
        first = null;
        look();
    }

    // 今の戦術の直し方を探す。窓が開いていれば、そのまま中身を入れ替える
    async function look(pair = false) {
        let tactic;
        try { tactic = editor.normalized(); } catch (error) { toast(error.message); sound('error'); return; }
        const { name, tactic: opponent } = rival();
        const cond = condition();
        stop();
        slot.clear();
        const current = job = { cancelled: false, stop: null };
        $('hint-body').innerHTML = `${doneHtml(done)}<p class="import-text">「${esc(name)}」を相手に、${pair ? '2か所を組にした' : done.length ? '次の1か所の' : '1か所の'}直し方を探しています…</p>
            ${pair ? '<p class="note">時間がかかります（30秒から2分ほど）。「やめる」でいつでも止められます</p>' : ''}
            ${cond ? `<p class="note">しばり（${esc(conditionText(cond))}）を守る直しだけを探します</p>` : ''}
            <progress id="hint-progress" class="hint-progress" max="1" value="0" aria-label="進み具合"></progress>
            <p id="hint-count" class="note">準備しています</p>`;
        showApply(false);
        $('hint-close').textContent = 'やめる';
        shownAt = performance.now();
        if (!$('hint-dialog').open) {
            $('hint-dialog').showModal();
            sound('select');
        }
        try {
            const result = await search(current, pair, tactic, opponent, cond, ({ done: played, total }) => {
                if (current.cancelled) return;
                $('hint-progress').max = total;
                $('hint-progress').value = played;
                $('hint-count').textContent = `${total} 戦のうち ${played} 戦`;
            });
            if (current.cancelled || !result) return;
            job = null;
            if (result.status === 'blocked') {
                finish('<p class="import-text">しばりの条件に合わない行があります。先に直してから、もう一度押してください。</p>', false);
                return;
            }
            if (result.perfect) {
                finish(`${doneHtml(done)}<p class="import-text">「${esc(name)}」を相手に、今の戦術は確かめの${result.games}戦を全部勝っています。行を減らしても勝てるか、試してみよう。</p>`, false);
                return;
            }
            if (result.status !== 'found') {
                const where = pair ? '1か所でも、2か所の組でも' : '1か所では';
                const rest = pair ? '「行ごとの働き」を見て組み直してみよう。' : '2か所を組にすると、見つかることがあります。';
                finish(done.length
                    ? `${doneHtml(done)}<p class="import-text">これ以上、勝ちが増える直し方は、${where}見つかりませんでした。入れた直しは残ります。${rest}</p>`
                    : `<p class="import-text">「${esc(name)}」への勝ちが増える直し方は、${where}見つかりませんでした。${rest}</p>`, false);
                $('hint-pair').hidden = pair; // 自動では始めない
                return;
            }
            const { change, before, after, games } = result;
            slot.put(change, adviceKey(tactic, opponent, cond));
            pending = { text: (change.changes ?? [change]).map((c) => c.text).join('、続けて '), before };
            finish(`${doneHtml(done)}<p class="import-text">「${esc(name)}」を相手に、${done.length ? '次に' : ''}直すなら${change.changes ? 'この2か所（まとめて入れます）' : 'ここ'}：</p>
                ${changeHtml(change)}
                ${recordHtml(games, first, before, after)}
                <p class="note">本番とは別の戦いで確かめた成績です。</p>`, true, after.wins < games);
            sound('notify');
        } catch (error) {
            if (current.cancelled) return;
            job = null;
            finish(`${doneHtml(done)}<p class="import-text">${esc(error.message)}</p>`, false);
        }
    }

    // next なら、窓を閉じずに次の直し方を探す
    function apply(next = false) {
        if (tooSoon()) return;
        let tactic;
        try { tactic = editor.normalized(); } catch (error) { toast(error.message); sound('error'); return; }
        const change = slot.take(tactic, rival().tactic, condition());
        showApply(false);
        if (!$('hint-dialog').open) return;
        if (!change) {
            $('hint-dialog').close();
            toast('戦術か相手が変わりました。もう一度「ヒント」を押してください');
            return;
        }
        if (!next) $('hint-dialog').close();
        editor.applyHint(change);
        sound('place');
        if (!next) return;
        done.push(pending.text);
        first ??= pending.before;
        look();
    }

    function close() {
        stop();
        slot.clear();
        if ($('hint-dialog').open) $('hint-dialog').close();
    }

    $('hint').addEventListener('click', open);
    $('hint-apply').addEventListener('click', () => apply());
    $('hint-next').addEventListener('click', () => apply(true));
    $('hint-pair').addEventListener('click', () => { if (!tooSoon()) look(true); });
    // 「入れて、次を探す」の二度押しで、探し始めた直後の「やめる」を押さない
    $('hint-close').addEventListener('click', (event) => {
        if (event.detail > 0 && tooSoon()) return;
        close();
        sound('cancel');
    });
    // 戻るボタンや Esc で閉じたときも、探すのをやめる
    $('hint-dialog').addEventListener('close', () => { stop(); slot.clear(); });

    return { open, close };
}
