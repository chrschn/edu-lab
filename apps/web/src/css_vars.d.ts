/**
 * Lets `style` props set the app's `--edu-*` CSS custom properties without type assertions.
 */
import 'react';

declare module 'react' {
  interface CSSProperties {
    [property: `--edu-${string}`]: string | number | undefined;
  }
}
