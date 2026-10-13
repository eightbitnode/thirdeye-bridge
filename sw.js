// Third Eye storage bridge --- offline shell cache.
//
// Without this the bridge needs the network on every game launch. With it the
// page loads from cache and the fragment channel keeps working offline, since a
// fragment change never touches the network in the first place.
//
// Scope is this directory, so nothing else on the origin is affected.
//
// Bump CACHE_NAME whenever bridge-v1.html changes. `activate` deletes every
// cache that is not the current name, which is what makes an old shell go away.

const CACHE_NAME = 'te-bridge-v1-1';
const ASSETS = ['./bridge-v1.html'];

self.addEventListener('install', function (event) {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(function (cache) { return cache.addAll(ASSETS); })
            .then(function () { return self.skipWaiting(); })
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

// Cache-first for the shell, network-first for nothing else. A navigation that
// cannot reach the network still gets the cached shell, which is the point.
self.addEventListener('fetch', function (event) {
    event.respondWith(
        caches.match(event.request).then(function (cached) {
            if (cached) { return cached; }
            return fetch(event.request).catch(function () {
                return caches.match('./bridge-v1.html');
            });
        })
    );
});
