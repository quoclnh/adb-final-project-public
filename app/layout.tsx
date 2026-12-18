import './style.css';
import 'leaflet/dist/leaflet.css';
import DemoControl from './DemoControl';
import { Plus_Jakarta_Sans } from 'next/font/google';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

export const metadata = {title: 'Careway | Demo workspace', description: 'Clinic pickup and online consultation portal'}
export default function Layout({children}: { children: React.ReactNode }) {
  return <html lang="en" className={plusJakartaSans.className}>
  <body>{children}<DemoControl /></body>
  </html>
}
