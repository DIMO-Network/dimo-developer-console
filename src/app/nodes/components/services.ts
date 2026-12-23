const LABELLED_SERVICES = ['dq', 'din', 'dauth', 'vt', 'storage-node'];

/** The message key of a node service's name, or null: show the raw id then. */
export const serviceLabelKey = (service: string): string | null =>
  LABELLED_SERVICES.includes(service) ? `services.${service}` : null;
