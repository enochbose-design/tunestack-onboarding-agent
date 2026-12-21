// TuneStack's offer, taken from "TuneStack Services" (December 2026).
// Edit this file when packages or prices change; the agent and the brief read it.

export const MODEL = "claude-opus-5-5";

export const STUDIO = {
  name: "TuneStack",
  location: "Suva, Fiji",
  currency: "FJD",
  summary:
    "An independent web studio in Suva that designs, builds and tests websites for businesses across Fiji.",
};

export const PACKAGES = [
  {
    name: "Essential",
    price: 1200,
    revisions: 1,
    includes:
      "One landing page with business information, Google Maps, opening hours, WhatsApp and contact links, basic SEO, mobile layout.",
  },
  {
    name: "Professional",
    price: 2500,
    revisions: 2,
    includes:
      "Up to five pages, enquiry or quote form, gallery, admin dashboard to edit products/services, photo uploads, search and filters, basic SEO.",
  },
  {
    name: "Premium",
    price: 4000,
    revisions: 3,
    includes:
      "Up to ten pages, custom enquiry or booking workflow, customer enquiry dashboard, multiple staff accounts, advanced analytics, staff training.",
  },
] as const;

export const SUPPORT_PLANS = [
  { name: "Basic", price: 50, includes: "Hosting, SSL, backups, security updates." },
  { name: "Business", price: 100, includes: "Basic plus 1 hr/month content changes and a monthly analytics report." },
  {
    name: "Managed",
    price: 200,
    includes: "Business plus 3 hrs/month changes, up to 15 inventory updates/month, priority support.",
  },
] as const;

export const TERMS = [
  "Prices are proposed starting prices; the written quote confirms the final scope.",
  "Live availability, instant reservations, online payments, extra pages, custom tools and connections to other systems are quoted separately.",
  "Payment schedule: 40% on accepting the quote, 30% at the working demo, 30% before launch.",
  "One revision round = one consolidated list of changes to the agreed design or content.",
  "One person on the client side collects feedback and approves changes.",
  "Domain renewals and paid third-party services are billed separately.",
];

export function offerText(): string {
  const pk = PACKAGES.map(
    (p) => `- ${p.name}: from ${STUDIO.currency} $${p.price.toLocaleString("en")} (${p.revisions} revision round${p.revisions > 1 ? "s" : ""}). ${p.includes}`,
  ).join("\n");
  const sp = SUPPORT_PLANS.map((s) => `- ${s.name}: ${STUDIO.currency} $${s.price}/month. ${s.includes}`).join("\n");
  return `Website packages (one-time build):\n${pk}\n\nOptional monthly support:\n${sp}\n\nTerms:\n${TERMS.map((t) => `- ${t}`).join("\n")}`;
}
