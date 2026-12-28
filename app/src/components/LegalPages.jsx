import { useNavigate } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'

const EFFECTIVE = '15 November 2026'
const CONTACT = 'support@nithyakarma.org'

function LegalShell({ title, effective = EFFECTIVE, children }) {
  const navigate = useNavigate()
  return (
    <div className="legal-page">
      <div className="legal-head">
        <button className="legal-back" onClick={() => navigate(-1)} aria-label="Go back"><ChevronLeft size={16} strokeWidth={2.5} /> Back</button>
        <img src="/wordmark.png" alt="Nithyakarma" className="auth-logo-img" style={{ height: '20px', margin: 0 }} />
      </div>
      <h1 className="legal-title">{title}</h1>
      <div className="legal-date">Effective {effective} · Nithyakarma</div>
      <div className="legal-body">{children}</div>
      <div className="legal-foot">Questions? <a href={`mailto:${CONTACT}`}>{CONTACT}</a></div>
    </div>
  )
}

export function TermsPage() {
  return (
    <LegalShell title="Terms &amp; Conditions">
      <p>
        <b>Nithyakarma</b> is a personal tool to help you track your own daily
        spiritual practices and rituals (nitya karma anushtanam) drawn from the Hindu, Brahmin
        tradition - Sandhyavandhanam, parayanam, japam and similar observances. It is a personal
        devotional aid. It respects every faith and community and is not a statement about, or
        against, any other religion or belief. By creating an account or using the app, you agree
        to these Terms.
      </p>

      <h3>Your account</h3>
      <p>
        You are responsible for keeping your login secure and for activity under your account.
        Please provide accurate details. One account per person.
      </p>

      <h3>Family members</h3>
      <p>
        You may add family-member profiles (for example, children) to track on their behalf. By
        adding a profile you confirm you are that person's parent or legal guardian and are
        authorised to manage their observances in the app.
      </p>

      <h3>Guidance, not authority</h3>
      <p>
        The practice list and reminders are provided for your convenience. Nithyakarma is a tracker,
        not a religious authority, and does not guarantee scriptural or ritual completeness or
        correctness. For the correct way to perform any anushtanam, please follow your acharya,
        family elders, or sampradaya. The birth chart screen applies published astronomical
        and traditional rules to the details you enter. Astrology is not science: the chart is not
        a fact or a prediction, and must not be the basis for marriage, health, money or legal decisions.
      </p>

      <h3>Acceptable use</h3>
      <p>
        Use the app lawfully and for personal use. Do not attempt to disrupt, reverse-engineer, or
        abuse the service or other users.
      </p>

      <h3>Free app, ads &amp; referrals</h3>
      <p>
        The app is free. On Android it may show ads; referrals can grant ad-free periods. These
        offerings may change over time.
      </p>

      <h3>Availability &amp; liability</h3>
      <p>
        The service is provided "as is" and may be changed or interrupted. To the extent permitted
        by law, Nithyakarma is not liable for indirect or consequential losses arising from use of
        the app.
      </p>

      <h3>Ending your use</h3>
      <p>
        You can delete your account at any time from Profile → Danger zone, which permanently
        removes your data. We may suspend accounts that violate these Terms.
      </p>

      <h3>Changes &amp; governing law</h3>
      <p>
        We may update these Terms; continued use means you accept the changes. These Terms are
        governed by the laws of India.
      </p>
    </LegalShell>
  )
}

