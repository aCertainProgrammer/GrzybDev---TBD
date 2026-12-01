import { AGENT_ID } from './agent.generated';
import { APP_NAME } from './app-name.generated';

export const environment = {
  appName: APP_NAME,
  // Same-origin URL: ng serve forwards /api/** to the JSON backend.
  apiUrl: '/api',
  useMockData: false,
  elevenLabsAgentId: AGENT_ID,
};

