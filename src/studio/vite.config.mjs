import { defineConfig } from 'vite';
export default defineConfig({
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'public/dist', emptyOutDir: true,
    lib: { entry: 'src/studio/orders.tsx', formats: ['es'], fileName: () => 'studio-orders.js' },
  },
});
