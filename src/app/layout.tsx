import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'LottoBet - Odds Filter & Betslip Generator',
  description: 'SportyBet Kenya odds filter and betslip generator across Football, Tennis, and Basketball.',
  openGraph: {
    title: 'LottoBet - Odds Filter & Betslip Generator',
    description: 'SportyBet Kenya odds filter and betslip generator across Football, Tennis, and Basketball.',
    siteName: 'LottoBet',
  },
};

export const dynamic = 'force-dynamic';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-[#090d16] text-slate-100 antialiased selection:bg-emerald-500 selection:text-white">
        {children}
      </body>
    </html>
  );
}

