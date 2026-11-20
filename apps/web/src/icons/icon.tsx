import type { ReactElement } from 'react';
import { ICONS } from './icons.js';
import type { IconDefinition, IconName } from './icons.js';

interface IconProps {
  name: IconName;
  /** Accessible name; without it the icon is decorative and hidden from assistive technology. */
  label?: string;
  className?: string;
}

/** An icon from {@link ICONS}, drawn in the current text colour at 1em (`.edu-icon`). */
export function Icon({ name, label, className }: IconProps): ReactElement {
  const icon: IconDefinition = ICONS[name];
  return (
    <svg
      className={className ? `edu-icon ${className}` : 'edu-icon'}
      viewBox={icon.viewBox}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {icon.shapes.map((shape) => (
        <path
          key={shape.d}
          d={shape.d}
          opacity={shape.opacity}
          {...(shape.stroke !== undefined && {
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: shape.stroke,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          })}
        />
      ))}
    </svg>
  );
}