export function PrivacyPage() {
  return (
    <LegalShell title="Privacy Policy" effective="28 December 2026">
      <p>
        This policy explains what <b>Nithyakarma</b> collects in the app and how it is
        used. The app is a personal tracker for your Hindu, Brahmin-tradition daily practices; we
        collect only what is needed to run it.
      </p>

      <h3>What we collect</h3>
      <ul>
        <li><b>Account:</b> your email and password (handled by our auth provider; the password is stored only as a secure hash), or, if you use Sign in with Apple on iPhone, the email Apple shares with us (which can be Apple's private relay address) and your Apple user ID.</li>
        <li><b>Profile:</b> display name and gender (used only to offer gender-appropriate practices such as Sandhyavandhanam), plus your streaks, punya points, tier and referral code.</li>
        <li><b>Family members you add:</b> name, gender, upanayanam status and opt-in flags.</li>
        <li><b>Practice data:</b> which anushtanams you track, your daily logs, and your timezone
          (read from your device's clock setting, not your location) so reminders and your daily
          streak follow your own day rather than a server's.</li>
        <li><b>Notifications:</b> your reminder preference and push tokens for web, Android and iPhone.</li>
        <li><b>Birth details (optional):</b> if you make a birth chart, it is saved only on your phone,
          and you can delete it on that screen. The name, date and time of birth you enter there are
          never sent to us, to our analytics or to anyone else. The place of birth you type is sent
          to Geoapify, our place search service, to find the town (see below). On Android charts are not
          included in device backups. On iPhone they can be part of your own iCloud or computer
          backup of the phone, which we cannot access. Deleting the app removes them.</li>
        <li><b>Advertising (Android and iPhone):</b> the only ad is an optional short video you can choose to watch for an extra birth chart download. When it plays, Google AdMob uses device identifiers and an approximate location worked out from your IP address to serve and measure it. On Android this can include the advertising ID; on iPhone we never ask for tracking permission, so iOS does not share the advertising ID with AdMob. Ad-free users never see it.</li>
      </ul>

      <h3>How we use it</h3>
      <p>
        To provide the tracker, compute streaks and tiers, send the reminders you enable, show
        community leaderboards (which you can opt out of), and apply referrals.
      </p>

      <h3>Who processes your data</h3>
      <ul>
        <li><b>Supabase</b> - authentication and database hosting.</li>
        <li><b>Firebase Cloud Messaging (Google)</b> - delivering push reminders on Android and iPhone (on iPhone through Apple Push Notification service).</li>
        <li><b>Apple</b> - Sign in with Apple on iPhone. When you delete your account we also ask Apple to revoke Nithyakarma's access to your Apple ID.</li>
        <li><b>Google AdMob</b> - the optional rewarded video on Android and iPhone (skipped when ad-free); AdMob may use device identifiers and approximate location per Google's policies. On first use we ask for consent where required (EEA/UK), and you can review or change that choice.</li>
        <li><b>Sentry</b> - anonymous crash, error and performance reports to keep the app stable (no IP addresses or personal data).</li>
        <li><b>PostHog (EU servers)</b> - product analytics: which screens are visited, how people found us (campaign tags) and whether key steps happen, for example a practice being marked. Events are tied to a random account ID (the same pseudonymous ID our database uses), never your name or email, and never include which practices you do or your gender.</li>
        <li><b>Geoapify</b> - finds the place of birth when you make a birth chart. It receives only the place name or PIN code you type and, like any online service, your IP address and basic browser details. It does not receive your name, account, or date or time of birth. Geoapify says it deletes the data of successful searches within 24 hours.</li>
        <li><b>WhatsApp</b> - the "share" button simply opens a WhatsApp link with text you choose; we do not send your data to WhatsApp ourselves.</li>
      </ul>

      <h3>Leaderboards</h3>
      <p>
        If you appear on a leaderboard, other members can see your display name, tier and streak.
        You can hide yourself any time from Profile → Community. Children's entries (Bala Sabha) show
        first name only and require parent opt-in. You can report or hide any other name on the
        leaderboard; a report records only who reported which entry and when, and hidden names are
        kept on your phone.
      </p>

      <h3>Deleting your data</h3>
      <p>
        You can delete your account any time from Profile → Danger zone. This permanently removes
        your profile, family-member profiles, all logs, streaks and leaderboard entries. If you
        signed in with Apple, we also revoke Nithyakarma's access to your Apple ID.
      </p>

      <h3>Security &amp; children</h3>
      <p>
        Passwords are hashed and row-level security restricts your data to you. Family-member
        profiles are managed entirely by the parent/guardian - children do not log in and we do not
        collect data directly from them.
      </p>

      <h3>Web analytics (nithyakarma.org &amp; app.nithyakarma.org)</h3>
      <p>
        The marketing site at nithyakarma.org uses Cloudflare Web Analytics and a small cookieless
        PostHog counter for visit counts and campaign tags. Neither uses cookies or collects personal
        information; the counter keeps a random visit ID only until you close the browser tab, and records your browser and device type so we can tell people from bots. In the app (web, Android and iPhone) we use PostHog, hosted in the EU, to understand how
        people find and use Nithyakarma. Events carry a random account ID and simple facts such as
        "a practice was marked" or "the day was completed", never your name, email, gender or which
        practices you do. PostHog uses your IP address once, when an event arrives, to work out your
        approximate location (country, region and city) and then discards the IP address; only that
        approximate location is kept. On Android we read the Google Play install referrer once, to learn which
        campaign link led to the install. Once you delete your account, that random ID no longer
        links to you.
      </p>

      <h3>Changes &amp; contact</h3>
      <p>
        We may update this policy; continued use means acceptance. This policy is governed by the
        laws of India. For any privacy request, contact us at the address below.
      </p>
    </LegalShell>
  )
}
