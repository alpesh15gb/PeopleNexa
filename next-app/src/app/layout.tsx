import type { Metadata } from "next";
import { productLogo, productName } from "@/lib/brand";
import "@fontsource-variable/inter";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: productName, template: `%s | ${productName}` },
  description: "Manage employees and workspace access with People Nexa.",
  icons: { icon: { url: productLogo, type: "image/png" } },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
