/**
 * ご意見・不具合の報告モジュール
 * 要望・不具合のページ（GitHub のアカウントなしで送れる。docs/feedback.md）を新しいタブで開きます
 */

const FEEDBACK_PAGE_URL = '../feedback/?game=mine-blocks';

function setupFeedback() {
    elements.feedbackButton.addEventListener('click', openFeedback);
    elements.topFeedback.addEventListener('click', openFeedback);
}

function openFeedback() {
    window.open(FEEDBACK_PAGE_URL, '_blank', 'noopener');
}
