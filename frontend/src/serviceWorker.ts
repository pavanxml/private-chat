let worker: Promise<ServiceWorkerRegistration> | undefined;

export function readyWorker() {
  worker ??= navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .catch((error) => { worker = undefined; throw error; });
  return worker;
}
