import { loadMakeCodeExtensionFromFiles } from '@edulab/extensions-pxt';
import { t } from '@edulab/i18n';
import { ALL_ROBOT_PLATFORMS } from '@edulab/platforms';
import type { ReactElement } from 'react';
import { registerMakeCodeExtensionBlocksInBlockly } from '../blockly/nepo_blocks.js';
import { useLabStore } from '../store/use_lab_store.js';

/** Loads a MakeCode extension, registers its blocks with Blockly and adds it to the lab. */
function loadMakeCodeExtension(files: Record<string, string>) {
  const ext = loadMakeCodeExtensionFromFiles(files);
  registerMakeCodeExtensionBlocksInBlockly(ext);
  useLabStore.getState().addPxtExtension(ext);
  return ext;
}
import './pxt_extension_drawer.css';

/** "PXT" drawer: loads MakeCode extensions in the browser and lists the loaded ones. */
export function PxtExtensionDrawer(): ReactElement {
  const loadedPxtExtensions = useLabStore((s) => s.loadedPxtExtensions);

  const handleLoadSampleMakeCodeExtension = () => {
    const ext = loadMakeCodeExtension({
      'pxt.json': JSON.stringify({
        name: 'pxt-callibot2',
        version: '2.1.0',
        description: 'Calli:bot 2 MakeCode Extension for EDU Lab',
        license: 'MIT',
        files: ['main.ts'],
      }),
      'edulab.json': JSON.stringify({
        supportedRobots: ALL_ROBOT_PLATFORMS.filter((m) =>
          m.supportedExtensions.includes('pxt'),
        ).map((m) => m.id),
      }),
      'main.ts': `
export enum C2Motor {
    //% block="left"
    Left = 0,
    //% block="right"
    Right = 1,
    //% block="both"
    Both = 2
}

//% color="#179C7D" block="Calli:bot 2 (PXT)"
namespace callibot2 {
    //% blockId=c2_drive block="Calli:bot motor %motor speed %speed %"
    //% subcategory="Drive"
    //% speed.defl=60
    export function driveMotor(motor: C2Motor, speed: number): void {}

    //% blockId=c2_us_dist block="Calli:bot ultrasonic distance (cm)"
    export function ultrasonicDistance(): number { return 0; }
}
`,
    });
    const { locale, showToast } = useLabStore.getState();
    showToast(
      'success',
      t(
        'PXT_EXTENSION_LOADED',
        { name: ext.name, version: ext.version, count: ext.blocks.length },
        locale,
      ),
    );
  };

  return (
    <div>
      <h4 className="edu-section-title">100% Client-Side MakeCode (PXT) Extension Loader</h4>
      <p className="edu-help-text">
        MakeCode extensions containing <code>pxt.json</code> + <code>edulab.json</code> are parsed
        directly in your browser. Missing metadata (<code>version</code>, <code>license</code>,{' '}
        <code>description</code>) is inherited from <code>pxt.json</code>, and
        blocks/enums/translations are extracted from TypeScript <code>//%</code> comments.
      </p>
      <button className="edu-tier-btn active" onClick={handleLoadSampleMakeCodeExtension}>
        + Load Calli:bot 2 MakeCode Extension
      </button>

      <div className="edu-pxt-list">
        {loadedPxtExtensions.map((ext) => (
          <div key={ext.id} className="edu-card">
            <strong>
              {ext.name} v{ext.version}
            </strong>{' '}
            ({ext.license})<div className="edu-meta-text">{ext.description}</div>
            <div className="edu-pxt-blocks">
              Registered Blocks: {ext.blocks.map((b) => b.blockType).join(', ')}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
