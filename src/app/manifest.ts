import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Budge',
    short_name: 'Budge',
    description: 'A shared household budget for two.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F8F5F0',
    theme_color: '#F8F5F0',
    icons: [
      { src: '/icons/budge-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/budge-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/budge-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
