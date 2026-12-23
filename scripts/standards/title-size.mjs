// タイトル画面の寸法をそろえる共通の CSS（全ゲームの CSS にこの文面のまま置く。値の表は docs/mobile-and-layout.md）
export const TITLE_SIZE_CSS = `/* title-size（タイトル画面の見出し・開始ボタン・上部バーの寸法。全ゲーム共通の書き方） */
#screen-title h1[data-title-size="l"] { font-size: clamp(28px, min(11.3vw, 7dvh), 44px); }
#screen-title h1[data-title-size="m"] { font-size: clamp(24px, min(8.7vw, 6dvh), 34px); }
#screen-title h1[data-title-size="s"] { font-size: clamp(20px, min(6.7vw, 5dvh), 26px); }
#screen-title :is(#start, #start-button, #start-local, #start-cpu, #start-game-btn) { box-sizing: border-box; flex: 0 0 auto; align-self: center; justify-self: center; width: 328px; max-width: 100%; min-width: 0; min-height: 44px; }
#screen-title :is(.buttons, .title-buttons, .title-actions, .start-buttons):has(> :is(#start, #start-button, #start-local, #start-cpu, #start-game-btn)) { flex-wrap: wrap; justify-content: center; max-width: calc(100vw - 32px); }
#screen-title .title-bar .title-tools > * { min-width: 44px; min-height: 44px; }
@media (max-height: 500px) { #screen-title :is(#start, #start-button, #start-local, #start-cpu, #start-game-btn) { width: 200px; } }`;

// タイトル画面の h1 に段階（l・m・s）が付き、共通の CSS があるか。
// タイトル画面を JS で作るゲーム（HTML に screen-title がない）は、h1 の段階は見ず、共通の CSS だけを見る
export const hasTitleSize = (html, css) => (!html.includes('id="screen-title"') || /id="screen-title"[\s\S]*?<h1\b[^>]*\bdata-title-size="[lms]"/.test(html))
    && css.includes(TITLE_SIZE_CSS);
