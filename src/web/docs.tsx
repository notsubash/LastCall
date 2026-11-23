import type { Child } from 'hono/jsx';
import { ChatLogo } from './brands';
import { Icon, type IconName } from './icons';
import { CONTACT_EMAIL, Layout, type Shell } from './pages';

// Lastcall's docs (/docs): how the product behaves, written for the people who use it and the people who judge it.
// Every statement here is something the code does today; where a rule has a number, the number is the code's. Sources:
// the spec (§8 verdicts, FR-F holds), ADR-0004, 0006, 0007, 0008, 0009, 0010, 0012, and src/config.ts.

/** `userAgent` is the checker's exact User-Agent (checkerUserAgent), for the page that tells site owners about it. */
type Doc = { slug: string; title: string; icon: IconName; lede: string; body: (userAgent: string) => Child };

/**
 * The prompt a site owner hands an AI coding assistant. Every field and value is one src/core/parse reads: jsonld.ts
 * (Product, ProductGroup, Event, JobPosting), http.ts (404/410, redirects to a listing), shopify.ts, woo.ts, card.ts.
 */
function ownerPrompt(userAgent: string): string {
  return `Make my website's product, event and job pages easy for link checkers such as Lastcall to read accurately. Lastcall's User-Agent is: ${userAgent}
Change only what is needed. Don't change how any page looks.

1. Structured data. On every product, event and job page, add or fix a schema.org JSON-LD block (<script type="application/ld+json">) in the HTML the server sends, not one added later by JavaScript. Keep its values in sync with live data.
   - Product: offers.availability from live stock, as a schema.org value: InStock, LimitedAvailability, PreOrder, BackOrder, OutOfStock, SoldOut or Discontinued (for example "https://schema.org/OutOfStock").
   - Products with variants: a ProductGroup with hasVariant. Give each variant its own offers.availability, and name the variant ID in its sku or in its url as ?variant=<id>.
   - If a page also shows other products (recommendations), set the main product's url to the page's own URL so it can be told apart.
   - Event: eventStatus (EventScheduled, EventCancelled, EventPostponed, EventRescheduled or EventMovedOnline), startDate and endDate with a time zone offset, and offers.availability (SoldOut when no tickets are left).
   - JobPosting: validThrough with a time zone offset, set to when applications close. When a job is filled, set validThrough to the past or remove the page.
2. Honest HTTP answers. When a product, event or job is removed, answer 404, or 410 if it is gone for good. Don't answer 200 with a "not found" page, and don't redirect a removed item to the home page or a listing.
3. Don't block the checker. If a firewall, bot protection or CDN rule blocks automated requests, allow requests whose User-Agent starts with "Lastcall/" to public product, event and job pages. It sends at most one request per site every 5 seconds and never logs in.
4. Rate limits. If the site rate-limits, answer 429 with a Retry-After header.
5. Link previews. Give each page og:title and og:image, with og:image an absolute URL that loads.
6. Shopify: keep the public /products/<handle>.js feed working. WooCommerce: keep the Store API (/wp-json/wc/store/v1/products) enabled.

When you're done, list the files you changed and show one example of the JSON-LD for each page type.`;
}

