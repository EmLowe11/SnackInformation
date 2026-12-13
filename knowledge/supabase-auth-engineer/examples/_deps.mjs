// Loads the test-only packages from NODE_PATH (see knowledge/RUN-EXAMPLES.md).
// The repo has no package.json yet, so examples don't install anything.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export function need(name) {
  try {
    return require(name);
  } catch (err) {
    console.error(`Missing test package "${name}". Run with NODE_PATH pointing at a node_modules that has it (see knowledge/RUN-EXAMPLES.md).`);
    throw err;
  }
}
