// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * 終局の窓の「棋譜をコピー」。text が null の対局では、欄ごと隠す
 * クリップボードが使えない端末では、文字を出して選んでおく（長押しでコピーできる）
 */

export function showRecordCopy(box, text) {
    const button = box.querySelector('button');
    const area = box.querySelector('pre');
    box.hidden = !text;
    button.textContent = '棋譜をコピー';
    area.hidden = true;
    area.textContent = text ?? '';
    button.onclick = async () => {
        try {
            await navigator.clipboard.writeText(text);
            button.textContent = 'コピーしました';
        } catch {
            area.hidden = false;
            getSelection().selectAllChildren(area);
            button.textContent = '下の文字を長押しでコピー';
        }
    };
}
