import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { FALLBACK_ENVELOPE } from "@/content/fallback";
import { FALLBACK_ENVELOPE_EN } from "@/content/fallback-en";
import { withProjectCatalog } from "@/lib/projectCatalog";
import { CONTACT_PRIVACY_VERSION, PRIVACY_POLICY_VERSION } from "@/lib/legal";
import { routePath } from "@/i18n";
import worker, { isSameOrigin, metaForPath, normalizeLegacyPath, parseCommentPayload } from "../worker/index";
import { parseContactPayload, renderContactAutoReplyEmail, renderContactOwnerEmail } from "../worker/contact";
import { processContactOutbox } from "../worker/contact-outbox";

function executionContext() {
  return { waitUntil: vi.fn(), passThroughOnException: vi.fn() } as unknown as ExecutionContext;
}

function stubContentCache(responses: Response[] = []) {
  const match = vi.fn(async () => responses.shift());
  const put = vi.fn(async () => undefined);
  vi.stubGlobal("caches", { default: { match, put } });
  return { match, put };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("contenido dinámico", () => {
  it("expone proyectos nuevos y sus fotos desde Second Brain sin reconstruir el catálogo", async () => {
    stubContentCache();
    const project = {
      ...FALLBACK_ENVELOPE.data.projects[0], id: "project-new", slug: "nuevo", title: "Nuevo desde Second Brain",
      cover: { src: "/media/2/new-cover", alt: "Pantalla principal", width: 1280, height: 720 },
      gallery: [{ src: "/media/2/new-screen", alt: "Pantalla de detalle", width: 1280, height: 720 }],
    };
    const env = {
      SITE_KEY: "velaarturo", BRAIN_CONTENT_TOKEN: "test-only-token",
      BRAIN: { fetch: vi.fn(async () => Response.json({ ...FALLBACK_ENVELOPE, data: { ...FALLBACK_ENVELOPE.data, projects: [project] } })) },
    } as unknown as Env;
    const response = await worker.fetch(new Request("https://velaarturo.com/api/content/projects/nuevo") as unknown as Parameters<typeof worker.fetch>[0], env, executionContext());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: project });
  });

  it("consulta el borrador autorizado sin leer ni escribir caché pública", async () => {
    const cache = stubContentCache();
    const brainFetch = vi.fn(async (_request: Request) => Response.json(FALLBACK_ENVELOPE));
    const env = { SITE_KEY: "velaarturo", BRAIN_CONTENT_TOKEN: "test-only-token", BRAIN: { fetch: brainFetch } } as unknown as Env;
    const response = await worker.fetch(new Request("https://velaarturo.com/api/content/preview?token=private-preview") as unknown as Parameters<typeof worker.fetch>[0], env, executionContext());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-portfolio-source")).toBe("preview");
    expect(brainFetch.mock.calls[0]![0].url).toBe("https://secondbrain.internal/internal/v1/portfolio/velaarturo/preview?token=private-preview&locale=es");
    expect(cache.match).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
  });

  it.each(["/api/content/preview", "/__preview"])("rechaza %s sin token", async (path) => {
    const response = await worker.fetch(new Request(`https://velaarturo.com${path}`) as unknown as Parameters<typeof worker.fetch>[0], {} as Env, executionContext());
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("responde 404 para una vista previa expirada sin cargar la aplicación pública", async () => {
    const assetsFetch = vi.fn();
    const env = { SITE_KEY: "velaarturo", BRAIN_CONTENT_TOKEN: "test-only-token", BRAIN: { fetch: vi.fn(async () => new Response(null, { status: 404 })) }, ASSETS: { fetch: assetsFetch } } as unknown as Env;
    const response = await worker.fetch(new Request("https://velaarturo.com/__preview?token=expired") as unknown as Parameters<typeof worker.fetch>[0], env, executionContext());
    expect(response.status).toBe(404);
    expect(assetsFetch).not.toHaveBeenCalled();
  });

  it("sirve fotos privadas de borrador con token y sin introducirlas en caché pública", async () => {
    const cache = stubContentCache();
    const brainFetch = vi.fn(async (_request: Request) => new Response("preview-image", { headers: { "content-type": "image/webp" } }));
    const env = { SITE_KEY: "velaarturo", BRAIN_CONTENT_TOKEN: "test-only-token", BRAIN: { fetch: brainFetch } } as unknown as Env;
    const response = await worker.fetch(new Request("https://velaarturo.com/media/2/draft-photo?token=private-preview") as unknown as Parameters<typeof worker.fetch>[0], env, executionContext());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(brainFetch.mock.calls[0]![0].url).toBe("https://secondbrain.internal/internal/v1/portfolio/velaarturo/media/2/draft-photo?token=private-preview");
    expect(cache.match).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("sirve el manifiesto v1 de Second Brain cuando el token y el binding están configurados", async () => {
    const remoteEnvelope = {
      ...FALLBACK_ENVELOPE,
      publishedRevision: 99,
      generatedAt: "2026-09-05T12:00:00.000-05:00",
    };
    const brainFetch = vi.fn(async (_request: Request) => Response.json(remoteEnvelope));
    const cache = stubContentCache();
    const ctx = executionContext();
    const env = {
      SITE_KEY: "velaarturo",
      CANONICAL_ORIGIN: "https://velaarturo.com",
      BRAIN_CONTENT_TOKEN: "test-only-shared-token",
      BRAIN: { fetch: brainFetch },
    } as unknown as Env;

    const response = await worker.fetch(
      new Request("https://velaarturo.com/api/content/manifest") as unknown as Parameters<typeof worker.fetch>[0],
      env,
      ctx,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("x-portfolio-source")).toBe("brain");
    expect(await response.json()).toEqual(withProjectCatalog(remoteEnvelope, "es"));
    expect(brainFetch).toHaveBeenCalledTimes(1);
    const brainRequest = brainFetch.mock.calls[0]![0];
    expect(brainRequest.url).toBe("https://secondbrain.internal/internal/v1/portfolio/velaarturo/manifest?locale=es");
    expect(brainRequest.headers.get("authorization")).toBe("Bearer test-only-shared-token");
    expect(ctx.waitUntil).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledTimes(2);
  });

  it("no oculta con el snapshot bundled un fallo de la integración configurada", async () => {
    stubContentCache();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const env = {
      SITE_KEY: "velaarturo",
      CANONICAL_ORIGIN: "https://velaarturo.com",
      BRAIN_CONTENT_TOKEN: "test-only-shared-token",
      BRAIN: { fetch: vi.fn(async () => new Response(null, { status: 503 })) },
    } as unknown as Env;

    const response = await worker.fetch(
      new Request("https://velaarturo.com/api/content/manifest") as unknown as Parameters<typeof worker.fetch>[0],
      env,
      executionContext(),
    );

    expect(response.status).toBe(503);
    expect(response.headers.get("x-portfolio-source")).toBeNull();
    expect(await response.json()).toEqual({ error: "El contenido dinámico no está disponible" });
  });

  it("reserva el snapshot bundled para un entorno sin integración completa", async () => {
    stubContentCache();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const env = {
      SITE_KEY: "velaarturo",
      CANONICAL_ORIGIN: "https://velaarturo.com",
      BRAIN: { fetch: vi.fn() },
    } as unknown as Env;

    const response = await worker.fetch(
      new Request("https://velaarturo.com/api/content/manifest") as unknown as Parameters<typeof worker.fetch>[0],
      env,
      executionContext(),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("x-portfolio-source")).toBe("bundled");
    expect(await response.json()).toEqual(withProjectCatalog(FALLBACK_ENVELOPE, "es"));
  });
});

describe("rutas heredadas", () => {
  it.each([
    ["/es/articulos", "/es/articulos"],
    ["/en/articles/discord-para-negocios", "/en/articles/discord-para-negocios"],
    ["/es/articulos/?category=Investigacion", "/es/articulos/?category=Investigacion"],
    ["/articulos/discord-para-negocios", "/es/articulos/discord-para-negocios"],
    ["/blog/Discord-Para-Negocios", "/es/articulos/discord-para-negocios"],
    ["/en/feed.xml", "/en/feed.xml"],
    ["/feed.xml", "/es/feed.xml"],
  ])("traslada %s al blog con 301 sin consultar contenido", async (from, to) => {
    for (const method of ["GET", "HEAD"]) {
      const response = await worker.fetch(new Request(`https://velaarturo.com${from}`, { method }) as never, {} as Env, executionContext());
      expect(response.status).toBe(301);
      expect(response.headers.get("location")).toBe(`https://blog.velaarturo.com${to}`);
    }
  });
  it.each([
    ["/project", "/es/proyectos"],
    ["/blog", "/es/articulos"],
    ["/about", "/es/perfil"],
    ["/cv", "/es/perfil"],
    ["/contact", "/es/contacto"],
    ["/pricing", "/es/#servicios"],
  ])("redirige %s a %s", (from, to) => {
    expect(normalizeLegacyPath(from)).toBe(to);
  });

  it("redirige la raíz según cookie y después Accept-Language", async () => {
    const env = { CANONICAL_ORIGIN: "https://velaarturo.com" } as Env;
    const cookie = await worker.fetch(new Request("https://velaarturo.com/", { headers: { cookie: "portfolio_locale=es", "accept-language": "en-US" } }) as never, env, executionContext());
    const language = await worker.fetch(new Request("https://velaarturo.com/", { headers: { "accept-language": "en-US,en;q=0.9" } }) as never, env, executionContext());
    expect([cookie.status, cookie.headers.get("location")]).toEqual([302, "https://velaarturo.com/es/"]);
    expect([language.status, language.headers.get("location")]).toEqual([302, "https://velaarturo.com/en/"]);
  });
});

describe("salidas bilingües", () => {
  it("separa manifiesto, caché y cabeceras por idioma", async () => {
    const cache = stubContentCache();
    const brainFetch = vi.fn(async (_request: Request) => Response.json(FALLBACK_ENVELOPE_EN));
    const env = { SITE_KEY: "velaarturo", BRAIN_CONTENT_TOKEN: "token", BRAIN: { fetch: brainFetch } } as unknown as Env;
    const response = await worker.fetch(new Request("https://velaarturo.com/api/content/manifest?locale=en") as never, env, executionContext());
    expect(response.headers.get("content-language")).toBe("en");
    expect(response.headers.get("etag")).toContain("-en");
    expect(brainFetch.mock.calls[0]![0].url).toContain("manifest?locale=en");
    expect(cache.put).toHaveBeenCalledTimes(2);
  });

  it("mantiene sitemap del portafolio y traslada feed al blog", async () => {
    stubContentCache();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const env = { SITE_KEY: "velaarturo", CANONICAL_ORIGIN: "https://velaarturo.com", BRAIN: { fetch: vi.fn() } } as unknown as Env;
    const sitemapResponse = await worker.fetch(new Request("https://velaarturo.com/sitemap.xml") as never, env, executionContext());
    const sitemap = await sitemapResponse.text();
    expect(sitemap).toContain("https://velaarturo.com/es/proyectos/coffee");
    expect(sitemap).toContain("https://velaarturo.com/en/projects/coffee");
    expect(sitemap).toContain("https://velaarturo.com/es/legal");
    expect(sitemap).toContain("https://velaarturo.com/en/legal");
    expect(sitemap).toContain('hreflang="x-default"');
    expect(sitemap).not.toContain("/es/articulos");
    expect(sitemap).not.toContain("/en/articles");
    const feedResponse = await worker.fetch(new Request("https://velaarturo.com/en/feed.xml") as never, env, executionContext());
    expect(feedResponse.status).toBe(301);
    expect(feedResponse.headers.get("location")).toBe("https://blog.velaarturo.com/en/feed.xml");
  });
});

describe("comentarios", () => {
  it("normaliza una carga válida", () => {
    expect(parseCommentPayload({ publicationId: "article-discord-business", name: "  Ada   Lovelace ", message: " Interesante ", turnstileToken: "token", privacyConsent: PRIVACY_POLICY_VERSION })).toEqual({
      publicationId: "article-discord-business",
      name: "Ada Lovelace",
      message: "Interesante",
      turnstileToken: "token",
      privacyConsent: PRIVACY_POLICY_VERSION,
    });
  });

  it("rechaza entradas fuera de límites", () => {
    expect(parseCommentPayload({ publicationId: "x", name: "Ada", message: "Hola", turnstileToken: "token", privacyConsent: PRIVACY_POLICY_VERSION })).toBeNull();
    expect(parseCommentPayload({ publicationId: "article-1", name: "Ada", message: "x".repeat(2001), turnstileToken: "token", privacyConsent: PRIVACY_POLICY_VERSION })).toBeNull();
  });

  it.each([undefined, false, true, "on", "2020-01-01"])("rechaza autorización ausente o versión incorrecta: %s", (privacyConsent) => {
    expect(parseCommentPayload({ publicationId: "article-1", name: "Ada", message: "Hola", turnstileToken: "token", privacyConsent })).toBeNull();
  });

  it("rechaza el envío sin autorización antes de verificar o escribir datos", async () => {
    const prepare = vi.fn();
    const limit = vi.fn();
    const response = await worker.fetch(new Request("https://velaarturo.com/api/comments", {
      method: "POST", headers: { origin: "https://velaarturo.com", "content-type": "application/json" },
      body: JSON.stringify({ publicationId: "article-1", name: "Ada", message: "Hola", turnstileToken: "token" }),
    }) as never, { DB: { prepare }, COMMENT_RATE_LIMITER: { limit } } as unknown as Env, executionContext());
    expect(response.status).toBe(400);
    expect(prepare).not.toHaveBeenCalled();
    expect(limit).not.toHaveBeenCalled();
  });

  it("guarda la versión autorizada junto al comentario sin publicarla", async () => {
    stubContentCache();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true })));
    const run = vi.fn(async () => undefined);
    const bind = vi.fn(() => ({ run }));
    const prepare = vi.fn(() => ({ bind }));
    const env = { SITE_KEY: "velaarturo", TURNSTILE_SECRET_KEY: "test-only", DB: { prepare }, COMMENT_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Env;
    const response = await worker.fetch(new Request("https://velaarturo.com/api/comments", {
      method: "POST", headers: { origin: "https://velaarturo.com", "content-type": "application/json" },
      body: JSON.stringify({ publicationId: FALLBACK_ENVELOPE.data.articles[0].id, name: "Ada", message: "Hola", turnstileToken: "token", privacyConsent: PRIVACY_POLICY_VERSION }),
    }) as never, env, executionContext());
    expect(response.status).toBe(201);
    expect(prepare).toHaveBeenCalledWith(expect.stringContaining("privacy_policy_version"));
    expect(bind.mock.calls[0]).toEqual([expect.any(String), FALLBACK_ENVELOPE.data.articles[0].id, "Ada", "Hola", expect.any(String), PRIVACY_POLICY_VERSION]);
    expect(run).toHaveBeenCalledOnce();
    expect(await response.json()).toMatchObject({ data: { name: "Ada", message: "Hola" } });
  });

  it("solo permite el mismo origen cuando Origin está presente", () => {
    expect(isSameOrigin(new Request("https://velaarturo.com/api/comments", { headers: { origin: "https://velaarturo.com" } }))).toBe(true);
    expect(isSameOrigin(new Request("https://velaarturo.com/api/comments", { headers: { origin: "https://example.com" } }))).toBe(false);
    expect(isSameOrigin(new Request("https://velaarturo.com/api/comments"))).toBe(false);
    expect(isSameOrigin(new Request("https://velaarturo.com/api/comments", { headers: { "sec-fetch-site": "same-origin" } }))).toBe(true);
  });
});

