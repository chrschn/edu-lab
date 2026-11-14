import * as fs from 'node:fs';
import * as path from 'node:path';
import { GENERATED_GEOMETRY_PATH, renderChassisGeometryModule } from './svg_geometry.js';

const { source, errors } = renderChassisGeometryModule(
  path.resolve(process.cwd(), 'assets/robot_chassis'),
);
if (errors.length > 0) {
  console.error('Cannot measure chassis SVGs:\n' + errors.join('\n'));
  process.exit(1);
}
fs.writeFileSync(GENERATED_GEOMETRY_PATH, source);
console.log(`Wrote ${path.relative(process.cwd(), GENERATED_GEOMETRY_PATH)}.`);
