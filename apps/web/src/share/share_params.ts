/** The URL parameters that select the robot and carry a shared program. */

/** The URL fragment key of a shared program. */
export const SHARE_HASH_KEY = 'share';

/** Sets the standard `loadSystem` and `loadConfig` parameters of `url`; without a preset, clears it. */
export function setRobotParams(url: URL, robotId: string, presetId: string | undefined): void {
  url.searchParams.set('loadSystem', robotId);
  if (presetId) {
    url.searchParams.set('loadConfig', presetId);
  } else {
    url.searchParams.delete('loadConfig');
  }
}

/** Whether a URL with this query and fragment opens no robot or shared program. */
export function opensWithoutRobot(search: string, hash: string): boolean {
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
  return !new URLSearchParams(search).has('loadSystem') && !hashParams.has(SHARE_HASH_KEY);
}
