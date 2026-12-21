/**
 * ご意見・不具合の報告モジュール
 * 要望・不具合のページ（GitHub のアカウントなしで送れる。docs/feedback.md）を、画面を移らずにダイアログで開きます（Pwa.openFeedback。使えなければ新しいタブ）
 */

const FEEDBACK_PAGE_URL = '../feedback/?game=mine-blocks';

// タイトル画面の要望・不具合は a.feedback-link（pwa.js がダイアログで開く）なので、ここではゲーム画面のボタンだけつなぐ
function setupFeedback() {
    elements.feedbackButton.addEventListener('click', openFeedback);
}

function openFeedback() {
    if (window.Pwa?.openFeedback) window.Pwa.openFeedback(FEEDBACK_PAGE_URL);
    else window.open(FEEDBACK_PAGE_URL, '_blank', 'noopener');
}
