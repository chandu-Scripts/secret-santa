import type { Metadata, Viewport } from "next";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import Decor from "@/components/Decor";
import Music from "@/components/Music";
import "./globals.css";

const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], axes: ["SOFT", "opsz"] });
const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Secret Santa",
  description: "Our group's Secret Santa: spin to find out who you're gifting.",
  applicationName: "Secret Santa",
  appleWebApp: { capable: true, title: "Secret Santa", statusBarStyle: "black-translucent" },
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#05140f",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Sets the saved theme before the first paint so the colours don't flash.
const themeScript = `try{var t=localStorage.getItem('ss-theme');if(t)document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="evergreen" className={`${fraunces.variable} ${jakarta.variable} antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Decor />
        <main className="relative z-10 px-4 pt-[env(safe-area-inset-top)]">{children}</main>
        <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] right-4 z-30">
          <Music />
        </div>
      </body>
    </html>
  );
}
