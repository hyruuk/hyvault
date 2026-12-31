/// <reference types="vite/client" />
import { areRoles, type Names } from './alone/names';

// Fixed when a dashboard is built. The app reads them from the vault it opens, before it loads this.
declare global {
  // eslint-disable-next-line no-var
  var hyvaultNames: Names | undefined;
}
const names = globalThis.hyvaultNames;

// Role identifiers appear in Markdown frontmatter. Keep them stable between deployments.
export const OWNER_ID: string = names?.owner || import.meta.env.VITE_OWNER_ID || 'owner';
export const AGENT_ID: string = names?.agent || import.meta.env.VITE_AGENT_ID || 'agent';

// Names shown on screen. They are never written to the data.
export const AGENT_NAME: string = names?.agentName || import.meta.env.VITE_AGENT_NAME || 'Assistant';
export const CODE_NAME: string = names?.codeName || import.meta.env.VITE_CODE_NAME || 'Coding agent';

if (!areRoles(OWNER_ID, AGENT_ID)) throw new Error('Vault role identifiers must be valid and differ');
