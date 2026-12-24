import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Budge',
    short_name: 'Budge',
    description: 'Your financial life, together. Plan your month, manage bills and follow your wealth.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#00453F',
    theme_color: '#00453F',
    icons: [
      { src: '/icons/budge-bold-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/budge-bold-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/budge-bold-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
