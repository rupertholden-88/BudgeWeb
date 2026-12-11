'use client'

import { useEffect } from 'react'

export default function InstallSupport() {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/budge-sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
        // Budge still works in the browser when workers are unavailable.
      })
    }
  }, [])
  return null
}