describe("SEO por ruta", () => {
  it.each(["es", "en"] as const)("sirve la página legal en %s con HTTP 200 y canonical correcto", (locale) => {
    const path = routePath(locale, "legal");
    const meta = metaForPath(path, locale === "en" ? FALLBACK_ENVELOPE_EN.data : FALLBACK_ENVELOPE.data, "https://velaarturo.com");
    expect(meta.status).toBe(200);
    expect(meta.canonicalPath).toBe(path);
    expect(meta.title).toContain(locale === "en" ? "Privacy" : "Privacidad");
  });
  it("sirve /all sin indexarlo", () => {
    const meta = metaForPath("/all", FALLBACK_ENVELOPE.data, "https://velaarturo.com");
    expect(meta.status).toBe(200);
    expect(meta.noindex).toBe(true);
    expect(meta.title).toContain("Todos los proyectos");
  });

  it("crea metadatos de proyecto y artículo", () => {
    const project = metaForPath("/proyectos/hub", FALLBACK_ENVELOPE.data, "https://velaarturo.com");
    const article = metaForPath("/articulos/discord-para-negocios", FALLBACK_ENVELOPE.data, "https://velaarturo.com");
    expect(project.status).toBe(200);
    expect(project.structuredData["@type"]).toBe("CreativeWork");
    const explora = metaForPath("/proyectos/explora-san-martin", FALLBACK_ENVELOPE.data, "https://velaarturo.com");
    expect(explora.image).toBe("https://velaarturo.com/assets/images/project-covers/explora-home.webp");
    expect([explora.imageWidth, explora.imageHeight]).toEqual([1280, 720]);
    expect(article.type).toBe("article");
    expect(article.structuredData["@type"]).toBe("BlogPosting");
  });

  it("devuelve 404 real y noindex para un slug desconocido", () => {
    const meta = metaForPath("/proyectos/no-existe", FALLBACK_ENVELOPE.data, "https://velaarturo.com");
    expect(meta.status).toBe(404);
    expect(meta.noindex).toBe(true);
  });
});

