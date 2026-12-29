# Messages by WhatsApp and SMS

Every message is always in the app. WhatsApp and SMS are extra ways to send the same news. Login codes are something else:
Supabase sends those, see [authentication.md](authentication.md#real-sms).

# WhatsApp

Two different things:

* **Sharing** a household link by WhatsApp works without any setup. The person chooses the contact and sends it. The app
  never says that such a message was delivered, because it cannot know.
* **Automatic messages** (salary, leave, attendance, invitations, placements) go through Meta's WhatsApp Business Platform.
  They need the setup below. Without it they are off and the app hides the option.

**Status:** the connection is written after Meta's documentation and tested with recorded answers. No real message was ever
sent, because there is no Meta account.

## How it works

Every message also appears in the app. It is queued for WhatsApp only if the person has a confirmed number **and**
switched WhatsApp on in the Profile. The backend sends it and stores what Meta reports: accepted, delivered, read or failed.
"Accepted" is not shown as "delivered". The person sees the state under *Profile > Messages outside the app*. If sending fails, the message
is still in the app. Society administrators, office helpers, agencies and operators get no WhatsApp messages.

The texts name no amounts, no papers and no reasons, because a phone shows them on the locked screen. They say what happened and
that the details are in the app.

## Try it without Meta

`WHATSAPP_MODE=dry-run` and `BACKGROUND_JOBS=true` in `backend/.env`. Messages are prepared and marked *simulated*; nothing
is sent, and the app says that this is a test.

## Set it up

With every click: [OWNER_MANUAL_COMPLETION_GUIDE.md](OWNER_MANUAL_COMPLETION_GUIDE.md#3-whatsapp-optional).

1. <https://developers.facebook.com>: create an app with the use case *Connect with customers through WhatsApp*. You need a Meta Business account
   and a phone number that is not used in the WhatsApp app. Meta checks the business before it raises the limits.
2. Collect the values for the backend:

| Variable | Where |
|---|---|
| `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp > API Setup. Not the phone number itself |
| `WHATSAPP_ACCESS_TOKEN` | A **permanent** token: Business Settings > System users > Generate token, permissions `whatsapp_business_messaging` and `whatsapp_business_management`; first assign the app and the WhatsApp account to this user. The token on the API Setup page ends after a day |
| `WHATSAPP_APP_SECRET` | App settings > Basic |
| `WHATSAPP_VERIFY_TOKEN` | A long random text you choose: `openssl rand -hex 24` |
| `WHATSAPP_API_VERSION` | Leave as it is, unless Meta retires the version |

3. **Register the texts.** Messages that start a conversation need approved templates. This prints all 51:

```bash
python -m app.cli whatsapp-templates
```

   Create each in WhatsApp Manager > Message templates with exactly this name, category **Utility**, once in English (`en`)
   and once in Hindi (`hi`). Meta may refuse a text that begins or ends with a variable. If one must change, change it in
   `backend/app/services/message_templates.py` too: number and order of the values have to match.

4. **Webhook** (delivery reports): WhatsApp > Configuration. Address `https://<backend>/api/v1/webhooks/whatsapp`, your verify
   token, and subscribe to **messages**. The backend must already run with the values from step 2.
5. Set `WHATSAPP_MODE=live` and restart. If a value is missing, the log says which.

## Check

1. As a worker with a confirmed number: Profile > switch WhatsApp on.
2. As the household: record a payment.
3. The message arrives within a minute. If not, look at the newest entries in the Supabase SQL Editor:

```sql
select status, error_code, created_at from public.message_deliveries order by created_at desc limit 20;
```

Meta charges for messages. Look at its current prices before you switch it on for many people.

# SMS for news about work and money

Built for Twilio Programmable Messaging and tested with recorded answers. **No real SMS was ever sent**, because there is no account.

| Variable in `backend/.env` | Where |
|---|---|
| `SMS_MODE` | `off`, `dry-run` (prepared, marked *simulated*, nothing is sent) or `live` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Twilio Console, first page |
| `TWILIO_SENDER` | A Messaging Service (`MG…`) or a number of your account (`+…`) |

1. Create the account and a sender. For India, ask Twilio about the DLT registration of your texts before you start.
2. Try `SMS_MODE=dry-run` with `BACKGROUND_JOBS=true` first.
3. Set `SMS_MODE=live` and restart. If a value is missing, the log says which, and the app does not offer SMS.
4. As a worker with a confirmed number: *Profile > Messages outside the app > Send me messages by SMS*. Then record a payment as the household.

SMS cost money each. About delivery, the backend asks Twilio again a little later and stores what Twilio reports. Until then the
app shows *sent*, never *delivered*. No webhook is needed.
