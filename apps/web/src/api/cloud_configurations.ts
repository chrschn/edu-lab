/** Named robot configurations in the cloud, including those a teacher offers to the group. */
import type { ConfigurationSummary } from '@edulab/protocol';
import { ConfigurationListResponseSchema, ConfigurationResponseSchema } from '@edulab/protocol';
import type { SavedConfiguration } from '../store/program_slice.js';
import { useLabStore } from '../store/use_lab_store.js';
import { apiRequest } from './api_client.js';

function saved(summary: ConfigurationSummary): SavedConfiguration {
  return {
    name: summary.name,
    configuration: summary.configuration,
    id: summary.id,
    ...(summary.group ? { groupName: summary.group.name } : {}),
  };
}

/** Lists the logged-in user's configurations of the lab's robot. */
export async function loadCloudConfigurations(): Promise<void> {
  const { robotId, sessionUser } = useLabStore.getState();
  if (!sessionUser) return;
  const { configurations } = await apiRequest(
    ConfigurationListResponseSchema,
    'GET',
    `/api/configurations?robot=${encodeURIComponent(robotId)}`,
  );
  // The robot may have changed while the list was on its way.
  if (useLabStore.getState().robotId !== robotId) return;
  useLabStore.setState({ savedConfigurations: configurations.map(saved) });
}

/** Saves the lab's configuration under `name`, in the cloud when logged in. */
export async function saveConfigurationAs(name: string): Promise<void> {
  const { robotId, configuration, sessionUser, saveCurrentConfigurationAs } =
    useLabStore.getState();
  if (!sessionUser) {
    saveCurrentConfigurationAs(name);
    return;
  }
  const response = await apiRequest(ConfigurationResponseSchema, 'PUT', '/api/configurations', {
    name,
    robot: robotId,
    configuration,
  });
  const { savedConfigurations } = useLabStore.getState();
  useLabStore.setState({
    savedConfigurations: [
      ...savedConfigurations.filter((c) => c.groupName || c.name !== name),
      saved(response.configuration),
    ],
  });
}
