import { registerCommands } from './registerCommands';

// The bot also does this each time it starts; run this to update commands without a restart.
registerCommands().catch(error => {
  console.error('❌ Error registering commands:', error);
  process.exit(1);
});