const DOCS: Doc[] = [
  {
    slug: 'getting-started',
    title: 'Getting started',
    icon: 'sign-in',
    lede: 'Connect Buffer, see your queue, and watch Lastcall check its first links. It takes about two minutes.',
    body: () => (
      <>
        <h2>Connect your Buffer account</h2>
        <ol>
          <li>
            Choose <b>Sign in with Buffer</b> and approve access. Lastcall asks Buffer for the permissions it needs to read your queue and to move a post to drafts and back.
          </li>
          <li>Lastcall reads your scheduled posts for the next 30 days, across every organization and channel you have.</li>
          <li>It finds every link in each post’s text and starts checking them. Most first checks finish within a few minutes.</li>
        </ol>
        <h2>Read the Timeline</h2>
        <p>The Timeline lists every upcoming post by day. Each post carries one badge:</p>
        <table>
          <thead>
            <tr>
              <th>Badge</th>
              <th>What it means</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Fresh</td>
              <td>Every link on the post is still true. For a plain web page, Fresh means the page still loads.</td>
            </tr>
            <tr>
              <td>Stale</td>
              <td>A link stopped being true: sold out, job closed, event cancelled, page gone, video removed. The badge names the reason.</td>
            </tr>
            <tr>
              <td>Held</td>
              <td>The post is in your Buffer drafts, waiting for its link to be true again.</td>
            </tr>
            <tr>
              <td>Can’t check</td>
              <td>Lastcall couldn’t read a link: the site blocked it, timed out or answered with an error. Lastcall never acts on these.</td>
            </tr>
            <tr>
              <td>Checking</td>
              <td>A page looked gone or moved once. Lastcall checks again 10 minutes later before it can turn Stale.</td>
            </tr>
            <tr>
              <td>Not checked yet</td>
              <td>Waiting for its first check.</td>
            </tr>
            <tr>
              <td>No link</td>
              <td>Nothing to check.</td>
            </tr>
          </tbody>
        </table>
        <p>
          Switch between the list and a month calendar with <b>List</b> and <b>Calendar</b>. Lastcall remembers your choice. <b>Show evidence</b> on any post shows exactly what was
          read, from where, and when.
        </p>
        <h2 id="how-often">How often Lastcall does what</h2>
        <table>
          <thead>
            <tr>
              <th>What</th>
              <th>When</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Read your queue from Buffer</td>
              <td>
                When you sign in, when you open or reload the Timeline, and when you press <b>Sync with Buffer</b>, at most once every 5 minutes. Otherwise every 3 hours (every 6
                when Buffer’s shared limit is busy).
              </td>
            </tr>
            <tr>
              <td>How far ahead</td>
              <td>The next 30 days. A post scheduled later shows up once it’s within 30 days. The Timeline shows the last day it reads.</td>
            </tr>
            <tr>
              <td>Check each link</td>
              <td>
                Within minutes of a post appearing, then every 15 minutes, or hourly while the post is more than two days away. In the 20 minutes before a post goes out, every 5 minutes, so the last check is always close to its time.{' '}
                <b>Check links now</b> checks everything at once, up to once every 5 minutes.
              </td>
            </tr>
            <tr>
              <td>Confirm before acting</td>
              <td>A link that only looks Stale from the page is checked again 10 minutes later before it counts.</td>
            </tr>
            <tr>
              <td>Put a held post back</td>
              <td>After two Fresh checks at least 5 minutes apart, at its original time if that’s still ahead.</td>
            </tr>
            <tr>
              <td>Emails</td>
              <td>When something happens, or once a day at 08:00 your time if you choose the daily email in Settings. With Discord or Slack connected, you can send changes there only.</td>
            </tr>
          </tbody>
        </table>
        <p>Checking links costs no Buffer requests. Reading the queue does, from a limit every Lastcall user shares, which is why it waits 5 minutes between reads.</p>
        <h2>Try it without risk</h2>
        <p>
          <b>Try it</b> starts with a practice run that never touches Buffer. Then it can create a real sample post, scheduled six months ahead, linked to Lastcall’s demo shop. Mark the
          demo item sold out and watch the post go Stale, then Held. <b>Delete sample posts</b> removes them from Buffer when you’re done. Sample posts are watched even that far
          ahead; your real posts are read once they’re due in the next 30 days.
        </p>
        <h2>Your time zone</h2>
        <p>
          Activity, the evidence behind each post and the sync times show in your time zone: the one you pick in <b>Settings</b>, under <b>Preferences</b>, or your first channel’s
          zone in Buffer. Posts show at their channel’s time, as in Buffer.
        </p>
        <h2>Choose what happens automatically</h2>
        <p>
          By default Lastcall only tells you: a Stale post is flagged and emailed, and nothing changes in Buffer. In <b>Settings</b>, turn on <b>Hold automatically</b> for any reason
          you trust, such as sold out, or <b>Every reason</b> to hold them all. See <a href="/docs/holds">Holds and restores</a>.
        </p>
      </>
    ),
  },
  {
    slug: 'verdicts',
    title: 'How Lastcall decides',
    icon: 'magnifying-glass',
    lede: 'Every badge comes from fixed rules applied in a fixed order. No AI, no scores, no guesses: the same evidence always gives the same verdict.',
    body: () => (
      <>
        <h2>Evidence comes in tiers</h2>
        <p>Lastcall reads each link from the strongest source its site offers. A stronger tier always outranks a weaker one.</p>
        <table>
          <thead>
            <tr>
              <th>Tier</th>
              <th>Source</th>
              <th>Example</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Tier 1</td>
              <td>The platform’s own feed or API</td>
              <td>
                Shopify’s <code>/products/…js</code> says <code>available: false</code>
              </td>
            </tr>
            <tr>
              <td>Tier 2</td>
              <td>Structured data on the page (schema.org)</td>
              <td>
                An offer marked <code>OutOfStock</code>, an event marked <code>EventCancelled</code>
              </td>
            </tr>
            <tr>
              <td>Tier 3</td>
              <td>The page’s HTTP answer</td>
              <td>404 or 410, or a product page that now lands on the shop’s home page</td>
            </tr>
            <tr>
              <td>Tier 4</td>
              <td>Hints in the page text</td>
              <td>“Sold out” in the copy. Used only to confirm, never to act.</td>
            </tr>
          </tbody>
        </table>
        <h2>The rules, in order</h2>
        <p>The first rule that matches decides the verdict.</p>
        <ol>
          <li>The platform says unavailable or gone: <b>Stale</b>.</li>
          <li>The platform says available: <b>Fresh</b>, even if weaker sources disagree. The disagreement is recorded.</li>
          <li>Structured data agrees with itself that the item is unavailable, and there is no platform evidence: <b>Stale</b>.</li>
          <li>Structured data agrees with itself that it is available: <b>Fresh</b>.</li>
          <li>Structured data contradicts itself: <b>Can’t check</b>.</li>
          <li>
            The page is gone or moved, <b>seen twice at least 10 minutes apart</b>: <b>Stale</b>. After the first sighting the post shows <b>Checking</b>, and nothing happens.
          </li>
          <li>The page loads but says nothing about stock or status: Fresh, shown as “page loads”. A page that loads can still be sold out, so this never restores a sold-out hold.</li>
          <li>Anything else (a timeout, a server error, a block, a challenge page): <b>Can’t check</b>.</li>
        </ol>
        <p>Postponed, rescheduled and moved-online events stay Fresh, with a notice. They never cause a hold.</p>
        <h2>When a verdict leads to action</h2>
        <ul>
          <li>Only a Stale verdict on the latest check can lead to a hold. Can’t check never does.</li>
          <li>A Stale verdict from tier 1 or 2 acts at once. A tier-3 Stale has already been confirmed by rule 6.</li>
          <li>Links are checked every 15 minutes (hourly while a post is more than two days away), and every 5 minutes in a post’s last 20 minutes before it publishes, so a change just before a post goes out is still caught.</li>
        </ul>
      </>
    ),
  },
  {
    slug: 'holds',
    title: 'Holds and restores',
    icon: 'pause-circle',
    lede: 'A hold moves a post to your Buffer drafts and tags it. A restore puts it back at its original time, or at the next free slot if that time has passed. Neither ever publishes anything.',
    body: () => (
      <>
        <h2>What a hold changes</h2>
        <p>A hold makes exactly one edit in Buffer, and changes only three things:</p>
        <ul>
          <li>The post becomes a draft, so it won’t publish.</li>
          <li>
            It gets a tag naming the reason: <code>held: sold out</code>, <code>held: job closed</code>, <code>held: event cancelled</code>, <code>held: page gone</code>,{' '}
            <code>held: video removed</code> or <code>held: frozen</code>.
          </li>
          <li>Lastcall records its original time, so it can put it back.</li>
        </ul>
        <p>Your words, images and link card are never changed. Lastcall re-reads the post just before each edit and sends its text back exactly as it found it.</p>
        <h2>Hold by hand or by rule</h2>
        <p>
          <b>Hold post</b> on a Stale post holds it now. In <b>Settings</b>, <b>Hold automatically</b> does the same for every post with that reason. Each reason has its own switch,
          and all are off until you turn them on; <b>Every reason</b> turns them all on or off at once. Automatic holds are offered only while Lastcall’s accuracy check shows no false Stale verdicts.
        </p>
        <h2 id="restore">When a post comes back</h2>
        <p>Lastcall restores a held post when every link on it is Fresh on two checks at least 5 minutes apart, from a source as strong as the one that caused the hold:</p>
        <ul>
          <li>Held for sold out, job closed, event cancelled or video removed: it needs the platform or the page’s structured data to say so. “Page loads” is not enough.</li>
          <li>Held for page gone or page moved: any source will do, including the page loading again.</li>
        </ul>
        <p>
          It goes back at its original time. If that time has passed, or is less than 10 minutes away, it takes the next free slot in the channel’s posting schedule instead. Lastcall
          never publishes a post straight away. You can also choose <b>Restore post</b> at any time.
        </p>
        <h2>If you change the post yourself</h2>
        <p>
          Before restoring, Lastcall reads the post again. If you have published it, scheduled it, removed its <code>held:</code> tag or deleted it, Lastcall lets it go, leaves it
          as you left it, and notes “changed by you in Buffer” in Activity.
        </p>
        <h2>Swap in a working link</h2>
        <p>
          When a held post has one Stale link, <b>Swap in another link</b> replaces it. Lastcall checks the new link first and continues only if it is Fresh. Then it changes every copy
          of the old link in the post’s words, and nothing else, and restores the post.
        </p>
        <h2 id="hush">Hush a whole organization</h2>
        <p>
          <b>Hush</b>, in Settings, holds every post an organization has scheduled in the next 24 hours, the next 72 hours or all 30 days, for the moments a whole queue should stop.
          <b> Unhush</b> puts them back in order, skipping any post you changed by hand.
        </p>
      </>
    ),
  },
  {
    slug: 'team-alerts',
    title: 'Team alerts',
    icon: 'broadcast',
    lede: 'Send each change to a Discord or Slack channel as it happens, so whoever is on shift sees it, not just the account owner’s inbox.',
    body: () => (
      <>
        <h2>What gets posted</h2>
        <p>The same changes Lastcall emails about, in the same words:</p>
        <ul>
          <li>A post turned Stale.</li>
          <li>A post was held, or restored.</li>
          <li>A post couldn’t be restored, with the reason.</li>
          <li>Lastcall needs you to sign in again.</li>
        </ul>
        <p>
          Each message names the post’s channel and time, its first 80 characters, and the evidence in one line, with a link back to Lastcall. Alerts go out at once, even if your
          emails come as a daily digest. Once a channel is connected, Settings → Emails can send changes there only; Lastcall still emails you if it loses access to Buffer.
        </p>
        <h2 class="docs-service">
          <ChatLogo kind="discord" />
          Connect Discord
        </h2>
        <ol>
          <li>Open the channel’s settings (the cog beside its name).</li>
          <li>
            Choose <b>Integrations</b>, then <b>Webhooks</b>, then <b>New Webhook</b>.
          </li>
          <li>
            Choose <b>Copy Webhook URL</b>.
          </li>
          <li>
            In Lastcall, open <b>Settings</b>, then <b>Team alerts</b>. Paste the URL and choose <b>Connect</b>.
          </li>
        </ol>
        <h2 class="docs-service">
          <ChatLogo kind="slack" />
          Connect Slack
        </h2>
        <ol>
          <li>
            At{' '}
            <a href="https://api.slack.com/apps?new_app=1" target="_blank" rel="noopener noreferrer">
              api.slack.com/apps
            </a>
            , choose <b>Create New App</b>, then <b>From scratch</b>. Name it Lastcall, pick your
            workspace, and choose <b>Create App</b>.
          </li>
          <li>
            Choose <b>Incoming Webhooks</b>, and turn on <b>Activate Incoming Webhooks</b>.
          </li>
          <li>
            Choose <b>Add New Webhook to Workspace</b>, pick the channel, and choose Authorize. For a private channel, join it first.
          </li>
          <li>
            Copy the new URL under <b>Webhook URLs for Your Workspace</b>. It starts <code>https://hooks.slack.com/services/</code>.
          </li>
          <li>
            In Lastcall, open <b>Settings</b>, then <b>Team alerts</b>. Paste the URL and choose <b>Connect</b>.
          </li>
        </ol>
        <h2>How the address is kept</h2>
        <ul>
          <li>Lastcall sends one test message first, and keeps the URL only if it arrives.</li>
          <li>A webhook URL lets anyone who holds it post to your channel, so Lastcall stores it encrypted, never writes it to a log, and only ever shows it masked.</li>
          <li>
            Only <code>discord.com</code> and <code>hooks.slack.com</code> webhook addresses are accepted. Messages never ping <code>@everyone</code> or <code>@channel</code>,
            whatever a post’s text says.
          </li>
          <li>
            <b>Disconnect</b> forgets the URL. So does deleting your data.
          </li>
        </ul>
      </>
    ),
  },
  {
    slug: 'coverage',
    title: 'Platforms and coverage',
    icon: 'storefront',
    lede: 'Which links Lastcall can read, from which source, and what makes each one Stale.',
    body: () => (
      <>
        <table>
          <thead>
            <tr>
              <th>Platform</th>
              <th>Read from</th>
              <th>Turns Stale when</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Shopify</td>
              <td>The store’s product feed (tier&nbsp;1)</td>
              <td>Every variant sold out, or the variant the link names</td>
            </tr>
            <tr>
              <td>WooCommerce</td>
              <td>The store’s public Store API (tier&nbsp;1)</td>
              <td>Out of stock or not purchasable</td>
            </tr>
            <tr>
              <td>Greenhouse, Lever, Ashby, Recruitee</td>
              <td>The board’s list of open jobs (tier&nbsp;1)</td>
              <td>Off the list and its page gone, seen twice</td>
            </tr>
            <tr>
              <td>SmartRecruiters</td>
              <td>The posting itself (tier&nbsp;1)</td>
              <td>No longer active and its page gone, seen twice</td>
            </tr>
            <tr>
              <td>YouTube</td>
              <td>YouTube’s public embed check (tier&nbsp;1)</td>
              <td>The video was removed</td>
            </tr>
            <tr>
              <td>Wellfound</td>
              <td>Job data on the page (tier&nbsp;2)</td>
              <td>Past its closing date, or its page gone, seen twice</td>
            </tr>
            <tr>
              <td>Eventbrite, Luma, Meetup</td>
              <td>Event data on the page (tier&nbsp;2)</td>
              <td>Cancelled or sold out. A date that has passed only gets a notice</td>
            </tr>
            <tr>
              <td>Squarespace, Wix, Big Cartel, Gumroad and other shops</td>
              <td>Product data on the page (tier&nbsp;2)</td>
              <td>Out of stock, sold out or discontinued</td>
            </tr>
            <tr>
              <td>Dice, Tito, Zoom, Patreon, GoFundMe, Lemon Squeezy</td>
              <td>The page’s HTTP answer (tier&nbsp;3)</td>
              <td>Gone or moved, seen twice</td>
            </tr>
            <tr>
              <td>Any other page</td>
              <td>Its HTTP answer (tier&nbsp;3)</td>
              <td>Gone or moved, seen twice</td>
            </tr>
          </tbody>
        </table>
        <h2>What Lastcall can’t read</h2>
        <p>
          Instagram, Facebook, LinkedIn, Etsy, Amazon and sites that block automated checks show <b>Can’t check</b>. Lastcall leaves those posts alone. It never logs in, solves a
          challenge or disguises itself to get past a block.
        </p>
        <p>
          <b>Insights</b> shows how much of your own queue Lastcall can read, and from which source. Filter it by channel and period.
        </p>
        <p>
          Every platform above is checked on live pages before each release, and the results are published: see <a href="/proof">Proof</a>.
        </p>
      </>
    ),
  },
  {
    slug: 'safety',
    title: 'Safety and limits',
    icon: 'shield-check',
    lede: 'The promises Lastcall keeps, and the limits it works within.',
    body: () => (
      <>
        <h2>What Lastcall never does</h2>
        <ul>
          <li>
            <b>Publish.</b> Buffer publishes. Lastcall only holds posts back and puts them back on schedule, never sooner than 10 minutes from now.
          </li>
          <li>
            <b>Act on a guess.</b> Only a Stale verdict on the latest check can lead to a hold. Can’t check never does.
          </li>
          <li>
            <b>Change your words on its own.</b> A hold changes a post’s draft state, time and tag. A link changes only when you swap it.
          </li>
          <li>
            <b>Overrule you.</b> A post you changed in Buffer is yours again.
          </li>
        </ul>
        <h2>How Lastcall reads other sites</h2>
        <p>Lastcall checks links the way a considerate visitor would:</p>
        <ul>
          <li>It names itself in every request, with a link to how it works.</li>
          <li>It makes at most one request to a site every 5 seconds, waits up to 10 seconds, reads at most 2 MB, and honours a site’s request to slow down.</li>
          <li>A blocked page is Can’t check, never Stale.</li>
        </ul>
        <h2>How Lastcall uses Buffer</h2>
        <ul>
          <li>Your queue syncs every 3 hours, and when you open or reload the Timeline or press <b>Sync with Buffer</b> (at most once every 5 minutes). Link checks cost Buffer nothing.</li>
          <li>Every request to Buffer is logged before it is sent. Buffer’s rate limit is shared by every Lastcall user, so Lastcall batches its reads and keeps to a daily budget.</li>
          <li>Your Buffer tokens are encrypted at rest and never logged.</li>
        </ul>
        <h2>Your data</h2>
        <p>
          Lastcall keeps the first 80 characters of each upcoming post, its links and what it read about them. <b>Delete my data</b>, in Settings, removes all of it. See{' '}
          <a href="/privacy">Privacy</a>.
        </p>
      </>
    ),
  },
  {
    slug: 'site-owners',
    title: 'Make your site checkable',
    icon: 'globe',
    lede: 'For people who run a shop, event page or job board: what Lastcall reads, so posts that link to you stay accurate.',
    body: (userAgent) => (
      <>
        <p>
          People schedule social posts that link to your products, events and jobs. Lastcall checks those links before the posts go out, and holds a post back when what it
          links to is gone, sold out, cancelled or closed. The clearer your pages say that, the fewer posts send people to a dead end. Lastcall only opens links someone
          scheduled. It doesn’t crawl your site.
        </p>
        <h2>What Lastcall reads, best first</h2>
        <ol>
          <li>
            <b>Your platform’s own feed.</b> Shopify’s public <code>/products/&lt;handle&gt;.js</code>, WooCommerce’s Store API, and the job lists of Greenhouse, Lever,
            Ashby, Recruitee and SmartRecruiters. If you use one of these, keep it public and you’re done.
          </li>
          <li>
            <b>schema.org data on the page.</b> A <code>{'<script type="application/ld+json">'}</code> block with a <code>Product</code> or <code>ProductGroup</code>{' '}
            (<code>offers.availability</code>), an <code>Event</code> (<code>eventStatus</code>, <code>endDate</code>, <code>offers.availability</code>) or a{' '}
            <code>JobPosting</code> (<code>validThrough</code>).
          </li>
          <li>
            <b>The HTTP answer.</b> A <code>404</code> or <code>410</code>, seen twice, means the page is gone. A product or job link that redirects to your home page or
            a listing means it moved.
          </li>
        </ol>
        <h2>What turns a link Stale</h2>
        <table>
          <thead>
            <tr>
              <th>Page</th>
              <th>Say this</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Product sold out</td>
              <td>
                <code>offers.availability</code>: <code>OutOfStock</code>, <code>SoldOut</code> or <code>Discontinued</code>
              </td>
            </tr>
            <tr>
              <td>Event cancelled</td>
              <td>
                <code>eventStatus</code>: <code>EventCancelled</code>
              </td>
            </tr>
            <tr>
              <td>Event sold out</td>
              <td>
                The event’s <code>offers.availability</code>: <code>SoldOut</code>
              </td>
            </tr>
            <tr>
              <td>Job closed</td>
              <td>
                <code>validThrough</code> in the past, with a time zone
              </td>
            </tr>
            <tr>
              <td>Anything removed</td>
              <td>
                HTTP <code>404</code> or <code>410</code>
              </td>
            </tr>
          </tbody>
        </table>
        <p>
          A postponed, rescheduled or moved-online event (<code>EventPostponed</code>, <code>EventRescheduled</code>, <code>EventMovedOnline</code>) gets a notice to the
          person who scheduled the post, never a hold.
        </p>
        <h2>Checklist</h2>
        <ul>
          <li>Put the JSON-LD in the HTML your server sends. Lastcall doesn’t run JavaScript.</li>
          <li>Keep availability in step with live stock. A page that always says <code>InStock</code> reads Fresh even when it isn’t.</li>
          <li>Answer a removed item with <code>404</code> or <code>410</code>, not a “not found” page that answers <code>200</code>.</li>
          <li>Don’t send a removed product or job to your home page with a redirect.</li>
          <li>
            Let the checker through your firewall or bot protection. It sends this User-Agent:
            <pre>
              <code>{userAgent}</code>
            </pre>
          </li>
          <li>
            If you rate-limit, answer <code>429</code> with <code>Retry-After</code>. Lastcall waits as long as you ask, up to a day.
          </li>
          <li>
            Give each page <code>og:title</code> and an <code>og:image</code> that loads. Lastcall checks the link preview too.
          </li>
        </ul>
        <h2>Let an AI assistant do it</h2>
        <p>Copy this into Claude, Cursor or another coding assistant working on your site’s code. It asks for exactly the checklist above.</p>
        <label class="sr" for="owner-prompt">
          Prompt for your coding assistant
        </label>
        <textarea id="owner-prompt" class="owner-prompt" readonly rows={14}>
          {ownerPrompt(userAgent)}
        </textarea>
        <p>
          <button type="button" class="button solid small" data-copy="owner-prompt" data-copied="Copied">
            Copy prompt
          </button>
        </p>
        <h2>Blocking Lastcall</h2>
        <p>
          Lastcall only opens links that someone scheduled, so it doesn’t read <code>robots.txt</code>. To stop it, block the User-Agent above: your pages then show{' '}
          <b>Can’t check</b>, and Lastcall never holds a post because of a block. Or email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> and your site is
          left alone.
        </p>
      </>
    ),
  },
];

