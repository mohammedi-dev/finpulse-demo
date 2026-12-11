import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FinPulse — Personal Finance, Healthcare & Wealth",
    short_name: "FinPulse",
    description:
      "Private Dutch personal finance, FBTO eigen risico tracker, and Trade Republic wealth OS.",
    start_url: "/",
    display: "standalone",
    background_color: "#06070A",
    theme_color: "#06070A",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Invoices & Bills",
        short_name: "Bills",
        url: "/invoices",
      },
      {
        name: "Wealth & Trade Republic",
        short_name: "Wealth",
        url: "/wealth",
      },
      {
        name: "2027 Forecast",
        short_name: "Forecast",
        url: "/forecast",
      },
    ],
  };
}
