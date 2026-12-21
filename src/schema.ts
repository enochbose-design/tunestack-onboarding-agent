// What the onboarding agent must collect. Each section lists its fields;
// `required` fields must be answered (or explicitly marked "not applicable"/"unknown")
// before the agent may finish.

export interface FieldDef {
  key: string;
  label: string;
  required: boolean;
}

export interface SectionDef {
  key: string;
  title: string;
  fields: FieldDef[];
}

const f = (key: string, label: string, required = true): FieldDef => ({ key, label, required });

export const SECTIONS: SectionDef[] = [
  {
    key: "business",
    title: "Business basics",
    fields: [
      f("business_name", "Business / trading name"),
      f("industry", "Industry and what the business does"),
      f("location", "Location(s) and service area"),
      f("audience", "Main customers"),
      f("differentiators", "What makes them different from competitors", false),
    ],
  },
  {
    key: "contacts",
    title: "Contacts and approvals",
    fields: [
      f("primary_contact", "Main contact name and role"),
      f("contact_details", "Email and phone/WhatsApp for the project"),
      f("approver", "The one person who collects feedback and approves changes"),
      f("preferred_channel", "Preferred way to communicate (WhatsApp, email, calls)", false),
    ],
  },
  {
    key: "goals",
    title: "Goals and customer journey",
    fields: [
      f("main_goal", "Main goal for the website"),
      f("enquiry_sources", "Where enquiries come from today (Facebook, walk-ins, referrals...)"),
      f("common_questions", "What customers ask most often"),
      f("who_replies", "Who replies to enquiries, and how"),
      f("next_step", "The action customers should take (call, WhatsApp, quote form, booking)"),
      f("success_measure", "How they'll know the site is working"),
      f("deadline", "Target launch date or event", false),
    ],
  },
  {
    key: "scope",
    title: "Package and scope",
    fields: [
      f("package", "Package interest (Essential, Professional, Premium or unsure)"),
      f("pages", "Pages they want"),
      f("features", "Features needed (enquiry form, gallery, catalogue, bookings, staff accounts...)"),
      f("out_of_scope_requests", "Requests that are quoted separately (payments, live availability, integrations)", false),
      f("support_plan", "Interest in monthly support (Basic, Business, Managed, none, unsure)"),
      f("budget", "Budget range", false),
    ],
  },
  {
    key: "brand",
    title: "Brand assets",
    fields: [
      f("logo", "Logo status (uploaded, will send, needs one)"),
      f("colours", "Brand colours"),
      f("fonts", "Fonts, if any", false),
      f("tone", "Tone of voice (friendly, premium, playful...)"),
      f("liked_sites", "Websites they like and why", false),
    ],
  },
  {
    key: "content",
    title: "Content",
    fields: [
      f("services_list", "Products/services with prices, or who will supply them"),
      f("photos", "Photos status (have, will send, need a shoot)"),
      f("business_info", "Address, opening hours, phone, WhatsApp, email to show on the site"),
      f("social_links", "Facebook, Instagram, TikTok, Google Business links", false),
      f("existing_text", "Existing text they want reused (about us, FAQs, policies)", false),
      f("content_owner", "Who writes or supplies the content, and by when"),
    ],
  },
  {
    key: "current_site",
    title: "Current website and domain",
    fields: [
      f("existing_site", "Current website URL, or none"),
      f("keep_from_existing", "What to keep from the current site (redesigns only)", false),
      f("domain", "Domain they own or want"),
    ],
  },
  {
    key: "access",
    title: "Accounts and access (no passwords)",
    fields: [
      f("domain_registrar", "Who registered the domain and with which provider"),
      f("hosting", "Current hosting provider, or none"),
      f("email_provider", "Email provider (Gmail, Outlook, host email...)"),
      f("google_business", "Google Business Profile: exists? who manages it?"),
      f("social_admins", "Who is admin on Facebook/Instagram pages"),
      f("access_plan", "Agreed way to give TuneStack access (invite as user/delegate, or screen-share)"),
    ],
  },
];

export const SECTION_KEYS = SECTIONS.map((s) => s.key) as [string, ...string[]];

export function findField(section: string, field: string): FieldDef | undefined {
  return SECTIONS.find((s) => s.key === section)?.fields.find((x) => x.key === field);
}

export type Answers = Record<string, Record<string, string>>;

export function missingRequired(answers: Answers): { section: string; field: string; label: string }[] {
  const out: { section: string; field: string; label: string }[] = [];
  for (const s of SECTIONS) {
    for (const fd of s.fields) {
      if (fd.required && !answers[s.key]?.[fd.key]?.trim()) {
        out.push({ section: s.key, field: fd.key, label: fd.label });
      }
    }
  }
  return out;
}

export function progress(answers: Answers): { done: number; total: number } {
  const req = SECTIONS.flatMap((s) => s.fields.filter((x) => x.required));
  return { done: req.length - missingRequired(answers).length, total: req.length };
}

export function schemaText(): string {
  return SECTIONS.map(
    (s) =>
      `## ${s.key} (${s.title})\n` +
      s.fields.map((x) => `- ${x.key}${x.required ? " *" : ""}: ${x.label}`).join("\n"),
  ).join("\n\n");
}

// Values that look like credentials are refused before they are stored.
const SECRET_PATTERNS = [
  /\bpass(word|wd|code)?\s*[:=]/i,
  /\bpwd\s*[:=]/i,
  /\b(api[_-]?key|secret|token)\s*[:=]/i,
  /\b\d{3}\s?\d{3}\b.*\b(otp|2fa|verification code)\b/i,
  /\bsk-[A-Za-z0-9_-]{16,}/,
];

export function looksLikeSecret(value: string): boolean {
  return SECRET_PATTERNS.some((re) => re.test(value));
}
