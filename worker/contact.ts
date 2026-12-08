import { CONTACT_PRIVACY_VERSION } from "../src/lib/legal";

const ASSETS_BASE = "https://firme-de-correo.vercel.app";
const EMAIL_RE = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const INLINE_CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const MESSAGE_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;
export const CONTACT_UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export interface ContactInput {
  name: string;
  email: string;
  organization: string;
  message: string;
  locale: "es" | "en";
  privacyConsent: string;
  turnstileToken: string;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

export type ContactSubmission = Omit<ContactInput, "turnstileToken">;

function singleLine(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  const cleaned = value.trim().replace(/\s+/g, " ");
  if (!cleaned || value.length > max || INLINE_CONTROL.test(value)) return "";
  return cleaned;
}

export function parseContactPayload(value: Record<string, unknown> | null): ContactInput | null {
  if (!value) return null;
  if (value.privacyConsent !== CONTACT_PRIVACY_VERSION) return null;
  if (Object.keys(value).some((key) => !["name", "email", "organization", "message", "locale", "privacyConsent", "turnstileToken"].includes(key))) return null;
  if (value.organization != null && typeof value.organization !== "string") return null;
  if (value.locale != null && value.locale !== "es" && value.locale !== "en") return null;
  if (value.turnstileToken != null && typeof value.turnstileToken !== "string") return null;

  const name = singleLine(value.name, 80);
  const rawEmail = singleLine(value.email, 254).toLowerCase();
  const organization = typeof value.organization === "string" ? value.organization : "";
  const message = typeof value.message === "string" ? value.message.replace(/\r\n?/g, "\n").trim() : "";
  const locale = value.locale === "en" ? "en" : "es";
  const turnstileToken = typeof value.turnstileToken === "string" ? value.turnstileToken.trim() : "";

  if (!name || !EMAIL_RE.test(rawEmail) || rawEmail.indexOf("@") > 64) return null;
  if (organization.length > 120 || INLINE_CONTROL.test(organization)) return null;
  if (!message || message.length > 4000 || MESSAGE_CONTROL.test(message)) return null;
  if (turnstileToken.length > 4096) return null;

  return {
    name,
    email: rawEmail,
    organization: organization.trim().replace(/\s+/g, " "),
    message,
    locale,
    privacyConsent: CONTACT_PRIVACY_VERSION,
    turnstileToken,
  };
}

function renderSummaryBlock(rows: Array<[string, string]>) {
  const inner = rows
    .map(([label, value]) => `<div style="margin:4px 0;"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value).replace(/\r?\n/g, "<br>")}</div>`)
    .join("");
  return `<div style="margin:16px 0;padding:14px 16px;background-color:#F5F8F8;border:1px solid #C6D2D4;border-left:3px solid #087187;color:#192326;font-size:14px;line-height:1.55;">${inner}</div>`;
}

function renderContactSignature() {
  const accent = "#925647";
  const tint = "#f8eeea";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="font-family:Arial,Helvetica,sans-serif;color:#192326;background-color:#FFFFFF;border-collapse:collapse;max-width:100%;">
  <tr>
   <td valign="top" style="padding:2px 16px 0 0;"><img src="${ASSETS_BASE}/Personal/img/email/Foto.jpg" alt="Arturo Vela" width="64" height="86" style="display:block;border:0;border-radius:6px;"></td>
   <td valign="top">
    <div style="font-size:18px;line-height:24px;font-weight:700;color:${accent};">Arturo Vela</div>
    <div style="font-size:12px;line-height:18px;color:#536468;padding:2px 0 10px;">Ing. de Sistemas · Tarapoto</div>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
     <tr>
      <td width="22" valign="middle" style="padding:3px 8px 3px 0;"><img src="${ASSETS_BASE}/assets/icons/mail.png" alt="" width="14" height="14" style="display:block;border:0;"></td>
      <td style="padding:2px 0;font-size:12px;line-height:18px;word-break:break-word;"><a href="mailto:contacto@velaarturo.com" style="color:#192326;text-decoration:none;">contacto@velaarturo.com</a></td>
     </tr>
     <tr>
      <td width="22" valign="middle" style="padding:3px 8px 3px 0;"><img src="${ASSETS_BASE}/assets/icons/phone.png" alt="" width="14" height="14" style="display:block;border:0;"></td>
      <td style="padding:2px 0;font-size:12px;line-height:18px;word-break:break-word;"><a href="tel:+51963653154" style="color:#192326;text-decoration:none;">+51 963 653 154</a></td>
     </tr>
     <tr>
      <td width="22" valign="middle" style="padding:3px 8px 3px 0;"><img src="${ASSETS_BASE}/assets/icons/globe.png" alt="" width="14" height="14" style="display:block;border:0;"></td>
      <td style="padding:2px 0;font-size:12px;line-height:18px;word-break:break-word;"><a href="https://velaarturo.com" style="color:#192326;text-decoration:none;">velaarturo.com</a></td>
     </tr>
    </table>
   </td>
  </tr>
  <tr>
   <td colspan="2" style="padding-top:14px;">
    <a href="https://www.linkedin.com/in/arturo-vela/" aria-label="LinkedIn" title="LinkedIn" style="display:inline-block;width:32px;height:32px;padding:7px;box-sizing:border-box;margin:0 6px 0 0;background-color:${tint};border:1px solid ${tint};border-radius:6px;text-decoration:none;vertical-align:top;"><img src="${ASSETS_BASE}/assets/icons/platforms/brand-linkedin.png" alt="LinkedIn" width="18" height="18" style="display:block;border:0;"></a>
    <a href="https://github.com/ArturoVela" aria-label="GitHub" title="GitHub" style="display:inline-block;width:32px;height:32px;padding:7px;box-sizing:border-box;margin:0 6px 0 0;background-color:${tint};border:1px solid ${tint};border-radius:6px;text-decoration:none;vertical-align:top;"><img src="${ASSETS_BASE}/assets/icons/platforms/brand-github.png" alt="GitHub" width="18" height="18" style="display:block;border:0;"></a>
    <a href="mailto:contacto@velaarturo.com" aria-label="Correo" title="Correo" style="display:inline-block;width:32px;height:32px;padding:7px;box-sizing:border-box;margin:0 6px 0 0;background-color:${tint};border:1px solid ${tint};border-radius:6px;text-decoration:none;vertical-align:top;"><img src="${ASSETS_BASE}/assets/icons/platforms/mail.png" alt="Correo" width="18" height="18" style="display:block;border:0;"></a>
   </td>
  </tr>
 </table>`;
}

function wrapCrmFrame(opts: {
  subject: string;
  preheader: string;
  subtitle: string;
  badge: string;
  bodyHtml: string;
  signatureHtml?: string;
  footerReason: string;
}) {
  return `<!doctype html>
<html lang="es">
<head>
 <meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1">
 <meta name="color-scheme" content="light">
 <title>${escapeHtml(opts.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F5F8F8;font-family:Arial,Helvetica,sans-serif;color:#192326;">
 <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(opts.preheader)}</div>
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F5F8F8;border-collapse:collapse;">
  <tr>
   <td align="center" style="padding:24px 12px;">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#FFFFFF;border:1px solid #C6D2D4;border-collapse:collapse;">
     <tr><td style="height:3px;background-color:#087187;font-size:0;line-height:0;">&nbsp;</td></tr>
     <tr>
      <td style="padding:20px 28px;border-bottom:1px solid #C6D2D4;background-color:#FFFFFF;">
       <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
        <tr>
         <td valign="middle">
          <span style="display:inline-block;background-color:#087187;color:#FFFFFF;font-weight:900;font-size:14px;line-height:18px;padding:6px 10px;letter-spacing:-0.02em;vertical-align:middle;">A/</span>
          <span style="display:inline-block;padding-left:10px;vertical-align:middle;">
           <strong style="display:block;font-size:15px;line-height:19px;color:#192326;">Arturo Vela</strong>
           <span style="display:block;font-size:12px;line-height:16px;color:#536468;">${escapeHtml(opts.subtitle)}</span>
          </span>
         </td>
         <td align="right" valign="middle">
          <span style="display:inline-block;padding:4px 10px;background-color:#E8F6F8;border:1px solid #C6D2D4;color:#087187;font-size:12px;font-weight:600;line-height:16px;">${escapeHtml(opts.badge)}</span>
         </td>
        </tr>
       </table>
      </td>
     </tr>
     <tr>
      <td style="padding:28px 28px 20px;">
       ${opts.bodyHtml}
      </td>
     </tr>
     ${opts.signatureHtml ? `<tr>
      <td style="padding:20px 28px 26px;border-top:1px solid #C6D2D4;">
       ${opts.signatureHtml}
      </td>
     </tr>` : ""}
     <tr>
      <td style="padding:20px 28px;background-color:#101A1D;color:#B1BFC1;font-size:12px;line-height:18px;">
       <div style="color:#F1F5F5;font-weight:700;margin-bottom:6px;">A/ · Arturo Vela</div>
       <div style="margin-bottom:8px;">${escapeHtml(opts.footerReason)}</div>
       <div>Puedes responder directamente a este correo o escribir a <a href="mailto:contacto@velaarturo.com" style="color:#AFE2EA;text-decoration:underline;">contacto@velaarturo.com</a> · Tarapoto, Perú.</div>
      </td>
     </tr>
    </table>
   </td>
  </tr>
 </table>
</body>
</html>`;
}

export function renderContactAutoReplyEmail(input: ContactSubmission) {
  const subject = "Recibimos tu mensaje · Arturo Vela";
  const summaryRows: Array<[string, string]> = [
    ["Nombre", input.name],
    ["Correo", input.email],
    ...(input.organization ? [["Organización o proyecto", input.organization] as [string, string]] : []),
    ["Mensaje", input.message],
  ];

  const bodyHtml = [
    `<p style="margin:0 0 14px;color:#192326;font-size:15px;line-height:1.65;">Hola ${escapeHtml(input.name)},</p>`,
    `<p style="margin:0 0 14px;color:#192326;font-size:15px;line-height:1.65;">Gracias por escribirme desde <a href="https://velaarturo.com" style="color:#087187;text-decoration:underline;">velaarturo.com</a>. Tu mensaje fue recibido correctamente y lo revisaré pronto para responderte a este mismo correo.</p>`,
    renderSummaryBlock(summaryRows),
    `<p style="margin:0 0 4px;color:#192326;font-size:15px;line-height:1.65;">Si necesitas agregar algún detalle adicional, puedes responder directamente a este correo.</p>`,
  ].join("\n");

  const html = wrapCrmFrame({
    subject,
    preheader: `Hola ${input.name}, gracias por escribirme desde velaarturo.com. Recibí tu mensaje correctamente.`,
    subtitle: "Portafolio y contacto",
    badge: "Confirmación de contacto",
    bodyHtml,
    signatureHtml: renderContactSignature(),
    footerReason: "Recibes este correo como confirmación automática por tu mensaje enviado en velaarturo.com.",
  });

  const text = [
    `Hola ${input.name},`,
    "",
    "Gracias por escribirme desde velaarturo.com. Tu mensaje fue recibido correctamente y lo revisaré pronto para responderte a este mismo correo.",
    "",
    ...summaryRows.map(([label, value]) => `${label}: ${value}`),
    "",
    "Si necesitas agregar algún detalle adicional, puedes responder directamente a este correo.",
    "",
    "--",
    "Arturo Vela",
    "Ing. de Sistemas · Tarapoto",
    "contacto@velaarturo.com · +51 963 653 154 · https://velaarturo.com",
  ].join("\n");

  return { subject, html, text };
}

export function renderContactOwnerEmail(input: ContactSubmission) {
  const subject = `Nuevo contacto desde velaarturo.com · ${input.name}`;
  const originPath = input.locale === "en" ? "/en/contact" : "/es/contacto";
  const summaryRows: Array<[string, string]> = [
    ["Nombre", input.name],
    ["Correo", input.email],
    ...(input.organization ? [["Organización o proyecto", input.organization] as [string, string]] : []),
    ["Formulario", `https://velaarturo.com${originPath}`],
    ["Mensaje", input.message],
  ];

  const bodyHtml = [
    `<p style="margin:0 0 14px;color:#192326;font-size:15px;line-height:1.65;">Se recibió un nuevo mensaje desde el formulario de contacto de tu portafolio.</p>`,
    renderSummaryBlock(summaryRows),
    `<p style="margin:0;color:#536468;font-size:13px;line-height:1.55;">Responde a este correo para contestar directamente a ${escapeHtml(input.email)}.</p>`,
  ].join("\n");

  const html = wrapCrmFrame({
    subject,
    preheader: `Nuevo mensaje de ${input.name} (${input.email}) desde velaarturo.com`,
    subtitle: "Aviso del portafolio",
    badge: "Nuevo contacto",
    bodyHtml,
    footerReason: "Notificación interna generada automáticamente desde velaarturo.com.",
  });

  const text = [
    "Nuevo mensaje desde el formulario de contacto de velaarturo.com:",
    "",
    ...summaryRows.map(([label, value]) => `${label}: ${value}`),
    "",
    `Responde a este correo para contestar a ${input.email}.`,
  ].join("\n");

  return { subject, html, text };
}

async function sendResendEmail(
  apiKey: string,
  payload: Record<string, unknown>,
  idempotencyKey: string,
  fetcher: typeof fetch,
) {
  const response = await fetcher("https://api.resend.com/emails", {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(`resend_http_${response.status}`);
  }
}

export async function sendContactEmail(
  apiKey: string,
  notifyTo: string,
  input: ContactSubmission,
  requestId: string,
  kind: "owner" | "reply",
  fetcher: typeof fetch = fetch,
) {
  const owner = kind === "owner";
  const mail = owner ? renderContactOwnerEmail(input) : renderContactAutoReplyEmail(input);
  await sendResendEmail(
    apiKey,
    {
      from: owner ? "Arturo Vela · Portafolio <contacto@velaarturo.com>" : "Arturo Vela <contacto@velaarturo.com>",
      to: [owner ? notifyTo : input.email],
      reply_to: owner ? input.email : "contacto@velaarturo.com",
      ...mail,
    },
    `porta-contact-${kind}-${requestId}`,
    fetcher,
  );
}
