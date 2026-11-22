/**
 * Submits a form to Netlify Forms from the browser.
 *
 * The site is a static SPA on Netlify, so form submissions are stored by Netlify
 * (Site → Forms) rather than by a server of our own. Netlify only accepts fields of
 * a form it found in the deployed HTML, which is what public/__forms.html declares;
 * the POST goes to that file so the SPA fallback redirect never intercepts it.
 *
 * In local development there is no Netlify to receive the post, so the submission is
 * logged and treated as accepted, letting the whole flow be tried end to end.
 */
const FORMS_ENDPOINT = "/__forms.html";

export type FormFields = Record<string, string>;

export async function submitNetlifyForm(formName: string, fields: FormFields): Promise<void> {
  const body = new URLSearchParams({ "form-name": formName, ...fields }).toString();

  if (import.meta.env.DEV) {
    console.info(`[forms] dev mode: "${formName}" would be submitted to Netlify`, fields);
    await new Promise((resolve) => setTimeout(resolve, 600));
    return;
  }

  const response = await fetch(FORMS_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) {
    throw new Error(`Form submission failed with HTTP ${response.status}`);
  }
}
