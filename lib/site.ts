import type { Metadata } from "next";

/**
 * One place for the site's absolute origin.
 *
 * Open Graph images, sitemap entries and robots.txt all need absolute URLs. Set
 * NEXT_PUBLIC_SITE_URL in production; on Vercel the project URL is a sane fallback so a
 * preview deployment still resolves instead of pointing at localhost.
 */
export const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000");

/**
 * The title is the strongest on-page signal the site has, so it names the thing people search for:
 * "UI/UX designer portfolio". The front-end skill moved to the description rather than being dropped —
 * a fourth clause here would dilute the phrase Google matches and push the name out of the first
 * 40 characters, which is what a search result actually shows.
 */
export const SITE_TITLE = "Navyro Bagaskara — UI/UX Designer Portfolio";

/**
 * Primary navigation, shared by the desktop bar (components/Navbar.tsx) and the mobile panel
 * (components/MobileMenu.tsx). They used to keep separate arrays and the mobile one silently lost
 * /design — the page existed but could not be reached on a phone.
 */
export const NAV_LINKS = [
  { name: "WORK", href: "/work" },
  { name: "DESIGN", href: "/design" },
  { name: "ABOUT", href: "/about" },
  { name: "CONTACT", href: "/contact" },
] as const;

/** True for the route itself and anything nested under it, so /design/himsi-content-system highlights. */
export function isNavActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export const SITE_DESCRIPTION =
  "Personal Portfolio & Case Studies of Navyro Bagaskara. Specializing in UI/UX Design and Product Strategy, with a solid grasp of front-end fundamentals.";

export const OG_IMAGE = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  alt: "Navyro Bagaskara — UI/UX Designer & Front-End Fundamentals",
  type: "image/png",
};

/**
 * One page's metadata, built the same way everywhere.
 *
 * Why this exists: every page but /design used to declare `{ alternates: { canonical } }` and nothing
 * else, so the home page, /work, all six case studies, /about, /resume and /contact served the exact
 * same <title> and description. Eight pages competing with one label is the weakest SEO state a site
 * can ship in — Google is free to rewrite duplicate titles, and every shared case-study link showed
 * the generic card.
 *
 * `title` is the page label only; app/layout.tsx appends the site name through its title template.
 * openGraph and twitter are set explicitly because Next replaces those objects wholesale, so leaving
 * them out would drop the image from every page that defines its own metadata.
 */
export function pageMetadata({
  title,
  description,
  path: pagePath,
  ogTitle,
}: {
  title: string;
  description: string;
  path: string;
  ogTitle?: string;
}): Metadata {
  const socialTitle = ogTitle ?? `${title} · Navyro Bagaskara`;
  // Search results and link previews truncate around 160 characters; a case-study summary cut mid-word
  // reads like a bug, so trim at the last word boundary instead.
  const desc =
    description.length > 158
      ? `${description.slice(0, 157).replace(/[,;:.\s]+\S*$/, "")}…`
      : description;
  return {
    title,
    description: desc,
    alternates: { canonical: pagePath },
    openGraph: {
      title: socialTitle,
      description: desc,
      url: pagePath,
      type: "website",
      siteName: "Navyro Bagaskara",
      images: [OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description: desc,
      images: [OG_IMAGE],
    },
  };
}
