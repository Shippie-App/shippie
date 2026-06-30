import { defineConfig } from 'tsup';

const bundledWorkspacePackages = [
  '@shippie/analyse',
  '@shippie/app-package-builder',
  '@shippie/app-package-contract',
  '@shippie/core',
  '@shippie/templates',
];

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  outDir: 'dist',
  clean: true,
  noExternal: bundledWorkspacePackages,
});
