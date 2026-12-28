import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { SiteHeader } from '@/app/components/site-header';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: {
    default: 'Magic Link — Autenticación sin contraseñas',
    template: '%s | Magic Link',
  },
  description:
    'Autenticación passwordless mediante enlaces mágicos de un solo uso con Next.js 16, JWT HS256 en cookie httpOnly y revocación server-side en MongoDB.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="es"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-slate-50 text-slate-900 font-sans">
        <SiteHeader />
        <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
          {children}
        </main>
        <footer className="border-t border-slate-200 bg-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
            <span>Magic Link · Autenticación sin contraseñas (Next.js 16 + MongoDB)</span>
            <span className="font-mono">http://127.0.0.1:3000</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
