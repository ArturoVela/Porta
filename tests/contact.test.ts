import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChakraProvider } from "@chakra-ui/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { ContentProvider } from "@/content/context";
import { ContactPage } from "@/pages/ContactPage";
import { system } from "@/theme";

function render(locale = "es") {
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [locale === "en" ? "/en/contact" : "/es/contacto"] },
    createElement(ChakraProvider, { value: system, children: createElement(ContentProvider, { children: createElement(ContactPage) }) })));
}

describe("formulario de contacto", () => {
  it("renderiza campos requeridos, consentimiento sin marcar y botón de envío en español", () => {
    const markup = render("es");
    for (const field of ["name", "email", "organization", "message", "privacyConsent"]) {
      expect(markup).toContain(`name="${field}"`);
    }
    expect(markup).not.toContain('checked=""');
    expect(markup).toContain("Copiar correo");
    expect(markup).toContain("Enviar mensaje");
    expect(markup).toContain("Resend");
    expect(markup).not.toContain("Formspree");
  });

  it("renderiza etiquetas y placeholders en inglés en /en/contact", () => {
    const markup = render("en");
    expect(markup).toContain("Tell me about your project");
    expect(markup).toContain("Send message");
    expect(markup).toContain("Resend");
    expect(markup).not.toContain("Formspree");
  });
});
