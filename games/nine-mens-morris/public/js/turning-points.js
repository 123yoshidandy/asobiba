// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * 終局のあとの見返しで、評価が大きく動いた手（分かれ目）に印を付ける
 * ゲームごとの違いは、渡す関数（judge：1手の点数付け、describe：手の呼び名）だけ。画面だけのもので、保存も送信もしない
 * 計算は見返している間だけ、1手ずつ少しずつ進める（乱数は使わない）
 */

const DECIDED = 50000;      // この点を超えたら、読みで勝ち負けが決まった手
const MAX_MARKS = 3;

// 1手の良し悪し。印を付けないなら null。bestScore・score は、指した人から見た点
export function classify({ bestScore, score }, threshold) {
    const loss = bestScore - score;
    if (!(loss > 0)) return null;
    if (bestScore > DECIDED) return score > DECIDED ? null : { kind: 'missedWin', rank: 2, loss };
    if (score < -DECIDED) return bestScore < -DECIDED ? null : { kind: 'losing', rank: 2, loss };
    return loss >= threshold ? { kind: 'drop', rank: 1, loss } : null;
}

// 勝ちを逃した手・負けになった手を先に（早い手から）、ほかは点の下がりが大きい順で最大3手。並びは手順の順
// 同じ人が続けて勝ちを逃したときは、最初の1手だけにする
export function pickTurningPoints(judged, threshold) {
    const missing = new Set();      // 勝ちを逃し続けている人
    const found = [];
    for (const move of judged) {
        if (!move) continue;
        const kind = classify(move, threshold);
        const again = kind?.kind === 'missedWin' && missing.has(move.seat);
        if (kind?.kind === 'missedWin') missing.add(move.seat);
        else missing.delete(move.seat);
        if (kind && !again) found.push({ ...move, ...kind });
    }
    // 勝ち負けが決まった手の点の差は、大小を比べない
    const size = (move) => (move.rank === 2 ? 0 : move.loss);
    return found
        .sort((a, b) => b.rank - a.rank || size(b) - size(a) || a.index - b.index)
        .slice(0, MAX_MARKS)
        .sort((a, b) => a.index - b.index);
}

// steps：はじめから終わりまでの局面。judge(局面, 次の局面) → { seat, played, best, bestScore, score } | null
export function createAnalysis({ steps, judge, threshold }) {
    const judged = [];
    const total = Math.max(0, steps.length - 1);
    let done = 0;
    let marks = total ? null : [];
    return {
        total,
        get done() { return done; },
        get marks() { return marks; },
        // 1手だけ調べる
        step() {
            if (marks) return false;
            const index = done++;
            const from = steps[index];
            const to = steps[index + 1];
            try {
                // 途中が抜けている（オンラインでつなぎ直した）ところは、調べない
                const result = to.ply === from.ply + 1 ? judge(from, to) : null;
                if (result) judged.push({ ...result, index, ply: from.ply });
            } catch (error) {
                console.error(error);
            }
            if (done >= total) marks = pickTurningPoints(judged, threshold);
            return !marks;
        }
    };
}

// review-kit の見返しから、すべての局面を取り出す（見ている位置は元に戻す）
export function framesOf(review, view, fill) {
    const at = review.status(view, Boolean(fill))?.ply ?? view.ply;
    review.step(-1e9, fill);
    const frames = [review.apply(view)];
    for (;;) {
        review.step(1);
        const frame = review.apply(view);
        if (frame.ply <= frames.at(-1).ply) break;
        frames.push(frame);
    }
    review.step(-1e9);
    while (review.apply(view).ply < at) review.step(1);
    return frames;
}

export function markText(mark, { who, played, best }) {
    const reason = mark.kind === 'missedWin' ? '勝ちを決められる手があったようです。'
        : mark.kind === 'losing' ? 'この手で、相手に勝ち筋ができたようです。' : '';
    return `${mark.index + 1}手目 ${who}の${played}：${reason}ここでは${best}のほうがよかったかもしれません。`;
}

const STYLE = '.tp{flex:none;display:flex;flex-direction:column;gap:2px;width:100%;max-width:520px;margin:0 auto;color:var(--text,#fff);font-size:12px;line-height:1.45}'
    + '.tp[hidden]{display:none}.tp-head{display:flex;align-items:center;justify-content:space-between;gap:8px}'
    + '.tp-status{min-width:0;margin:0;color:var(--muted,#ccc);font-weight:700}'
    + '.tp-next{flex:none;min-height:36px;padding:0 12px;border:1px solid var(--gold-light,#ffe28a);border-radius:9px;background:none;color:var(--gold-light,#ffe28a);font:700 13px/1 system-ui,sans-serif;cursor:pointer;touch-action:manipulation}'
    + '.tp-next:disabled{opacity:.35;cursor:default}'
    + '.tp-track{position:relative;height:22px;margin:0 12px;background:linear-gradient(currentColor,currentColor) center/100% 2px no-repeat;color:var(--muted,#ccc)}'
    + '.tp-now{position:absolute;top:3px;width:3px;height:16px;margin-left:-1.5px;background:var(--text,#fff)}'
    + '.tp-mark{position:absolute;top:0;width:24px;height:22px;margin-left:-12px;padding:0;border:none;background:none;color:var(--gold-light,#ffe28a);font:400 21px/22px system-ui,sans-serif;cursor:pointer}'
    + '.tp-mark b{position:absolute;inset:0;color:#1a1200;font:800 10px/22px system-ui,sans-serif}'
    + '.tp-text{margin:0;min-height:2.9em;font-weight:700}'
    + '@media (orientation:landscape) and (max-height:520px){.tp{font-size:11px}.tp-text{min-height:0}.tp-next{min-height:30px}}';

