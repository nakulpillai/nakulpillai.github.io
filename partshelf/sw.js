// The app moved to /gbs-partshelf/. This removes the copy that browsers kept of the old address.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.delete('partshelf').then(() => self.registration.unregister())));
