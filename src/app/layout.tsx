import type { Metadata } from 'next'
import InstallSupport from '@/components/InstallSupport'
// Self-hosted fonts: no runtime request to Google, works offline.
import '@fontsource-variable/figtree/wght.css'
import '@fontsource/dm-serif-display/400.css'
import './globals.css'

export const metadata: Metadata = {
  title: 'Budge',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icons/budge-bold-192.png', apple: '/icons/budge-bold-180.png' },
  appleWebApp: { capable: true, title: 'Budge', statusBarStyle: 'default' },
  description: 'Your financial life, together. Plan your month, manage bills and follow your wealth.',
}

export const viewport = {
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: '#00453F',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <script dangerouslySetInnerHTML={{ __html: `
          try {
            if (localStorage.getItem('budge-dark-mode') === 'true') {
              document.documentElement.setAttribute('data-theme', 'dark')
            }
            var palette = localStorage.getItem('budge-palette')
            if (palette && palette !== 'classic') document.documentElement.setAttribute('data-palette', palette)
          } catch(e) {}
        `}} />
        <InstallSupport />
        {children}
      </body>
    </html>
  )
}
