/// <reference types="vite/client" />
// Role identifiers appear in Markdown frontmatter. Keep them stable between deployments.
export const OWNER_ID: string = import.meta.env.VITE_OWNER_ID || 'owner';
export const AGENT_ID: string = import.meta.env.VITE_AGENT_ID || 'agent';

// Names shown on screen. They are never written to the data.
export const AGENT_NAME: string = import.meta.env.VITE_AGENT_NAME || 'Assistant';
export const CODE_NAME: string = import.meta.env.VITE_CODE_NAME || 'Coding agent';

for (const id of [OWNER_ID, AGENT_ID]) {
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(id) || ['any', 'app', 'action', 'code'].includes(id))
    throw new Error('Invalid vault role identifier');
}
if (AGENT_ID === OWNER_ID) throw new Error('Vault role identifiers must differ');
