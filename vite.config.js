import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    proxy: {
      '/api/portfolio': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/api/positions': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/api/trades': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/api/rules': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/api/fo-positions': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/api/fo-history': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/api/health': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/ws': {
        target: 'ws://localhost:5001',
        ws: true
      },
      '/api/yahoo2': {
        target: 'https://query2.finance.yahoo.com',
        changeOrigin: true,
        secure: false,
        rewrite: (path) => path.replace(/^\/api\/yahoo2/, ''),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json',
          'Cache-Control': 'no-cache'
        }
      },
      '/api/yahoo': {
        target: 'https://query1.finance.yahoo.com',
        changeOrigin: true,
        secure: false,
        rewrite: (path) => path.replace(/^\/api\/yahoo/, ''),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json',
          'Cache-Control': 'no-cache'
        }
      }
    }
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    proxy: {
      '/api/portfolio': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/api/positions': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/api/trades': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/api/rules': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/api/fo-positions': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/api/fo-history': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/api/health': {
        target: 'http://localhost:5001',
        changeOrigin: true
      },
      '/ws': {
        target: 'ws://localhost:5001',
        ws: true
      },
      '/api/yahoo2': {
        target: 'https://query2.finance.yahoo.com',
        changeOrigin: true,
        secure: false,
        rewrite: (path) => path.replace(/^\/api\/yahoo2/, ''),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json',
          'Cache-Control': 'no-cache'
        }
      },
      '/api/yahoo': {
        target: 'https://query1.finance.yahoo.com',
        changeOrigin: true,
        secure: false,
        rewrite: (path) => path.replace(/^\/api\/yahoo/, ''),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json',
          'Cache-Control': 'no-cache'
        }
      }
    }
  }
})
