// Third Eye storage bridge --- offline shell cache.
//
// The page itself needs the network only ONCE per launch: a fragment change is a
// same-document navigation, so everything after the first commit is local. This
// worker exists so that "once" can be zero when offline.
//
// NETWORK-FIRST, deliberately. A cache-first worker keeps serving whatever shell
// it cached, so a fix deployed to Pages would never reach a browser that had
// already loaded once --- the mod would run old code indefinitely while the
// server, and every test, reported the new one. It also let a NEW worker's
// install-time fetch be answered by the OLD worker's cache, re-caching the very
// bytes it was trying to replace. Network-first costs one request per launch
// (already paid) and bounds staleness at a single session.

const CACHE_NAME = 'te-bridge-v1-5';
const SHELL = './bridge-v1.html';

self.addEventListener('install', function (event) {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(function (cache) { return cache.addAll([SHELL]); })
            .catch(function () { /* offline install: the fetch handler copes */ })
    );
});

self.addEventListener('activate', function (event) {
    event.waitUntil(
        caches.keys()
            .then(function (keys) {
                return Promise.all(keys.map(function (key) {
                    if (key !== CACHE_NAME) { return caches.delete(key); }
                    return null;
                }));
            })
            .then(function () { return self.clients.claim(); })
    );
});

self.addEventListener('fetch', function (event) {
    event.respondWith(
        fetch(event.request)
            .then(function (response) {
                // Refresh the offline copy on every successful load.
                if (response && response.status === 200 && event.request.method === 'GET') {
                    const copy = response.clone();
                    caches.open(CACHE_NAME)
                        .then(function (cache) { cache.put(event.request, copy); })
                        .catch(function () {});
                }
                return response;
            })
            .catch(function () {
                // Offline: fall back to the last good shell.
                return caches.match(event.request).then(function (cached) {
                    return cached || caches.match(SHELL);
                });
            })
    );
});