// 見返しの下に出す欄。root：置き場所、jump(手の番号)：その局面へ移る、onDone：調べ終わったとき
export function createTurningPoints({ root, judge, threshold, describe, jump, onDone, schedule = (fn) => setTimeout(fn, 16), cancel = clearTimeout }) {
    let analysis = null;
    let steps = [];
    let timer = null;
    let panel = null;
    let index = 0;
    let visible = false;
    let painted = false;

    const stop = () => {
        if (timer !== null) cancel(timer);
        timer = null;
    };

    function build() {
        const doc = globalThis.document;
        if (!doc.getElementById('tp-style')) {
            const style = doc.createElement('style');
            style.id = 'tp-style';
            style.textContent = STYLE;
            doc.head.appendChild(style);
        }
        panel = doc.createElement('div');
        panel.className = 'tp';
        panel.innerHTML = '<div class="tp-head"><p class="tp-status"></p><button type="button" class="tp-next">次の分かれ目へ</button></div>'
            + '<div class="tp-track"><span class="tp-now" aria-hidden="true"></span></div><p class="tp-text" role="status" aria-live="polite"></p>';
        panel.addEventListener('click', (event) => {
            const marks = analysis?.marks;
            const button = event.target.closest('button');
            if (!marks?.length || !button) return;
            const target = button.dataset.at !== undefined ? Number(button.dataset.at) : (marks.find(m => m.index > index) ?? marks[0]).index;
            jump(target);
        });
        root().appendChild(panel);
    }

    function paint(note) {
        if (!panel) build();
        panel.hidden = false;
        const status = panel.querySelector('.tp-status');
        const track = panel.querySelector('.tp-track');
        const text = panel.querySelector('.tp-text');
        const next = panel.querySelector('.tp-next');
        track.hidden = next.hidden = Boolean(note);
        if (note) {
            status.textContent = note;
            text.textContent = '';
            return;
        }
        const marks = analysis.marks;
        const percent = (i) => `${analysis.total ? (i / analysis.total) * 100 : 0}%`;
        status.textContent = !marks ? `分かれ目をさがしています… ${analysis.done}/${analysis.total}`
            : marks.length ? `◆は分かれ目（${marks.length}か所）` : '目立った分かれ目はありませんでした';
        next.disabled = !marks?.length;
        panel.querySelector('.tp-now').style.left = percent(index);
        if (marks && !painted) {
            painted = true;
            marks.forEach((mark, k) => {
                const button = globalThis.document.createElement('button');
                button.type = 'button';
                button.className = 'tp-mark';
                button.dataset.at = String(mark.index);
                button.style.left = percent(mark.index);
                button.setAttribute('aria-label', `分かれ目${k + 1}（${mark.index + 1}手目の前の局面へ）`);
                button.innerHTML = `<span aria-hidden="true">◆<b>${k + 1}</b></span>`;
                track.appendChild(button);
            });
        }
        const here = marks?.find(m => m.index === index);
        const message = here ? markText(here, describe(here, steps[here.index], steps[here.index + 1])) : '';
        if (text.textContent !== message) text.textContent = message;
    }

    function tick() {
        timer = null;
        if (!visible || !analysis) return;
        const more = analysis.step();
        paint();
        if (more) timer = schedule(tick);
        else onDone?.();
    }

    const api = {
        // 見返している間、描くたびに呼ぶ。load() は全部の局面（1回だけ呼ぶ）。note があれば、調べずに理由を出す
        show({ load, at, note = null }) {
            visible = true;
            if (note) return paint(note);
            if (!analysis) {
                steps = load();
                analysis = createAnalysis({ steps, judge, threshold });
                painted = false;
            }
            index = at;
            paint();
            if (timer === null && !analysis.marks) timer = schedule(tick);
        },
        // 見返しを閉じた（計算を止める。調べた所は残す）
        hide() {
            visible = false;
            stop();
            if (panel) panel.hidden = true;
        },
        // 別の対局・待った
        reset() {
            api.hide();
            analysis = null;
            steps = [];
            panel?.querySelectorAll('.tp-mark').forEach(button => button.remove());
        },
        // その手数の局面が分かれ目の手の前なら、その印（盤に一番の手を出す）
        markAt(ply) {
            return (visible && analysis?.marks?.find(m => m.ply === ply)) || null;
        }
    };
    return api;
}
