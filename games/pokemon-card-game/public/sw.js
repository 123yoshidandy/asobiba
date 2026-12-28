// オフラインでも開けるようにする service worker
// 中身は packages/pwa の js/sw-core.js（同期した写し）。ここには、このゲームのキャッシュの名前と、先に読むファイルの一覧だけを書く
// キャッシュの名前は、直すたびに変えない（変えると、前の版が入れた分が消えて、かえってオフラインに弱くなる）
const CACHE = 'pcg-v1';
const PRECACHE = [
    './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png',
    'icon-512.png', 'icon-maskable-512.png', 'css/style.css', 'js/announce.js', 'js/asobiba-logo.svg',
    'js/card-data.js', 'js/card-filter.js', 'js/cards/abilities/abilities-a.js', 'js/cards/abilities/abilities-b.js',
    'js/cards/abilities/abilities-c.js', 'js/cards/abilities/abilities-extra.js',
    'js/cards/abilities/abilities-last.js', 'js/cards/abilities/abilities-more.js',
    'js/cards/abilities/abilities-tags.js', 'js/cards/abilities/abilities-text.js', 'js/cards/abilities/abilities-v.js',
    'js/cards/ability-effects.js', 'js/cards/attack-effects.js', 'js/cards/attack-extra.js',
    'js/cards/attack-overrides-a.js', 'js/cards/attack-overrides-b.js', 'js/cards/attack-overrides-c.js',
    'js/cards/attack-overrides-v.js', 'js/cards/attack-overrides.js', 'js/cards/catalog.js',
    'js/cards/energy-effects.js', 'js/cards/energy-efg.js', 'js/cards/official-art.js', 'js/cards/strike-tags.js',
    'js/cards/text.js', 'js/cards/trainer-effects.js', 'js/cards/trainers/efg-common.js',
    'js/cards/trainers/efg-items.js', 'js/cards/trainers/efg-lost.js', 'js/cards/trainers/efg-stadiums.js',
    'js/cards/trainers/efg-strike.js', 'js/cards/trainers/efg-supporters.js', 'js/cards/trainers/efg-tools.js',
    'js/cards/trainers/extras.js', 'js/cards/trainers/fossils.js', 'js/cards/trainers/items.js',
    'js/cards/trainers/stadiums.js', 'js/cards/trainers/supporters.js', 'js/cards/trainers/tools.js',
    'js/cpu-follow.js', 'js/cpu-levels.js', 'js/cpu-player.js', 'js/cpu-thread.js', 'js/cpu-worker.js',
    'js/deck-builder.js', 'js/deck-rules.js', 'js/deck-store.js', 'js/decks.js', 'js/game-controller.js',
    'js/game-view.js', 'js/game.js', 'js/help-pictures.js', 'js/help-tabs/help-tabs.js', 'js/main.js',
    'js/motion/motion.js', 'js/music.js', 'js/netplay/netplay-client.js', 'js/netplay/netplay-client.mjs',
    'js/netplay/netplay-lobby.js', 'js/netplay/user-stats.js', 'js/online-config.js', 'js/online-extras.js',
    'js/pwa.js', 'js/pwa.mjs', 'js/random.js', 'js/regulation.js', 'js/safe-storage.js', 'js/shared-decks.js',
    'js/sound.js', 'js/sound/bgm.js', 'js/sound/effects.js', 'js/sound/engine.js', 'js/sound/engine.mjs',
    'js/sw-core.js', 'js/ui/animator.js', 'js/ui/best-decks.js', 'js/ui/card-view.js', 'js/ui/deck-screen.js',
    'js/ui/game-screen.js', 'js/ui/motifs.js', 'js/ui/official-art.js', 'js/ui/press.js', 'js/ui/sheets.js',
    'js/ui/trainer-motifs.js', 'data/best-decks.json'
];
importScripts('js/sw-core.js');
