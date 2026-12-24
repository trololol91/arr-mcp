import {runCommand} from './control.js';

// Lists and disconnects apps on the running server:
//   docker compose exec arr-mcp node dist/connections.js list
process.exitCode = await runCommand(process.argv.slice(2), console.log, console.error);
