import type { Metadata } from "next";
import { Figtree } from "next/font/google";
import { SplashProvider } from "@/components/splash/splash-screen";
import "./globals.css";

// Blueprint §8.5: Figtree everywhere — 400/500/600 for UI, 800 for display headings.
const figtree = Figtree({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Norte Admin", template: "%s · Norte Admin" },
  description: "Bogo pilot operations — KYC, errands, zones",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={figtree.variable}>
      <body className="font-sans">
        <SplashProvider>{children}</SplashProvider>
      </body>
    </html>
  );
}