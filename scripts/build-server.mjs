import { build } from 'esbuild';

// Bundle the server and the operational scripts so production needs only `node`.
const common = { bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external', sourcemap: true };
await build({ ...common, entryPoints: ['src/server/index.ts'], outfile: 'dist/server/index.mjs' });
await build({ ...common, entryPoints: ['scripts/migrate.ts'], outfile: 'dist/scripts/migrate.mjs' });
await build({ ...common, entryPoints: ['scripts/create-user.ts'], outfile: 'dist/scripts/create-user.mjs' });
console.log('Built dist/server/index.mjs and dist/scripts/{migrate,create-user}.mjs');
