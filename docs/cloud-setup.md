# Chartpatch Cloud: waitlist emails and founder booking

How to connect the form and the calendar on `/cloud`. Until you do, the page is honest about it: the form says that nothing was saved, and the booking section points to the form.

Set the variables in Vercel under Project → Settings → Environment Variables, for Production and, if you want to try them first, Preview. Then redeploy. [`apps/web/.env.example`](../apps/web/.env.example) has the same list for local development.

| Variable | Needed for | Value |
| --- | --- | --- |
| `RESEND_API_KEY` | Everything below | A Resend key with full access, or sending access if you do not use an audience |
| `WAITLIST_NOTIFY_EMAIL` | The alert to you | `chartpatch@christenjacquottet.com` |
| `WAITLIST_FROM_EMAIL` | The confirmation to them | `Chartpatch <cloud@…>` on a domain verified in Resend |
| `WAITLIST_REPLY_TO_EMAIL` | Optional | Where their replies go. Defaults to `WAITLIST_NOTIFY_EMAIL` |
| `RESEND_AUDIENCE_ID` | Optional | Also keeps each address in a Resend audience |
| `NEXT_PUBLIC_FOUNDER_BOOKING_URL` | The calendar | `https://cal.com/<user>/<event>` |

The API key and either `WAITLIST_NOTIFY_EMAIL` or `RESEND_AUDIENCE_ID` are the minimum. An audience stores the address only, so set `WAITLIST_NOTIFY_EMAIL` if you want to read the rest.

## 1. A mailbox: ImprovMX

`chartpatch@christenjacquottet.com` forwards to your own inbox, so no private address appears in an email.

1. Add `christenjacquottet.com` at [improvmx.com](https://improvmx.com) and create the alias `chartpatch`.
2. Add the MX and SPF records it shows to the domain's DNS. **If that domain already receives mail somewhere else, stop:** new MX records take over all of it. Create the alias at the current provider instead.
3. Send a message to the alias from another account and check that it arrives.

ImprovMX only forwards. When you answer from your own inbox, people see that inbox's address unless you set up "Send mail as".

## 2. Sending: Resend

1. Create an API key at [resend.com](https://resend.com) and set `RESEND_API_KEY` and `WAITLIST_NOTIFY_EMAIL`. On Resend's test sender, `onboarding@resend.dev`, the alert arrives only if `WAITLIST_NOTIFY_EMAIL` is the address of your Resend account.
2. Under Domains, add the domain you want to send from and copy its DNS records. Wait until it says Verified.
3. Leave open and click tracking off for that domain. Both would rewrite the emails, and `/docs/privacy` says we do not track people.
4. Set `WAITLIST_FROM_EMAIL` to an address on that domain.

If you do not set `WAITLIST_NOTIFY_EMAIL`, set `WAITLIST_REPLY_TO_EMAIL`. The confirmation tells people to reply to be removed, so replies must reach someone.

## 3. Booking: Cal.com

1. Create a 20-minute event at [cal.com](https://cal.com) and open its public link in a private window. It must show free times.
2. Set `NEXT_PUBLIC_FOUNDER_BOOKING_URL` to that link and redeploy. Next.js reads this one while it builds.

The calendar is Cal.com's own page in a frame. It loads by itself, with `loading="lazy"`, so the browser asks Cal.com for it when someone gets near the section. On a large screen that can be as soon as the page opens. Cal.com then sees the visitor's IP address and sets its own cookie, and `/docs/privacy` says so. It follows the site's light and dark mode, and gets our colors from `apps/web/lib/cal-embed.ts`. Accounts that Cal.com serves from another address, such as `i.cal.com`, may keep Cal.com's colors. A link to any other booking service becomes a button that opens it.

## What gets sent

| Email | To | When |
| --- | --- | --- |
| Lead alert | `WAITLIST_NOTIFY_EMAIL` | Every accepted request. Reply goes to the person who wrote |
| Welcome | The address entered | They picked anything but Founder setup |
| Founder setup | The address entered | They picked Founder setup |
| Early access invite | Nobody yet | A template for the first beta group, `earlyAccessInviteEmail` |

Anyone can type anyone's address into a public form, so the two confirmations are strict:

- They go out only from your own verified sender, and only after the alert or the audience accepted the request.
- They contain nothing that was typed into the form.
- One mailbox gets at most one per half hour. `name+tag@` counts as `name@`, and dots in Gmail names do not count. Each server process remembers this in memory; a Resend idempotency key covers the case where Vercel runs several.
- If the confirmation fails, the request still counts, and the form does not mention an email.

The templates are in `apps/web/lib/cloud-emails.ts`. To look at them, run this. It sends nothing:

```sh
pnpm emails:preview .release/cloud-emails
```

## Check it

1. Submit the form on the deployed page with your own address and **Founder setup**. You should get the alert and the confirmation, and the form should say "Check your inbox".
2. Reply to both, and check who receives it.
3. Submit again. You should get a second alert and no second confirmation.
4. Press "Talk to the founder". The calendar should show free times without another click. Look at it in light and dark mode, and book a slot. Cancel it afterwards.
