import { logger } from './shared/logger.js';
import { buildCli } from './packages/cli/src/index.js';

export async function main(){
  logger.info('ALT mode: Upwork features disabled');
  const cli = buildCli();
  await cli.parseAsync(process.argv);
}
