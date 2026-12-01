import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// Preserve the browser's Origin: the API checks it, including through the proxy.
export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        strictPort: true,
        proxy: {
            '/api': { target: process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8080', changeOrigin: false },
        },
    },
    preview: {
        port: 5173,
        strictPort: true,
        proxy: {
            '/api': { target: process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8080', changeOrigin: false },
        },
    },
});
