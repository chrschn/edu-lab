/** Toasts: short messages shown on top of the lab. */
import { validateConfiguration } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type {
  ConfigurationModel,
  RobotPluginManifest,
  ValidationDiagnostic,
} from '@edulab/protocol';
import type { LabSlice, LabState } from './lab_state.js';

/** How important a toast is, which sets its icon and whether it hides by itself. */
export type ToastKind = 'success' | 'info' | 'warning' | 'error';

/** Where a toast floats: centred, e.g. for configuration errors, or above the run buttons. */
export type ToastPlacement = 'bottom' | 'center';

/** How a toast is shown, besides its kind and message. */
export interface ToastOptions {
  /** Defaults to `bottom`. */
  placement?: ToastPlacement;
  /**
   * Closes the toast once this holds, checked after every change of the lab's state, e.g. once
   * the error it reports is fixed. It must not hold yet when the toast is shown.
   */
  closeWhen?: (state: LabState) => boolean;
}

/** A short message shown on top of the lab. */
export interface StatusToast {
  kind: ToastKind;
  message: string;
  placement: ToastPlacement;
  closeWhen?: (state: LabState) => boolean;
  /** Distinguishes repeated toasts with the same message, so each one is shown anew. */
  id: number;
}

/** Blocks whose warnings are shown briefly because a run was refused for them. */
export interface DiagnosticsReveal {
  blockIds: string[];
  /** Distinguishes repeated refusals, so each one shows the warnings anew. */
  id: number;
}

export interface ToastSlice {
  statusToast: StatusToast | null;
  diagnosticsReveal: DiagnosticsReveal | null;
  showToast: (kind: ToastKind, message: string, options?: ToastOptions) => void;
  dismissToast: () => void;
}

let lastToastId = 0;

/** A toast with a new ID. */
export function newToast(
  kind: ToastKind,
  message: string,
  options: ToastOptions = {},
): StatusToast {
  return {
    kind,
    message,
    placement: options.placement ?? 'bottom',
    closeWhen: options.closeWhen,
    id: ++lastToastId,
  };
}

/** Options of configuration error toasts: centred, until the configuration is valid. */
export const CONFIGURATION_ERROR_TOAST: ToastOptions = {
  placement: 'center',
  closeWhen: (state) => validateConfiguration(state.configuration, state.manifest).length === 0,
};

/**
 * Why the program cannot run: the configuration's errors if it has any, else the program's.
 * @param blocksRun Whether a diagnostic prevents this kind of run (robot or simulation).
 */
export function runError(
  configuration: ConfigurationModel,
  manifest: RobotPluginManifest,
  locale: string,
  blocksRun: (d: ValidationDiagnostic) => boolean,
  diagnostics: readonly ValidationDiagnostic[],
): { message: string; options: ToastOptions } {
  const configErrors = validateConfiguration(configuration, manifest);
  if (configErrors.length === 0) {
    // Errors of no block, e.g. of the neural network, are named, as no block shows them.
    const unplaced = diagnostics.filter((d) => blocksRun(d) && d.blockId === undefined);
    const errors = unplaced.map((d) => t(d.messageI18nKey, d.messageParams, locale)).join(' ');
    return {
      message: errors
        ? t('VALIDATION_BANNER_PROGRAM_ERRORS', { errors }, locale)
        : t('VALIDATION_BANNER_INVALID_PROGRAM', undefined, locale),
      options: { closeWhen: (state) => !state.diagnostics.some(blocksRun) },
    };
  }
  const errors = configErrors.map((d) => t(d.messageI18nKey, d.messageParams, locale)).join(' ');
  return {
    message: t('CONFIGURATION_INVALID_CANNOT_RUN', { errors }, locale),
    options: CONFIGURATION_ERROR_TOAST,
  };
}

let lastRevealId = 0;

/** Reveals the warnings of the blocks whose diagnostics prevent a run. */
export function revealDiagnostics(
  diagnostics: readonly ValidationDiagnostic[],
  blocksRun: (d: ValidationDiagnostic) => boolean,
): DiagnosticsReveal {
  const blockIds = diagnostics.filter(blocksRun).flatMap((d) => (d.blockId ? [d.blockId] : []));
  return { blockIds, id: ++lastRevealId };
}

/**
 * Whether the workspace shows the diagnostic on its block. An empty input is shown only after a
 * run was refused for it, so that blocks being put together show no warnings.
 */
export function isDiagnosticShown(
  diagnostic: ValidationDiagnostic,
  reveal: DiagnosticsReveal | null,
): boolean {
  if (diagnostic.code !== 'MISSING_INPUT') return true;
  return (
    diagnostic.blockId !== undefined && (reveal?.blockIds.includes(diagnostic.blockId) ?? false)
  );
}

export const createToastSlice: LabSlice<ToastSlice> = (set) => ({
  statusToast: null,
  diagnosticsReveal: null,
  showToast: (kind, message, options) => set({ statusToast: newToast(kind, message, options) }),
  dismissToast: () => set({ statusToast: null }),
});
