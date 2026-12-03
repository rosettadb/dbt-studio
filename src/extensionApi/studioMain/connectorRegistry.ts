/**
 * Every database that can be used right now, Studio's own and those of
 * extensions, without loading Studio's own database drivers.
 */
export {
  getConnector as findConnectorOfType,
  listConnectors,
} from '../../connections/core/connectorRegistry.main';
