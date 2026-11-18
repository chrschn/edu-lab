/** The predefined pictures of the EV3 display, as the `PICTURE` field of its picture block names them. */
export const EV3_PICTURES = ['OLDGLASSES', 'EYESOPEN', 'EYESCLOSED', 'FLOWERS', 'TACHO'] as const;
export type Ev3Picture = (typeof EV3_PICTURES)[number];

/** Whether a field value names a predefined EV3 picture. */
export function isEv3Picture(value: string): value is Ev3Picture {
  return (EV3_PICTURES as readonly string[]).includes(value);
}
