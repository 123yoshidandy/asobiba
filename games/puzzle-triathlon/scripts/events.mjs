// 種目になるパズル（games/<id> の public/js/puzzles/<id>/ を、このゲームの public/js/puzzles/<id>/ にコピーして使う）
// 並べた順が、遊び方の図とヘルプの順。種目を足すときは、ここに足して sync-events.mjs を流し、public/js/puzzles/events.js にも足す
export const EVENT_IDS = ['sudoku', 'shikaku', 'numberlink', 'nonogram', 'lightup', 'nurikabe', 'tents', 'futoshiki'];
