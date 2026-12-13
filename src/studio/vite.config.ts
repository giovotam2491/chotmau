import { defineConfig } from 'vite';

export default defineConfig({
  base: '/dist/',
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'public/dist',
    emptyOutDir: true,
    rolldownOptions: {
      preserveEntrySignatures: 'strict',
      input: {
        index: 'src/ui/index.tsx',
        review: 'src/ui/review.tsx',
        theme: 'src/ui/theme-init.ts',
        admin: 'src/ui/admin.tsx',
        legal: 'src/ui/legal.tsx',
        'studio-orders': 'src/studio/orders.tsx',
      },
      external: id => id.startsWith('/dist/'),
      output: { entryFileNames: '[name].js', chunkFileNames: 'shared-[hash].js' },
    },
  },
});
