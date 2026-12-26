// オフラインでも開けるようにする service worker
// 中身は packages/pwa の js/sw-core.js（同期した写し）。ここには、このゲームのキャッシュの名前と、先に読むファイルの一覧だけを書く
// キャッシュの名前は、直すたびに変えない（変えると、前の版が入れた分が消えて、かえってオフラインに弱くなる）
const CACHE = 'pokemon-battle-v1';
const PRECACHE = [
    './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png',
    'icon-512.png', 'icon-maskable-512.png', 'css/style.css', 'js/advice-thread.js', 'js/advice-view.js',
    'js/advice-worker.js', 'js/advice.js', 'js/asobiba-logo.svg', 'js/bind.js', 'js/cpu-levels.js', 'js/cpu-player.js',
    'js/damage.js', 'js/data.js', 'js/describe.js', 'js/factory-view.js', 'js/factory.js', 'js/game-controller.js',
    'js/game-view.js', 'js/game.js', 'js/gym-view.js', 'js/gym.js', 'js/help-pictures.js', 'js/help-tabs/help-tabs.js',
    'js/help.js', 'js/job-thread.js', 'js/league-ui.js', 'js/league-view.js', 'js/league.js', 'js/main.js',
    'js/motion/motion.js', 'js/music.js', 'js/netplay/netplay-client.js', 'js/netplay/netplay-client.mjs',
    'js/netplay/netplay-lobby.js', 'js/netplay/user-stats.js', 'js/online-config.js', 'js/order.js',
    'js/puzzle-data.js', 'js/puzzle-engine.js', 'js/puzzle-view.js', 'js/puzzle.js', 'js/puzzle2-data.js', 'js/pwa.js',
    'js/pwa.mjs', 'js/random.js', 'js/record-view.js', 'js/record.js', 'js/reinforce.js', 'js/review-thread.js',
    'js/review-view.js', 'js/review-worker.js', 'js/review.js', 'js/rules.js', 'js/safe-storage.js', 'js/sound/bgm.js',
    'js/sound/effects.js', 'js/sound/engine.js', 'js/sound/engine.mjs', 'js/stash.js', 'js/sw-core.js',
    'js/team-board.js', 'js/team.js', 'js/traits.js', 'js/trial-thread.js', 'js/trial-view.js', 'js/trial-worker.js',
    'js/trial.js', 'js/ui.js'
];
importScripts('js/sw-core.js');
