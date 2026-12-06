import { programFileName } from '@edulab/protocol';
import type { ReactElement } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import './source_code_drawer.css';

/** "CODE" drawer: the generated source code, which can be edited by hand. */
export function SourceCodeDrawer(): ReactElement {
  const manifest = useLabStore((s) => s.manifest);
  const programName = useLabStore((s) => s.programName);
  const generatedSourceCode = useLabStore((s) => s.generatedSourceCode);
  const nativeCodeOverride = useLabStore((s) => s.nativeCodeOverride);
  const setNativeCodeOverride = useLabStore((s) => s.setNativeCodeOverride);

  return (
    <div className="edu-code-drawer">
      <div className="edu-code-drawer-header">
        <span>
          Target Language: <strong>{manifest.targetLanguage.toUpperCase()}</strong> (
          <code>
            {programFileName(programName)}.{manifest.sourceExtension}
          </code>
          )
        </span>
        {nativeCodeOverride !== null && (
          <button className="edu-tier-btn" onClick={() => setNativeCodeOverride(null)}>
            Reset to Blockly Code
          </button>
        )}
      </div>
      <textarea
        className="edu-code-editor"
        value={nativeCodeOverride ?? generatedSourceCode}
        onChange={(e) => setNativeCodeOverride(e.target.value)}
      />
    </div>
  );
}