describe("contacto automático", () => {
  it("protege Siteverify con su propio límite y reserva el cupo de envíos para verificaciones válidas", async () => {
    const verify = vi.fn(async (_url: string, _options: RequestInit) => Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] }));
    vi.stubGlobal("fetch", verify);
    const attemptLimit = vi.fn(async () => ({ success: true })).mockResolvedValueOnce({ success: false });
    const sendLimit = vi.fn(async () => ({ success: false }));
    const prepare = vi.fn();
    const env = {
      DB: { prepare },
      TURNSTILE_SECRET_KEY: "synthetic-only",
      CONTACT_ATTEMPT_LIMITER: { limit: attemptLimit },
      COMMENT_RATE_LIMITER: { limit: sendLimit },
    } as unknown as Env;
    const submit = () => worker.fetch(new Request("https://velaarturo.com/api/contact", {
      method: "POST",
      headers: { origin: "https://velaarturo.com", "content-type": "application/json" },
      body: JSON.stringify({ name: "Ada", email: "ada@example.test", message: "Consulta de prueba", locale: "es", privacyConsent: CONTACT_PRIVACY_VERSION, turnstileToken: "synthetic" }),
    }) as never, env, executionContext());

    const attemptBlocked = await submit();
    expect(attemptBlocked.status).toBe(429);
    expect(attemptBlocked.headers.get("retry-after")).toBe("60");
    expect(verify).not.toHaveBeenCalled();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const rejected = await submit();
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toMatchObject({ code: "verification_required" });
    }
    expect(sendLimit).not.toHaveBeenCalled();
    expect(verify.mock.calls[0][1].body).toEqual(new URLSearchParams({ secret: "synthetic-only", response: "synthetic" }));

    verify.mockResolvedValueOnce(Response.json({ success: false, "error-codes": ["invalid-input-secret"] }, { status: 400 }));
    const unavailable = await submit();
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toMatchObject({ code: "verification_unavailable" });
    expect(sendLimit).not.toHaveBeenCalled();

    verify.mockResolvedValueOnce(Response.json({ success: true, action: "portfolio_contact", hostname: "velaarturo.com" }));
    const sendingBlocked = await submit();
    expect(sendingBlocked.status).toBe(429);
    expect(sendingBlocked.headers.get("retry-after")).toBe("60");
    expect(sendLimit).toHaveBeenCalledOnce();
    expect(prepare).not.toHaveBeenCalled();
  });

  it("valida payload y rechaza consentimiento ausente o saltos de línea en campos simples", () => {
    expect(parseContactPayload({
      name: "  Ada   Lovelace ",
      email: "ADA@EXAMPLE.COM",
      organization: "Analytical Engine",
      message: "Necesito automatizar un flujo.",
      locale: "en",
      privacyConsent: CONTACT_PRIVACY_VERSION,
    })).toEqual({
      name: "Ada Lovelace",
      email: "ada@example.com",
      organization: "Analytical Engine",
      message: "Necesito automatizar un flujo.",
      locale: "en",
      privacyConsent: CONTACT_PRIVACY_VERSION,
      turnstileToken: "",
    });
    expect(parseContactPayload({ name: "Ada", email: "ada@example.com", message: "Hola", privacyConsent: "2020-01-01" })).toBeNull();
    expect(parseContactPayload({ name: "Ada\r\nBcc: x@y.com", email: "ada@example.com", message: "Hola", privacyConsent: CONTACT_PRIVACY_VERSION })).toBeNull();
    expect(parseContactPayload({ name: "Ada", email: "ada@example.com", organization: { $ne: null }, message: "Hola", privacyConsent: CONTACT_PRIVACY_VERSION })).toBeNull();
  });

  it("genera correo de respuesta en español con diseño CRM y firma de contacto, y aviso interno sin firma", () => {
    const input = parseContactPayload({
      name: "María <Pérez>",
      email: "maria@example.com",
      organization: "Cafetalera",
      message: "Hola\nQuiero cotizar.",
      locale: "en",
      privacyConsent: CONTACT_PRIVACY_VERSION,
    })!;
    const reply = renderContactAutoReplyEmail(input);
    expect(reply.subject).toBe("Recibimos tu mensaje · Arturo Vela");
    expect(reply.html).toContain("#087187");
    expect(reply.html).toContain("#925647");
    expect(reply.html).toContain("https://firme-de-correo.vercel.app/Personal/img/email/Foto.jpg");
    expect(reply.html).toContain("contacto@velaarturo.com");
    expect(reply.html).toContain("Confirmación de contacto");
    expect(reply.html).toContain("María &lt;Pérez&gt;");
    expect(reply.html).not.toContain("María <Pérez>");

    const owner = renderContactOwnerEmail(input);
    expect(owner.subject).toContain("Nuevo contacto desde velaarturo.com");
    expect(owner.html).toContain("Nuevo contacto");
    expect(owner.html).not.toContain("Foto.jpg");
  });

  it("guarda antes de responder, entrega ambos correos y reintenta solo el CRM pendiente", async () => {
    using sqlite = new DatabaseSync(":memory:");
    sqlite.exec(readFileSync(new URL("../migrations/0003_contact_outbox.sql", import.meta.url), "utf8"));
    const db = {
      prepare: (sql: string) => ({
        bind: (...args: Array<string | number>) => ({
          first: async (column?: string) => {
            const row = sqlite.prepare(sql).get(...args);
            return column ? row?.[column] ?? null : row ?? null;
          },
          all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
          run: async () => sqlite.prepare(sql).run(...args),
        }),
      }),
    };
    const crm = vi.fn()
      .mockRejectedValueOnce(new Error("temporarily unavailable"))
      .mockResolvedValue(true);
    const fetchMock = vi.fn(async (url: string, _: RequestInit) => url.includes("siteverify")
      ? Response.json({ success: true, action: "portfolio_contact", hostname: "velaarturo.com" })
      : Response.json({ id: "re_123" }));
    vi.stubGlobal("fetch", fetchMock);
    const outboxEnv = {
      DB: db as unknown as D1Database,
      CRM: { receive: crm },
      RESEND_API_KEY: "re_test_key",
      TURNSTILE_SECRET_KEY: "synthetic-only",
      COMMENT_RATE_LIMITER: { limit: async () => ({ success: true }) },
    };
    const env = outboxEnv as unknown as Env;
    const ctx = executionContext();
    const id = crypto.randomUUID();
    const submit = (message = "Quiero hablar sobre un sistema.") => worker.fetch(new Request("https://velaarturo.com/api/contact", {
      method: "POST",
      headers: { origin: "https://velaarturo.com", "content-type": "application/json", "idempotency-key": id },
      body: JSON.stringify({
        name: "Carlos Ruiz", email: "carlos@example.com", organization: "Taller Norte",
        message, locale: "es", privacyConsent: CONTACT_PRIVACY_VERSION, turnstileToken: "synthetic-challenge",
      }),
    }) as never, env, ctx);
    const wait = async () => {
      await Promise.all(vi.mocked(ctx.waitUntil).mock.calls.map(([promise]) => promise));
    };

    const response = await submit();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { ok: true } });
    expect(sqlite.prepare("SELECT payload FROM contact_outbox WHERE id = ?").get(id)?.payload).toContain("Taller Norte");
    expect(sqlite.prepare("SELECT payload FROM contact_outbox WHERE id = ?").get(id)?.payload).not.toContain("synthetic-challenge");
    await wait();
    expect(crm).toHaveBeenCalledTimes(1);
    expect(crm).toHaveBeenCalledWith(expect.objectContaining({ id, message: "Quiero hablar sobre un sistema.", privacyConsent: CONTACT_PRIVACY_VERSION }));
    const emailCalls = fetchMock.mock.calls.filter(([url]) => url === "https://api.resend.com/emails");
    expect(emailCalls.map(([, options]) => new Headers(options.headers).get("Idempotency-Key"))).toEqual([
      "porta-contact-owner-" + id, "porta-contact-reply-" + id,
    ]);
    expect(JSON.parse(String(emailCalls[0][1].body))).toMatchObject({ to: ["dev@velaarturo.com"], reply_to: "carlos@example.com" });
    expect(JSON.parse(String(emailCalls[1][1].body))).toMatchObject({ to: ["carlos@example.com"], subject: "Recibimos tu mensaje · Arturo Vela" });

    expect((await submit()).status).toBe(200);
    await wait();
    expect((await submit("Mensaje distinto")).status).toBe(409);
    sqlite.prepare("UPDATE contact_outbox SET next_attempt = 0").run();
    await Promise.all([processContactOutbox(outboxEnv), processContactOutbox(outboxEnv, id)]);
    expect(crm).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.filter(([url]) => url.includes("api.resend.com"))).toHaveLength(2);
    expect(sqlite.prepare("SELECT pending, payload FROM contact_outbox WHERE id = ?").get(id)).toEqual({ pending: 0, payload: null });
  });
});
