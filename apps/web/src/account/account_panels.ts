/** The sub-pages of the account section, shared by its side menu and the top bar's account menu. */
import type { SessionKind } from '@edulab/protocol';
import type { IconName } from '../icons/icons.js';
import type { AccountPanel } from '../store/layout_slice.js';

export interface AccountPanelEntry {
  id: AccountPanel;
  icon: IconName;
  labelKey: string;
}

/** The sub-pages a user of `kind` has, in menu order. */
export function accountPanels(kind: SessionKind): AccountPanelEntry[] {
  return [
    { id: 'profile', icon: 'account', labelKey: 'ACCOUNT_PROFILE' },
    { id: 'programs', icon: 'openProgram', labelKey: 'ACCOUNT_PROGRAMS' },
    { id: 'configurations', icon: 'robot', labelKey: 'ACCOUNT_CONFIGURATIONS' },
    // Groups are for own accounts, not for group members.
    ...(kind === 'account'
      ? [{ id: 'groups', icon: 'group', labelKey: 'ACCOUNT_GROUPS' } as const]
      : []),
  ];
}