/** A docs page: the section list on the left, the article on the right, then the next and previous pages. */
export function DocsPage({ slug, userAgent, shell }: { slug: string; userAgent: string; shell?: Shell }) {
  const at = DOCS.findIndex((d) => d.slug === slug);
  const doc = DOCS[at]!;
  const prev = DOCS[at - 1];
  const next = DOCS[at + 1];
  return (
    <Layout title={`${doc.title} · Lastcall docs`} {...shell}>
      <div class="docs">
        <nav class="docs-nav" aria-label="Docs">
          <p class="docs-nav-title">Docs</p>
          <ul>
            {DOCS.map((d) => (
              <li>
                <a href={`/docs/${d.slug}`} {...(d.slug === slug && { 'aria-current': 'page' })}>
                  <Icon name={d.icon} />
                  {d.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <article class="docs-body prose">
          <p class="eyebrow">
            <Icon name={doc.icon} />
            Lastcall docs
          </p>
          <h1>{doc.title}</h1>
          <p class="docs-lede">{doc.lede}</p>
          {doc.body(userAgent)}
          <nav class="docs-pager" aria-label="Previous and next">
            {prev ? (
              <a href={`/docs/${prev.slug}`} class="docs-prev">
                <span>Previous</span>
                {prev.title}
              </a>
            ) : (
              <span />
            )}
            {next && (
              <a href={`/docs/${next.slug}`} class="docs-next">
                <span>Next</span>
                {next.title}
              </a>
            )}
          </nav>
        </article>
      </div>
    </Layout>
  );
}

/** The slugs /docs/:slug answers; anything else is a 404. */
export const DOC_SLUGS = DOCS.map((d) => d.slug);
