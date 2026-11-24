import type {
  ComponentType,
  ConfigComponentInstance,
  ConfigurationModel,
  ConnectionKey,
  PresetConfiguration,
  RobotId,
  TransportDescriptor,
} from '@edulab/protocol';

type Connections = Partial<Record<ConnectionKey, string>>;
type Properties = ConfigComponentInstance['properties'];

/** A component of a preset configuration that is part of the robot, so users can't remove it. */
export function builtinComponent(
  name: string,
  id: string,
  componentType: ComponentType,
  connections: Connections = {},
  properties: Properties = {},
): ConfigComponentInstance {
  return { id, name, componentType, isBuiltin: true, connections, properties };
}

/** A component of a preset configuration that users can change or remove. */
export function presetComponent(
  name: string,
  id: string,
  componentType: ComponentType,
  connections: Connections = {},
  properties: Properties = {},
): ConfigComponentInstance {
  return { id, name, componentType, isBuiltin: false, connections, properties };
}

/** The default preset configuration of a robot, named "Standard". */
export function standardPreset(
  robot: RobotId,
  components: ConfigurationModel['components'],
  dimensions: Pick<ConfigurationModel, 'wheelDiameterCm' | 'trackWidthCm'> = {},
): PresetConfiguration {
  return {
    id: 'standard',
    name: 'Standard',
    nameI18nKey: 'PRESET_STANDARD',
    isDefault: true,
    configuration: { robot, presetId: 'standard', ...dimensions, components },
  };
}

/** Transports that several robots share. */
export const TRANSPORTS: Record<
  'daplink' | 'daplinkHid' | 'tokenDaemon' | 'fileDownload',
  TransportDescriptor
> = {
  /** Flashing over WebUSB to the DAPLink interface of a micro:bit or Calliope mini. */
  daplink: {
    kind: 'webusb-daplink',
    labelI18nKey: 'TRANSPORT_WEBUSB_DAPLINK',
    usbFilters: [{ vendorId: 0x0d28, productId: 0x0204 }],
  },
  /** The same over WebHID, faster with firmware whose WebUSB interface has no endpoints. */
  daplinkHid: {
    kind: 'webhid-daplink',
    labelI18nKey: 'TRANSPORT_WEBHID_DAPLINK',
    usbFilters: [{ vendorId: 0x0d28, productId: 0x0204 }],
  },
  /** A token connection over Wi-Fi or the connector daemon. */
  tokenDaemon: { kind: 'token-daemon', labelI18nKey: 'TRANSPORT_TOKEN_DAEMON' },
  fileDownload: { kind: 'file-download', labelI18nKey: 'TRANSPORT_FILE_DOWNLOAD' },
};
