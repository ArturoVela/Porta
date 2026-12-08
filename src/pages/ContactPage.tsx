import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
import { Box, Button, Container, Field, Grid, Heading, HStack, Input, Link as ChakraLink, Stack, Text, Textarea, useBreakpointValue } from "@chakra-ui/react";
import { Mail, MapPin, Phone, Send } from "lucide-react";
import { FormEvent, useRef, useState } from "react";
import { useContent } from "@/content/context";
import { PrivacyConsent } from "@/components/PrivacyConsent";
import { CopyEmail } from "@/components/CopyEmail";

const turnstileSiteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || "0x4AAAAAAEoXHMY-TciCTywd";

function shouldUseTurnstile() {
  if (!turnstileSiteKey || typeof window === "undefined") return false;
  return window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1";
}

export function ContactPage() {
  const { content, copy, locale } = useContent();
  const [submitting, setSubmitting] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const challenge = useRef<TurnstileInstance>(undefined);
  const sending = useRef(false);
  const submission = useRef<{ body: string; id: string }>(null);
  const requireTurnstile = shouldUseTurnstile();
  const challengeSize = useBreakpointValue({ base: "compact", sm: "flexible" } as const) ?? "compact";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || (requireTurnstile && !token)) return;
    sending.current = true;
    const form = event.currentTarget;
    const data = new FormData(form);
    const fields = {
      name: data.get("name"), email: data.get("email"), organization: data.get("organization"),
      message: data.get("message"), privacyConsent: data.get("privacyConsent"), locale,
    };
    setSubmitting(true);
    setError(null);
    try {
      const body = JSON.stringify(fields);
      if (submission.current?.body !== body) submission.current = { body, id: crypto.randomUUID() };
      const response = await fetch("/api/contact", {
        method: "POST",
        signal: AbortSignal.timeout(20_000),
        headers: { "content-type": "application/json", "Idempotency-Key": submission.current.id },
        body: JSON.stringify({ ...fields, turnstileToken: token }),
      });
      const payload = await response.json().catch(() => null) as { data?: { ok?: boolean }; error?: string } | null;
      if (!response.ok || !payload?.data?.ok) {
        throw new Error(locale === "en" ? copy.contact.error : payload?.error ?? copy.contact.error);
      }
      setSucceeded(true);
      form.reset();
      submission.current = null;
    } catch (submitError) {
      setError(locale === "es" && submitError instanceof Error && !(submitError instanceof TypeError) && !(submitError instanceof DOMException) ? submitError.message : copy.contact.error);
      setToken("");
      challenge.current?.reset();
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Container maxW="7xl" py={{ base: "14", md: "24" }}>
      <Grid templateColumns={{ base: "1fr", lg: ".8fr 1.2fr" }} gap={{ base: "12", lg: "20" }}>
        <Stack gap="8">
          <Stack gap="5"><Heading as="h1" fontSize={{ base: "5xl", md: "7xl" }} letterSpacing="-.055em" lineHeight=".92">{copy.contact.title}</Heading><Text color="app.muted" fontSize="lg">{content.site.availability}</Text></Stack>
          <Stack gap="4">
            <HStack><Mail size={18} /><ChakraLink href={`mailto:${content.site.email}`}>{content.site.email}</ChakraLink></HStack>
            <CopyEmail />
            {content.site.phone ? <HStack><Phone size={18} /><ChakraLink href={`tel:${content.site.phone.replace(/\s/g, "")}`}>{content.site.phone}</ChakraLink></HStack> : null}
            <HStack><MapPin size={18} /><Text>{content.site.location}</Text></HStack>
          </Stack>
        </Stack>
        <Box className="contact-panel" bg="app.panel" borderWidth="1px" borderColor="app.border" p={{ base: "6", md: "10" }}>
          {succeeded ? <Stack role="status" gap="3"><Heading as="h2" fontSize="3xl">{copy.contact.successTitle}</Heading><Text color="app.muted">{copy.contact.success}</Text></Stack> : (
            <form onSubmit={handleSubmit} aria-busy={submitting}>
              <Stack gap="5">
                <Heading as="h2" fontSize="2xl">{copy.contact.formTitle}</Heading>
                <Text color="app.muted" fontSize="sm">{copy.contact.formIntro}</Text>
                <Grid templateColumns={{ base: "1fr", md: "1fr 1fr" }} gap="5">
                  <Field.Root required><Field.Label>{copy.contact.name}</Field.Label><Input name="name" required maxLength={80} autoComplete="name" minH="11" /></Field.Root>
                  <Field.Root required><Field.Label>{copy.contact.email}</Field.Label><Input type="email" name="email" required maxLength={254} autoComplete="email" minH="11" /></Field.Root>
                </Grid>
                <Field.Root><Field.Label>{copy.contact.organization}</Field.Label><Input name="organization" maxLength={120} autoComplete="organization" minH="11" /></Field.Root>
                <Field.Root required><Field.Label>{copy.contact.context}</Field.Label><Textarea name="message" required maxLength={4000} minH="11rem" resize="vertical" placeholder={copy.contact.placeholder} /></Field.Root>
                <PrivacyConsent />
                {requireTurnstile ? <Turnstile ref={challenge} siteKey={turnstileSiteKey} onSuccess={setToken} onExpire={() => setToken("")} onError={() => setToken("")} options={{ theme: "auto", language: locale, size: challengeSize, action: "portfolio_contact" }} /> : null}
                {error && <Text role="alert" fontSize="sm" color="app.text">{error}</Text>}
                <Button type="submit" alignSelf="start" size="lg" borderRadius="0" bg="brand.600" color="white" loading={submitting} loadingText={copy.contact.sending} disabled={submitting || (requireTurnstile && !token)}>{copy.contact.submit} <Send size={17} /></Button>
              </Stack>
            </form>
          )}
        </Box>
      </Grid>
    </Container>
  );
}
