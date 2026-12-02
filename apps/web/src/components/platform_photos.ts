import type { RobotId } from '@edulab/protocol';

/** Photo URLs by file name; the files are loaded only when shown. */
const PHOTO_URLS = new Map(
  Object.entries(
    import.meta.glob<string>('../../../../packages/platforms/assets/platform_photos/*.jpg', {
      query: '?url',
      import: 'default',
      eager: true,
    }),
  ).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]),
);

/** The URL of the photo of a robot platform, if it has one. */
export function platformPhotoUrl(robotId: RobotId): string | undefined {
  return PHOTO_URLS.get(`${robotId}.jpg`);
}
