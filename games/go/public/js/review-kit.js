// packages/review-kit 0.1.0 からコピーしたファイル。ここでは直さず、packages/review-kit で直してから同期する
/**
 * 終局のあとに、手順を1手ずつ見返すための部品
 * 画面に届いたビューを手数ごとに積み、前後に動いて過去の局面を返す。画面だけのもので、保存も送信もしない
 * 出来事（events）から盤を組み直さないので、長い対局でも、オンラインでも使える
 */

// fields：局面ごとに残すビューの項目（盤など。残りの項目は、今のビューのものを使う）。plyOf：ビューの手数
export function createReview({ fields, plyOf = (view) => view.ply }) {
    let frames = [];      // { ply, data }。手数の小さい順
    let at = null;        // 見返している局面の手数（null は最後の局面＝今の表示）
    let filled = false;   // はじめの方の局面を作り直したか

    const toFrame = (view) => ({ ply: plyOf(view), data: Object.fromEntries(fields.map(field => [field, view[field]])) });
    // 同じ手数より後の局面は捨てて積む（待った・別の対局。同じ手数の投了などは置き換える）
    const push = (list, view) => {
        const frame = toFrame(view);
        while (list.length && list.at(-1).ply >= frame.ply) list.pop();
        list.push(frame);
    };
    const indexAt = () => (at === null ? frames.length - 1 : frames.findIndex(frame => frame.ply === at));

    // 「続きから」の対局は、届いた局面より前がない。fill（はじめからのビューの一覧を返す）で、1回だけ埋める
    const fillHead = (fill) => {
        if (filled || !fill || !frames.length || frames[0].ply === 0) return;
        filled = true;
        try {
            const head = [];
            (fill() ?? []).forEach(view => { if (plyOf(view) < frames[0].ply) push(head, view); });
            frames = head.concat(frames);
        } catch (error) {
            console.error(error);   // 作れなければ、届いた所から見返す
        }
    };

    return {
        // 別の対局を始めるときに呼ぶ
        reset() {
            frames = [];
            at = null;
            filled = false;
        },

        // ビューを描くたびに呼ぶ
        record(view) {
            push(frames, view);
            if (!view.over) at = null;
        },

        // delta 手進む（負なら戻る）
        step(delta, fill) {
            if (!frames.length) return;
            fillHead(fill);
            const last = frames.length - 1;
            const next = Math.max(0, Math.min(last, indexAt() + delta));
            at = next === last ? null : frames[next].ply;
        },

        // 画面に出すビュー（見返していなければ、view のまま）
        apply(view) {
            if (!view.over || at === null) return view;
            const frame = frames[indexAt()];
            return frame ? { ...view, ...frame.data } : view;
        },

        // ボタンと手数の表示に使う。終局していないとき・見返すものがないときは null
        // canFill：はじめの方の局面を作り直せる（端末の中の対局）
        status(view, canFill = false) {
            if (!view.over || !frames.length) return null;
            const total = frames.at(-1).ply;
            const ply = at ?? total;
            const canBack = ply > frames[0].ply || (canFill && !filled && frames[0].ply > 0);
            const reviewing = at !== null;
            return canBack || reviewing ? { ply, total, reviewing, canBack, canForward: reviewing } : null;
        }
    };
}

// 保存した記録（persist() の形）を、はじめから1手ずつ進めて、各局面のビューを返す
export function replayViews(Game, { players, options = {}, commands }, toView) {
    const game = Game.replay(players, options, []);
    const views = [toView(game)];
    for (const { playerId, command, ms = 0 } of commands) {
        const ok = command?.type === 'timeout' ? game.timeout(playerId, ms) : game.applyCommand(playerId, command, ms);
        if (!ok) break;
        views.push(toView(game));
    }
    return views;
}

export const reviewLabel = ({ ply, total }) => `${ply} / ${total}手`;

const BUTTONS = { '-1': { mark: '‹', label: '前の手を見る' }, 1: { mark: '›', label: '次の手を見る' } };
const enabled = (status, delta) => Boolean(status && (delta < 0 ? status.canBack : status.canForward));

// 画面を作り直す所に置くボタン（delta は -1 か 1）
export const reviewButtonHtml = (delta, status) => `<button type="button" class="rv-btn" data-review="${delta}" aria-label="${BUTTONS[delta].label}"${enabled(status, delta) ? '' : ' disabled'}>${BUTTONS[delta].mark}</button>`;

// HTML に置いたボタン（class="rv-btn" data-review）の表示を合わせる
export function paintReviewButtons(root, status) {
    root.querySelectorAll('[data-review]').forEach(button => {
        button.hidden = !status;
        button.disabled = !enabled(status, Number(button.dataset.review));
    });
}

// クリックが見返しのボタンなら、進む手数（-1 か 1）。違えば 0
export const reviewStepOf = (event) => Number(event.target.closest?.('[data-review]')?.dataset.review) || 0;

const STYLE = '.rv-btn{display:grid;place-items:center;flex:none;width:44px;height:44px;padding:0 0 4px;border:none;border-radius:10px;font:700 28px/1 system-ui,sans-serif;color:inherit;background:rgba(255,255,255,.14);cursor:pointer;touch-action:manipulation}.rv-btn:disabled{opacity:.3;cursor:default}.rv-btn[hidden]{display:none}'
    // .rv-row：対局者の欄などを‹ ›で挟む入れ物。ボタンは高さに数えないので、出しても行の高さは変わらない
    + '.rv-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto;grid-template-areas:"b m f";align-items:center;min-width:0;max-width:100%}'
    + '.rv-row>:not(.rv-btn){grid-area:m;min-width:0;max-width:100%}'
    + '.rv-row>.rv-btn{grid-area:b;margin:-22px 6px -22px 0}.rv-row>.rv-btn[data-review="1"]{grid-area:f;margin:-22px 0 -22px 6px}'
    // 低い横向き（欄が縦に並ぶ）では、ボタンを下に並べる
    + '@media (orientation:landscape) and (max-height:520px){.rv-row{grid-template-columns:auto auto;grid-template-areas:"m m" "b f";justify-content:center}'
    + '.rv-row>.rv-btn,.rv-row>.rv-btn[data-review="1"]{margin:6px 6px 0}}';

if (globalThis.document?.head?.appendChild) {
    const style = globalThis.document.createElement('style');
    style.textContent = STYLE;
    globalThis.document.head.appendChild(style);
}
