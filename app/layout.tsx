import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import { Toaster } from 'react-hot-toast'
import { Providers } from './providers'
import { BASE_PATH } from '@/lib/base-path'

const inter = Inter({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'EMDPOS Retail OS 2.0',
  description: 'Modern Point of Sale System for Retail Businesses',
  manifest: `${BASE_PATH}/manifest.json`,
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#facc15',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var t = localStorage.getItem('hoodmart_theme');
                if (t === 'white') document.documentElement.classList.add('theme-white');
              } catch (e) {}
            `,
          }}
        />
      </head>
      <body className={`${inter.className} bg-zinc-950 text-zinc-100`} suppressHydrationWarning>
        <Providers>
          {children}
          <Toaster
            position="top-right"
            toastOptions={{
              duration: 3000,
              style: { background: '#18181b', color: '#facc15', border: '1px solid #3f3f46' },
            }}
          />
        </Providers>
      </body>
    </html>
  )
}
