import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DJT Advisors — Research Platform',
  description: 'Institutional equity research powered by AI',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body style={{ backgroundColor: '#000000', color: '#ffffff', margin: 0 }}>
        {children}
      </body>
    </html>
  );
}
