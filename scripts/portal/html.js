// HTML に埋め込む文字列のエスケープ（ブラウザの入口のページと、node の build-site・feedback のページの両方で使う）
export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ゲームのアイコンの小さな画像（タイトルの横に添える。src がなければ空）。入口のカードの画像と同じ
export const gameIconHtml = (src) => (src ? `<img class="game-icon" src="${escapeHtml(src)}" alt="" width="20" height="20" loading="lazy">` : '');
