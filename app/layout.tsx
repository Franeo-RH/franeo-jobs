import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import "./franeo-ui.css";
import EnregistrerSW from "@/components/EnregistrerSW";
import InfosFraneo from "@/components/InfosFraneo";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Franeo Jobs",
  description: "Offres d'emploi et recrutement par FRANEO RH",
  applicationName: "Franeo Jobs",
  // iPhone : ouverture en plein écran depuis l'écran d'accueil
  appleWebApp: { capable: true, title: "Franeo Jobs", statusBarStyle: "black" },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="fr"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* Thème sombre / clair appliqué avant l'affichage (pas de flash blanc) */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("franeo-theme");if(t==="dark")document.documentElement.dataset.theme="dark";}catch(e){}`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <InfosFraneo libres={["/admin", "/login"]} />
        <EnregistrerSW />
      </body>
    </html>
  );
}
