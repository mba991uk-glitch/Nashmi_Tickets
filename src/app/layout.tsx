import type {Metadata} from "next";
import "./globals.css";
import "./storefront.css";
import "./admin.css";
import "./journey.css";
import "./travel-polish.css";
export const metadata:Metadata={title:"Nashmi Tickets | رحلات وفنادق ومغامرات",description:"Nashmi Tickets — الطيران والفنادق والمغامرة",manifest:"/manifest.webmanifest",appleWebApp:{capable:true,title:"Nashmi Tickets",statusBarStyle:"default"},robots:{index:false,follow:false},icons:{icon:"/icon-192.png?v=3",apple:"/icon-192.png?v=3"}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="ar" dir="rtl" suppressHydrationWarning><body><script dangerouslySetInnerHTML={{__html:"if(location.pathname==='/admin'&&/Android/i.test(navigator.userAgent)){window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__ntAdminInstallPrompt=e;});window.addEventListener('appinstalled',function(){delete window.__ntAdminInstallPrompt;});}"}}/>{children}</body></html>}
