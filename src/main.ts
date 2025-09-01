import { UpworkAuth } from './packages/upwork-auth/src/index.js';
import { UpworkGraphQLClient } from './packages/upwork-graphql/src/index.js';
import { logger } from './shared/logger.js';

export async function main(){
  const required = [
    'UPWORK_CLIENT_ID','UPWORK_CLIENT_SECRET','UPWORK_REFRESH_TOKEN','UPWORK_TENANT_ID'
  ];
  for (const key of required) {
    if (!process.env[key]) {
      logger.warn(`Missing env ${key}`);
    }
  }
  const auth = new UpworkAuth({
    clientId: process.env.UPWORK_CLIENT_ID || '',
    clientSecret: process.env.UPWORK_CLIENT_SECRET || '',
    refreshToken: process.env.UPWORK_REFRESH_TOKEN || '',
  });
  const gql = new UpworkGraphQLClient(auth, process.env.UPWORK_TENANT_ID || '');
  // Smoke test token fetch (no network call to GraphQL yet)
  await auth.getAccessToken();
  logger.info('Initialization complete');
}
