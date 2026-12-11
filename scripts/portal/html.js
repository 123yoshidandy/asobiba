// HTML に埋め込む文字列のエスケープ（ブラウザの入口のページと、node の build-site・feedback のページの両方で使う）
export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
