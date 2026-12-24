// packages/puzzle-kit 0.12.2 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * 遊び方の図（ルールの例の小さな盤面）
 * 種類の examples（形は puzzles/registry.js の先頭のコメント）を、種類の render で、読むだけ（readOnly）の盤面に描く
 * まちがいの印と完成の色は、種類の check から付ける（図と判定が食い違わない）。図は飾りなので、意味は説明の行の文字で伝える
 *
 *   examplesHtml(type, ruleIndex)  rules の ruleIndex 段落のあとに置く図の入れ物（HTML の文字列）。h3 は作らない（遊び方のタブが増えるため）
 *   renderExamples(root, type)     root の中の [data-pic] に盤面を描く。DOM に触れるのはこれだけ
 */

// 説明の行の頭の印（色だけで区別しないよう、記号と文字を付ける）
export const VERDICT_LABELS = { ok: '○ よい', ng: '✕ だめ' };
// 盤面の入れ物の大きさの既定（px。種類の render が、この中に収まる大きさで描く）
export const EXAMPLE_SIZE = [120, 120];

const escape = (text) => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// 例を置く段落（rule がない・範囲の外なら最後の段落）
export const ruleOf = (type, example) => {
    const last = type.rules.length - 1;
    return Number.isInteger(example.rule) && example.rule >= 0 && example.rule <= last ? example.rule : last;
};

export function examplesHtml(type, ruleIndex) {
    return (type.examples ?? []).map((example, i) => {
        if (ruleOf(type, example) !== ruleIndex) return '';
        const mark = VERDICT_LABELS[example.verdict] ? `<span class="pic-mark ${example.verdict}">${VERDICT_LABELS[example.verdict]}</span>` : '';
        return `<div class="pic" data-pic="${i}"><div class="pic-panel"><div class="pic-board" aria-hidden="true"></div></div>`
            + `<p class="pic-cap">${mark}${escape(example.caption)}</p></div>`;
    }).join('');
}

export function renderExamples(root, type) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const example = type.examples?.[Number(node.dataset.pic)];
        const board = node.querySelector('.pic-board');
        if (!example || !board) return;
        const [width, height] = example.size ?? EXAMPLE_SIZE;
        board.style.width = `${width}px`;
        board.style.height = `${height}px`;
        const { solved, errors } = type.check(example.puzzle, example.state);
        const view = type.render(board, example.puzzle, example.state, { readOnly: true });
        view.update(example.state, { errors, solved, highlight: example.highlight ?? [] });
    });
}
