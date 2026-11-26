/** The actions on whole matrix images, keyed by their message. */
export const IMAGE_ACTION_KEYS = [
  'IMAGE_CLEAR',
  'IMAGE_FILL',
  'IMAGE_INVERT',
  'IMAGE_SHIFT_LEFT',
  'IMAGE_SHIFT_RIGHT',
  'IMAGE_SHIFT_UP',
  'IMAGE_SHIFT_DOWN',
  'IMAGE_MIRROR',
  'IMAGE_FLIP',
] as const;

export type ImageActionKey = (typeof IMAGE_ACTION_KEYS)[number];
