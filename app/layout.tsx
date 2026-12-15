import './style.css'
import './workspace.css'
import { Plus_Jakarta_Sans } from 'next/font/google';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

export const metadata={title:'Careway | Clinic operations'}
export default function Layout({children}:{children:React.ReactNode}){
  return <html lang="en"><body className={plusJakartaSans.className}>{children}</body></html>
}
