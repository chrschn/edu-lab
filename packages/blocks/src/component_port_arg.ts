import type { ComponentType } from '@edulab/protocol';

/** A dropdown argument of the configured components of the types, e.g. the motors. */
export function componentPortArg(name: string, componentTypes: readonly ComponentType[]) {
  return { type: 'field_component_port', name, componentTypes };
}
