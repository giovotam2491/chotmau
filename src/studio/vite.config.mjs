import { defineConfig } from 'vite';

export default defineConfig({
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
        toasts: 'src/ui/toasts.jsx',
        admin: 'src/ui/admin.tsx',
        'studio-orders': 'src/studio/orders.tsx',
      },
      external: id => id.startsWith('/js/') || id.startsWith('/dist/'),
      output: { entryFileNames: '[name].js', chunkFileNames: 'shared-[hash].js' },
    },
  },
});
