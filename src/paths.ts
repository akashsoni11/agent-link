import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
export const stateDir = () => resolve(process.env.AGENT_LINK_STATE ?? join(homedir(), '.local', 'state', 'agent-link'));
export const toolSocket = () => process.env.AGENT_LINK_SOCKET ?? join(stateDir(), 'tools.sock');
