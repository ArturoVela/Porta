import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
import { Box, Button, Container, Field, Grid, Heading, HStack, Input, Link as ChakraLink, Stack, Text, Textarea, useBreakpointValue } from "@chakra-ui/react";
import { Mail, MapPin, Phone, Send } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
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
  const [error, setError] = useState<"error" | "verificationRequired" | "verificationUnavailable" | null>(null);
  const [token, setToken] = useState("");
  const [challengeFailed, setChallengeFailed] = useState(false);
  const [retryUntil, setRetryUntil] = useState(0);
  const challenge = useRef<TurnstileInstance>(undefined);
  const sending = useRef(false);
  const submission = useRef<{ body: string; id: string }>(null);
  const requireTurnstile = shouldUseTurnstile();
  const challengeSize = useBreakpointValue({ base: "compact", sm: "flexible" } as const) ?? "compact";

  useEffect(() => {
    if (!retryUntil) return;
    const timeout = window.setTimeout(() => setRetryUntil(0), Math.max(0, retryUntil - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [retryUntil]);

  useEffect(() => {
    if (!requireTurnstile || token || challengeFailed || succeeded) return;
    const timeout = window.setTimeout(() => setChallengeFailed(true), 15_000);
    return () => window.clearTimeout(timeout);
  }, [requireTurnstile, token, challengeFailed, succeeded]);

  function resetChallenge() {
    setToken("");
    setChallengeFailed(false);
    challenge.current?.reset();
  }

  function handleChallengeFailure() {
    setToken("");
    setChallengeFailed(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || retryUntil > Date.now() || (requireTurnstile && !token)) return;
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
      if (response.status === 429) {
        const seconds = Math.min(60, Math.max(1, Number(response.headers.get("retry-after")) || 60));
        setRetryUntil(Date.now() + seconds * 1000);
        resetChallenge();
        return;
      }
      const payload = await response.json().catch(() => null) as { data?: { ok?: boolean }; code?: string } | null;
      if (!response.ok || !payload?.data?.ok) {
        if (payload?.code === "verification_required") setError("verificationRequired");
        else if (payload?.code === "verification_unavailable") setError("verificationUnavailable");
        else setError("error");
        resetChallenge();
        return;
      }
      setSucceeded(true);
      form.reset();
      submission.current = null;
    } catch {
      setError("error");
      resetChallenge();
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
                {requireTurnstile && (
                  <Stack gap="2">
                    <Turnstile ref={challenge} siteKey={turnstileSiteKey} options={{ theme: "auto", language: locale, size: challengeSize, action: "portfolio_contact" }}
                      onWidgetLoad={() => setToken("")}
                      onSuccess={(verifiedToken) => {
                        setToken(verifiedToken);
                        setChallengeFailed(false);
                        setError((current) => current === "verificationRequired" ? null : current);
                      }}
                      onExpire={() => setToken("")} onError={handleChallengeFailure} onTimeout={handleChallengeFailure} onUnsupported={handleChallengeFailure} />
                    {challengeFailed ? <>
                      <Text role="status" fontSize="sm">{copy.contact.verificationUnavailable}</Text>
                      <Button type="button" variant="outline" alignSelf="start" onClick={resetChallenge}>{copy.contact.retryVerification}</Button>
                    </> : !token && <Text role="status" fontSize="sm" color="app.muted">{copy.contact.verifying}</Text>}
                  </Stack>
                )}
                {retryUntil > 0 && <Text role="status" fontSize="sm" color="app.text">{copy.contact.rateLimit}</Text>}
                {error && <Text role="alert" fontSize="sm" color="app.text">{copy.contact[error]}</Text>}
                <Button type="submit" alignSelf="start" size="lg" borderRadius="0" bg="brand.600" color="white" loading={submitting} loadingText={copy.contact.sending} disabled={submitting || retryUntil > 0 || (requireTurnstile && !token)}>{copy.contact.submit} <Send size={17} /></Button>
              </Stack>
            </form>
          )}
        </Box>
      </Grid>
    </Container>
  );
}
