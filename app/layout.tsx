import type { Metadata } from "next";
import { Manrope, Inter } from "next/font/google";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import BackToTop from "@/components/BackToTop";
import { ThemeProvider } from "@/components/ThemeProvider";
import { profileData } from "@/data/profile";
import { OG_IMAGE, SITE_DESCRIPTION, SITE_TITLE, siteUrl } from "@/lib/site";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const personJsonLd = {
  "@context": "https://schema.org",
  "@type": "Person",
  name: profileData.name,
  jobTitle: profileData.role,
  description: profileData.shortStatement,
  url: siteUrl,
  image: `${siteUrl}${OG_IMAGE.url}`,
  email: `mailto:${profileData.email}`,
  address: {
    "@type": "PostalAddress",
    addressLocality: "Bekasi",
    addressRegion: "Jawa Barat",
    addressCountry: "ID",
  },
  // Every fact below matches TENTANG SAYA/CV_Navyro_Bagaskara_EN.pdf verbatim.
  alumniOf: {
    "@type": "CollegeOrUniversity",
    name: profileData.education[0].institution,
  },
  knowsAbout: [
    ...profileData.skills.uiux,
    ...profileData.skills.frontend,
    ...profileData.skills.tools,
  ],
  sameAs: profileData.linkedin ? [profileData.linkedin] : [],
};

// Google derives a search result's site name from WebSite structured data on the home page. Without
// it, the name was reported as the bare host ("is-a.dev"), which is why the result looked anonymous.
const websiteJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: profileData.name,
  alternateName: "Navyro Bagaskara — UI/UX Designer Portfolio",
  url: siteUrl,
  inLanguage: "en",
  publisher: { "@type": "Person", name: profileData.name, url: siteUrl },
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  // The template keeps every <title> unique without repeating the brand in six files: a page declares
  // its own label and Next appends the site name. Before this, eight pages shipped an identical title.
  title: {
    default: SITE_TITLE,
    template: "%s · Navyro Bagaskara",
  },
  description: SITE_DESCRIPTION,
  keywords: [
    "Navyro Bagaskara",
    "UI/UX Designer",
    "Front-End Fundamentals",
    "Product Design",
    "Next.js Portfolio",
    "Design Systems",
    "Tailwind CSS",
  ],
  authors: [{ name: "Navyro Bagaskara" }],
  // Declared explicitly rather than left to the app/icon.* file convention, because the order and
  // types matter. Google Search reads these links and supports only BMP/GIF/ICO/PNG/JPEG/PPM/TIFF
  // (an SVG favicon is ignored), and it prefers an icon larger than 48x48 for the search snippet —
  // so the 96x96 PNG is declared here and the SVG follows for browsers, which do render it.
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32", type: "image/x-icon" },
      { url: "/icons/icon-96.png", sizes: "96x96", type: "image/png" },
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: ["/favicon.ico"],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    title: SITE_TITLE,
    // One description for the whole site. A second, shorter one used to live here, and at 87 characters it
    // tripped LinkedIn's "description should be at least 100 characters" warning while the real one was
    // correct all along.
    description: SITE_DESCRIPTION,
    type: "website",
    locale: "en_US",
    siteName: "Navyro Bagaskara",
    url: "/",
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${manrope.variable} ${inter.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/*
          Progressive enhancement for the scroll reveal (components/ScrollReveal.tsx).
          Runs before first paint, so JS-enabled visitors never see content flash in and out.
          The failsafe removes the class again after 2.5s if the bundle never mounted, so a
          failed chunk leaves every block visible instead of blank.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              'document.documentElement.classList.add("reveal-ready");' +
              'window.setTimeout(function(){if(!window.__revealAlive){document.documentElement.classList.remove("reveal-ready");}},2500);',
          }}
        />
      </head>
      <body className="font-sans antialiased bg-background text-text-primary flex min-h-screen flex-col transition-colors duration-200">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange={false}
        >
          <a href="#main" className="skip-link">
            Skip to main content
          </a>
          {/* No custom cursor: the decorative dot/circle that followed the pointer was removed so the
              native OS cursor is used everywhere. `components/CustomCursor.tsx` is kept on disk,
              unused, in case it is wanted again. Links, buttons and inputs therefore keep their
              default pointer/text cursors, and nothing overlays the project artwork. */}
          <Navbar />
          <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
            {children}
          </main>
          <Footer />
          <BackToTop />
        </ThemeProvider>
        {/* Person structured data: name, role, city, university, tools — nothing that is
            not already stated on the page or in the CV. */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(personJsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
        />
      </body>
    </html>
  );
}
