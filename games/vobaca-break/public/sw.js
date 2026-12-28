// オフラインでも開けるようにする service worker
// 中身は packages/pwa の js/sw-core.js（同期した写し）。ここには、このゲームのキャッシュの名前と、先に読むファイルの一覧だけを書く
// キャッシュの名前は、直すたびに変えない（変えると、前の版が入れた分が消えて、かえってオフラインに弱くなる）
const CACHE = 'vobaca-break-v1';
const PRECACHE = [
    './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png',
    'icon-512.png', 'icon-maskable-512.png', 'css/deck.css', 'css/style.css', 'js/art.js', 'js/asobiba-logo.svg',
    'js/board.js', 'js/card-art.js', 'js/cards.js', 'js/cpu-levels.js', 'js/cpu-player.js', 'js/deck-choice.js',
    'js/deck-editor.js', 'js/deck-pick.js', 'js/deck-rules.js', 'js/deck-store.js', 'js/game-controller.js',
    'js/game-view.js', 'js/game.js', 'js/help-pictures.js', 'js/help-tabs/help-tabs.js', 'js/main.js', 'js/match.js',
    'js/motion/motion.js', 'js/music.js', 'js/netplay/netplay-client.js', 'js/netplay/netplay-client.mjs',
    'js/netplay/netplay-lobby.js', 'js/netplay/user-stats.js', 'js/online-config.js', 'js/pwa.js', 'js/pwa.mjs',
    'js/random.js', 'js/reveal.js', 'js/safe-storage.js', 'js/sound/bgm.js', 'js/sound/effects.js',
    'js/sound/engine.js', 'js/sound/engine.mjs', 'js/sw-core.js', 'js/ui.js'
];
importScripts('js/sw-core.js');
