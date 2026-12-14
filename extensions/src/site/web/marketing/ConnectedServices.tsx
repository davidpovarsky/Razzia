import { useTranslation } from "react-i18next"
import { siteText as t } from "../../locales"
import { SiteLink } from "../shared/SiteLink"
import policyStyles from "./legal-policies.css?inline"

/** Factual implementation notice, separate from the historical policy approval record. */
export function ConnectedServicesPrivacy() {
  return (
    <section aria-labelledby="connected-services-privacy" lang="en" dir="ltr">
      <h2 id="connected-services-privacy">
        Optional sign-in and AI integrations
      </h2>
      <p>
        If you choose Google or Apple sign-in, Tadazz uses the provider's
        account identifier and verified email address to authenticate you. Apple
        can supply a private relay email address. We keep the provider identity
        linked to your Tadazz account; we do not store your Google or Apple
        password, profile photo, or provider access, refresh or identity tokens.
        Google may include basic profile information in its sign-in response;
        Tadazz does not retain the name or photo from it.
      </p>
      <p>
        Temporary login records and browser cookies protect the sign-in flow.
        Login attempts expire after ten minutes and completion handoffs after
        three minutes. Successful handoffs are consumed, and expired records are
        removed when a later login starts. These expiry periods describe
        validity, not a promise that every expired record is immediately
        deleted. Your normal Tadazz sign-in session follows the existing account
        session rules.
      </p>
      <p>
        If you connect Tadazz to an AI service such as ChatGPT or Claude, you
        authorize the displayed permissions for your account. The service sends
        the requested tool inputs to Tadazz and receives the relevant results,
        which can include your selected quiz text, draft details, previews and
        download links. Tadazz retains connection authorization records and
        private draft data needed to operate that connection. It does not
        request your unrelated conversations, AI-service password or whole chat
        history. The AI service processes the information you share with it
        under its own terms and privacy settings.
      </p>
      <p>
        Connected access can continue through token refresh until it is revoked;
        ordinary expiry of your browser session does not itself disconnect the
        integration. Explicit session logout, password reset, account disabling
        and OAuth revocation invalidate the associated authorization. Revoking
        access does not automatically delete saved quizzes or private drafts.
        Contact <a href="mailto:hello@tadazz.com">hello@tadazz.com</a> for help
        with access, deletion or privacy requests. The retention and rights
        sections of this policy also apply to these records.
      </p>
    </section>
  )
}

export function ConnectedServicesPage() {
  return (
    <article
      className="section wrap site-policy"
      lang="en"
      dir="ltr"
      aria-labelledby="integrations-title"
    >
      <style>{policyStyles}</style>
      <h1 className="h1" id="integrations-title">
        Tadazz Gameshow integrations
      </h1>
      <p>
        Create and edit private quiz drafts from an AI conversation, review the
        result, and save a selected revision to your Tadazz account. Tadazz is
        operated by Golda Sterling trading as Tadazz.
      </p>
      <h2>Connect your account</h2>
      <p>
        You need a Tadazz account. When connecting from a supported AI host,
        sign in at tadazz.com, check the account and permissions on the consent
        screen, and approve the connection. The remote MCP endpoint is
        <code> https://tadazz.com/mcp</code>. Directory listings are subject to
        each host's review; this page does not imply that a listing is
        published.
      </p>
      <h2>Prepare a quiz</h2>
      <ol>
        <li>Ask for available quiz templates and themes.</li>
        <li>
          Describe your audience, topic, language and number of questions.
        </li>
        <li>
          Review the private draft and ask for specific question or title edits.
        </li>
        <li>
          Preview the exact revision when its selected theme supports preview.
        </li>
        <li>
          Ask to save the chosen revision as a new private game in your account.
        </li>
      </ol>
      <p>
        For example: “Create a five-question general-knowledge quiz for adults,
        with four answers per question. Keep it as a draft so I can review it.”
        Then: “Change the title to Friday Quiz and preview the current version.”
      </p>
      <h2>What the integration can do</h2>
      <p>
        The integration can browse permitted templates and themes, create
        private drafts, read and edit your own draft, undo a supported edit, and
        save a new game when your connection includes library-write permission.
        Available export and package-authoring features depend on your account,
        the selected content's rights and the running service's capabilities.
      </p>
      <h2>Drafts, previews and saved games</h2>
      <p>
        Creating or editing a draft does not save it to your game library.
        Saving creates a new private game and does not overwrite an existing
        game. A preview is a demonstration: it does not start a live room, cast
        real votes or alter live scores. Use Tadazz to prepare and host the
        event. If a preview or export is unavailable, the integration reports
        that limit.
      </p>
      <h2>Privacy, permissions and support</h2>
      <p>
        Only share content you are entitled to use. The connected host receives
        the information required for your requested workflow. Review the
        <SiteLink href="/?view=privacy"> privacy policy</SiteLink> and
        <SiteLink href="/?view=terms"> terms and conditions</SiteLink> before
        connecting. Payments for Tadazz licences take place through the checkout
        shown on Tadazz; the integration does not collect payment-card details
        or make purchases in the conversation.
      </p>
      <p>
        <SiteLink href="/?view=support">Get help with Tadazz</SiteLink>
      </p>
    </article>
  )
}

export function SupportPage() {
  const { i18n } = useTranslation("tadazzSite")
  const he = (i18n.resolvedLanguage ?? i18n.language).startsWith("he")

  return (
    <article
      className="section wrap site-policy"
      lang={he ? "he" : "en"}
      dir={he ? "rtl" : "ltr"}
      aria-labelledby="support-title"
    >
      <style>{policyStyles}</style>
      <h1 className="h1" id="support-title">
        {t("Tadazz support")}
      </h1>
      <p>
        {t(
          "For help with your account, Google or Apple sign-in, quiz creation, a connected AI service, a purchase or a privacy request, email",
        )}
        <a href="mailto:hello@tadazz.com" dir="ltr">
          {" "}
          hello@tadazz.com
        </a>
        .
      </p>
      <p>
        {t(
          "Tell us what you were trying to do, the page or integration you used, and any error message. Include a purchase reference when asking about a payment. Do not send passwords, sign-in codes, access tokens or full card details. Avoid including participant data that is not needed to explain the issue.",
        )}
      </p>
      <h2>{t("Useful links")}</h2>
      <ul>
        <li>
          <SiteLink href="/?view=integrations">
            {t("Using the AI integrations")}
          </SiteLink>
        </li>
        <li>
          <SiteLink href="/login">
            {t("Sign in or reset your password")}
          </SiteLink>
        </li>
        <li>
          <SiteLink href="/?view=privacy">{t("Privacy policy")}</SiteLink>
        </li>
        <li>
          <SiteLink href="/?view=terms">{t("Terms and conditions")}</SiteLink>
        </li>
        <li>
          <SiteLink href="/?view=refunds">
            {t("Refund and cancellation policy")}
          </SiteLink>
        </li>
      </ul>
      <p>{t("Tadazz is operated by Golda Sterling trading as Tadazz.")}</p>
    </article>
  )
}
