// A dedicated real PID projects one endpoint into Claude's process-keyed registry.
// It conveys NO user consent. Parent pipe closure kills it even after an unclean daemon exit.
process.stdin.resume();
process.stdin.once('end', () => process.exit(0));
process.stdin.once('error', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
