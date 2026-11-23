import { t } from '@edulab/i18n';
import type { ReactElement } from 'react';
import { useEffect, useId } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import './compiler_output_dialog.css';

/** Shows what the compiler reports about a program that doesn't compile. */
export function CompilerOutputDialog(): ReactElement | null {
  const output = useLabStore((s) => s.compilerOutput);
  return output === null ? null : <CompilerOutput output={output} />;
}

function CompilerOutput({ output }: { output: string }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const setCompilerOutput = useLabStore((s) => s.setCompilerOutput);
  const titleId = useId();
  const close = () => setCompilerOutput(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCompilerOutput(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [setCompilerOutput]);

  return (
    <div className="edu-modal-backdrop" onClick={close}>
      <div
        className="edu-modal edu-compiler-output"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="edu-modal-header" id={titleId}>
          {t('COMPILER_OUTPUT_TITLE', undefined, locale)}
        </div>
        <div className="edu-modal-body">
          <p>{t('COMPILER_OUTPUT_TEXT', undefined, locale)}</p>
          {/* Focusable, so that the keyboard can scroll it. */}
          <pre className="edu-compiler-output-text" tabIndex={0}>
            {output}
          </pre>
        </div>
        <div className="edu-modal-footer">
          <button type="button" className="edu-modal-btn primary" autoFocus onClick={close}>
            {t('BUTTON_CLOSE', undefined, locale)}
          </button>
        </div>
      </div>
    </div>
  );
}
