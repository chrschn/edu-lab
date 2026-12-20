/** Starts fetching `/platforms.json` as early as possible without pulling in Zod or manifests. */

let rawConfigPromise: Promise<unknown> | null = null;

/** Begins fetching the deployment's platform configuration, reusing the request if already started. */
export function fetchRawPlatformConfig(): Promise<unknown> {
  if (!rawConfigPromise) {
    rawConfigPromise = fetch(`${import.meta.env.BASE_URL}platforms.json`, {
      cache: 'no-cache',
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return response.json() as Promise<unknown>;
      })
      .catch((error: unknown) => {
        // Falls back to the configuration the app was built with.
        console.error('Could not load platforms.json; using the build-time configuration.', error);
        return EDU_BUILD_PLATFORMS_CONFIG;
      });
  }
  return rawConfigPromise;
}
